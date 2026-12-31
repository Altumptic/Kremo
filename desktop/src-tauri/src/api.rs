use futures_util::StreamExt;
use reqwest::Method;
use serde::Serialize;
use serde_json::Value;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::async_runtime::JoinHandle;
use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;

use crate::sidecar::SidecarHandle;
use crate::sse::SseParser;

/// Slowest ordinary call: a first MCP connect may download its server.
const REQUEST_TIMEOUT: Duration = Duration::from_secs(120);

struct EventStream {
    workspace_id: String,
    /// Where a restarted stream resumes.
    last_event_id: Arc<Mutex<Option<String>>>,
    task: JoinHandle<()>,
}

pub struct AppState {
    sidecar: Mutex<Result<Arc<SidecarHandle>, String>>,
    stream: Mutex<Option<EventStream>>,
    /// One identity for the whole app, shared by both windows.
    client_id: String,
    pub shortcut_ok: AtomicBool,
}

impl AppState {
    pub fn new() -> Self {
        Self {
            sidecar: Mutex::new(SidecarHandle::spawn().map(Arc::new)),
            stream: Mutex::new(None),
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

/// Starts the core again after it failed to start or exited.
#[tauri::command]
pub async fn restart_core(state: State<'_, AppState>) -> Result<(), String> {
    if let Ok(sc) = state.sidecar() {
        if sc.exit_reason().is_none() && sc.healthy().await {
            return Ok(());
        }
    }
    state.stop_stream();
    let mut guard = state
        .sidecar
        .lock()
        .map_err(|_| "Core state is unavailable.".to_string())?;
    if let Ok(old) = guard.as_ref() {
        old.shutdown();
    }
    *guard = SidecarHandle::spawn().map(Arc::new);
    guard.as_ref().map(|_| ()).map_err(Clone::clone)
}

#[tauri::command]
pub async fn kremo_request(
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
        .timeout(REQUEST_TIMEOUT);
    if let Some(payload) = body {
        req = req.json(&payload);
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("Request to the Kremo core failed: {e}"))?;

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
    let mut last_event_id = Arc::default();
    if let Some(old) = guard.take() {
        old.task.abort();
        if old.workspace_id == workspace_id {
            last_event_id = old.last_event_id;
        }
    }
    let url = format!(
        "{}/v1/workspaces/{}/events?client_id={}",
        sc.base_url, workspace_id, state.client_id
    );
    let task = tauri::async_runtime::spawn(run_stream(app, sc, url, last_event_id.clone()));
    *guard = Some(EventStream {
        workspace_id,
        last_event_id,
        task,
    });
    Ok(())
}

async fn run_stream(
    app: AppHandle,
    sc: Arc<SidecarHandle>,
    url: String,
    last_event_id: Arc<Mutex<Option<String>>>,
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
                let _ = app.emit("kremo-stream", StreamStatus { connected: true });
                let mut parser = SseParser::default();
                let mut stream = resp.bytes_stream();
                while let Some(Ok(bytes)) = stream.next().await {
                    for event in parser.push(&bytes) {
                        if let Ok(data) = serde_json::from_str::<Value>(&event.data) {
                            let _ = app.emit("kremo-event", data);
                        }
                        if let (Some(id), Ok(mut last)) = (event.id, last_event_id.lock()) {
                            *last = Some(id);
                        }
                    }
                }
                let _ = app.emit("kremo-stream", StreamStatus { connected: false });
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
