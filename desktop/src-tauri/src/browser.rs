//! The browser of the side panel: a webview of its own inside the main window.
//! Pages in it are strangers. They get no access to the app's commands.

use serde::{Deserialize, Serialize};
use tauri::webview::{NewWindowResponse, PageLoadEvent, WebviewBuilder};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Rect, Url, WebviewUrl};

pub const LABEL: &str = "browser";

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
    url: String,
    loading: bool,
}

#[derive(Serialize, Clone)]
struct Title {
    title: String,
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
        && !["tauri.localhost", "ipc.localhost", "asset.localhost"].contains(&host)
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
pub async fn browser_open(app: AppHandle, url: String, bounds: Bounds) -> Result<(), String> {
    let url = parse(&url)?;
    if let Some(view) = app.get_webview(LABEL) {
        view.navigate(url).map_err(|e| e.to_string())?;
        return browser_place(app, Some(bounds)).await;
    }
    let window = app
        .get_window("main")
        .ok_or_else(|| "The main window is gone.".to_string())?;
    let on_new_window = app.clone();
    let builder = WebviewBuilder::new(LABEL, WebviewUrl::External(url))
        .on_navigation(allowed)
        .on_new_window(move |url, _| {
            // One page at a time: a link to a new window opens right here.
            if allowed(&url) {
                let app = on_new_window.clone();
                tauri::async_runtime::spawn(async move {
                    if let Some(view) = app.get_webview(LABEL) {
                        let _ = view.navigate(url);
                    }
                });
            }
            NewWindowResponse::Deny
        })
        .on_document_title_changed(|view, title| {
            let _ = view.app_handle().emit_to("main", "kremo-browser-title", Title { title });
        })
        .on_page_load(|view, page| {
            let _ = view.app_handle().emit_to(
                "main",
                "kremo-browser",
                Page {
                    url: page.url().to_string(),
                    loading: page.event() == PageLoadEvent::Started,
                },
            );
        });
    window
        .add_child(builder, bounds.position(), bounds.size())
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// Moves the page to bounds, or hides it.
#[tauri::command]
pub async fn browser_place(app: AppHandle, bounds: Option<Bounds>) -> Result<(), String> {
    let Some(view) = app.get_webview(LABEL) else {
        return Ok(());
    };
    match bounds {
        Some(b) => view
            .set_bounds(Rect {
                position: b.position().into(),
                size: b.size().into(),
            })
            .and_then(|_| view.show()),
        None => view.hide(),
    }
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn browser_go(app: AppHandle, action: String) -> Result<(), String> {
    let Some(view) = app.get_webview(LABEL) else {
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
            "file:///C:/Windows/win.ini",
            "javascript:alert(1)",
            "data:text/html,x",
            "altumptic.com",
        ] {
            assert!(parse(bad).is_err(), "{bad}");
        }
    }
}
