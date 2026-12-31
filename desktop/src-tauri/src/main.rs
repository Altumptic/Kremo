// No console window on Windows, in a debug build either: closing it would
// close the app.
#![cfg_attr(windows, windows_subsystem = "windows")]

fn main() {
    kremo_desktop_lib::run();
}
