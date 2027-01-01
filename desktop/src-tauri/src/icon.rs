//! The icons that come with the app and the one the user chose: on the window,
//! the taskbar, the tray and the shortcuts that start Kremo.

use std::path::PathBuf;

use tauri::image::Image;
use tauri::{AppHandle, Manager};

/// The tray icon, by which it is found again.
pub const TRAY: &str = "main";

/// Every icon is an .ico of PNG layers, drawn for each size by
/// brand/icon/make.py. The first one is also the icon of the program itself.
const ICONS: [(&str, &[u8]); 3] = [
    ("dark", include_bytes!("../icons/choice/dark.ico")),
    ("light", include_bytes!("../icons/choice/light.ico")),
    ("red", include_bytes!("../icons/choice/red.ico")),
];

fn find(name: &str) -> Option<(&'static str, &'static [u8])> {
    ICONS.into_iter().find(|(known, _)| *known == name)
}

/// The layer for an icon of the given width: the smallest that is large enough.
fn layer(ico: &'static [u8], width: u32) -> Option<&'static [u8]> {
    let number = |at: usize, len: usize| -> Option<usize> {
        let bytes = ico.get(at..at + len)?;
        Some(bytes.iter().rev().fold(0, |n, &b| n << 8 | usize::from(b)))
    };
    let mut best: Option<(u32, &'static [u8])> = None;
    for i in 0..number(4, 2)? {
        let entry = 6 + i * 16;
        // A width of 256 does not fit its byte and is written as 0.
        let w = match ico.get(entry)? {
            0 => 256,
            &w => u32::from(w),
        };
        let (len, at) = (number(entry + 8, 4)?, number(entry + 12, 4)?);
        let data = ico.get(at..at + len)?;
        let better = best.is_none_or(|(have, _)| if have < width { w > have } else { w >= width && w < have });
        if better {
            best = Some((w, data));
        }
    }
    best.map(|(_, data)| data)
}

/// The choice is kept beside the settings of the shell, so that the next start
/// shows it before the page has loaded.
fn choice_file(app: &AppHandle) -> Option<PathBuf> {
    Some(app.path().app_config_dir().ok()?.join("icon"))
}

/// The name of the chosen icon.
pub fn chosen(app: &AppHandle) -> &'static str {
    choice_file(app)
        .and_then(|file| std::fs::read_to_string(file).ok())
        .and_then(|name| find(name.trim()))
        .map_or(ICONS[0].0, |(name, _)| name)
}

/// A picture of the icon for the tray.
pub fn tray_image(name: &str) -> Option<Image<'static>> {
    Image::from_bytes(layer(find(name)?.1, tray_width())?).ok()
}

#[cfg(windows)]
fn tray_width() -> u32 {
    use windows_sys::Win32::UI::HiDpi::{GetDpiForSystem, GetSystemMetricsForDpi};
    use windows_sys::Win32::UI::WindowsAndMessaging::SM_CXSMICON;
    // SAFETY: plain system calls without pointers.
    unsafe { GetSystemMetricsForDpi(SM_CXSMICON, GetDpiForSystem()) }.max(16) as u32
}

#[cfg(not(windows))]
fn tray_width() -> u32 {
    64
}

/// Shows the icon on the window and in the tray. Runs on the main thread. The
/// dock of macOS keeps the icon of the program.
pub fn show(app: &AppHandle, name: &str) {
    let Some((_, ico)) = find(name) else { return };
    #[cfg(windows)]
    window_icon(app, ico);
    #[cfg(not(windows))]
    if let (Some(window), Some(data)) = (app.get_window("main"), layer(ico, 256)) {
        if let Ok(image) = Image::from_bytes(data) {
            let _ = window.set_icon(image);
        }
    }
    if let Some(tray) = app.tray_by_id(TRAY) {
        let _ = tray.set_icon(tray_image(name));
    }
}

/// Gives the window the layers drawn for the scale of its screen. Tauri sets a
/// single 32 pixel one, which the taskbar blurs on scaled screens.
#[cfg(windows)]
fn window_icon(app: &AppHandle, ico: &'static [u8]) {
    use windows_sys::Win32::UI::HiDpi::{GetDpiForWindow, GetSystemMetricsForDpi};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CreateIconFromResourceEx, SendMessageW, ICON_BIG, ICON_SMALL, LR_DEFAULTCOLOR, SM_CXICON,
        SM_CXSMICON, WM_SETICON,
    };
    // The only version of the icon format there is.
    const VERSION: u32 = 0x0003_0000;
    let Some(Ok(hwnd)) = app.get_window("main").map(|w| w.hwnd()) else {
        return;
    };
    // SAFETY: the window belongs to this thread and the data is static. An
    // icon that is replaced is not destroyed, since the taskbar may still draw
    // it: that is a few kilobytes for every change of mind.
    unsafe {
        let dpi = GetDpiForWindow(hwnd.0);
        for (kind, metric) in [(ICON_BIG, SM_CXICON), (ICON_SMALL, SM_CXSMICON)] {
            let size = GetSystemMetricsForDpi(metric, dpi);
            let Some(data) = layer(ico, size.max(16) as u32) else { continue };
            let icon =
                CreateIconFromResourceEx(data.as_ptr(), data.len() as u32, 1, VERSION, size, size, LR_DEFAULTCOLOR);
            if !icon.is_null() {
                SendMessageW(hwnd.0, WM_SETICON, kind as usize, icon as isize);
            }
        }
    }
}

/// Changes the icon and remembers it.
#[tauri::command]
pub async fn set_app_icon(app: AppHandle, name: String) -> Result<(), String> {
    let (name, _ico) = find(&name).ok_or("There is no such icon.")?;
    if chosen(&app) == name {
        return Ok(());
    }
    let file = choice_file(&app).ok_or("There is no folder for settings.")?;
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(&file, name).map_err(|e| e.to_string())?;
    let handle = app.clone();
    app.run_on_main_thread(move || show(&handle, name)).map_err(|e| e.to_string())?;
    #[cfg(windows)]
    {
        // Shortcuts point at a file, and a name of its own for every icon gets
        // past the pictures that Windows keeps.
        let picture = file.with_file_name(format!("kremo-{name}.ico"));
        std::fs::write(&picture, _ico).map_err(|e| e.to_string())?;
        let picture = (name != ICONS[0].0).then_some(picture);
        tauri::async_runtime::spawn_blocking(move || shortcuts::dress(picture.as_deref()))
            .await
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// The user's own shortcuts to this program: the Start menu, the desktop and
/// the taskbar, whose pinned button shows the icon of its shortcut.
#[cfg(windows)]
mod shortcuts {
    use std::path::{Path, PathBuf};

    use windows::core::{Interface, HSTRING};
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, IPersistFile, CLSCTX_INPROC_SERVER,
        COINIT_APARTMENTTHREADED, STGM_READWRITE,
    };
    use windows::Win32::UI::Shell::{
        IShellLinkW, SHChangeNotify, ShellLink, SHCNE_UPDATEITEM, SHCNF_PATHW,
    };

    fn places() -> Vec<PathBuf> {
        let dir = |name: &str, rest: &str| std::env::var_os(name).map(|v| PathBuf::from(v).join(rest));
        [
            dir("APPDATA", "Microsoft\\Windows\\Start Menu\\Programs"),
            dir("APPDATA", "Microsoft\\Windows\\Start Menu\\Programs\\Kremo"),
            dir("APPDATA", "Microsoft\\Internet Explorer\\Quick Launch\\User Pinned\\TaskBar"),
            dir("USERPROFILE", "Desktop"),
            dir("USERPROFILE", "OneDrive\\Desktop"),
        ]
        .into_iter()
        .flatten()
        .collect()
    }

    /// Gives them the picture, or the icon of the program itself for None.
    pub fn dress(picture: Option<&Path>) {
        let Ok(program) = std::env::current_exe() else { return };
        // SAFETY: the thread is paired with CoUninitialize below.
        let ready = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }.is_ok();
        for dir in places() {
            let Ok(files) = std::fs::read_dir(dir) else { continue };
            for link in files.flatten().map(|f| f.path()) {
                if link.extension().is_some_and(|e| e.eq_ignore_ascii_case("lnk")) {
                    // One that cannot be changed keeps the icon it has.
                    let _ = one(&link, &program, picture);
                }
            }
        }
        if ready {
            // SAFETY: every object made above is released by now.
            unsafe { CoUninitialize() };
        }
    }

    fn one(link: &Path, program: &Path, picture: Option<&Path>) -> windows::core::Result<()> {
        // SAFETY: COM runs on this thread, and every string outlives its call.
        unsafe {
            let shell: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
            let file: IPersistFile = shell.cast()?;
            let path = HSTRING::from(link);
            file.Load(&path, STGM_READWRITE)?;
            let mut target = [0u16; 1024];
            shell.GetPath(&mut target, std::ptr::null_mut(), 0)?;
            let end = target.iter().position(|&c| c == 0).unwrap_or(target.len());
            let target = String::from_utf16_lossy(&target[..end]);
            if !target.eq_ignore_ascii_case(&program.to_string_lossy()) {
                return Ok(());
            }
            shell.SetIconLocation(&HSTRING::from(picture.unwrap_or(program)), 0)?;
            file.Save(&path, true)?;
            SHChangeNotify(SHCNE_UPDATEITEM, SHCNF_PATHW, Some(path.as_ptr().cast()), None);
            Ok(())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_layer_for_a_size() {
        for (name, ico) in ICONS {
            for (asked, got) in [(16, 16), (17, 20), (32, 32), (50, 64), (200, 256), (999, 256)] {
                let image = Image::from_bytes(layer(ico, asked).unwrap()).unwrap();
                assert_eq!(image.width(), got, "{name} at {asked}");
            }
        }
    }

    #[test]
    fn survives_a_broken_file() {
        assert!(layer(b"", 16).is_none());
        assert!(layer(&[0, 0, 1, 0, 9, 0, 16], 16).is_none());
        assert!(find("gold").is_none());
    }
}
