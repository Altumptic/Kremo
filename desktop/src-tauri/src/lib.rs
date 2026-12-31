mod api;
mod browser;
mod sidecar;
mod sse;

use std::sync::atomic::Ordering;

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Manager, RunEvent, WindowEvent};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

use api::AppState;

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
        ]);
    let app = tauri::Builder::default()
        .manage(AppState::new())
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
                MenuItem::with_id(app, "widget", "Quick Widget (Alt+Space)", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit Kremo", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open_item, &widget_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("Kremo · Altumptic (Local Core)")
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
