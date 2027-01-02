mod api;
mod browser;
mod cookies;
mod former;
mod icon;
mod media;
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
            api::core_choice,
            api::set_core_port,
            api::reset_core_path,
            api::pick_core,
            api::iskro_request,
            api::start_sse_stream,
            api::toggle_widget,
            api::hide_widget,
            api::show_main_window,
            browser::browser_open,
            browser::browser_place,
            browser::browser_reset,
            browser::browser_go,
            cookies::cookie_sources,
            cookies::cookie_sites,
            cookies::import_cookies,
            cookies::import_cookie_file,
            cookies::clear_cookies,
            media::file_info,
            media::reveal_file,
            shell::pick_folders,
            shell::whole_computer,
            shell::list_browsers,
            shell::choose_browser,
            shell::pick_browser,
            shell::open_link,
            shell::keep_awake,
            shell::quit_on_close,
            shell::set_language,
            icon::set_app_icon,
        ]);
    let mut builder = tauri::Builder::default();
    // A second launch shows the window that is already there. This has to come
    // before anything that starts the core. The variable is for testing.
    if std::env::var_os("ISKRO_DESKTOP_SEPARATE").is_none() {
        former::bring_over();
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
            let _ = api::show_main_window(app.clone());
        }));
    }
    let app = builder
        .plugin(
            tauri::plugin::Builder::<tauri::Wry>::new("iskro-state")
                .setup(|app, _| {
                    app.manage(AppState::new(app.path().app_config_dir()?.join("core.json")));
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
        .register_asynchronous_uri_scheme_protocol(media::SCHEME, |context, request, responder| {
            let label = context.webview_label().to_string();
            tauri::async_runtime::spawn_blocking(move || responder.respond(media::serve(&label, &request)));
        })
        .invoke_handler(move |invoke| {
            // Tauri already refuses pages from elsewhere. This holds even if
            // one ever passes for a page of the app.
            if browser::is_page(invoke.message.webview_ref().label()) {
                invoke.resolver.reject("Not available to web pages.");
                return true;
            }
            commands(invoke)
        })
        .setup(move |app| {
            fit_to_screen(app.handle());

            // Register the global Alt+Space shortcut for the quick widget.
            // It fails when another application already owns the keys.
            let shortcut = Shortcut::new(Some(Modifiers::ALT), Code::Space);
            let registered = app.global_shortcut().register(shortcut).is_ok();
            app.state::<AppState>()
                .shortcut_ok
                .store(registered, Ordering::Relaxed);

            // Build system tray menu.
            let open_item = MenuItem::with_id(app, "open", "Open Iskro", true, None::<&str>)?;
            let widget_item =
                MenuItem::with_id(app, "widget", "Quick widget (Alt+Space)", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit Iskro", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open_item, &widget_item, &quit_item])?;

            app.manage(shell::TrayMenu {
                open: open_item,
                widget: widget_item,
                quit: quit_item,
            });

            let mut tray_builder = TrayIconBuilder::with_id(icon::TRAY)
                .menu(&menu)
                .tooltip("Iskro")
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

            let chosen = icon::chosen(app.handle());
            if let Some(image) = icon::tray_image(chosen) {
                tray_builder = tray_builder.icon(image);
            }
            let _ = tray_builder.build(app)?;
            icon::show(app.handle(), chosen);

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
        .expect("Failed to build Iskro Desktop");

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
