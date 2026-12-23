//! The folder of each photo on disk. The app makes folders and lists them; it never changes or deletes files.

use std::fs;
use std::path::{Path, absolute};

use rusqlite::{Connection, params};
use serde_json::{Value, json};

use crate::db::Row;
use crate::error::fail;
use crate::registry::{add_photo_event, photo, setting};
use crate::{Error, Result};

pub const SUBFOLDERS: [&str; 4] = ["RAW", "MASTER", "PRINT", "WEB"];

fn folder_of(photo: &Row) -> String {
    photo.get("folder").and_then(Value::as_str).unwrap_or("").to_string()
}

fn is_folder(path: &str) -> bool {
    Path::new(path).has_root() && Path::new(path).is_dir()
}

/// Makes the folder and its four parts. A folder the photo already has is kept and only completed.
pub fn create(db: &Connection, id: i64, default_root: &Path) -> Result<Row> {
    let found = photo(db, id)?;
    let own = folder_of(&found);
    let chosen = setting(db, "archive_dir")?;
    // A chosen folder that is not connected is not silently replaced by another place.
    if own.is_empty() && !chosen.is_empty() && !Path::new(&chosen).exists() {
        return fail("folder_missing");
    }
    // Named by the permanent code alone: the year can still change until the first print.
    let name = format!("{}-{:03}", setting(db, "initials")?, found.get("code").and_then(Value::as_i64).unwrap_or(0));
    let path = if own.is_empty() {
        let root = if chosen.is_empty() { default_root } else { Path::new(&chosen) };
        absolute(root.join(name))?.to_string_lossy().into_owned()
    } else {
        own.clone()
    };
    if !Path::new(&path).has_root() {
        return fail("folder_unavailable");
    }
    for sub in SUBFOLDERS {
        fs::create_dir_all(Path::new(&path).join(sub)).map_err(|_| Error::Rule("folder_unavailable".into()))?;
    }
    if own.is_empty() {
        db.execute("UPDATE photos SET folder = ?1 WHERE id = ?2", params![path, id])?;
        add_photo_event(db, id, "folder_created", &[])?;
    }
    photo(db, id)
}

fn list(path: &Path) -> Option<Vec<String>> {
    let mut names = Vec::new();
    for entry in fs::read_dir(path).ok()? {
        let entry = entry.ok()?;
        let mut name = entry.file_name().to_string_lossy().into_owned();
        if entry.file_type().ok()?.is_dir() {
            name.push('/');
        }
        names.push(name);
    }
    names.sort_by(|a, b| a.encode_utf16().cmp(b.encode_utf16()));
    Some(names)
}

/// What is in each part; names only.
pub fn contents(db: &Connection, id: i64) -> Result<Value> {
    let path = folder_of(&photo(db, id)?);
    let exists = !path.is_empty() && is_folder(&path);
    let parts: Vec<Value> = if exists {
        SUBFOLDERS.iter().map(|sub| json!({ "name": sub, "files": list(&Path::new(&path).join(sub)) })).collect()
    } else {
        Vec::new()
    };
    Ok(json!({ "path": path, "exists": exists, "canOpen": cfg!(windows), "parts": parts }))
}

pub fn open(db: &Connection, id: i64) -> Result<()> {
    let path = folder_of(&photo(db, id)?);
    // Only ever a folder: handing Explorer a file would run it.
    if !cfg!(windows) || path.is_empty() || !is_folder(&path) {
        return fail("folder_unavailable");
    }
    // Explorer reports failure even when it works, so its result is not looked at.
    let mut child = std::process::Command::new("explorer.exe").arg(absolute(&path)?).spawn()?;
    std::thread::spawn(move || child.wait());
    Ok(())
}
