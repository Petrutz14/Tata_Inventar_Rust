//! The local web server: the API and the screens.

use std::io::{self, Read};
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::Duration;

use include_dir::{Dir, include_dir};
use rusqlite::Connection;
use serde_json::{Value, json};
use tiny_http::{Header, Method, Request, Response, Server};

use crate::input::{Input, integer, parse_number};
use crate::{Error, Result, folders, registry as r, update};

static SCREENS: Dir = include_dir!("$CARGO_MANIFEST_DIR/client/dist");

pub struct App {
    pub db: Arc<Mutex<Connection>>,
    pub backup_dir: PathBuf,
    pub photos_dir: PathBuf,
    /// Set when the app has no window to close, so the screens offer a Close button.
    pub on_quit: Option<Box<dyn Fn() + Send + Sync>>,
    /// The program file, where it can replace itself with a newer one.
    pub exe: Option<PathBuf>,
}

struct Reply {
    status: u16,
    headers: Vec<(&'static str, &'static str)>,
    body: Vec<u8>,
}

impl Reply {
    fn empty(status: u16) -> Self {
        Reply { status, headers: Vec::new(), body: Vec::new() }
    }

    fn json(status: u16, value: &Value) -> Self {
        Reply {
            status,
            headers: vec![("Content-Type", "application/json; charset=utf-8")],
            body: value.to_string().into_bytes(),
        }
    }
}

/// Only requests addressed to this computer: there is no login.
fn local_host(host: &str) -> bool {
    let (name, port) = match host.split_once(':') {
        Some((name, port)) => (name, Some(port)),
        None => (host, None),
    };
    matches!(name, "127.0.0.1" | "localhost") && port.is_none_or(|p| !p.is_empty() && p.bytes().all(|c| c.is_ascii_digit()))
}

fn header(request: &Request, name: &'static str) -> Option<String> {
    request.headers().iter().find(|h| h.field.equiv(name)).map(|h| h.value.as_str().to_string())
}

impl App {
    fn db(&self) -> MutexGuard<'_, Connection> {
        self.db.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn api(&self, method: &Method, parts: &[&str], query: &str, input: &Input) -> Result<Option<Reply>> {
        use Method::{Delete, Get, Post, Put};
        // An id that is not a whole number matches nothing.
        let id = |s: &str| integer(parse_number(s)).unwrap_or(-1);
        let ok = |value: Value| Ok(Some(Reply::json(200, &value)));
        let done = || Ok(Some(Reply::json(200, &json!({ "ok": true }))));
        match (method, parts) {
            (Get, ["data"]) => {
                let db = self.db();
                let mut data = r::all_data(&db)?;
                data.insert("backup".into(), r::backup_status(&db, &self.backup_dir)?);
                data.insert("problem".into(), problem().clone().into());
                data.insert("version".into(), env!("CARGO_PKG_VERSION").into());
                data.insert("canQuit".into(), self.on_quit.is_some().into());
                data.insert("canUpdate".into(), self.exe.is_some().into());
                ok(data.into())
            }
            (Get, ["update"]) if self.exe.is_some() => ok(update::check()?),
            (Post, ["update"]) if self.exe.is_some() => ok(self.update()?),
            (Get, ["photos", p, "history"]) => ok(r::photo_history(&self.db(), id(p))?),
            (Put, ["photos", p, "thumbnail"]) => ok(r::set_thumbnail(&self.db(), id(p), input.get("data"))?.into()),
            (Delete, ["photos", p, "thumbnail"]) => ok(r::delete_thumbnail(&self.db(), id(p))?.into()),
            (Get, ["photos", p, "thumbnail"]) => Ok(Some(match r::thumbnail(&self.db(), id(p))? {
                Some(body) => Reply {
                    status: 200,
                    headers: vec![("Content-Type", "image/jpeg"), ("Cache-Control", "no-cache")],
                    body,
                },
                None => Reply::empty(404),
            })),
            (Post, ["photos"]) => {
                let made = folders::create_photos(&self.db(), std::slice::from_ref(input), &self.photos_dir);
                // For a single photo there is no row to point at.
                let photo = made.map_err(|e| match e {
                    Error::Row(_, inner) => *inner,
                    other => other,
                })?;
                ok(photo.into_iter().next().map_or(Value::Null, Value::from))
            }
            (Post, ["photos", "batch"]) => {
                let photos = folders::create_photos(&self.db(), &list(input)?, &self.photos_dir)?;
                ok(photos.into_iter().map(Value::from).collect())
            }
            (Put, ["photos", "batch"]) => ok(r::update_photos(&self.db(), &list(input)?)?.into()),
            (Get, ["photos", p, "folder"]) => ok(folders::contents(&self.db(), id(p))?),
            (Post, ["photos", p, "folder"]) => ok(folders::create(&self.db(), id(p), &self.photos_dir)?.into()),
            (Post, ["photos", p, "folder", "open"]) => {
                folders::open(&self.db(), id(p))?;
                done()
            }
            (Put, ["photos", p]) => ok(r::update_photo(&self.db(), id(p), input)?.into()),
            (Post, ["sizes"]) => {
                r::create_size(&self.db(), input)?;
                done()
            }
            (Delete, ["sizes", s]) => {
                r::delete_size(&self.db(), id(s))?;
                done()
            }
            (Post, ["caps"]) => {
                r::create_cap(&self.db(), input)?;
                done()
            }
            (Delete, ["caps", c]) => {
                r::delete_cap(&self.db(), id(c))?;
                done()
            }
            (Post, ["photos", p, "prints"]) => ok(r::create_prints(&self.db(), id(p), input)?.into()),
            (Put, ["prints", p]) => ok(r::update_print(&self.db(), id(p), input)?.into()),
            (Post, ["prints", p, "reprint"]) => ok(r::reprint(&self.db(), id(p), input)?.into()),
            (Get, ["prints", p, "history"]) => ok(r::print_history(&self.db(), id(p))?),
            (Put, ["settings"]) => ok(r::update_settings(&self.db(), input)?),
            (Post, ["backup"]) => {
                let file = r::backup(&self.db(), &self.backup_dir, false)?;
                *problem() = None;
                ok(json!({ "file": file.to_string_lossy() }))
            }
            (Get, ["backups"]) => ok(r::list_backups(&self.db(), &self.backup_dir)?.into()),
            (Post, ["restore"]) => ok(r::restore(&self.db(), &self.backup_dir, input)?),
            (Get, ["export.csv"]) => {
                let lang = query.split('&').find_map(|pair| pair.strip_prefix("lang=")).unwrap_or("");
                Ok(Some(Reply {
                    status: 200,
                    headers: vec![
                        ("Content-Type", "text/csv; charset=utf-8"),
                        ("Content-Disposition", "attachment; filename=registry.csv"),
                    ],
                    body: r::export_csv(&self.db(), lang)?.into_bytes(),
                }))
            }
            _ => Ok(None),
        }
    }

    /// Downloads and checks the new version, backs up, then swaps the program.
    fn update(&self) -> Result<Value> {
        static BUSY: Mutex<()> = Mutex::new(());
        let Some(exe) = &self.exe else { return Err(Error::Rule("invalid_value".into())) };
        let _one = BUSY.try_lock().map_err(|_| Error::Rule("update_busy".into()))?;
        let staged = update::stage(exe)?;
        r::backup(&self.db(), &self.backup_dir, false).map_err(|e| Error::Explained("update_backup".into(), e.to_string()))?;
        update::swap(exe, &staged)?;
        log(&format!("Updated to {}", staged.version));
        Ok(json!({ "version": staged.version }))
    }

    fn respond_to(&self, request: &mut Request) -> Reply {
        let method = request.method().clone();
        let url = request.url().to_string();
        let (path, query) = url.split_once('?').unwrap_or((&url, ""));
        let content_type = header(request, "Content-Type").unwrap_or_default();

        // Refuse anything that another website could send through the browser.
        if !local_host(&header(request, "Host").unwrap_or_default()) {
            return Reply::empty(403);
        }
        // As in the Node version, HEAD is not GET here: it needs the content type too.
        let reading = method == Method::Get || (method == Method::Head && content_type.starts_with("application/json"));
        if !reading && !content_type.starts_with("application/json") {
            return Reply::empty(415);
        }

        let parts: Vec<&str> = path.strip_prefix("/api/").map(|p| p.split('/').filter(|s| !s.is_empty()).collect()).unwrap_or_default();
        let thumbnail = matches!(parts[..], ["photos", _, "thumbnail"]);
        let new_photo = method == Method::Post && parts == ["photos"];
        // Many new photos arrive with their small pictures in one piece.
        let limit: u64 = match parts[..] {
            ["photos", "batch"] if method == Method::Post => 256 * 1024 * 1024,
            ["photos", "batch"] => 5 * 1024 * 1024,
            _ if thumbnail || new_photo => 1024 * 1024,
            _ => 100 * 1024,
        };
        let mut raw = Vec::new();
        if !reading {
            let reader = request.as_reader();
            if reader.take(limit + 1).read_to_end(&mut raw).is_err() {
                return Reply::empty(400);
            }
            if raw.len() as u64 > limit {
                let _ = io::copy(reader, &mut io::sink());
                let code = if thumbnail || new_photo { "invalid_image" } else { "too_large" };
                return Reply::json(413, &json!({ "error": code }));
            }
        }
        let unreadable = || failure(&method, path, &Error::Other("the request is not readable JSON".into()));
        let input = match raw.iter().find(|c| !c.is_ascii_whitespace()) {
            None => Input::new(),
            Some(b'{' | b'[') => match serde_json::from_slice(&raw) {
                Ok(Value::Object(input)) => input,
                Ok(_) => Input::new(),
                Err(_) => return unreadable(),
            },
            Some(_) => return unreadable(),
        };

        if path == "/api/quit" && method == Method::Post && self.on_quit.is_some() {
            return Reply::json(200, &json!({ "ok": true }));
        }

        if path.starts_with("/api/") {
            let get = if method == Method::Head { Method::Get } else { method.clone() };
            match self.api(&get, &parts, query, &input) {
                Ok(Some(reply)) => reply,
                Ok(None) => Reply::empty(404),
                Err(e) => failure(&method, path, &e),
            }
        } else if reading {
            screen(path)
        } else {
            Reply::empty(404)
        }
    }

    fn handle(&self, mut request: Request) {
        let quitting = request.method() == &Method::Post && request.url() == "/api/quit";
        let updating = request.method() == &Method::Post && request.url() == "/api/update";
        let reply = catch_unwind(AssertUnwindSafe(|| self.respond_to(&mut request))).unwrap_or_else(|panic| {
            // A transaction cut short must not stay open for the next request.
            let db = self.db();
            if !db.is_autocommit() {
                let _ = db.execute_batch("ROLLBACK");
            }
            let said = panic.downcast_ref::<String>().map(String::as_str).or_else(|| panic.downcast_ref::<&str>().copied());
            failure(request.method(), request.url(), &Error::Other(format!("crash: {}", said.unwrap_or("unknown"))))
        });
        let status = reply.status;
        let mut response = Response::from_data(reply.body).with_status_code(status).with_chunked_threshold(usize::MAX);
        for (name, value) in reply.headers {
            if let Ok(h) = Header::from_bytes(name, value) {
                response.add_header(h);
            }
        }
        let _ = request.respond(response);
        if quitting && status == 200 {
            if let Some(quit) = &self.on_quit {
                quit();
            }
        }
        if updating && status == 200 {
            // The new program is waiting for the port. No change is cut short while the database is held.
            thread::sleep(Duration::from_millis(300));
            let _db = self.db();
            std::process::exit(0);
        }
    }
}

/// The photos of a request that saves several at once.
fn list(input: &Input) -> Result<Vec<Input>> {
    let rows = input.get("photos").and_then(Value::as_array).filter(|rows| !rows.is_empty());
    rows.and_then(|rows| rows.iter().map(|row| row.as_object().cloned()).collect())
        .ok_or_else(|| Error::Rule("invalid_value".into()))
}

/// What the screens are told when something is refused or goes wrong.
fn failure(method: &Method, path: &str, error: &Error) -> Reply {
    let (error, row) = match error {
        Error::Row(row, inner) => (&**inner, Some(*row)),
        other => (other, None),
    };
    let (status, detail) = match error {
        Error::Rule(_) => (400, None),
        Error::Explained(_, detail) => (400, Some(detail.clone())),
        _ => (500, Some(error.to_string())),
    };
    let mut body = json!({ "error": error.code() });
    if let Some(row) = row {
        body["row"] = row.into();
    }
    if let Some(detail) = detail {
        log(&format!("{method} {path}: {} ({detail})", error.code()));
        body["detail"] = detail.into();
    }
    Reply::json(status, &body)
}

fn screen(path: &str) -> Reply {
    let name = match path.trim_start_matches('/') {
        "" => "index.html",
        name => name,
    };
    // Only files that were built into the program can be found.
    let Some(file) = SCREENS.get_file(name) else {
        return Reply::empty(404);
    };
    let kind = match name.rsplit('.').next() {
        Some("html") => "text/html; charset=utf-8",
        Some("js") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("ico") => "image/x-icon",
        _ => "application/octet-stream",
    };
    // Checked every time, so a newer program never shows the screens of an older one.
    Reply { status: 200, headers: vec![("Content-Type", kind), ("Cache-Control", "no-cache")], body: file.contents().to_vec() }
}

/// A failure that happened on its own, such as the automatic backup, for the screens to show.
pub fn problem() -> MutexGuard<'static, Option<String>> {
    static PROBLEM: Mutex<Option<String>> = Mutex::new(None);
    PROBLEM.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Where messages go: there is no window to show them in.
static LOG: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();

pub fn log_to(file: PathBuf) {
    let _ = LOG.set(file);
}

pub fn log(message: &str) {
    use std::io::Write;
    let message = format!("{} {message}", crate::registry::now());
    println!("{message}");
    if let Some(path) = LOG.get() {
        if let Ok(mut file) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
            let _ = writeln!(file, "{message}");
        }
    }
}

/// Answers requests until the program ends.
pub fn serve(app: Arc<App>, server: Arc<Server>) {
    for _ in 0..4 {
        let (app, server) = (app.clone(), server.clone());
        thread::spawn(move || {
            for request in server.incoming_requests() {
                app.handle(request);
            }
        });
    }
}
