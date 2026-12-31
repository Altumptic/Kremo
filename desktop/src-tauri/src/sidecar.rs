use std::net::TcpListener;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;
use uuid::Uuid;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// A running Kremo core listening on a loopback port.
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
            "kremo.exe",
            "kremo-x86_64-pc-windows-gnu.exe",
            "kremo-x86_64-pc-windows-msvc.exe",
        ]
    } else {
        &["kremo"]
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
    pub fn spawn() -> Result<Self, String> {
        let bin = find_binary()
            .ok_or_else(|| "The Kremo core binary was not found next to the app.".to_string())?;
        let port = pick_free_port()?;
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
            .env("KREMO_SERVER_AUTH_TOKEN", &token)
            // The desktop app promises no telemetry.
            .env("KREMO_DISABLE_METRICS", "1")
            .env("DO_NOT_TRACK", "1")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());

        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let child = cmd
            .spawn()
            .map_err(|e| format!("Failed to start the Kremo core {bin:?}: {e}"))?;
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
            None => Some("The Kremo core was stopped.".to_string()),
            Some(child) => match child.try_wait() {
                Ok(Some(status)) => Some(format!(
                    "The Kremo core exited ({status}). See the Kremo log for details."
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
