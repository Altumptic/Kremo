use futures_util::StreamExt;
use reqwest::Method;
use serde::Serialize;
use serde_json::Value;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::async_runtime::JoinHandle;
use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;

use crate::sidecar::{is_core, CoreChoice, SidecarHandle};
use crate::sse::SseParser;

/// Slowest ordinary call: a first MCP connect may download its server.
const REQUEST_TIMEOUT: Duration = Duration::from_secs(120);

/// Calls that last as long as what they wait for: a person who signs in to an
/// MCP server in the browser, a summary of a long chat, a shell command.
const LONG: [&str; 3] = ["/mcp/auth", "/summarize", "/shell"];
const LONG_TIMEOUT: Duration = Duration::from_secs(3600);

struct EventStream {
    workspace_id: String,
    /// Where a restarted stream resumes.
    last_event_id: Arc<Mutex<Option<String>>>,
    /// Whether the windows show this workspace.
    shown: Arc<AtomicBool>,
    task: JoinHandle<()>,
}

pub struct AppState {
    sidecar: Mutex<Result<Arc<SidecarHandle>, String>>,
    stream: Mutex<Option<EventStream>>,
    /// Streams of folders the user went away from while the agent worked
    /// there. The core stops a workspace nobody listens to.
    away: Mutex<Vec<EventStream>>,
    /// One identity for the whole app, shared by both windows.
    client_id: String,
    /// Where the choice of a core is kept.
    core_file: PathBuf,
    pub shortcut_ok: AtomicBool,
}

impl AppState {
    pub fn new(core_file: PathBuf) -> Self {
        let choice = CoreChoice::load(&core_file);
        Self {
            sidecar: Mutex::new(SidecarHandle::spawn(&choice).map(Arc::new)),
            core_file,
            stream: Mutex::new(None),
            away: Mutex::default(),
            client_id: Uuid::new_v4().to_string(),
            shortcut_ok: AtomicBool::new(false),
        }
    }

    fn sidecar(&self) -> Result<Arc<SidecarHandle>, String> {
        self.sidecar
            .lock()
            .map_err(|_| "Core state is unavailable.".to_string())?
            .clone()
    }

    fn stop_stream(&self) {
        if let Ok(mut guard) = self.stream.lock() {
            if let Some(stream) = guard.take() {
                stream.task.abort();
            }
        }
        if let Ok(mut away) = self.away.lock() {
            away.drain(..).for_each(|s| s.task.abort());
        }
    }

    pub fn shutdown(&self) {
        self.stop_stream();
        if let Ok(sc) = self.sidecar() {
            sc.shutdown();
        }
    }
}

#[derive(Serialize, Clone)]
pub struct DaemonInfo {
    pub running: bool,
    pub base_url: String,
    pub port: u16,
    pub client_id: String,
    pub version: String,
    pub cwd: String,
    pub error: Option<String>,
    pub shortcut_ok: bool,
}

#[derive(Serialize, Clone)]
pub struct ProxyResponse {
    pub ok: bool,
    pub status: u16,
    pub data: Value,
}

#[derive(Serialize, Clone)]
struct StreamStatus {
    connected: bool,
}

#[tauri::command]
pub async fn get_daemon_info(state: State<'_, AppState>) -> Result<DaemonInfo, String> {
    let mut info = DaemonInfo {
        running: false,
        base_url: String::new(),
        port: 0,
        client_id: state.client_id.clone(),
        version: String::new(),
        cwd: String::new(),
        error: None,
        shortcut_ok: state.shortcut_ok.load(Ordering::Relaxed),
    };
    let sc = match state.sidecar() {
        Ok(sc) => sc,
        Err(e) => {
            info.error = Some(e);
            return Ok(info);
        }
    };
    info.base_url = sc.base_url.clone();
    info.port = sc.port;
    info.cwd = sc.cwd.clone();
    info.error = sc.exit_reason();
    info.running = info.error.is_none() && sc.healthy().await;
    if info.running {
        if let Ok(resp) = sc
            .http
            .get(format!("{}/v1/version", sc.base_url))
            .bearer_auth(&sc.token)
            .timeout(Duration::from_secs(3))
            .send()
            .await
        {
            if let Ok(v) = resp.json::<Value>().await {
                if let Some(ver) = v.get("version").and_then(|x| x.as_str()) {
                    info.version = ver.to_string();
                }
            }
        }
    }
    Ok(info)
}

/// Starts the core again after it failed to start or exited, or, when forced,
/// in the place of one that works.
#[tauri::command]
pub async fn restart_core(state: State<'_, AppState>, force: bool) -> Result<(), String> {
    if let (false, Ok(sc)) = (force, state.sidecar()) {
        if sc.exit_reason().is_none() && sc.healthy().await {
            return Ok(());
        }
    }
    state.stop_stream();
    let choice = CoreChoice::load(&state.core_file);
    let mut guard = state
        .sidecar
        .lock()
        .map_err(|_| "Core state is unavailable.".to_string())?;
    if let Ok(old) = guard.as_ref() {
        old.shutdown();
    }
    *guard = SidecarHandle::spawn(&choice).map(Arc::new);
    guard.as_ref().map(|_| ()).map_err(Clone::clone)
}

/// Which core the user chose.
#[tauri::command]
pub async fn core_choice(state: State<'_, AppState>) -> Result<CoreChoice, String> {
    Ok(CoreChoice::load(&state.core_file))
}

/// Sets the port of the core. It takes effect with a restart of it.
#[tauri::command]
pub async fn set_core_port(state: State<'_, AppState>, port: u16) -> Result<CoreChoice, String> {
    if port != 0 && port < 1024 {
        return Err("The port must be from 1024 to 65535.".to_string());
    }
    let mut choice = CoreChoice::load(&state.core_file);
    choice.port = port;
    choice.save(&state.core_file)?;
    Ok(choice)
}

/// Goes back to the core that came with the app.
#[tauri::command]
pub async fn reset_core_path(state: State<'_, AppState>) -> Result<CoreChoice, String> {
    let mut choice = CoreChoice::load(&state.core_file);
    choice.path.clear();
    choice.save(&state.core_file)?;
    Ok(choice)
}

/// Asks for the program of another core. Only the person can name one, in the
/// dialog of the system. None when they chose nothing.
#[tauri::command]
pub async fn pick_core(app: AppHandle, state: State<'_, AppState>, title: String) -> Result<Option<CoreChoice>, String> {
    let mut dialog = rfd::AsyncFileDialog::new().set_title(title);
    if cfg!(windows) {
        dialog = dialog.add_filter("Iskro", &["exe"]);
    }
    if let Some(window) = app.get_window("main") {
        dialog = dialog.set_parent(&window);
    }
    let Some(file) = dialog.pick_file().await else {
        return Ok(None);
    };
    let path = file.path().to_path_buf();
    let program = path.clone();
    let fits = tauri::async_runtime::spawn_blocking(move || is_core(&program))
        .await
        .unwrap_or(false);
    if !fits {
        return Err("This program is not an Iskro core.".to_string());
    }
    let mut choice = CoreChoice::load(&state.core_file);
    choice.path = path.to_string_lossy().into_owned();
    choice.save(&state.core_file)?;
    Ok(Some(choice))
}

#[tauri::command]
pub async fn iskro_request(
    state: State<'_, AppState>,
    method: String,
    path: String,
    body: Option<Value>,
) -> Result<ProxyResponse, String> {
    let sc = state.sidecar()?;
    let http_method = Method::from_bytes(method.to_uppercase().as_bytes())
        .map_err(|e| format!("Invalid HTTP method: {e}"))?;
    if !path.starts_with("/v1/") {
        return Err("Invalid request path.".to_string());
    }

    let mut req = sc
        .http
        .request(http_method, format!("{}{}", sc.base_url, path))
        .bearer_auth(&sc.token)
        .timeout(if LONG.iter().any(|end| path.ends_with(end)) {
            LONG_TIMEOUT
        } else {
            REQUEST_TIMEOUT
        });
    if let Some(payload) = body {
        req = req.json(&payload);
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("Request to the Iskro core failed: {e}"))?;

    let status = resp.status().as_u16();
    let ok = resp.status().is_success();
    let text = resp
        .text()
        .await
        .map_err(|e| format!("Failed to read the response: {e}"))?;
    let data = if text.trim().is_empty() {
        Value::Null
    } else {
        serde_json::from_str(&text).unwrap_or_else(|_| Value::String(text))
    };

    Ok(ProxyResponse { ok, status, data })
}

/// Opens the workspace event stream. When it is already open it starts anew
/// from the last event: the core then repeats the prompts that wait for an
/// answer, which the window that has just asked for the stream has not seen.
#[tauri::command]
pub async fn start_sse_stream(
    app: AppHandle,
    state: State<'_, AppState>,
    workspace_id: String,
) -> Result<(), String> {
    if workspace_id.is_empty() || !workspace_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
    {
        return Err("Invalid workspace id.".to_string());
    }
    let sc = state.sidecar()?;
    let mut guard = state
        .stream
        .lock()
        .map_err(|_| "Stream state is unavailable.".to_string())?;
    let mut away = state
        .away
        .lock()
        .map_err(|_| "Stream state is unavailable.".to_string())?;
    let mut last_event_id = Arc::default();
    if let Some(old) = guard.take() {
        if old.workspace_id == workspace_id {
            old.task.abort();
            last_event_id = old.last_event_id;
        } else {
            old.shown.store(false, Ordering::Relaxed);
            tauri::async_runtime::spawn(leave_when_idle(app.clone(), sc.clone(), old.workspace_id.clone()));
            away.push(old);
        }
    }
    // Back in a folder: the window reads it anew, so nothing is resumed.
    away.retain(|s| {
        if s.workspace_id == workspace_id {
            s.task.abort();
        }
        s.workspace_id != workspace_id
    });
    let url = format!(
        "{}/v1/workspaces/{}/events?client_id={}",
        sc.base_url, workspace_id, state.client_id
    );
    let shown = Arc::new(AtomicBool::new(true));
    let task = tauri::async_runtime::spawn(run_stream(
        app,
        sc,
        url,
        workspace_id.clone(),
        last_event_id.clone(),
        shown.clone(),
    ));
    *guard = Some(EventStream {
        workspace_id,
        last_event_id,
        shown,
        task,
    });
    Ok(())
}

/// Lets go of a workspace the user left once the agent there is done.
async fn leave_when_idle(app: AppHandle, sc: Arc<SidecarHandle>, workspace_id: String) {
    let url = format!("{}/v1/workspaces/{}/agent", sc.base_url, workspace_id);
    let mut idle = 0;
    // Two answers in a row: a queued prompt starts a moment after a run ends.
    while idle < 2 {
        tokio::time::sleep(Duration::from_secs(4)).await;
        let busy = match sc.http.get(&url).bearer_auth(&sc.token).timeout(Duration::from_secs(10)).send().await {
            // A locked core tells nothing, and works on.
            Ok(resp) if resp.status().as_u16() == 423 => true,
            Ok(resp) => resp
                .json::<Value>()
                .await
                .is_ok_and(|v| v.get("is_busy").and_then(Value::as_bool).unwrap_or(false)),
            Err(_) => false,
        };
        idle = if busy { 0 } else { idle + 1 };
        let state = app.state::<AppState>();
        let Ok(mut away) = state.away.lock() else { return };
        if !away.iter().any(|s| s.workspace_id == workspace_id) {
            return;
        }
        if idle == 2 {
            away.retain(|s| {
                if s.workspace_id == workspace_id {
                    s.task.abort();
                }
                s.workspace_id != workspace_id
            });
        }
    }
}

/// What the user should hear of from a folder that is not on screen.
fn news_from_away(event: &Value) -> Option<&'static str> {
    match event.get("type").and_then(Value::as_str)? {
        "permission_request" | "question_batch_request" => Some("waiting"),
        "run_complete" => Some("done"),
        _ => None,
    }
}

#[derive(Serialize, Clone)]
struct News {
    workspace_id: String,
    news: &'static str,
}

async fn run_stream(
    app: AppHandle,
    sc: Arc<SidecarHandle>,
    url: String,
    workspace_id: String,
    last_event_id: Arc<Mutex<Option<String>>>,
    shown: Arc<AtomicBool>,
) {
    let mut backoff_ms = 500u64;
    loop {
        let mut req = sc
            .stream_http
            .get(&url)
            .bearer_auth(&sc.token)
            .header("Accept", "text/event-stream");
        if let Some(id) = last_event_id.lock().ok().and_then(|id| id.clone()) {
            req = req.header("Last-Event-ID", id);
        }
        if let Ok(resp) = req.send().await {
            if resp.status().is_success() {
                backoff_ms = 500;
                if shown.load(Ordering::Relaxed) {
                    let _ = app.emit("iskro-stream", StreamStatus { connected: true });
                }
                let mut parser = SseParser::default();
                let mut stream = resp.bytes_stream();
                while let Some(Ok(bytes)) = stream.next().await {
                    for event in parser.push(&bytes) {
                        if let Ok(data) = serde_json::from_str::<Value>(&event.data) {
                            if shown.load(Ordering::Relaxed) {
                                let _ = app.emit("iskro-event", data);
                            } else if let Some(news) = news_from_away(&data) {
                                let workspace_id = workspace_id.clone();
                                let _ = app.emit("iskro-away", News { workspace_id, news });
                            }
                        }
                        if let (Some(id), Ok(mut last)) = (event.id, last_event_id.lock()) {
                            *last = Some(id);
                        }
                    }
                }
                if shown.load(Ordering::Relaxed) {
                    let _ = app.emit("iskro-stream", StreamStatus { connected: false });
                }
            }
        }
        tokio::time::sleep(Duration::from_millis(backoff_ms)).await;
        backoff_ms = (backoff_ms * 2).min(5000);
    }
}

#[tauri::command]
pub fn toggle_widget(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("widget") {
        if win.is_visible().unwrap_or(false) {
            win.hide().map_err(|e| e.to_string())?;
        } else {
            let _ = win.center();
            win.show().map_err(|e| e.to_string())?;
            let _ = win.set_focus();
        }
    }
    Ok(())
}

#[tauri::command]
pub fn hide_widget(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("widget") {
        win.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn show_main_window(app: AppHandle) -> Result<(), String> {
    // Not get_webview_window: the browser makes it a window of two webviews.
    if let Some(win) = app.get_window("main") {
        win.show().map_err(|e| e.to_string())?;
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
    Ok(())
}
