//! What the app needs from the system around it: folders, the user's own
//! browsers, and keeping the computer awake.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::menu::MenuItem;
use tauri::{AppHandle, Manager, State, Url};

/// A browser on this computer.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Browser {
    pub name: String,
    pub path: String,
    /// What drives it: "chromium", "firefox", "tor", or "other" for one that
    /// can only be handed links.
    #[serde(default)]
    pub kind: String,
}

#[derive(Serialize)]
pub struct Browsers {
    found: Vec<Browser>,
    /// The chosen one. None is the system's.
    chosen: Option<Browser>,
}

#[derive(Serialize)]
pub struct WholeComputer {
    home: String,
    roots: Vec<String>,
}

#[derive(Default)]
pub struct ShellState {
    /// Closing the window ends the app instead of hiding it to the tray.
    pub quit_on_close: AtomicBool,
    awake: Mutex<Awake>,
}

/// The items of the tray menu, which speak the language of the interface.
pub struct TrayMenu {
    pub open: MenuItem<tauri::Wry>,
    pub widget: MenuItem<tauri::Wry>,
    pub quit: MenuItem<tauri::Wry>,
}

#[tauri::command]
pub fn set_language(app: AppHandle, ukrainian: bool) {
    let Some(menu) = app.try_state::<TrayMenu>() else {
        return;
    };
    let (open, widget, quit) = if ukrainian {
        (
            "Відкрити Kremo",
            "Швидкий віджет (Alt+Space)",
            "Завершити Kremo",
        )
    } else {
        ("Open Kremo", "Quick widget (Alt+Space)", "Quit Kremo")
    };
    let _ = menu.open.set_text(open);
    let _ = menu.widget.set_text(widget);
    let _ = menu.quit.set_text(quit);
    if let Some(window) = app.get_webview_window("widget") {
        let _ = window.set_title(if ukrainian {
            "Швидкий віджет Kremo"
        } else {
            "Kremo quick widget"
        });
    }
}

/// Asks for folders. Nothing is chosen when the dialog is cancelled.
#[tauri::command]
pub async fn pick_folders(app: AppHandle, title: String, start: String) -> Vec<String> {
    let mut dialog = rfd::AsyncFileDialog::new().set_title(title);
    if Path::new(&start).is_dir() {
        dialog = dialog.set_directory(start);
    }
    if let Some(window) = app.get_window("main") {
        dialog = dialog.set_parent(&window);
    }
    let picked = dialog.pick_folders().await.unwrap_or_default();
    picked.iter().map(|f| f.path().to_string_lossy().into_owned()).collect()
}

/// The home folder and every drive, for working without a project.
#[tauri::command]
pub async fn whole_computer() -> WholeComputer {
    let home = std::env::var(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).unwrap_or_default();
    let roots = if cfg!(windows) {
        ('A'..='Z')
            .map(|c| format!("{c}:\\"))
            .filter(|d| Path::new(d).is_dir())
            .collect()
    } else {
        vec!["/".to_string()]
    };
    WholeComputer { home, roots }
}

/// Tells the engine of a browser from its program and the files beside it.
fn kind_of(path: &Path) -> &'static str {
    let full = path.to_string_lossy().to_lowercase();
    let name = path.file_stem().unwrap_or_default().to_string_lossy().to_lowercase();
    if full.contains("tor browser") || name.contains("torbrowser") || name == "tor-browser" {
        return "tor";
    }
    let dir = path.parent().unwrap_or(Path::new(""));
    let is = |names: &[&str]| names.iter().any(|n| name.contains(n));
    if is(&["firefox", "zen", "librewolf", "waterfox", "floorp", "mullvad"]) || dir.join("omni.ja").exists() {
        "firefox"
    } else if is(&["chrome", "chromium", "msedge", "edge", "brave", "vivaldi", "opera", "thorium", "yandex"])
        || dir.join("chrome_proxy.exe").exists()
    {
        "chromium"
    } else {
        "other"
    }
}

fn browser(name: impl Into<String>, path: PathBuf) -> Browser {
    Browser {
        name: name.into(),
        kind: kind_of(&path).to_string(),
        path: path.to_string_lossy().into_owned(),
    }
}

/// The program in a command line of the registry, quoted or not.
#[cfg_attr(not(windows), allow(dead_code))]
fn program(command: &str) -> PathBuf {
    let command = command.trim();
    match command.strip_prefix('"') {
        Some(rest) => PathBuf::from(rest.split('"').next().unwrap_or_default()),
        None => match command.to_lowercase().find(".exe") {
            Some(at) => PathBuf::from(&command[..at + 4]),
            None => PathBuf::from(command),
        },
    }
}

/// The path a Windows shortcut names, read straight from its bytes.
#[cfg_attr(not(windows), allow(dead_code))]
fn shortcut_target(data: &[u8], program: &str) -> Option<PathBuf> {
    let plain: String = data.iter().map(|&b| b as char).collect();
    // The path is there twice, and only the wide one keeps every alphabet.
    let wide = |from: usize| -> String {
        let units: Vec<u16> = data[from..].chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        String::from_utf16_lossy(&units)
    };
    [wide(0), wide(1.min(data.len())), plain].iter().find_map(|text| {
        let end = text.find(program)? + program.len();
        let start = text[..end].rfind(":\\")?;
        let drive = text[..start].chars().last().filter(char::is_ascii_alphabetic)?;
        Some(PathBuf::from(format!("{drive}{}", &text[start..end])))
    })
}

#[cfg(windows)]
fn installed() -> Vec<Browser> {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    let mut list = Vec::new();
    for hive in [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE] {
        let Ok(clients) = winreg::RegKey::predef(hive).open_subkey("SOFTWARE\\Clients\\StartMenuInternet") else {
            continue;
        };
        for id in clients.enum_keys().flatten() {
            let Ok(key) = clients.open_subkey(&id) else { continue };
            let command: String = key
                .open_subkey("shell\\open\\command")
                .and_then(|k| k.get_value(""))
                .unwrap_or_default();
            let name: String = key.get_value("").unwrap_or(id);
            let path = program(&command);
            if !path.ends_with("iexplore.exe") {
                list.push(browser(name, path));
            }
        }
    }
    list.extend(tor_browser().map(|path| browser("Tor Browser", path)));
    list
}

/// Tor Browser does not register itself: it is a folder, on the desktop by
/// default, with a shortcut to it.
#[cfg(windows)]
fn tor_browser() -> Option<PathBuf> {
    let dir = |name: &str, rest: &str| std::env::var_os(name).map(|v| PathBuf::from(v).join(rest));
    let places = [
        dir("USERPROFILE", "Desktop"),
        dir("USERPROFILE", "OneDrive\\Desktop"),
        dir("APPDATA", "Microsoft\\Windows\\Start Menu\\Programs"),
        dir("LOCALAPPDATA", ""),
        dir("ProgramFiles", ""),
    ];
    places.into_iter().flatten().find_map(|place| {
        let direct = place.join("Tor Browser\\Browser\\firefox.exe");
        if direct.is_file() {
            return Some(direct);
        }
        [place.join("Tor Browser.lnk"), place.join("Tor Browser\\Tor Browser.lnk")]
            .iter()
            .filter_map(|link| std::fs::read(link).ok())
            .filter_map(|data| shortcut_target(&data, "firefox.exe"))
            .find(|path| path.is_file())
    })
}

#[cfg(target_os = "macos")]
fn installed() -> Vec<Browser> {
    let apps = [
        ("Google Chrome", "Google Chrome"),
        ("Firefox", "firefox"),
        ("Zen", "zen"),
        ("Brave Browser", "Brave Browser"),
        ("Microsoft Edge", "Microsoft Edge"),
        ("Vivaldi", "Vivaldi"),
        ("Opera", "Opera"),
        ("Arc", "Arc"),
        ("LibreWolf", "librewolf"),
        ("Tor Browser", "firefox"),
        ("Safari", "Safari"),
    ];
    apps.iter()
        .map(|(app, exe)| browser(*app, PathBuf::from(format!("/Applications/{app}.app/Contents/MacOS/{exe}"))))
        .collect()
}

#[cfg(not(any(windows, target_os = "macos")))]
fn installed() -> Vec<Browser> {
    let programs = [
        ("Google Chrome", "google-chrome"),
        ("Chromium", "chromium"),
        ("Firefox", "firefox"),
        ("Zen Browser", "zen-browser"),
        ("Brave", "brave-browser"),
        ("Microsoft Edge", "microsoft-edge"),
        ("Vivaldi", "vivaldi"),
        ("Opera", "opera"),
        ("LibreWolf", "librewolf"),
        ("Tor Browser", "torbrowser-launcher"),
    ];
    let dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    programs
        .iter()
        .filter_map(|(name, exe)| {
            let path = dirs.iter().map(|d| d.join(exe)).find(|p| p.is_file())?;
            Some(browser(*name, path))
        })
        .collect()
}

/// The choice lives in a file of the shell and not with the page's own
/// settings: only a browser found here or picked by hand is ever started.
fn choice_file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    Ok(dir.join("browser.json"))
}

fn chosen(app: &AppHandle) -> Option<Browser> {
    let data = std::fs::read(choice_file(app).ok()?).ok()?;
    serde_json::from_slice(&data).ok()
}

fn choose(app: &AppHandle, choice: Option<&Browser>) -> Result<(), String> {
    let file = choice_file(app)?;
    let Some(choice) = choice else {
        return match std::fs::remove_file(file) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
            _ => Ok(()),
        };
    };
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let data = serde_json::to_vec_pretty(choice).map_err(|e| e.to_string())?;
    std::fs::write(file, data).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn list_browsers(app: AppHandle) -> Browsers {
    let mut found: Vec<Browser> = Vec::new();
    for b in installed() {
        let known = found.iter().any(|f| f.path.eq_ignore_ascii_case(&b.path));
        if !known && Path::new(&b.path).is_file() {
            found.push(b);
        }
    }
    found.sort_by_key(|b| b.name.to_lowercase());
    let chosen = chosen(&app);
    if let Some(c) = &chosen {
        if !found.iter().any(|f| f.path.eq_ignore_ascii_case(&c.path)) {
            found.push(c.clone());
        }
    }
    Browsers { found, chosen }
}

/// Chooses one of the browsers found, or the system's for an empty path.
#[tauri::command]
pub async fn choose_browser(app: AppHandle, path: String) -> Result<Browsers, String> {
    let list = list_browsers(app.clone()).await;
    if path.is_empty() {
        choose(&app, None)?;
    } else {
        let found = list.found.iter().find(|b| b.path == path);
        choose(&app, Some(found.ok_or("This browser is not on the list.")?))?;
    }
    Ok(list_browsers(app).await)
}

/// Lets the user pick any program as the browser.
#[tauri::command]
pub async fn pick_browser(app: AppHandle, title: String) -> Result<Browsers, String> {
    let mut dialog = rfd::AsyncFileDialog::new().set_title(title);
    if cfg!(windows) {
        dialog = dialog.add_filter("Programs", &["exe"]);
    }
    if let Some(window) = app.get_window("main") {
        dialog = dialog.set_parent(&window);
    }
    if let Some(file) = dialog.pick_file().await {
        let mut path = file.path().to_path_buf();
        if path.extension().is_some_and(|e| e == "app") {
            // A macOS app is a folder; its program has the same name inside.
            let name = path.file_stem().unwrap_or_default().to_owned();
            path = path.join("Contents/MacOS").join(name);
        }
        let name = match kind_of(&path) {
            "tor" => "Tor Browser".to_string(),
            _ => path.file_stem().unwrap_or_default().to_string_lossy().into_owned(),
        };
        choose(&app, Some(&browser(name, path)))?;
    }
    Ok(list_browsers(app).await)
}

/// Opens a page in the chosen browser.
#[tauri::command]
pub async fn open_link(app: AppHandle, url: String) -> Result<(), String> {
    let url = Url::parse(&url).map_err(|e| format!("Invalid address: {e}"))?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err("Only web pages open in a browser.".to_string());
    }
    let mut command = match chosen(&app) {
        Some(b) => Command::new(b.path),
        None if cfg!(windows) => {
            let mut c = Command::new("rundll32");
            c.arg("url.dll,FileProtocolHandler");
            c
        }
        None if cfg!(target_os = "macos") => Command::new("open"),
        None => Command::new("xdg-open"),
    };
    command
        .arg(url.as_str())
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Could not start the browser: {e}"))
}

/// Holds the computer awake for as long as it is asked to.
#[derive(Default)]
struct Awake {
    now: (bool, bool),
    #[cfg(windows)]
    thread: Option<std::sync::mpsc::Sender<(bool, bool)>>,
    #[cfg(not(windows))]
    helper: Option<std::process::Child>,
}

impl Awake {
    #[cfg(windows)]
    fn set(&mut self, system: bool, screen: bool) {
        use windows_sys::Win32::System::Power::{
            SetThreadExecutionState, ES_CONTINUOUS, ES_DISPLAY_REQUIRED, ES_SYSTEM_REQUIRED,
        };
        // Windows ties the request to the thread that made it.
        let thread = self.thread.get_or_insert_with(|| {
            let (tx, rx) = std::sync::mpsc::channel::<(bool, bool)>();
            std::thread::spawn(move || {
                for (system, screen) in rx {
                    let mut flags = ES_CONTINUOUS;
                    if system {
                        flags |= ES_SYSTEM_REQUIRED;
                    }
                    if system && screen {
                        flags |= ES_DISPLAY_REQUIRED;
                    }
                    // SAFETY: a plain system call that takes flags alone.
                    unsafe { SetThreadExecutionState(flags) };
                }
            });
            tx
        });
        let _ = thread.send((system, screen));
    }

    #[cfg(not(windows))]
    fn set(&mut self, system: bool, screen: bool) {
        if let Some(mut old) = self.helper.take() {
            let _ = old.kill();
            let _ = old.wait();
        }
        if !system {
            return;
        }
        let pid = std::process::id().to_string();
        let mut command = if cfg!(target_os = "macos") {
            let mut c = Command::new("caffeinate");
            c.args(if screen { ["-di", "-w"] } else { ["-i", "-w"] }).arg(pid);
            c
        } else {
            let mut c = Command::new("systemd-inhibit");
            c.arg(if screen { "--what=idle:sleep" } else { "--what=sleep" })
                .args(["--who=Kremo", "--why=Kemchyk is working", "tail", "-f", "/dev/null", "--pid"])
                .arg(pid);
            c
        };
        self.helper = command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().ok();
    }
}

/// Keeps the computer from falling asleep, and its screen on when asked.
#[tauri::command]
pub async fn keep_awake(state: State<'_, ShellState>, system: bool, screen: bool) -> Result<(), String> {
    let mut awake = state.awake.lock().map_err(|_| "Unavailable.".to_string())?;
    if awake.now != (system, screen) {
        awake.now = (system, screen);
        awake.set(system, screen);
    }
    Ok(())
}

#[tauri::command]
pub async fn quit_on_close(state: State<'_, ShellState>, quit: bool) -> Result<(), String> {
    state.quit_on_close.store(quit, Ordering::Relaxed);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_engines_apart() {
        for (path, kind) in [
            ("/x/Mozilla Firefox/firefox.exe", "firefox"),
            ("/x/Zen Browser/zen.exe", "firefox"),
            ("/x/Tor Browser/Browser/firefox.exe", "tor"),
            ("/x/Application/msedge.exe", "chromium"),
            ("/x/Application/chrome.exe", "chromium"),
            ("/x/mine.exe", "other"),
        ] {
            assert_eq!(kind_of(Path::new(path)), kind, "{path}");
        }
    }

    #[test]
    fn reads_registry_commands() {
        let want = PathBuf::from("C:\\Program Files\\A B\\b.exe");
        assert_eq!(program("\"C:\\Program Files\\A B\\b.exe\" -- %1"), want);
        assert_eq!(program("C:\\Program Files\\A B\\b.exe -new"), want);
    }

    #[test]
    fn reads_shortcuts_in_any_alphabet() {
        let path = "D:\\Програми\\Tor Browser\\Browser\\firefox.exe";
        for pad in [0, 1] {
            let mut data = vec![7u8; 20 + pad];
            data.extend(path.encode_utf16().flat_map(u16::to_le_bytes));
            data.extend([0, 0, 9]);
            assert_eq!(shortcut_target(&data, "firefox.exe"), Some(PathBuf::from(path)));
        }
        assert_eq!(shortcut_target(b"nothing here", "firefox.exe"), None);
    }
}
