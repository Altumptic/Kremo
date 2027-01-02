use serde::{Deserialize, Serialize};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;
use uuid::Uuid;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Which core the user wants. The defaults are the one that came with the app
/// and any free port.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct CoreChoice {
    /// 0 takes a free one at every start.
    pub port: u16,
    /// Empty for the core of this app.
    pub path: String,
}

impl CoreChoice {
    pub fn load(file: &Path) -> Self {
        std::fs::read(file)
            .ok()
            .and_then(|data| serde_json::from_slice(&data).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, file: &Path) -> Result<(), String> {
        let write = || -> std::io::Result<()> {
            if let Some(dir) = file.parent() {
                std::fs::create_dir_all(dir)?;
            }
            std::fs::write(file, serde_json::to_vec(self)?)
        };
        write().map_err(|e| format!("Could not save the choice: {e}"))
    }
}

/// Asks a program for its version, to tell an Iskro core from anything else.
pub fn is_core(path: &Path) -> bool {
    let mut cmd = Command::new(path);
    cmd.arg("--version")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    let Ok(mut child) = cmd.spawn() else {
        return false;
    };
    for _ in 0..100 {
        match child.try_wait() {
            Ok(Some(_)) => {
                return child.wait_with_output().is_ok_and(|out| {
                    String::from_utf8_lossy(&out.stdout).to_lowercase().contains("iskro")
                });
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(100)),
            Err(_) => break,
        }
    }
    let _ = child.kill();
    let _ = child.wait();
    false
}

/// A running Iskro core listening on a loopback port.
pub struct SidecarHandle {
    pub port: u16,
    pub base_url: String,
    pub token: String,
    pub cwd: String,
    child: Mutex<Option<Child>>,
    /// For request/response calls.
    pub http: reqwest::Client,
    /// For the event stream: no total timeout, only a silence timeout.
    pub stream_http: reqwest::Client,
}

fn binary_names() -> &'static [&'static str] {
    if cfg!(windows) {
        &[
            "iskro.exe",
            "iskro-x86_64-pc-windows-gnu.exe",
            "iskro-x86_64-pc-windows-msvc.exe",
        ]
    } else {
        &["iskro"]
    }
}

fn find_binary() -> Option<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Some(dir) = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()))
    {
        dirs.push(dir.join("binaries"));
        dirs.push(dir);
    }
    // Developer builds run from the repository.
    if cfg!(debug_assertions) {
        if let Ok(cwd) = std::env::current_dir() {
            dirs.push(cwd.join("binaries"));
            dirs.push(cwd.join("src-tauri").join("binaries"));
            dirs.push(cwd.join("..").join(".."));
            dirs.push(cwd.join(".."));
            dirs.push(cwd);
        }
    }
    dirs.iter()
        .flat_map(|d| binary_names().iter().map(move |n| d.join(n)))
        .find(|p| p.is_file())
}

/// The folder the agent works in: the launch directory, or the home folder
/// when the app was started from its own install directory.
fn project_dir() -> String {
    let cwd = std::env::current_dir().ok();
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()));
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
        .map(PathBuf::from);
    let dir = match cwd {
        Some(c) if Some(&c) != exe_dir.as_ref() && !is_system_dir(&c) => Some(c),
        other => home.or(other),
    };
    dir.map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|| ".".to_string())
}

fn is_system_dir(path: &std::path::Path) -> bool {
    if path.parent().is_none() {
        return true;
    }
    std::env::var_os("SystemRoot")
        .map(|root| path.starts_with(PathBuf::from(root)))
        .unwrap_or(false)
}

/// The port the user wants, or a free one while another program has it.
fn pick_port(wanted: u16) -> Result<u16, String> {
    if wanted != 0 && TcpListener::bind(("127.0.0.1", wanted)).is_ok() {
        return Ok(wanted);
    }
    pick_free_port()
}

fn pick_free_port() -> Result<u16, String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|e| format!("Failed to bind a loopback port: {e}"))?;
    listener
        .local_addr()
        .map(|a| a.port())
        .map_err(|e| format!("Failed to read the loopback port: {e}"))
}

/// Ties the core to this program, so that it does not stay behind when the
/// program crashes or is ended from the task manager. What the core started,
/// a browser for a sign-in for one, is left alone.
#[cfg(windows)]
fn end_with_app(child: &Child) {
    use std::os::windows::io::AsRawHandle;
    use std::sync::OnceLock;
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK,
    };
    // Windows closes the job together with the program, which ends the core.
    static JOB: OnceLock<usize> = OnceLock::new();
    // SAFETY: plain system calls. The structure is valid when zeroed, and the
    // handles outlive the calls.
    unsafe {
        let job = *JOB.get_or_init(|| {
            let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.BasicLimitInformation.LimitFlags =
                JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK;
            SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                (&raw const info).cast(),
                size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );
            job as usize
        });
        AssignProcessToJobObject(job as _, child.as_raw_handle() as _);
    }
}

impl SidecarHandle {
    pub fn spawn(choice: &CoreChoice) -> Result<Self, String> {
        // One that was moved away must not keep the app from starting.
        let own = PathBuf::from(&choice.path);
        let bin = (!choice.path.is_empty() && own.is_file())
            .then_some(own)
            .or_else(find_binary)
            .ok_or_else(|| "The Iskro core binary was not found next to the app.".to_string())?;
        let port = pick_port(choice.port)?;
        let base_url = format!("http://127.0.0.1:{port}");
        let token = Uuid::new_v4().to_string();
        let cwd = project_dir();

        let http = reqwest::Client::builder()
            .no_proxy()
            .connect_timeout(Duration::from_secs(5))
            .build()
            .map_err(|e| format!("Failed to create HTTP client: {e}"))?;
        // The core sends a heartbeat every 15 seconds.
        let stream_http = reqwest::Client::builder()
            .no_proxy()
            .connect_timeout(Duration::from_secs(5))
            .read_timeout(Duration::from_secs(60))
            .build()
            .map_err(|e| format!("Failed to create event stream client: {e}"))?;

        let mut cmd = Command::new(&bin);
        cmd.arg("server")
            .arg("--host")
            .arg(&base_url)
            .current_dir(&cwd)
            .env("ISKRO_SERVER_AUTH_TOKEN", &token)
            // The desktop app promises no telemetry.
            .env("ISKRO_DISABLE_METRICS", "1")
            .env("DO_NOT_TRACK", "1")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());

        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let child = cmd
            .spawn()
            .map_err(|e| format!("Failed to start the Iskro core {bin:?}: {e}"))?;
        #[cfg(windows)]
        end_with_app(&child);

        Ok(Self {
            port,
            base_url,
            token,
            cwd,
            child: Mutex::new(Some(child)),
            http,
            stream_http,
        })
    }

    /// Why the process is gone, or None while it runs.
    pub fn exit_reason(&self) -> Option<String> {
        let mut guard = self.child.lock().ok()?;
        match guard.as_mut() {
            None => Some("The Iskro core was stopped.".to_string()),
            Some(child) => match child.try_wait() {
                Ok(Some(status)) => Some(format!(
                    "The Iskro core exited ({status}). See the Iskro log for details."
                )),
                _ => None,
            },
        }
    }

    pub async fn healthy(&self) -> bool {
        self.http
            .get(format!("{}/v1/health", self.base_url))
            .timeout(Duration::from_millis(1500))
            .send()
            .await
            .map(|r| r.status().is_success())
            .unwrap_or(false)
    }

    pub fn shutdown(&self) {
        if let Ok(mut guard) = self.child.lock() {
            if let Some(mut child) = guard.take() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}

impl Drop for SidecarHandle {
    fn drop(&mut self) {
        self.shutdown();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_taken_port_gives_way_to_a_free_one() {
        let taken = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = taken.local_addr().unwrap().port();
        assert_ne!(pick_port(port).unwrap(), port);
        drop(taken);
        assert_eq!(pick_port(port).unwrap(), port);
        assert_ne!(pick_port(0).unwrap(), 0);
    }

    #[test]
    fn the_choice_survives_a_restart_and_a_broken_file() {
        let dir = std::env::temp_dir().join(format!("iskro-core-{}", Uuid::new_v4()));
        let file = dir.join("core.json");
        assert_eq!(CoreChoice::load(&file), CoreChoice::default());
        let choice = CoreChoice { port: 8123, path: "C:/iskro.exe".into() };
        choice.save(&file).unwrap();
        assert_eq!(CoreChoice::load(&file), choice);
        std::fs::write(&file, "{\"port\": \"x\"}").unwrap();
        assert_eq!(CoreChoice::load(&file), CoreChoice::default());
        let _ = std::fs::remove_dir_all(dir);
    }
}
