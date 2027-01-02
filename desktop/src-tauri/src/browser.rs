//! The browser of the side panel: a webview for each tab inside the main window.
//! Pages in them are strangers. They get no access to the app's commands.

use serde::{Deserialize, Serialize};
use tauri::webview::{NewWindowResponse, PageLoadEvent, WebviewBuilder};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Rect, Url, WebviewUrl};

/// What the labels of the tabs start with.
const LABEL: &str = "browser-";

fn label(id: u32) -> String {
    format!("{LABEL}{id}")
}

/// Whether a webview holds a page of the browser and not the app.
pub fn is_page(label: &str) -> bool {
    label.starts_with(LABEL)
}

/// Where the page goes in the main window, in logical pixels.
#[derive(Deserialize, Clone, Copy)]
pub struct Bounds {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

impl Bounds {
    fn position(&self) -> LogicalPosition<f64> {
        LogicalPosition::new(self.x.max(0.0), self.y.max(0.0))
    }

    fn size(&self) -> LogicalSize<f64> {
        LogicalSize::new(self.width.max(1.0), self.height.max(1.0))
    }
}

#[derive(Serialize, Clone)]
struct Page {
    id: u32,
    url: String,
    loading: bool,
}

#[derive(Serialize, Clone)]
struct Title {
    id: u32,
    title: String,
}

/// A page that a tab wants in a window of its own.
#[derive(Serialize, Clone)]
struct Opened {
    id: u32,
    url: String,
}

/// Pages from the web and from this machine, but never the app itself or
/// Tauri's own addresses, where a page would count as part of the app.
fn allowed(url: &Url) -> bool {
    if url.as_str() == "about:blank" {
        return true;
    }
    let host = url.host_str().unwrap_or_default().trim_end_matches('.');
    matches!(url.scheme(), "http" | "https")
        && !host.is_empty()
        && !["tauri.localhost", "ipc.localhost", "asset.localhost", "kremo-media.localhost"].contains(&host)
}

fn parse(url: &str) -> Result<Url, String> {
    let url = Url::parse(url).map_err(|e| format!("Invalid address: {e}"))?;
    if allowed(&url) {
        Ok(url)
    } else {
        Err("This address cannot be opened here.".to_string())
    }
}

#[tauri::command]
pub async fn browser_open(app: AppHandle, id: u32, url: String, bounds: Bounds) -> Result<(), String> {
    let url = parse(&url)?;
    if let Some(view) = app.get_webview(&label(id)) {
        view.navigate(url).map_err(|e| e.to_string())?;
        return browser_place(app, Some(id), Some(bounds)).await;
    }
    let window = app
        .get_window("main")
        .ok_or_else(|| "The main window is gone.".to_string())?;
    let on_new_window = app.clone();
    let builder = WebviewBuilder::new(label(id), WebviewUrl::External(url))
        .on_navigation(allowed)
        .on_new_window(move |url, _| {
            // The panel opens another tab for it.
            if allowed(&url) {
                let _ = on_new_window.emit_to("main", "kremo-browser-new", Opened { id, url: url.to_string() });
            }
            NewWindowResponse::Deny
        })
        .on_document_title_changed(move |view, title| {
            let _ = view.app_handle().emit_to("main", "kremo-browser-title", Title { id, title });
        })
        .on_page_load(move |view, page| {
            let _ = view.app_handle().emit_to(
                "main",
                "kremo-browser",
                Page {
                    id,
                    url: page.url().to_string(),
                    loading: page.event() == PageLoadEvent::Started,
                },
            );
        });
    window
        .add_child(builder, bounds.position(), bounds.size())
        .map_err(|e| e.to_string())?;
    browser_place(app, Some(id), Some(bounds)).await
}

/// Closes the tabs that a reload of the window left behind.
#[tauri::command]
pub async fn browser_reset(app: AppHandle) -> Result<(), String> {
    for (name, view) in app.webviews() {
        if is_page(&name) {
            view.close().map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

/// Moves the page of a tab to bounds and hides the others. Without a tab or
/// bounds, it hides them all.
#[tauri::command]
pub async fn browser_place(app: AppHandle, id: Option<u32>, bounds: Option<Bounds>) -> Result<(), String> {
    let shown = id.map(label);
    for (name, view) in app.webviews() {
        if is_page(&name) && (bounds.is_none() || Some(&name) != shown.as_ref()) {
            view.hide().map_err(|e| e.to_string())?;
        }
    }
    let (Some(name), Some(b)) = (shown, bounds) else {
        return Ok(());
    };
    let Some(view) = app.get_webview(&name) else {
        return Ok(());
    };
    view.set_bounds(Rect {
        position: b.position().into(),
        size: b.size().into(),
    })
    .and_then(|_| view.show())
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn browser_go(app: AppHandle, id: u32, action: String) -> Result<(), String> {
    let Some(view) = app.get_webview(&label(id)) else {
        return Ok(());
    };
    match action.as_str() {
        "back" => view.eval("history.back()"),
        "forward" => view.eval("history.forward()"),
        "reload" => view.reload(),
        "close" => view.close(),
        _ => return Err("Unknown browser action.".to_string()),
    }
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::parse;

    #[test]
    fn opens_the_web_and_never_the_app() {
        for ok in ["https://altumptic.com/", "http://localhost:5173/", "http://127.0.0.1:3030/x"] {
            assert!(parse(ok).is_ok(), "{ok}");
        }
        for bad in [
            "tauri://localhost/",
            "http://tauri.localhost/",
            "http://tauri.localhost./",
            "https://TAURI.localhost/index.html",
            "http://ipc.localhost/kremo_request",
            "http://kremo-media.localhost/C%3A%5Ca.png",
            "file:///C:/Windows/win.ini",
            "javascript:alert(1)",
            "data:text/html,x",
            "altumptic.com",
        ] {
            assert!(parse(bad).is_err(), "{bad}");
        }
    }
}
