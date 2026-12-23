//! Keeps the studio's Google Sheet in step with the register. The register is the master copy:
//! rows are sent one way, to a small script bound to the sheet (see client/src/sheet-script.js).

use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use rusqlite::Connection;
use serde_json::{Map, Value, json};

use crate::db::{Row, rows};
use crate::error::fail;
use crate::registry::{now, setting};
use crate::{Error, Result, input};

fn get<'a>(row: &'a Row, key: &str) -> &'a str {
    row.get(key).and_then(Value::as_str).unwrap_or("")
}

fn code3(row: &Row) -> String {
    format!("{:03}", row.get("code").and_then(Value::as_i64).unwrap_or(0))
}

/// The exact words the sheet uses.
fn status_word(status: &str) -> Value {
    match status {
        "available" => "Disponibil".into(),
        "reserved" => "Rezervat".into(),
        "sold" => "Vândut".into(),
        "retired" => "Retras-Deteriorat".into(),
        _ => Value::Null,
    }
}

/// The rows of the two data tabs, in the sheet's column order (from column B).
pub fn sheet_rows(db: &Connection) -> Result<Row> {
    let verify_url = setting(db, "verify_url")?;
    let all = rows(
        db,
        "SELECT p.*, ph.code, ph.title, ph.series, ph.le_cap, ph.ap_count, s.name AS size, s.dimensions
         FROM prints p JOIN photos ph ON ph.id = p.photo_id JOIN sizes s ON s.id = p.size_id
         ORDER BY ph.code, p.kind, p.number",
        [],
    )?;
    let prints: Vec<Value> = all
        .iter()
        .filter(|p| get(p, "status") != "void")
        .map(|p| {
            let serial = get(p, "serial");
            let dimensions = get(p, "dimensions");
            let price = match &p["price"] {
                Value::Null => "".into(),
                price => price.clone(),
            };
            json!([
                serial,
                code3(p),
                p["title"],
                p["series"],
                p["kind"],
                // "01/25" as in the serial; older serials and open editions end in the number itself.
                serial.rsplit('-').next(),
                if dimensions.is_empty() { get(p, "size") } else { dimensions },
                p["paper"],
                if get(p, "kind") == "AP" && get(p, "status") == "available" { "AP".into() } else { status_word(get(p, "status")) },
                price,
                p["sold_date"],
                p["order_id"],
                p["country"],
                p["hologram"],
                if verify_url.is_empty() { String::new() } else { format!("{verify_url}{serial}") },
                p["coa_note"],
            ])
        })
        .collect();
    let photos: Vec<Value> = rows(db, "SELECT * FROM photos ORDER BY code", [])?
        .iter()
        .map(|p| {
            let rights = get(p, "rights_notes");
            let limited = input::truthy(p.get("le_cap"));
            json!([
                code3(p),
                p["title"],
                p["series"],
                input::raw_text(p.get("year")),
                p["location"],
                if !rights.is_empty() { rights } else if input::truthy(p.get("public_space")) { "Spațiu public" } else { "" },
                p["raw_file"],
                if p["le_cap"].is_null() { "".into() } else { p["le_cap"].clone() },
                if limited { p["ap_count"].clone() } else { "".into() },
                if input::truthy(p.get("has_oe")) { "Da" } else { "Nu" },
                match get(p, "site_status") {
                    "published" => "Publicat",
                    "archived" => "Arhivat",
                    _ => "Draft",
                },
            ])
        })
        .collect();
    // Prints marked as mistakes are taken out of the sheet again.
    let removed: Vec<Value> = all.iter().filter(|p| get(p, "status") == "void").map(|p| p["serial"].clone()).collect();
    let mut out = Map::new();
    out.insert("prints".into(), prints.into());
    out.insert("removed".into(), removed.into());
    out.insert("photos".into(), photos.into());
    Ok(out)
}

/// Sends the rows to the script and returns its answer.
pub fn post(url: &str, body: &str) -> Value {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(120)))
        .http_status_as_error(false)
        .build()
        .into();
    let response = agent.post(url).header("content-type", "text/plain;charset=utf-8").send(body);
    let Ok(mut response) = response else {
        return json!({ "ok": false, "error": "unreachable" });
    };
    // A sign-in page instead of JSON means the script was not shared with "Anyone".
    response
        .body_mut()
        .read_to_string()
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_else(|| json!({ "ok": false, "error": "denied" }))
}

#[derive(Clone, Default)]
pub struct Status {
    pub at: Option<String>,
    pub error: Option<String>,
    pub detail: String,
}

impl Status {
    pub fn json(&self) -> Value {
        json!({ "at": self.at, "error": self.error, "detail": self.detail })
    }
}

type Send_ = Box<dyn Fn(&str, &str) -> Value + Send + Sync>;

#[derive(Default)]
struct State {
    /// When a change that is still waiting should be sent.
    due: Option<Instant>,
    status: Status,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

pub struct Sheet {
    db: Arc<Mutex<Connection>>,
    send: Send_,
    delay: Duration,
    state: Mutex<State>,
    wake: Condvar,
    /// One send at a time, each with the data as it is when it starts.
    sending: Mutex<()>,
}

impl Sheet {
    pub fn new(db: Arc<Mutex<Connection>>) -> Arc<Self> {
        Self::with(db, Box::new(post), Duration::from_millis(1500))
    }

    pub fn with(db: Arc<Mutex<Connection>>, send: Send_, delay: Duration) -> Arc<Self> {
        let sheet = Arc::new(Sheet {
            db,
            send,
            delay,
            state: Mutex::default(),
            wake: Condvar::new(),
            sending: Mutex::new(()),
        });
        let worker = sheet.clone();
        std::thread::spawn(move || worker.wait_for_changes());
        sheet
    }

    fn wait_for_changes(&self) {
        loop {
            let mut state = lock(&self.state);
            loop {
                match state.due {
                    None => state = self.wake.wait(state).unwrap_or_else(PoisonError::into_inner),
                    Some(due) => match due.checked_duration_since(Instant::now()) {
                        Some(left) if !left.is_zero() => {
                            state = self.wake.wait_timeout(state, left).unwrap_or_else(PoisonError::into_inner).0;
                        }
                        _ => break,
                    },
                }
            }
            drop(state);
            let _turn = lock(&self.sending);
            // It may have been flushed, or pushed further back, while waiting for the turn.
            let due = lock(&self.state).due.take_if(|due| *due <= Instant::now());
            if due.is_some() {
                self.run();
            }
        }
    }

    fn push(&self, last: &Status) -> Result<Status> {
        let (url, body) = {
            let db = lock(&self.db);
            let url = setting(&db, "sheet_url")?;
            if url.is_empty() {
                return Ok(Status { error: Some("sheet_missing".into()), ..Status::default() });
            }
            let mut body = Map::new();
            body.insert("key".into(), setting(&db, "sheet_key")?.into());
            body.extend(sheet_rows(&db)?);
            (url, Value::Object(body).to_string())
        };
        // The database is free while waiting for Google.
        let reply = (self.send)(&url, &body);
        if input::truthy(reply.get("ok")) {
            return Ok(Status { at: Some(now()), ..Status::default() });
        }
        let error = reply.get("error");
        let known = match error.and_then(Value::as_str) {
            Some("unreachable") => Some("sheet_unreachable"),
            Some("denied") => Some("sheet_denied"),
            Some("key") => Some("sheet_key"),
            _ => None,
        };
        Ok(Status {
            at: last.at.clone(),
            error: Some(known.unwrap_or("sheet_failed").into()),
            detail: if known.is_some() { String::new() } else { input::raw_text(error) },
        })
    }

    /// Must be called while holding `sending`.
    fn run(&self) -> Status {
        let last = self.status();
        let status = self.push(&last).unwrap_or_else(|e| Status {
            at: last.at.clone(),
            error: Some("sheet_failed".into()),
            detail: e.to_string(),
        });
        lock(&self.state).status = status.clone();
        status
    }

    pub fn status(&self) -> Status {
        lock(&self.state).status.clone()
    }

    pub fn send_now(&self) -> Result<Value> {
        let _turn = lock(&self.sending);
        let result = self.run();
        match &result.error {
            Some(code) => fail(code),
            None => Ok(result.json()),
        }
    }

    /// Called after a change; several quick changes become one send.
    pub fn changed(&self) -> Result<()> {
        let auto = setting(&lock(&self.db), "sheet_auto").map_err(|e| Error::Other(e.to_string()))?;
        if auto == "1" {
            lock(&self.state).due = Some(Instant::now() + self.delay);
            self.wake.notify_all();
        }
        Ok(())
    }

    /// Sends now what is still waiting to be sent; used before the app closes.
    pub fn flush(&self) {
        let _turn = lock(&self.sending);
        let due = lock(&self.state).due.take();
        if due.is_some() {
            self.run();
        }
    }
}
