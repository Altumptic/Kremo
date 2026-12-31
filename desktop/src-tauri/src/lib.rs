mod api;
mod browser;
mod shell;
mod sidecar;
mod sse;

use std::sync::atomic::Ordering;

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Manager, RunEvent, WindowEvent};
use tauri_plugin_window_state::{AppHandleExt, StateFlags};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

use api::AppState;
use shell::ShellState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let commands: Box<dyn Fn(tauri::ipc::Invoke) -> bool + Send + Sync> =
        Box::new(tauri::generate_handler![
            api::get_daemon_info,
            api::restart_core,
            api::kremo_request,
            api::start_sse_stream,
            api::toggle_widget,
            api::hide_widget,
            api::show_main_window,
            browser::browser_open,
            browser::browser_place,
            browser::browser_go,
            shell::pick_folders,
            shell::whole_computer,
            shell::list_browsers,
            shell::choose_browser,
            shell::pick_browser,
            shell::open_link,
            shell::keep_awake,
            shell::quit_on_close,
            shell::set_language,
        ]);
    let mut builder = tauri::Builder::default();
    // A second launch shows the window that is already there. This has to come
    // before anything that starts the core. The variable is for testing.
    if std::env::var_os("KREMO_DESKTOP_SEPARATE").is_none() {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
            let _ = api::show_main_window(app.clone());
        }));
    }
    let app = builder
        .plugin(
            tauri::plugin::Builder::<tauri::Wry>::new("kremo-state")
                .setup(|app, _| {
                    app.manage(AppState::new());
                    app.manage(ShellState::default());
                    Ok(())
                })
                .build(),
        )
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED)
                .with_denylist(&["widget"])
                .build(),
        )
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state == ShortcutState::Pressed
                        && shortcut.matches(Modifiers::ALT, Code::Space)
                    {
                        let _ = api::toggle_widget(app.clone());
                    }
                })
                .build(),
        )
        .invoke_handler(move |invoke| {
            // Tauri already refuses pages from elsewhere. This holds even if
            // one ever passes for a page of the app.
            if invoke.message.webview_ref().label() == browser::LABEL {
                invoke.resolver.reject("Not available to web pages.");
                return true;
            }
            commands(invoke)
        })
        .setup(move |app| {
            fit_to_screen(app.handle());
            #[cfg(windows)]
            sharp_icon(app.handle());

            // Register the global Alt+Space shortcut for the quick widget.
            // It fails when another application already owns the keys.
            let shortcut = Shortcut::new(Some(Modifiers::ALT), Code::Space);
            let registered = app.global_shortcut().register(shortcut).is_ok();
            app.state::<AppState>()
                .shortcut_ok
                .store(registered, Ordering::Relaxed);

            // Build system tray menu.
            let open_item = MenuItem::with_id(app, "open", "Open Kremo", true, None::<&str>)?;
            let widget_item =
                MenuItem::with_id(app, "widget", "Quick widget (Alt+Space)", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit Kremo", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open_item, &widget_item, &quit_item])?;

            app.manage(shell::TrayMenu {
                open: open_item,
                widget: widget_item,
                quit: quit_item,
            });

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("Kremo")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => {
                        let _ = api::show_main_window(app.clone());
                    }
                    "widget" => {
                        let _ = api::toggle_widget(app.clone());
                    }
                    "quit" => {
                        if let Some(state) = app.try_state::<AppState>() {
                            state.shutdown();
                        }
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let _ = api::show_main_window(tray.app_handle().clone());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _ = tray_builder.build(app)?;

            Ok(())
        })
        .on_window_event(|window, event| {
            // Hide main/widget windows to tray instead of killing the local daemon.
            if let WindowEvent::CloseRequested { api, .. } = event {
                let quit = window.state::<ShellState>().quit_on_close.load(Ordering::Relaxed);
                if quit && window.label() == "main" {
                    // Exiting ends the core as well.
                    window.app_handle().exit(0);
                    return;
                }
                let _ = window.hide();
                api.prevent_close();
            }
        })
        .build(tauri::generate_context!())
        .expect("Failed to build Kremo Desktop");

    app.run(move |app_handle, event| {
        if let RunEvent::Exit = event {
            if let Some(state) = app_handle.try_state::<AppState>() {
                state.shutdown();
            }
        }
    });
}

/// Gives the window a size that suits the screen on the first launch. Later
/// ones bring back what the user left.
fn fit_to_screen(app: &tauri::AppHandle) {
    let saved = app
        .path()
        .app_config_dir()
        .is_ok_and(|dir| dir.join(app.filename()).exists());
    let Some(window) = app.get_window("main").filter(|_| !saved) else {
        return;
    };
    if let Ok(Some(monitor)) = window.current_monitor() {
        let area = monitor.work_area().size.to_logical::<f64>(monitor.scale_factor());
        let size = tauri::LogicalSize::new(
            (area.width * 0.82).clamp(720.0, 1600.0),
            (area.height * 0.88).clamp(520.0, 1040.0),
        );
        let _ = window.set_size(size);
        let _ = window.center();
    }
}

/// Gives the window the icons drawn for the scale of its screen. Tauri sets a
/// single 32 pixel one, which the taskbar blurs on scaled screens.
#[cfg(windows)]
fn sharp_icon(app: &tauri::AppHandle) {
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::UI::HiDpi::{GetDpiForWindow, GetSystemMetricsForDpi};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        LoadImageW, SendMessageW, ICON_BIG, ICON_SMALL, IMAGE_ICON, LR_DEFAULTCOLOR, SM_CXICON,
        SM_CXSMICON, WM_SETICON,
    };
    // The number tauri-build stores the icon of the program under.
    const APP_ICON: usize = 32512;
    let Some(Ok(hwnd)) = app.get_window("main").map(|w| w.hwnd()) else {
        return;
    };
    // SAFETY: the window belongs to this thread, and the icons live as long as
    // the program does.
    unsafe {
        let dpi = GetDpiForWindow(hwnd.0);
        for (kind, metric) in [(ICON_BIG, SM_CXICON), (ICON_SMALL, SM_CXSMICON)] {
            let size = GetSystemMetricsForDpi(metric, dpi);
            let module = GetModuleHandleW(std::ptr::null());
            let icon = LoadImageW(module, APP_ICON as *const u16, IMAGE_ICON, size, size, LR_DEFAULTCOLOR);
            if !icon.is_null() {
                SendMessageW(hwnd.0, WM_SETICON, kind as usize, icon as isize);
            }
        }
    }
}
