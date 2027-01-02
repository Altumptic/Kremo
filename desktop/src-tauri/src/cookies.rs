//! Brings sign-ins from the user's own browser into the panel's: it copies the
//! cookies of the sites they pick. Only Firefox and its relatives keep cookies
//! where the user's other programs may read them. Chrome, Edge and Brave lock
//! theirs to themselves, and Kremo does not pick that lock: their cookies come
//! from a file that the user exports.
//!
//! Cookies go straight into the browser. Neither the window nor the agent ever
//! gets to see one.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use tauri::webview::cookie::{time::OffsetDateTime, Cookie, Expiration, SameSite};
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, PartialEq)]
struct Entry {
    name: String,
    value: String,
    /// Starts with a dot when subdomains get it too.
    domain: String,
    path: String,
    /// Seconds since 1970. None ends with the browser.
    expires: Option<i64>,
    secure: bool,
    http_only: bool,
    same_site: Option<SameSite>,
}

/// A profile of a browser to take cookies from.
#[derive(Serialize, Debug)]
pub struct Source {
    id: String,
    browser: &'static str,
    profile: String,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Site {
    site: String,
    count: usize,
}

fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64)
}

/// Where Firefox and its relatives keep their profiles.
fn homes() -> Vec<(&'static str, PathBuf)> {
    let var = |name: &str| std::env::var_os(name).map(PathBuf::from);
    let (base, names): (Option<PathBuf>, &[(&str, &str)]) = if cfg!(windows) {
        (
            var("APPDATA"),
            &[
                ("Firefox", "Mozilla/Firefox/Profiles"),
                ("Zen Browser", "zen/Profiles"),
                ("LibreWolf", "librewolf/Profiles"),
                ("Waterfox", "Waterfox/Profiles"),
                ("Floorp", "Floorp/Profiles"),
            ],
        )
    } else if cfg!(target_os = "macos") {
        (
            var("HOME").map(|h| h.join("Library/Application Support")),
            &[
                ("Firefox", "Firefox/Profiles"),
                ("Zen Browser", "zen/Profiles"),
                ("LibreWolf", "librewolf/Profiles"),
                ("Waterfox", "Waterfox/Profiles"),
                ("Floorp", "Floorp/Profiles"),
            ],
        )
    } else {
        (
            var("HOME"),
            &[
                ("Firefox", ".mozilla/firefox"),
                ("Firefox", "snap/firefox/common/.mozilla/firefox"),
                ("Firefox", ".var/app/org.mozilla.firefox/.mozilla/firefox"),
                ("Zen Browser", ".zen"),
                ("LibreWolf", ".librewolf"),
                ("Waterfox", ".waterfox"),
                ("Floorp", ".floorp"),
            ],
        )
    };
    let Some(base) = base else { return Vec::new() };
    names.iter().map(|(name, dir)| (*name, base.join(dir))).collect()
}

/// The profiles with cookies, the one used last first.
fn profiles(homes: &[(&'static str, PathBuf)]) -> Vec<Source> {
    let mut found = Vec::new();
    for (browser, home) in homes {
        for dir in std::fs::read_dir(home).into_iter().flatten().flatten().map(|e| e.path()) {
            let Some(used) = ["cookies.sqlite", "cookies.sqlite-wal"]
                .iter()
                .filter_map(|f| dir.join(f).metadata().and_then(|m| m.modified()).ok())
                .max()
            else {
                continue;
            };
            let name = dir.file_name().unwrap_or_default().to_string_lossy().into_owned();
            found.push((
                used,
                Source {
                    browser,
                    profile: name.split_once('.').map_or(name.clone(), |(_, n)| n.to_string()),
                    id: dir.to_string_lossy().into_owned(),
                },
            ));
        }
    }
    found.sort_by_key(|f| std::cmp::Reverse(f.0));
    found.into_iter().map(|(_, source)| source).collect()
}

/// Reads the cookies of a profile from a copy, as its browser may be running.
fn read_profile(dir: &Path) -> Result<Vec<Entry>, String> {
    let copy = std::env::temp_dir().join(format!("kremo-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir(&copy).map_err(|e| e.to_string())?;
    let read = || -> Result<Vec<Entry>, String> {
        for name in ["cookies.sqlite", "cookies.sqlite-wal"] {
            let from = dir.join(name);
            if from.exists() {
                std::fs::copy(from, copy.join(name)).map_err(|e| e.to_string())?;
            }
        }
        read_database(&copy.join("cookies.sqlite")).map_err(|e| e.to_string())
    };
    let entries = read();
    let _ = std::fs::remove_dir_all(&copy);
    entries
}

fn read_database(path: &Path) -> rusqlite::Result<Vec<Entry>> {
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
    // Containers and private windows have attributes of their own.
    let mut query = db.prepare(
        "SELECT name, value, host, path, expiry, isSecure, isHttpOnly, sameSite
         FROM moz_cookies WHERE originAttributes = ''",
    )?;
    let rows = query.query_map([], |row| {
        let secure: bool = row.get(5)?;
        // Newer versions count in milliseconds.
        let expiry: i64 = row.get(4)?;
        Ok(Entry {
            name: row.get(0)?,
            value: row.get(1)?,
            domain: row.get(2)?,
            path: row.get(3)?,
            expires: Some(if expiry > 100_000_000_000 { expiry / 1000 } else { expiry }),
            secure,
            http_only: row.get(6)?,
            same_site: match row.get::<_, i64>(7)? {
                0 if secure => Some(SameSite::None),
                1 => Some(SameSite::Lax),
                2 => Some(SameSite::Strict),
                _ => None,
            },
        })
    })?;
    let now = now();
    Ok(rows.flatten().filter(|e| e.expires.is_none_or(|t| t > now)).collect())
}

/// The name people know a site by: two labels, or three under the likes of
/// com.ua and co.uk.
fn site_of(domain: &str) -> String {
    let domain = domain.trim_start_matches('.').to_ascii_lowercase();
    if domain.parse::<std::net::IpAddr>().is_ok() {
        return domain;
    }
    let labels: Vec<&str> = domain.split('.').collect();
    let n = labels.len();
    let keep = if n > 2 && labels[n - 1].len() == 2 && labels[n - 2].len() <= 3 { 3 } else { 2 };
    labels[n.saturating_sub(keep)..].join(".")
}

/// Reads an exported file: cookies.txt, or the JSON of cookie extensions.
fn read_export(text: &str) -> Result<Vec<Entry>, String> {
    let text = text.trim_start_matches('\u{feff}').trim();
    let now = now();
    let entries: Vec<Entry> = if text.starts_with(['[', '{']) {
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Exported {
            name: String,
            value: String,
            domain: String,
            path: Option<String>,
            #[serde(alias = "expires")]
            expiration_date: Option<f64>,
            #[serde(default)]
            secure: bool,
            #[serde(default)]
            http_only: bool,
            host_only: Option<bool>,
            same_site: Option<String>,
        }
        #[derive(Deserialize)]
        #[serde(untagged)]
        enum File {
            List(Vec<Exported>),
            State { cookies: Vec<Exported> },
        }
        let list = match serde_json::from_str(text).map_err(|e| e.to_string())? {
            File::List(list) | File::State { cookies: list } => list,
        };
        list.into_iter()
            .map(|c| Entry {
                domain: if c.host_only == Some(false) && !c.domain.starts_with('.') {
                    format!(".{}", c.domain)
                } else {
                    c.domain
                },
                name: c.name,
                value: c.value,
                path: c.path.unwrap_or_else(|| "/".into()),
                expires: c.expiration_date.filter(|t| *t > 0.0).map(|t| t as i64),
                secure: c.secure,
                http_only: c.http_only,
                same_site: match c.same_site.unwrap_or_default().to_ascii_lowercase().as_str() {
                    "none" | "no_restriction" if c.secure => Some(SameSite::None),
                    "lax" => Some(SameSite::Lax),
                    "strict" => Some(SameSite::Strict),
                    _ => None,
                },
            })
            .collect()
    } else {
        text.lines()
            .filter_map(|line| {
                let (http_only, line) = match line.strip_prefix("#HttpOnly_") {
                    Some(rest) => (true, rest),
                    None => (false, line),
                };
                let fields: Vec<&str> = line.split('\t').collect();
                if line.starts_with('#') || fields.len() != 7 {
                    return None;
                }
                let wide = fields[1].eq_ignore_ascii_case("true") && !fields[0].starts_with('.');
                Some(Entry {
                    domain: format!("{}{}", if wide { "." } else { "" }, fields[0]),
                    path: fields[2].into(),
                    secure: fields[3].eq_ignore_ascii_case("true"),
                    expires: fields[4].parse::<f64>().ok().filter(|t| *t > 0.0).map(|t| t as i64),
                    name: fields[5].into(),
                    value: fields[6].trim_end_matches('\r').into(),
                    http_only,
                    same_site: None,
                })
            })
            .collect()
    };
    if entries.is_empty() {
        return Err("There are no cookies in this file.".into());
    }
    Ok(entries.into_iter().filter(|e| e.expires.is_none_or(|t| t > now)).collect())
}

fn cookie(e: Entry) -> Cookie<'static> {
    // The cookie crate drops the first dot, which makes a cookie lose its
    // subdomains on the way.
    let domain = if e.domain.starts_with('.') { format!(".{}", e.domain) } else { e.domain };
    let mut cookie = Cookie::build((e.name, e.value))
        .domain(domain)
        .path(e.path)
        .secure(e.secure)
        .http_only(e.http_only)
        .build();
    if let Some(same) = e.same_site {
        cookie.set_same_site(same);
    }
    if let Some(time) = e.expires.and_then(|t| OffsetDateTime::from_unix_timestamp(t).ok()) {
        cookie.set_expires(Expiration::DateTime(time));
    }
    cookie
}

/// Hands cookies to the browser and returns how many it took. Every webview of
/// the app shares them, so the main one will do when no page is open.
fn store(app: &AppHandle, entries: Vec<Entry>) -> Result<usize, String> {
    let view = app.get_webview("main").ok_or("The main window is gone.")?;
    Ok(entries.into_iter().filter(|e| view.set_cookie(cookie(e.clone())).is_ok()).count())
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn cookie_sources() -> Result<Vec<Source>, String> {
    blocking(|| Ok(profiles(&homes()))).await
}

/// Only a profile that cookie_sources lists is ever read.
fn profile(id: &str) -> Result<PathBuf, String> {
    profiles(&homes())
        .into_iter()
        .find(|s| s.id == id)
        .map(|s| PathBuf::from(s.id))
        .ok_or_else(|| "This browser profile is gone.".into())
}

#[tauri::command]
pub async fn cookie_sites(source: String) -> Result<Vec<Site>, String> {
    blocking(move || Ok(sites(&read_profile(&profile(&source)?)?))).await
}

fn sites(entries: &[Entry]) -> Vec<Site> {
    let mut count = BTreeMap::new();
    for e in entries {
        *count.entry(site_of(&e.domain)).or_insert(0) += 1;
    }
    count.into_iter().map(|(site, count)| Site { site, count }).collect()
}

/// Copies the cookies of the chosen sites and returns how many.
#[tauri::command]
pub async fn import_cookies(app: AppHandle, source: String, sites: Vec<String>) -> Result<usize, String> {
    blocking(move || {
        let mut entries = read_profile(&profile(&source)?)?;
        entries.retain(|e| sites.contains(&site_of(&e.domain)));
        store(&app, entries)
    })
    .await
}

/// Asks for an exported file and takes its cookies. None when nothing was
/// chosen.
#[tauri::command]
pub async fn import_cookie_file(app: AppHandle, title: String) -> Result<Option<usize>, String> {
    let mut dialog = rfd::AsyncFileDialog::new()
        .set_title(title)
        .add_filter("cookies", &["txt", "json"]);
    if let Some(window) = app.get_window("main") {
        dialog = dialog.set_parent(&window);
    }
    let Some(file) = dialog.pick_file().await else {
        return Ok(None);
    };
    let path = file.path().to_path_buf();
    blocking(move || {
        if path.metadata().map_err(|e| e.to_string())?.len() > 32 << 20 {
            return Err("This file is too large for cookies.".into());
        }
        let text = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
        store(&app, read_export(&text)?).map(Some)
    })
    .await
}

/// Signs out everywhere: forgets every cookie of the panel's browser.
#[tauri::command]
pub async fn clear_cookies(app: AppHandle) -> Result<usize, String> {
    blocking(move || {
        let view = app.get_webview("main").ok_or("The main window is gone.")?;
        let all = view.cookies().map_err(|e| e.to_string())?;
        for c in &all {
            let _ = view.delete_cookie(c.clone());
            // The same with the dot that reading it has dropped.
            if let Some(domain) = c.domain() {
                let mut wide = c.clone();
                wide.set_domain(format!("..{domain}"));
                let _ = view.delete_cookie(wide);
            }
        }
        Ok(all.len())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_firefox_profile() {
        let home = std::env::temp_dir().join(format!("kremo-test-{}", uuid::Uuid::new_v4()));
        let dir = home.join("abcd1234.default-release");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::create_dir_all(home.join("empty.default")).unwrap();
        let db = Connection::open(dir.join("cookies.sqlite")).unwrap();
        db.pragma_update(None, "journal_mode", "WAL").unwrap();
        db.execute_batch(
            "CREATE TABLE moz_cookies (id INTEGER PRIMARY KEY, originAttributes TEXT NOT NULL DEFAULT '', name TEXT,
               value TEXT, host TEXT, path TEXT, expiry INTEGER, isSecure INTEGER, isHttpOnly INTEGER, sameSite INTEGER);
             INSERT INTO moz_cookies (originAttributes, name, value, host, path, expiry, isSecure, isHttpOnly, sameSite) VALUES
               ('', 'sid', 'made-up', '.example.com.ua', '/', 4102444800, 1, 1, 0),
               ('', 'ms', 'made-up', 'www.example.com.ua', '/', 4102444800000, 0, 0, 1),
               ('', 'old', 'made-up', 'example.org', '/', 1000, 0, 0, 1),
               ('^userContextId=2', 'other', 'made-up', 'example.net', '/', 4102444800, 0, 0, 1);",
        )
        .unwrap();

        // The browser still has it open.
        let found = profiles(&[("Firefox", home.clone())]);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].profile, "default-release");
        let entries = read_profile(Path::new(&found[0].id)).unwrap();
        assert_eq!(sites(&entries), vec![Site { site: "example.com.ua".into(), count: 2 }]);
        assert_eq!(entries[1].expires, Some(4102444800));
        let wide = cookie(entries[0].clone());
        assert_eq!(wide.domain(), Some(".example.com.ua"));
        assert_eq!((wide.secure(), wide.http_only(), wide.same_site()), (Some(true), Some(true), Some(SameSite::None)));
        assert_eq!(cookie(entries[1].clone()).domain(), Some("www.example.com.ua"));
        drop(db);
        std::fs::remove_dir_all(&home).unwrap();
    }

    #[test]
    fn reads_exported_files() {
        let text = "# Netscape HTTP Cookie File\n\n.a.com\tTRUE\t/\tTRUE\t4102444800\tx\t1\r\n#HttpOnly_b.com\tFALSE\t/p\tFALSE\t0\ty\t2\nc.com\tFALSE\t/\tFALSE\t5\tz\t3\n";
        let got = read_export(text).unwrap();
        assert_eq!(got.len(), 2, "an expired one is left out");
        assert_eq!((got[0].domain.as_str(), got[0].value.as_str(), got[0].secure), (".a.com", "1", true));
        assert_eq!((got[1].domain.as_str(), got[1].http_only, got[1].expires), ("b.com", true, None));

        let list = r#"[{"name":"x","value":"1","domain":"a.com","hostOnly":false,"path":"/","expirationDate":4102444800.5,"httpOnly":true,"secure":true,"sameSite":"no_restriction","session":false}]"#;
        let got = read_export(list).unwrap();
        assert_eq!((got[0].domain.as_str(), got[0].same_site), (".a.com", Some(SameSite::None)));
        let state = r#"{"cookies":[{"name":"x","value":"1","domain":"a.com","path":"/","expires":-1,"sameSite":"Lax"}],"origins":[]}"#;
        assert_eq!(read_export(state).unwrap()[0].expires, None);
        assert!(read_export("hello").is_err());
        assert!(read_export("[]").is_err());
    }

    #[test]
    fn names_sites() {
        for (domain, site) in [
            (".accounts.google.com", "google.com"),
            ("rozetka.com.ua", "rozetka.com.ua"),
            ("www.bbc.co.uk", "bbc.co.uk"),
            ("localhost", "localhost"),
            ("127.0.0.1", "127.0.0.1"),
            ("gist.github.io", "github.io"),
        ] {
            assert_eq!(site_of(domain), site);
        }
    }
}
