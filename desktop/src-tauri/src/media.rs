//! Files of this computer that the window shows: pictures, videos and sound go
//! to it as they are, at full quality, through an address of their own. Only
//! the app's own pages may use it, never a page of the panel's browser.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use percent_encoding::percent_decode_str;
use serde::Serialize;
use tauri::http::{header, Request, Response, StatusCode};

pub const SCHEME: &str = "iskro-media";

/// What one answer holds of a video. Players ask for the rest when they get
/// there.
const CHUNK: u64 = 4 << 20;
/// A picture comes whole, as long as it is not absurdly large.
const WHOLE: u64 = 256 << 20;

#[derive(Serialize, Debug, PartialEq)]
pub struct FileInfo {
    path: String,
    name: String,
    /// "folder", "image", "video", "audio" or "file".
    kind: &'static str,
    size: u64,
    /// Milliseconds since 1970.
    modified: u64,
}

/// The kind of a file and its media type, from its name.
fn kind_of(path: &Path) -> (&'static str, &'static str) {
    let extension = path
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    match extension.as_str() {
        "png" | "apng" => ("image", "image/png"),
        "jpg" | "jpeg" | "jfif" => ("image", "image/jpeg"),
        "gif" => ("image", "image/gif"),
        "webp" => ("image", "image/webp"),
        "avif" => ("image", "image/avif"),
        "bmp" => ("image", "image/bmp"),
        "ico" => ("image", "image/x-icon"),
        "svg" => ("image", "image/svg+xml"),
        "mp4" | "m4v" | "mov" => ("video", "video/mp4"),
        "webm" => ("video", "video/webm"),
        "mkv" => ("video", "video/x-matroska"),
        "ogv" => ("video", "video/ogg"),
        "mp3" => ("audio", "audio/mpeg"),
        "wav" => ("audio", "audio/wav"),
        "ogg" | "oga" | "opus" => ("audio", "audio/ogg"),
        "m4a" | "aac" => ("audio", "audio/mp4"),
        "flac" => ("audio", "audio/flac"),
        "weba" => ("audio", "audio/webm"),
        _ => ("file", ""),
    }
}

/// On a disk of this computer. Asking for a network share would tell its
/// server who the user is, and a model may have written the path.
#[cfg(windows)]
fn local(path: &Path) -> bool {
    use std::path::{Component, Prefix};
    let mut parts = path.components();
    let disk = matches!(parts.next(), Some(Component::Prefix(p)) if matches!(p.kind(), Prefix::Disk(_)));
    disk && path.has_root() && !parts.any(|p| p.as_os_str().to_string_lossy().contains(':'))
}

#[cfg(not(windows))]
fn local(path: &Path) -> bool {
    path.is_absolute()
}

fn home() -> Option<PathBuf> {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from)
}

/// Reads a path as people and models write it, also relative to base.
fn resolve(path: &str, base: &str) -> Option<PathBuf> {
    let mut path = path.trim().to_string();
    if path.is_empty() || path.contains('\0') {
        return None;
    }
    if cfg!(windows) {
        // /c/Users of Git Bash, and /C:/Users of file addresses.
        let c: Vec<char> = path.chars().take(4).collect();
        if c.len() > 2 && c[0] == '/' && c[1].is_ascii_alphabetic() {
            if c[2] == '/' {
                path = format!("{}:{}", c[1], &path[2..]);
            } else if c[2] == ':' {
                path.remove(0);
            }
        }
    }
    let full = match path.strip_prefix("~/").or_else(|| path.strip_prefix("~\\")) {
        Some(rest) => home()?.join(rest),
        None => Path::new(base).join(&path),
    };
    let full: PathBuf = full.components().collect();
    local(&full).then_some(full)
}

/// Tells what a path written in the chat is. None when there is nothing.
#[tauri::command]
pub async fn file_info(path: String, base: String) -> Option<FileInfo> {
    let path = resolve(&path, &base)?;
    let meta = tokio::fs::metadata(&path).await.ok()?;
    let kind = if meta.is_dir() {
        "folder"
    } else if meta.is_file() {
        kind_of(&path).0
    } else {
        return None;
    };
    Some(FileInfo {
        name: path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default(),
        kind,
        size: meta.len(),
        modified: meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map_or(0, |d| d.as_millis() as u64),
        path: path.to_string_lossy().into_owned(),
    })
}

/// Shows a file in the system's file manager. It opens nothing: the path may
/// come from a model.
#[tauri::command]
pub async fn reveal_file(path: String) -> Result<(), String> {
    let path = resolve(&path, "")
        .filter(|p| p.exists())
        .ok_or_else(|| "There is no such file.".to_string())?;
    #[cfg(windows)]
    let mut command = {
        use std::os::windows::process::CommandExt;
        let mut c = std::process::Command::new("explorer.exe");
        c.raw_arg(format!("/select,\"{}\"", path.display()));
        c
    };
    #[cfg(target_os = "macos")]
    let mut command = {
        let mut c = std::process::Command::new("open");
        c.arg("-R").arg(&path);
        c
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut command = {
        let mut c = std::process::Command::new("xdg-open");
        c.arg(if path.is_dir() { &path } else { path.parent().unwrap_or(&path) });
        c
    };
    command.spawn().map(|_| ()).map_err(|e| e.to_string())
}

/// The first and the last byte a Range header asks for, or None when it asks
/// for nothing the file has.
fn range(header: &str, size: u64) -> Option<(u64, u64)> {
    let (from, to) = header.trim().strip_prefix("bytes=")?.split(',').next()?.split_once('-')?;
    let last = size.checked_sub(1)?;
    let (from, to) = match (from.trim(), to.trim()) {
        ("", n) => (size.saturating_sub(n.parse().ok()?), last),
        (n, "") => (n.parse().ok()?, last),
        (a, b) => (a.parse().ok()?, b.parse::<u64>().ok()?.min(last)),
    };
    (from <= to).then_some((from, to))
}

fn refuse(status: StatusCode) -> Response<Vec<u8>> {
    let mut answer = Response::new(Vec::new());
    *answer.status_mut() = status;
    answer
}

/// Answers a page that asks for a file. label is the webview it runs in.
pub fn serve(label: &str, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    if !matches!(label, "main" | "widget") {
        return refuse(StatusCode::FORBIDDEN);
    }
    let name = percent_decode_str(request.uri().path().trim_start_matches('/')).decode_utf8_lossy();
    // Without a base, only a full path is one.
    let name = if cfg!(windows) { name.into_owned() } else { format!("/{}", name.trim_start_matches('/')) };
    let Some(path) = resolve(&name, "") else {
        return refuse(StatusCode::NOT_FOUND);
    };
    let (kind, mime) = kind_of(&path);
    if kind == "file" {
        return refuse(StatusCode::FORBIDDEN);
    }
    let asked = request.headers().get(header::RANGE).and_then(|v| v.to_str().ok());
    read(&path, kind, mime, asked).unwrap_or_else(|_| refuse(StatusCode::NOT_FOUND))
}

fn read(path: &Path, kind: &str, mime: &str, asked: Option<&str>) -> std::io::Result<Response<Vec<u8>>> {
    if !std::fs::metadata(path)?.is_file() {
        return Ok(refuse(StatusCode::NOT_FOUND));
    }
    let mut file = File::open(path)?;
    let size = file.metadata()?.len();
    let whole = asked.is_none() && size <= if kind == "image" { WHOLE } else { CHUNK };
    let answer = Response::builder()
        .header(header::CONTENT_TYPE, mime)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CACHE_CONTROL, "no-cache")
        // A picture that is a document of its own gets to do nothing.
        .header(header::CONTENT_SECURITY_POLICY, "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    let (from, to) = if whole {
        (0, size.saturating_sub(1))
    } else {
        match range(asked.unwrap_or("bytes=0-"), size) {
            Some((from, to)) => (from, to.min(from + CHUNK - 1)),
            None => {
                return Ok(answer
                    .status(StatusCode::RANGE_NOT_SATISFIABLE)
                    .header(header::CONTENT_RANGE, format!("bytes */{size}"))
                    .body(Vec::new())
                    .unwrap_or_default());
            }
        }
    };
    let length = if size == 0 { 0 } else { to - from + 1 };
    let mut body = Vec::with_capacity(length as usize);
    file.seek(SeekFrom::Start(from))?;
    file.take(length).read_to_end(&mut body)?;
    let answer = if whole {
        answer.status(StatusCode::OK)
    } else {
        answer
            .status(StatusCode::PARTIAL_CONTENT)
            .header(header::CONTENT_RANGE, format!("bytes {from}-{to}/{size}"))
    };
    Ok(answer.header(header::CONTENT_LENGTH, body.len()).body(body).unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ask(label: &str, path: &Path, wanted: Option<&str>) -> Response<Vec<u8>> {
        let name = percent_encoding::utf8_percent_encode(&path.to_string_lossy(), percent_encoding::NON_ALPHANUMERIC).to_string();
        let mut request = Request::builder().uri(format!("http://iskro-media.localhost/{name}?v=1"));
        if let Some(r) = wanted {
            request = request.header("range", r);
        }
        serve(label, &request.body(Vec::new()).unwrap())
    }

    #[test]
    fn serves_media_to_the_app_alone() {
        let dir = std::env::temp_dir().join(format!("iskro media {}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let (video, picture, text) = (dir.join("відео 1.mp4"), dir.join("a.PNG"), dir.join("secret.txt"));
        let data: Vec<u8> = (0..CHUNK + 1000).map(|n| n as u8).collect();
        std::fs::write(&video, &data).unwrap();
        std::fs::write(&picture, b"png").unwrap();
        std::fs::write(&text, b"text").unwrap();

        let answer = ask("main", &picture, None);
        assert_eq!((answer.status().as_u16(), answer.body().as_slice()), (200, b"png".as_slice()));
        assert_eq!(answer.headers()["content-type"], "image/png");
        assert_eq!(ask("browser-1", &picture, None).status(), 403);
        assert_eq!(ask("main", &text, None).status(), 403);
        assert_eq!(ask("main", &dir.join("none.png"), None).status(), 404);

        let first = ask("widget", &video, Some("bytes=0-"));
        assert_eq!(first.status(), 206);
        assert_eq!(first.body().len() as u64, CHUNK);
        let end = ask("main", &video, Some(&format!("bytes={CHUNK}-")));
        assert_eq!(end.body().as_slice(), &data[CHUNK as usize..]);
        assert_eq!(end.headers()["content-range"], format!("bytes {CHUNK}-{}/{}", CHUNK + 999, CHUNK + 1000));
        assert_eq!(ask("main", &video, Some("bytes=-3")).body().as_slice(), &data[data.len() - 3..]);
        assert_eq!(ask("main", &video, Some("bytes=99999999-")).status(), 416);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn stays_on_this_computer() {
        let base = if cfg!(windows) { "C:\\work" } else { "/work" };
        for bad in ["", "\0", r"\\server\share\a.png", "//server/share/a.png", r"\\.\pipe\x", r"\\?\C:\a.png"] {
            if cfg!(windows) || bad.len() < 2 {
                assert_eq!(resolve(bad, base), None, "{bad}");
            }
        }
        assert_eq!(resolve("img/a.png", base), Some(Path::new(base).join("img").join("a.png")));
        assert_eq!(resolve("img/a.png", ""), None);
        if cfg!(windows) {
            for same in ["/c/Users/a.png", "/C:/Users/a.png", r"c:\Users\a.png"] {
                let got = resolve(same, base).unwrap().to_string_lossy().to_lowercase();
                assert_eq!(got, r"c:\users\a.png", "{same}");
            }
            assert_eq!(resolve(r"C:\a.png:stream", base), None);
        }
    }
}
