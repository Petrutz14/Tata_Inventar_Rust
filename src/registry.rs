//! The registry's rules. Records are passed around as JSON objects, as the screens see them.

use std::fs;
use std::path::{Path, PathBuf, absolute};
use std::sync::atomic::{AtomicU32, Ordering};

use chrono::{DateTime, Local, NaiveDate, SecondsFormat, Utc};
use rusqlite::{Connection, params, params_from_iter, types::Value as Sql};
use serde_json::{Map, Value, json};

use crate::db::{self, Row, rows, transaction, vacuum_into};
use crate::error::fail;
use crate::input::{self, Input, integer, json_number, or, text, truthy};
use crate::{Error, Result};

pub fn now() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}

fn str_of<'a>(row: &'a Row, key: &str) -> &'a str {
    row.get(key).and_then(Value::as_str).unwrap_or("")
}

fn int_of(row: &Row, key: &str) -> i64 {
    row.get(key).and_then(Value::as_i64).unwrap_or(0)
}

fn sql(value: &Value) -> Sql {
    match value {
        Value::Null => Sql::Null,
        Value::Bool(b) => Sql::Integer(i64::from(*b)),
        Value::Number(n) => n.as_i64().map_or_else(|| Sql::Real(n.as_f64().unwrap_or(0.0)), Sql::Integer),
        Value::String(s) => Sql::Text(s.clone()),
        other => Sql::Text(other.to_string()),
    }
}

fn one(db: &Connection, query: &str, id: i64) -> Result<Row> {
    rows(db, query, [id])?.into_iter().next().ok_or_else(|| Error::Rule("not_found".into()))
}

fn exists(db: &Connection, query: &str, params: impl rusqlite::Params) -> Result<bool> {
    Ok(!rows(db, query, params)?.is_empty())
}

pub fn settings(db: &Connection) -> Result<Row> {
    let mut found: Row = rows(db, "SELECT key, value FROM settings", [])?
        .into_iter()
        .map(|r| (str_of(&r, "key").to_string(), r["value"].clone()))
        .collect();
    // Not stored until it is changed, so registries and backups made before it stay as they are.
    found.entry("initials").or_insert_with(|| "PA".into());
    found.entry("backup_auto").or_insert_with(|| "open_close".into());
    found.entry("backup_keep").or_insert_with(|| "30".into());
    found.entry("use_buyer").or_insert_with(|| "0".into());
    found.entry("use_location").or_insert_with(|| "0".into());
    Ok(found)
}

pub fn setting(db: &Connection, key: &str) -> Result<String> {
    Ok(str_of(&settings(db)?, key).to_string())
}

fn set_setting(db: &Connection, key: &str, value: &str) -> Result<()> {
    db.execute("UPDATE settings SET value = ?1 WHERE key = ?2", [value, key])?;
    Ok(())
}

pub fn update_settings(db: &Connection, input: &Input) -> Result<Value> {
    transaction(db, || {
        if let Some(value) = input.get("initials") {
            // Goes into serials, folder names and the verification link.
            let initials = text(Some(value)).to_ascii_uppercase();
            if initials.is_empty() || initials.len() > 6 || !initials.bytes().all(|b| b.is_ascii_alphanumeric()) {
                return fail("invalid_value");
            }
            db.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('initials', ?1)", [initials])?;
        }
        if let Some(value) = input.get("ap_limit") {
            match integer(input::number(Some(value))) {
                Some(n) if n >= 0 => set_setting(db, "ap_limit", &n.to_string())?,
                _ => return fail("invalid_number"),
            }
        }
        if let Some(value) = input.get("csv_separator") {
            match value.as_str() {
                Some(sep @ (";" | ",")) => set_setting(db, "csv_separator", sep)?,
                _ => return fail("invalid_value"),
            }
        }
        if let Some(value) = input.get("backup_auto") {
            match value.as_str() {
                Some(mode @ ("open_close" | "hourly" | "daily" | "weekly" | "off")) => {
                    db.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('backup_auto', ?1)", [mode])?;
                }
                _ => return fail("invalid_value"),
            }
        }
        if let Some(value) = input.get("backup_keep") {
            match integer(input::number(Some(value))) {
                Some(n) if (3..=365).contains(&n) => {
                    db.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('backup_keep', ?1)", [n.to_string()])?;
                }
                _ => return fail("invalid_number"),
            }
        }
        // The optional fields of a print. Switching one off only hides it.
        for key in ["use_buyer", "use_location"] {
            if let Some(value) = input.get(key) {
                match value.as_str() {
                    Some(on @ ("0" | "1")) => {
                        db.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?1, ?2)", [key, on])?;
                    }
                    _ => return fail("invalid_value"),
                }
            }
        }
        if let Some(value) = input.get("backup_dir") {
            let dir = text(Some(value));
            if !dir.is_empty() && !Path::new(&dir).exists() {
                return fail("folder_missing");
            }
            set_setting(db, "backup_dir", &dir)?;
        }
        if let Some(value) = input.get("archive_dir") {
            let dir = text(Some(value));
            if !dir.is_empty() && !(Path::new(&dir).has_root() && Path::new(&dir).exists()) {
                return fail("folder_missing");
            }
            set_setting(db, "archive_dir", &dir)?;
        }
        if let Some(value) = input.get("verify_url") {
            let url = text(Some(value));
            let lower = url.to_ascii_lowercase();
            if !url.is_empty() && !(lower.starts_with("http://") || lower.starts_with("https://")) {
                return fail("invalid_value");
            }
            set_setting(db, "verify_url", &url)?;
        }
        Ok(Value::Object(settings(db)?))
    })
}

pub fn photo(db: &Connection, id: i64) -> Result<Row> {
    one(db, "SELECT * FROM photos WHERE id = ?1", id)
}

fn print_count(db: &Connection, photo_id: i64, kind: Option<&str>) -> Result<i64> {
    Ok(db.query_row(
        "SELECT COUNT(*) FROM prints WHERE photo_id = ?1 AND (?2 IS NULL OR kind = ?2)",
        params![photo_id, kind],
        |r| r.get(0),
    )?)
}

/// '' or a real calendar day as YYYY-MM-DD.
fn day(value: Option<&Value>) -> Result<String> {
    let s = text(value);
    if s.is_empty() || (is_date_shape(&s) && NaiveDate::parse_from_str(&s, "%Y-%m-%d").is_ok()) {
        Ok(s)
    } else {
        fail("invalid_date")
    }
}

fn is_date_shape(s: &str) -> bool {
    s.len() == 10 && s.bytes().enumerate().all(|(i, c)| if i == 4 || i == 7 { c == b'-' } else { c.is_ascii_digit() })
}

fn positive_int(value: Option<&Value>) -> Result<i64> {
    match integer(input::number(value)) {
        Some(n) if n >= 1 => Ok(n),
        _ => fail("invalid_number"),
    }
}

/// The photo's columns, checked and in the order the Node version writes them.
fn photo_fields(input: &Input, default_ap: &Value) -> Result<Row> {
    let title = text(input.get("title"));
    if title.is_empty() {
        return fail("title_required");
    }
    let taken_date = day(input.get("taken_date"))?;
    // A full date decides the year, so the two can never disagree.
    let year = if taken_date.is_empty() { input::number(input.get("year")) } else { input::parse_number(&taken_date[..4]) };
    let year = match integer(year) {
        Some(y) if (1900..=2100).contains(&y) => y,
        _ => return fail("invalid_year"),
    };
    // No number of copies (or 0) means the photo has no limited edition.
    let le_cap = input.get("le_cap");
    let le_cap = if input::blank(le_cap) || input::number(le_cap) == 0.0 { Value::Null } else { positive_int(le_cap)?.into() };
    let ap = input.get("ap_count");
    let ap_count = match integer(input::number(if input::blank(ap) { Some(default_ap) } else { ap })) {
        Some(n) if n >= 0 => n,
        _ => return fail("invalid_number"),
    };
    let draft = Value::from("draft");
    let site_status = or(input.get("site_status"), &draft);
    if !matches!(site_status.as_str(), Some("draft" | "published" | "archived")) {
        return fail("invalid_value");
    }
    let fields = json!({
        "title": title,
        "series": text(input.get("series")),
        "year": year,
        "taken_date": taken_date,
        "location": text(input.get("location")),
        "public_space": i64::from(truthy(input.get("public_space"))),
        "folder": text(input.get("folder")),
        "notes": text(input.get("notes")),
        "le_cap": le_cap,
        "ap_count": ap_count,
        "has_oe": i64::from(truthy(input.get("has_oe"))),
        "raw_file": text(input.get("raw_file")),
        "rights_notes": text(input.get("rights_notes")),
        "site_status": site_status,
    });
    match fields {
        Value::Object(fields) => Ok(fields),
        _ => unreachable!(),
    }
}

fn changes_between<'a>(before: &Row, after: &Row, fields: impl Iterator<Item = &'a String>) -> Vec<Value> {
    fields
        .filter(|f| before.get(*f) != after.get(*f))
        .map(|f| json!({ "field": f, "from": before.get(f), "to": after.get(f) }))
        .collect()
}

fn stored(changes: &[Value]) -> String {
    if changes.is_empty() { String::new() } else { Value::from(changes.to_vec()).to_string() }
}

fn parse_changes(mut events: Vec<Row>) -> Value {
    for event in &mut events {
        let changes = str_of(event, "changes");
        let parsed = if changes.is_empty() { json!([]) } else { serde_json::from_str(changes).unwrap_or(json!([])) };
        event.insert("changes".into(), parsed);
    }
    events.into_iter().map(Value::Object).collect()
}

pub fn add_photo_event(db: &Connection, photo_id: i64, kind: &str, changes: &[Value]) -> Result<()> {
    db.execute(
        "INSERT INTO photo_events (photo_id, type, changes, at) VALUES (?1, ?2, ?3, ?4)",
        params![photo_id, kind, stored(changes), now()],
    )?;
    Ok(())
}

pub fn photo_history(db: &Connection, id: i64) -> Result<Value> {
    Ok(parse_changes(rows(db, "SELECT type, changes, at FROM photo_events WHERE photo_id = ?1 ORDER BY id", [id])?))
}

pub fn create_photo(db: &Connection, input: &Input) -> Result<Row> {
    transaction(db, || add_photo(db, input))
}

/// For use inside a transaction.
pub fn add_photo(db: &Connection, input: &Input) -> Result<Row> {
        let thumbnail = input.get("thumbnail");
        let picture = if truthy(thumbnail) { Some(jpeg(thumbnail)?) } else { None };
        let settings = settings(db)?;
        let fields = photo_fields(input, &settings["ap_limit"])?;
        let code = integer(input::number(settings.get("next_code"))).unwrap_or(1);
        let names: Vec<&str> = fields.keys().map(String::as_str).collect();
        let query = format!("INSERT INTO photos (code, {}) VALUES (?{})", names.join(", "), ", ?".repeat(names.len()));
        db.execute(&query, params_from_iter(std::iter::once(Sql::Integer(code)).chain(fields.values().map(sql))))?;
        let id = db.last_insert_rowid();
        set_setting(db, "next_code", &(code + 1).to_string())?;
        add_photo_event(db, id, "created", &[])?;
        if let Some(picture) = &picture {
            store_thumbnail(db, id, picture)?;
        }
        photo(db, id)
}

pub fn update_photo(db: &Connection, id: i64, input: &Input) -> Result<Row> {
    transaction(db, || change_photo(db, id, input))
}

/// Several photos at once: all the changes or, if one is refused, none.
pub fn update_photos(db: &Connection, inputs: &[Input]) -> Result<Vec<Value>> {
    transaction(db, || {
        inputs
            .iter()
            .enumerate()
            .map(|(row, input)| {
                let id = integer(input::number(input.get("id"))).unwrap_or(-1);
                change_photo(db, id, input).map(Value::Object).map_err(|e| Error::Row(row, Box::new(e)))
            })
            .collect()
    })
}

fn change_photo(db: &Connection, id: i64, input: &Input) -> Result<Row> {
        let old = photo(db, id)?;
        let mut merged = old.clone();
        merged.extend(input.iter().map(|(k, v)| (k.clone(), v.clone())));
        let mut next = photo_fields(&merged, &old["ap_count"])?;
        let archived = match input.get("archived") {
            Some(value) => Value::from(i64::from(truthy(Some(value)))),
            None => old["archived"].clone(),
        };
        // The year and the size of a run are part of serials that may already be on paper.
        if next["year"] != old["year"] && print_count(db, id, None)? > 0 {
            return fail("photo_locked");
        }
        if next["le_cap"] != old["le_cap"] && print_count(db, id, Some("LE"))? > 0 {
            return fail("cap_locked");
        }
        if next["ap_count"] != old["ap_count"] && print_count(db, id, Some("AP"))? > 0 {
            return fail("cap_locked");
        }
        if int_of(&next, "has_oe") == 0 && int_of(&old, "has_oe") != 0 && print_count(db, id, Some("OE"))? > 0 {
            return fail("has_prints");
        }
        next.insert("archived".into(), archived);
        let columns: Vec<String> = next.keys().map(|n| format!("{n} = ?")).collect();
        let query = format!("UPDATE photos SET {} WHERE id = ?", columns.join(", "));
        db.execute(&query, params_from_iter(next.values().map(sql).chain([Sql::Integer(id)])))?;
        let changes = changes_between(&old, &next, next.keys());
        if !changes.is_empty() {
            add_photo_event(db, id, "edited", &changes)?;
        }
        photo(db, id)
}

const MAX_THUMBNAIL: usize = 500_000;

/// The browser shrinks the picture first; this only accepts a small JPEG.
fn jpeg(base64: Option<&Value>) -> Result<Vec<u8>> {
    let data = input::base64(&input::raw_text(base64));
    if data.len() > MAX_THUMBNAIL || !data.starts_with(&[0xff, 0xd8, 0xff]) {
        return fail("invalid_image");
    }
    Ok(data)
}

fn store_thumbnail(db: &Connection, id: i64, data: &[u8]) -> Result<()> {
    db.execute("INSERT OR REPLACE INTO thumbnails (photo_id, data) VALUES (?1, ?2)", params![id, data])?;
    db.execute("UPDATE photos SET thumb_version = ?1 WHERE id = ?2", params![Utc::now().timestamp_millis(), id])?;
    add_photo_event(db, id, "thumbnail_set", &[])
}

pub fn set_thumbnail(db: &Connection, id: i64, base64: Option<&Value>) -> Result<Row> {
    let data = jpeg(base64)?;
    transaction(db, || {
        photo(db, id)?;
        store_thumbnail(db, id, &data)?;
        photo(db, id)
    })
}

pub fn delete_thumbnail(db: &Connection, id: i64) -> Result<Row> {
    transaction(db, || {
        photo(db, id)?;
        if db.execute("DELETE FROM thumbnails WHERE photo_id = ?1", [id])? > 0 {
            db.execute("UPDATE photos SET thumb_version = 0 WHERE id = ?1", [id])?;
            add_photo_event(db, id, "thumbnail_removed", &[])?;
        }
        photo(db, id)
    })
}

pub fn thumbnail(db: &Connection, id: i64) -> Result<Option<Vec<u8>>> {
    let mut statement = db.prepare("SELECT data FROM thumbnails WHERE photo_id = ?1")?;
    let mut found = statement.query([id])?;
    Ok(match found.next()? {
        Some(row) => Some(row.get(0)?),
        None => None,
    })
}

pub fn create_size(db: &Connection, input: &Input) -> Result<()> {
    let name = text(input.get("name")).to_uppercase();
    if !(1..=12).contains(&name.len()) || !name.bytes().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit()) {
        return fail("invalid_size_name");
    }
    if exists(db, "SELECT 1 FROM sizes WHERE name = ?1", [&name])? {
        return fail("duplicate");
    }
    db.execute("INSERT INTO sizes (name, dimensions) VALUES (?1, ?2)", [name, text(input.get("dimensions"))])?;
    Ok(())
}

pub fn delete_size(db: &Connection, id: i64) -> Result<()> {
    if exists(db, "SELECT 1 FROM prints WHERE size_id = ?1", [id])? {
        return fail("in_use");
    }
    db.execute("DELETE FROM sizes WHERE id = ?1", [id])?;
    Ok(())
}

pub fn create_cap(db: &Connection, input: &Input) -> Result<()> {
    let value = positive_int(input.get("value"))?;
    if exists(db, "SELECT 1 FROM cap_presets WHERE value = ?1", [value])? {
        return fail("duplicate");
    }
    db.execute("INSERT INTO cap_presets (value) VALUES (?1)", [value])?;
    Ok(())
}

pub fn delete_cap(db: &Connection, id: i64) -> Result<()> {
    db.execute("DELETE FROM cap_presets WHERE id = ?1", [id])?;
    Ok(())
}

fn add_event(db: &Connection, print_id: i64, kind: &str, note: &str, changes: &[Value]) -> Result<()> {
    db.execute(
        "INSERT INTO print_events (print_id, type, note, changes, at) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![print_id, kind, note, stored(changes), now()],
    )?;
    Ok(())
}

fn print(db: &Connection, id: i64) -> Result<Row> {
    one(db, "SELECT * FROM prints WHERE id = ?1", id)
}

fn has_size(db: &Connection, id: Option<i64>) -> Result<bool> {
    match id {
        Some(id) => exists(db, "SELECT 1 FROM sizes WHERE id = ?1", [id]),
        None => Ok(false),
    }
}

pub fn create_print(db: &Connection, photo_id: i64, input: &Input) -> Result<Row> {
    transaction(db, || add_print(db, photo_id, input))
}

/// Several prints of one kind at once: all of them or, if they do not fit, none.
pub fn create_prints(db: &Connection, photo_id: i64, input: &Input) -> Result<Vec<Value>> {
    let one = Value::from(1);
    let count = match integer(input::number(Some(or(input.get("count"), &one)))) {
        Some(n) if (1..=100).contains(&n) => n,
        _ => return fail("invalid_number"),
    };
    transaction(db, || (0..count).map(|_| add_print(db, photo_id, input).map(Value::Object)).collect())
}

fn add_print(db: &Connection, photo_id: i64, input: &Input) -> Result<Row> {
    let photo = photo(db, photo_id)?;
    if int_of(&photo, "archived") != 0 {
        return fail("photo_archived");
    }
    let kind = match input.get("kind").and_then(Value::as_str) {
        Some(kind @ ("LE" | "OE" | "AP")) => kind,
        _ => return fail("invalid_value"),
    };
    let (le_cap, ap_count) = (int_of(&photo, "le_cap"), int_of(&photo, "ap_count"));
    if kind == "LE" && le_cap == 0 {
        return fail("cap_required");
    }
    if kind == "AP" && le_cap == 0 {
        return fail("ap_only_limited");
    }
    if kind == "OE" && int_of(&photo, "has_oe") == 0 {
        return fail("no_open_edition");
    }
    let size_id = integer(input::number(input.get("size_id")));
    if !has_size(db, size_id)? {
        return fail("size_required");
    }

    // One run per photo and type, whatever the format. Every number ever issued counts.
    let last: i64 = db.query_row(
        "SELECT COALESCE(MAX(number), 0) FROM prints WHERE photo_id = ?1 AND kind = ?2",
        params![photo_id, kind],
        |r| r.get(0),
    )?;
    let number = last + 1;
    if kind == "LE" && number > le_cap {
        return fail("cap_reached");
    }
    if kind == "AP" && number > ap_count {
        return fail("ap_limit_reached");
    }

    let initials = setting(db, "initials")?;
    let serial = serial(&initials, int_of(&photo, "year"), int_of(&photo, "code"), kind, number, le_cap, ap_count);
    db.execute(
        "INSERT INTO prints (photo_id, size_id, kind, number, serial, paper) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![photo_id, size_id, kind, number, serial, text(input.get("paper"))],
    )?;
    let id = db.last_insert_rowid();
    add_event(db, id, "created", "", &[])?;
    print(db, id)
}

/// Same form as in client/src/serial.js: PA-26-014-LE-01/25, -AP-01/03, -OE-0001.
pub fn serial(initials: &str, year: i64, code: i64, kind: &str, number: i64, le_cap: i64, ap_count: i64) -> String {
    let head = format!("{initials}-{:02}-{code:03}-{kind}", year % 100);
    let out_of = |total: i64| {
        let width = total.to_string().len().max(2);
        format!("{head}-{number:0width$}/{total:0width$}")
    };
    match kind {
        "LE" => out_of(le_cap),
        "AP" => out_of(ap_count),
        _ => format!("{head}-{number:04}"),
    }
}

/// '' or null for no price, otherwise a sum in euros; a decimal comma is accepted.
fn price(value: Option<&Value>) -> Result<Value> {
    if input::blank(value) {
        return Ok(Value::Null);
    }
    let n = input::parse_number(&input::raw_text(value).replacen(',', ".", 1));
    if !n.is_finite() || n < 0.0 {
        return fail("invalid_number");
    }
    Ok(json_number((n * 100.0).round() / 100.0))
}

pub fn update_print(db: &Connection, id: i64, input: &Input) -> Result<Row> {
    transaction(db, || {
        let old = print(db, id)?;
        let old_status = str_of(&old, "status");
        let status = match or(input.get("status"), &old["status"]).as_str() {
            Some(s @ ("available" | "reserved" | "sold" | "retired" | "void")) => s.to_string(),
            _ => return fail("invalid_value"),
        };
        if status == "void" && old_status == "sold" {
            return fail("void_sold");
        }
        if old_status == "void" && !matches!(status.as_str(), "void" | "available") {
            return fail("print_void");
        }
        let kept = |key: &str| text(Some(or(input.get(key), &old[key])));
        let size_id = integer(input::number(Some(or(input.get("size_id"), &old["size_id"]))));
        let mut next = Map::new();
        next.insert("status".into(), status.clone().into());
        next.insert("size_id".into(), size_id.into());
        next.insert("paper".into(), kept("paper").into());
        next.insert("price".into(), price(input.get("price").or(old.get("price")))?);
        for key in ["sold_date", "order_id", "country", "hologram", "coa_note", "buyer", "kept_at"] {
            next.insert(key.into(), kept(key).into());
        }
        let reason = if status == "void" { kept("void_reason") } else { String::new() };
        next.insert("void_reason".into(), reason.clone().into());
        if !has_size(db, size_id)? {
            return fail("size_required");
        }
        let sold_date = str_of(&next, "sold_date");
        if !sold_date.is_empty() && !is_date_shape(sold_date) {
            return fail("invalid_value");
        }
        // A day that does not exist is refused; one stored earlier does not block other changes.
        if sold_date != str_of(&old, "sold_date") {
            day(Some(&Value::from(sold_date)))?;
        }
        if status == "void" && reason.is_empty() {
            return fail("reason_required");
        }
        let columns: Vec<String> = next.keys().map(|n| format!("{n} = ?")).collect();
        let query = format!("UPDATE prints SET {} WHERE id = ?", columns.join(", "));
        db.execute(&query, params_from_iter(next.values().map(sql).chain([Sql::Integer(id)])))?;

        let status_changed = status != old_status;
        // A new status carries the reason in its own entry, so it is not listed again as an edit.
        let fields = next.keys().filter(|n| *n != "status" && !(status_changed && *n == "void_reason"));
        let size_name = |size: &Value| -> Result<String> {
            let found = rows(db, "SELECT name FROM sizes WHERE id = ?1", [size.as_i64()])?;
            Ok(found.first().map_or(String::new(), |r| str_of(r, "name").to_string()))
        };
        let mut changes = changes_between(&old, &next, fields);
        for change in &mut changes {
            if change["field"] == "size_id" {
                *change = json!({ "field": "size_id", "from": size_name(&change["from"])?, "to": size_name(&change["to"])? });
            }
        }
        if status_changed {
            add_event(db, id, &status, &reason, &[])?;
        }
        if !changes.is_empty() {
            add_event(db, id, "edited", "", &changes)?;
        }
        print(db, id)
    })
}

/// Replaces a damaged copy. The number and serial stay; only the history grows.
pub fn reprint(db: &Connection, id: i64, input: &Input) -> Result<Row> {
    transaction(db, || {
        let old = print(db, id)?;
        if str_of(&old, "status") == "void" {
            return fail("print_void");
        }
        add_event(db, id, "damaged", &text(input.get("note")), &[])?;
        add_event(db, id, "reprinted", "", &[])?;
        if str_of(&old, "status") == "retired" {
            db.execute("UPDATE prints SET status = 'available' WHERE id = ?1", [id])?;
        }
        print(db, id)
    })
}

pub fn print_history(db: &Connection, id: i64) -> Result<Value> {
    Ok(parse_changes(rows(db, "SELECT type, note, changes, at FROM print_events WHERE print_id = ?1 ORDER BY id", [id])?))
}

pub fn all_data(db: &Connection) -> Result<Row> {
    let all = |query: &str| -> Result<Value> { Ok(rows(db, query, [])?.into_iter().map(Value::Object).collect()) };
    let mut data = Map::new();
    data.insert("photos".into(), all("SELECT * FROM photos ORDER BY code")?);
    data.insert("sizes".into(), all("SELECT * FROM sizes ORDER BY name")?);
    data.insert("caps".into(), all("SELECT * FROM cap_presets ORDER BY value")?);
    data.insert("prints".into(), all("SELECT * FROM prints ORDER BY photo_id, kind, number")?);
    data.insert("settings".into(), settings(db)?.into());
    Ok(data)
}

const CSV_HEADERS: [[&str; 15]; 2] = [
    ["Serie de identificare", "Cod", "Titlu", "Serie", "Format", "Tip ediție", "Status", "Hârtie și tehnică", "Preț EUR", "Data vânzării", "ID comandă", "Țară livrare", "Nr. hologramă", "Note COA", "Motiv anulare"],
    ["Serial", "Code", "Title", "Series", "Size", "Edition type", "Status", "Paper and technique", "Price EUR", "Date sold", "Order ID", "Delivery country", "Hologram no.", "COA notes", "Mistake reason"],
];

fn csv_status(english: bool, status: &str) -> &str {
    let (ro, en) = match status {
        "available" => ("Disponibil", "Available"),
        "reserved" => ("Rezervat", "Reserved"),
        "sold" => ("Vândut", "Sold"),
        "retired" => ("Retras/Deteriorat", "Retired/Damaged"),
        "void" => ("Creat din greșeală", "Created by mistake"),
        other => (other, other),
    };
    if english { en } else { ro }
}

pub fn export_csv(db: &Connection, lang: &str) -> Result<String> {
    let english = lang == "en";
    let separator = setting(db, "csv_separator")?;
    let cell = |value: &Value| {
        let mut s = input::raw_text(Some(value));
        // Stop spreadsheets from running it as a formula.
        if s.starts_with(['=', '+', '-', '@', '\t', '\r']) {
            s.insert(0, '\'');
        }
        format!("\"{}\"", s.replace('"', "\"\""))
    };
    let line = |values: &[Value]| values.iter().map(cell).collect::<Vec<_>>().join(&separator);
    let mut header: Vec<Value> = CSV_HEADERS[usize::from(english)].iter().map(|h| Value::from(*h)).collect();
    let mut optional = Vec::new();
    for (switch, column, ro, en) in [("use_buyer", "buyer", "Cumpărător", "Buyer"), ("use_location", "kept_at", "Unde se află", "Where it is")] {
        if setting(db, switch)? == "1" {
            header.push(if english { en } else { ro }.into());
            optional.push(column);
        }
    }
    let mut lines = vec![line(&header)];
    let found = rows(
        db,
        "SELECT p.*, ph.code, ph.title, ph.series, s.name AS size
         FROM prints p JOIN photos ph ON ph.id = p.photo_id JOIN sizes s ON s.id = p.size_id
         ORDER BY ph.code, p.kind, p.number",
        [],
    )?;
    for r in found {
        let mut values = vec![r["serial"].clone(), format!("{:03}", int_of(&r, "code")).into()];
        values.extend(["title", "series", "size", "kind"].map(|k| r[k].clone()));
        values.push(csv_status(english, str_of(&r, "status")).into());
        values.extend(["paper", "price", "sold_date", "order_id", "country", "hologram", "coa_note", "void_reason"].map(|k| r[k].clone()));
        values.extend(optional.iter().map(|k| r[*k].clone()));
        lines.push(line(&values));
    }
    // The BOM makes Excel read ș and ț correctly.
    Ok(format!("\u{feff}{}\r\n", lines.join("\r\n")))
}

fn is_backup_name(name: &str) -> bool {
    let b = name.as_bytes();
    // registry-YYYYMMDD-HHMMSS-mmm.db
    b.len() == 31
        && name.starts_with("registry-")
        && name.ends_with(".db")
        && b[9..28].iter().enumerate().all(|(i, c)| if i == 8 || i == 15 { *c == b'-' } else { c.is_ascii_digit() })
}

fn backup_names(dir: &Path) -> Result<Vec<String>> {
    let mut names = Vec::new();
    for entry in fs::read_dir(dir)? {
        let name = entry?.file_name().to_string_lossy().into_owned();
        if is_backup_name(&name) {
            names.push(name);
        }
    }
    names.sort();
    Ok(names)
}

/// Returns the folder setting and whether that folder is there now.
fn chosen_folder(db: &Connection) -> Result<(String, bool)> {
    let chosen = setting(db, "backup_dir")?;
    let present = !chosen.is_empty() && Path::new(&chosen).exists();
    Ok((chosen, present))
}

/// When the app can make a copy on its own.
#[derive(Clone, Copy, PartialEq)]
pub enum Moment {
    Start,
    Hour,
    Close,
}

/// Makes a copy if the chosen schedule asks for one now.
pub fn auto_backup(db: &Connection, local: &Path, moment: Moment) -> Result<Option<PathBuf>> {
    let due = match setting(db, "backup_auto")?.as_str() {
        "off" => false,
        "hourly" => true,
        "daily" => older_than(db, local, 1),
        "weekly" => older_than(db, local, 7),
        _ => moment != Moment::Hour,
    };
    if due { backup(db, local, true).map(Some) } else { Ok(None) }
}

/// Whether the newest copy, where the next one would go, is this many days old. A folder that cannot be read counts as old.
fn older_than(db: &Connection, local: &Path, days: u64) -> bool {
    let newest = || -> Result<Option<std::time::SystemTime>> {
        let (chosen, present) = chosen_folder(db)?;
        let dir = if present { PathBuf::from(chosen) } else { local.to_path_buf() };
        match backup_names(&dir)?.last() {
            Some(name) => Ok(Some(fs::metadata(dir.join(name))?.modified()?)),
            None => Ok(None),
        }
    };
    match newest() {
        Ok(Some(at)) => at.elapsed().is_ok_and(|age| age.as_secs() >= days * 24 * 60 * 60),
        _ => true,
    }
}

pub fn backup(db: &Connection, fallback: &Path, or_fallback: bool) -> Result<PathBuf> {
    let (chosen, present) = chosen_folder(db)?;
    if !chosen.is_empty() && !present && !or_fallback {
        return fail("folder_missing");
    }
    // Unattended backups go to this laptop when the stick is unplugged, rather than not happening.
    let dir = absolute(if present { Path::new(&chosen) } else { fallback })?;
    fs::create_dir_all(&dir)?;
    let previous = backup_names(&dir).ok().and_then(|mut names| names.pop());
    let file = dir.join(format!("registry-{}.db", Local::now().format("%Y%m%d-%H%M%S-%3f")));
    // Written under another name first, so a half-written file is never taken for a copy.
    let part = file.with_extension("db.part");
    if let Err(e) = vacuum_into(db, &part).and_then(|()| Ok(fs::rename(&part, &file)?)) {
        let _ = fs::remove_file(&part);
        return Err(Error::Explained("backup_failed".into(), format!("{}: {e}", file.display())));
    }
    // The copy is made; failing to clear old ones must not report it as failed.
    // Nothing changed since the last copy: the new one replaces it, so older states are not pushed out.
    if let Some(previous) = previous.map(|name| dir.join(name))
        && previous != file
        && matches!((fs::read(&previous), fs::read(&file)), (Ok(a), Ok(b)) if a == b)
        && let Err(e) = fs::remove_file(&previous)
    {
        crate::app::log(&format!("Repeated backup not removed: {e}"));
    }
    let keep = setting(db, "backup_keep").ok().and_then(|n| n.parse().ok()).unwrap_or(30);
    match backup_names(&dir) {
        Ok(names) => {
            for old in &names[..names.len().saturating_sub(keep)] {
                if let Err(e) = fs::remove_file(dir.join(old)) {
                    crate::app::log(&format!("Old backup not removed: {old}: {e}"));
                }
            }
        }
        Err(e) => crate::app::log(&format!("Old backups not cleared: {e}")),
    }
    Ok(file)
}

/// Folders that sync elsewhere count as a copy away from this computer, even on the same disk.
fn is_synced(folder: &str) -> bool {
    let lower = folder.to_lowercase();
    ["onedrive", "dropbox", "googledrive", "google drive", "icloud"].iter().any(|s| lower.contains(s))
}

#[cfg(windows)]
fn disk(path: &Path) -> Option<u64> {
    let handle = winapi_util::Handle::from_path_any(path).ok()?;
    Some(winapi_util::file::information(&handle).ok()?.volume_serial_number())
}

#[cfg(unix)]
fn disk(path: &Path) -> Option<u64> {
    use std::os::unix::fs::MetadataExt;
    Some(fs::metadata(path).ok()?.dev())
}

/// Backups in the chosen folder and in the app's own folder, newest first.
pub fn list_backups(db: &Connection, local: &Path) -> Result<Vec<Value>> {
    let (chosen, present) = chosen_folder(db)?;
    let mut folders = Vec::new();
    if present {
        folders.push(("chosen", PathBuf::from(&chosen)));
    }
    if local.exists() {
        folders.push(("local", local.to_path_buf()));
    }
    if folders.len() == 2 && absolute(&chosen)? == absolute(local)? {
        folders.remove(0);
    }
    let mut found = Vec::new();
    for (source, dir) in folders {
        for name in backup_names(&dir)? {
            let modified = fs::metadata(dir.join(&name))?.modified()?;
            let at = DateTime::<Utc>::from(modified).to_rfc3339_opts(SecondsFormat::Millis, true);
            let bytes = fs::metadata(dir.join(&name))?.len();
            found.push((at, json!({ "source": source, "name": name, "bytes": bytes })));
        }
    }
    found.sort_by(|a, b| b.0.cmp(&a.0));
    Ok(found
        .into_iter()
        .map(|(at, mut entry)| {
            entry["at"] = at.into();
            entry
        })
        .collect())
}

pub fn backup_status(db: &Connection, local: &Path) -> Result<Value> {
    let (folder, present) = chosen_folder(db)?;
    // A backup folder that cannot be read (a failing stick) must not stop the whole register from opening.
    let list = list_backups(db, local).unwrap_or_else(|e| {
        crate::app::log(&format!("Backups not listed: {e}"));
        Vec::new()
    });
    let same_disk = || local.exists() && !is_synced(&folder) && disk(Path::new(&folder)) == disk(local);
    Ok(json!({
        "last": list.first().map(|b| b["at"].clone()),
        "count": list.len(),
        "bytes": list.iter().filter_map(|b| b["bytes"].as_u64()).sum::<u64>(),
        "folderMissing": !folder.is_empty() && !present,
        "onlyLocal": !present || !list.iter().any(|b| b["source"] == "chosen") || same_disk(),
    }))
}

fn temp_folder() -> Result<PathBuf> {
    static COUNT: AtomicU32 = AtomicU32::new(0);
    let name = format!(
        "registry-restore-{}-{}-{}",
        std::process::id(),
        Utc::now().timestamp_micros(),
        COUNT.fetch_add(1, Ordering::Relaxed)
    );
    let dir = std::env::temp_dir().join(name);
    fs::create_dir(&dir)?;
    Ok(dir)
}

/// Puts a backup's contents back. The current registry is backed up first.
/// The photo code counter never goes backwards, and the folder settings of this computer stay as they are.
pub fn restore(db: &Connection, local: &Path, input: &Input) -> Result<Value> {
    let source = input.get("source").and_then(Value::as_str).unwrap_or("");
    let name = input::raw_text(input.get("name"));
    if !matches!(source, "chosen" | "local") || !is_backup_name(&name) {
        return fail("invalid_value");
    }
    let before = settings(db)?;
    let dir = if source == "chosen" { PathBuf::from(str_of(&before, "backup_dir")) } else { local.to_path_buf() };
    if dir.as_os_str().is_empty() || !dir.join(&name).exists() {
        return fail("backup_missing");
    }

    let temp = temp_folder()?;
    let result = (|| {
        // Work on a copy: the safety backup below prunes old files, possibly this one.
        let copy = temp.join("restore.db");
        fs::copy(dir.join(&name), &copy)?;
        check_backup(&copy).map_err(|_| Error::Rule("backup_invalid".into()))?;
        let safety = backup(db, local, true)?;

        db.execute("ATTACH DATABASE ?1 AS restored", [copy.to_string_lossy()])?;
        let copied = db.execute_batch("PRAGMA foreign_keys = OFF").map_err(Error::from).and_then(|()| {
            transaction(db, || copy_tables(db, &before))
        });
        // Once the copy is in, tidying up must not report the restore as failed.
        for tidy in ["PRAGMA foreign_keys = ON", "DETACH DATABASE restored"] {
            if let Err(e) = db.execute_batch(tidy) {
                crate::app::log(&format!("After restore, {tidy}: {e}"));
            }
        }
        copied?;
        Ok(json!({ "safety": safety.to_string_lossy() }))
    })();
    let _ = fs::remove_dir_all(&temp);
    result
}

fn copy_tables(db: &Connection, before: &Row) -> Result<()> {
    let tables = rows(db, "SELECT name FROM main.sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'", [])?;
    for table in &tables {
        let table = str_of(table, "name");
        db.execute_batch(&format!("DELETE FROM main.\"{table}\""))?;
        db.execute_batch(&format!("INSERT INTO main.\"{table}\" SELECT * FROM restored.\"{table}\""))?;
    }
    if !rows(db, "PRAGMA main.foreign_key_check", [])?.is_empty() {
        return fail("backup_invalid");
    }
    let restored = setting(db, "next_code")?;
    let next_code = input::parse_number(str_of(before, "next_code")).max(input::parse_number(&restored));
    set_setting(db, "next_code", &(next_code as i64).to_string())?;
    for key in ["backup_dir", "archive_dir"] {
        set_setting(db, key, str_of(before, key))?;
    }
    // How this computer makes its copies, and which optional fields it shows.
    for key in ["backup_auto", "backup_keep", "use_buyer", "use_location"] {
        db.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?1, ?2)", [key, str_of(before, key)])?;
    }
    db::remove_old_settings(db)
}

/// Refuses damaged or unknown files, and brings an older backup up to the current layout.
fn check_backup(path: &Path) -> Result<()> {
    {
        let check = Connection::open(path)?;
        let version = db::user_version(&check)?;
        if !(1..=db::SCHEMA_VERSION).contains(&version) {
            return fail("backup_invalid");
        }
        let verdict: String = check.query_row("PRAGMA integrity_check", [], |r| r.get(0))?;
        if verdict != "ok" {
            return fail("backup_invalid");
        }
    }
    db::open(path, false)?;
    Ok(())
}
