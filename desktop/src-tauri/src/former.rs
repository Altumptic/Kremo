//! Data of the time when Iskro was called Kremo, up to version 0.1.

use std::io;
use std::path::{Path, PathBuf};

const FORMER: &str = "com.altumptic.kremo";
const CURRENT: &str = "com.altumptic.iskro";

/// Gives the folders with the settings and the pages' storage their new names.
/// It has to come before anything that would make new ones.
pub fn bring_over() {
    // The pages come first: a window of the old app keeps those in use.
    for parent in [dirs::data_local_dir(), dirs::config_dir()].into_iter().flatten() {
        while let Err(_e) = rename(&parent) {
            #[cfg(windows)]
            if try_again() {
                continue;
            }
            break;
        }
    }
}

fn rename(parent: &Path) -> io::Result<()> {
    let [from, to]: [PathBuf; 2] = [FORMER, CURRENT].map(|name| parent.join(name));
    if !from.is_dir() || to.exists() {
        return Ok(());
    }
    std::fs::rename(from, to)
}

/// Asks to close the old app. False means to start without its settings.
#[cfg(windows)]
fn try_again() -> bool {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        MessageBoxW, IDRETRY, MB_ICONINFORMATION, MB_RETRYCANCEL, MB_SETFOREGROUND,
    };
    let wide = |text: &str| text.encode_utf16().chain([0]).collect::<Vec<u16>>();
    let text = wide(
        "Kremo тепер називається Iskro. Закрийте Kremo, також біля годинника, і натисніть «Повторити», щоб перенести налаштування.\n\n\
         Kremo is called Iskro now. Quit Kremo, next to the clock too, and press Retry to bring your settings over.",
    );
    let title = wide("Iskro");
    // SAFETY: both strings end with a zero and outlive the call.
    unsafe {
        MessageBoxW(
            std::ptr::null_mut(),
            text.as_ptr(),
            title.as_ptr(),
            MB_RETRYCANCEL | MB_ICONINFORMATION | MB_SETFOREGROUND,
        ) == IDRETRY
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renames_once_and_never_overwrites() {
        let parent = std::env::temp_dir().join(format!("iskro-former-{}", uuid::Uuid::new_v4()));
        let (from, to) = (parent.join(FORMER), parent.join(CURRENT));
        std::fs::create_dir_all(&parent).unwrap();
        rename(&parent).unwrap();
        assert!(!to.exists(), "nothing to bring over");

        std::fs::create_dir_all(from.join("EBWebView")).unwrap();
        std::fs::write(from.join("icon"), "red").unwrap();
        rename(&parent).unwrap();
        assert!(!from.exists() && to.join("EBWebView").is_dir());

        std::fs::create_dir_all(&from).unwrap();
        std::fs::write(from.join("icon"), "light").unwrap();
        rename(&parent).unwrap();
        assert_eq!(std::fs::read_to_string(to.join("icon")).unwrap(), "red");
        std::fs::remove_dir_all(&parent).unwrap();
    }
}
