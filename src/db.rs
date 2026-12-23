//! Database setup. Up to version 4 the layout is the one of the Node version; its files can be opened here.

use std::path::Path;

use rusqlite::{Connection, types::ValueRef};
use serde_json::{Map, Value};

use crate::input::json_number;
use crate::{Error, Result};

// Add new versions at the end; never edit one that has shipped.
const V1: &str = r#"
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  INSERT INTO settings VALUES
    ('next_code', '1'), ('ap_limit', '1'), ('csv_separator', ';'), ('backup_dir', '');

  CREATE TABLE photos (
    id INTEGER PRIMARY KEY,
    code INTEGER NOT NULL UNIQUE,
    title TEXT NOT NULL,
    series TEXT NOT NULL DEFAULT '',
    year INTEGER NOT NULL,
    location TEXT NOT NULL DEFAULT '',
    public_space INTEGER NOT NULL DEFAULT 0,
    folder TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    edition_type TEXT NOT NULL CHECK (edition_type IN ('LE', 'OE')),
    archived INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE sizes (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    dimensions TEXT NOT NULL DEFAULT ''
  );
  INSERT INTO sizes (name, dimensions) VALUES
    ('A4', '210 × 297 mm'), ('A3', '297 × 420 mm'), ('A2', '420 × 594 mm');

  CREATE TABLE cap_presets (id INTEGER PRIMARY KEY, value INTEGER NOT NULL UNIQUE);
  INSERT INTO cap_presets (value) VALUES (15), (30), (50);

  -- One photo in one size. The cap is copied here so later preset changes do not touch it.
  CREATE TABLE editions (
    id INTEGER PRIMARY KEY,
    photo_id INTEGER NOT NULL REFERENCES photos(id),
    size_id INTEGER NOT NULL REFERENCES sizes(id),
    cap INTEGER,
    UNIQUE (photo_id, size_id)
  );

  CREATE TABLE prints (
    id INTEGER PRIMARY KEY,
    edition_id INTEGER NOT NULL REFERENCES editions(id),
    kind TEXT NOT NULL CHECK (kind IN ('LE', 'OE', 'AP')),
    number INTEGER NOT NULL,
    serial TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'sold', 'retired')),
    sold_date TEXT NOT NULL DEFAULT '',
    order_id TEXT NOT NULL DEFAULT '',
    coa_note TEXT NOT NULL DEFAULT '',
    UNIQUE (edition_id, kind, number)
  );

  CREATE TABLE print_events (
    id INTEGER PRIMARY KEY,
    print_id INTEGER NOT NULL REFERENCES prints(id),
    type TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    at TEXT NOT NULL
  );
"#;

// v2: "created by mistake" status, edit history, thumbnails.
// SQLite cannot change a CHECK constraint, so prints is rebuilt.
const V2: &str = r#"
  CREATE TABLE prints_new (
    id INTEGER PRIMARY KEY,
    edition_id INTEGER NOT NULL REFERENCES editions(id),
    kind TEXT NOT NULL CHECK (kind IN ('LE', 'OE', 'AP')),
    number INTEGER NOT NULL,
    serial TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'sold', 'retired', 'void')),
    sold_date TEXT NOT NULL DEFAULT '',
    order_id TEXT NOT NULL DEFAULT '',
    coa_note TEXT NOT NULL DEFAULT '',
    void_reason TEXT NOT NULL DEFAULT '',
    UNIQUE (edition_id, kind, number)
  );
  INSERT INTO prints_new (id, edition_id, kind, number, serial, status, sold_date, order_id, coa_note)
    SELECT id, edition_id, kind, number, serial, status, sold_date, order_id, coa_note FROM prints;
  DROP TABLE prints;
  ALTER TABLE prints_new RENAME TO prints;

  ALTER TABLE print_events ADD COLUMN changes TEXT NOT NULL DEFAULT '';

  CREATE TABLE photo_events (
    id INTEGER PRIMARY KEY,
    photo_id INTEGER NOT NULL REFERENCES photos(id),
    type TEXT NOT NULL,
    changes TEXT NOT NULL DEFAULT '',
    at TEXT NOT NULL
  );

  ALTER TABLE photos ADD COLUMN thumb_version INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE thumbnails (photo_id INTEGER PRIMARY KEY REFERENCES photos(id), data BLOB NOT NULL);
"#;

// v3: full capture date (optional), and where the photo folders are made.
const V3: &str = r#"
  ALTER TABLE photos ADD COLUMN taken_date TEXT NOT NULL DEFAULT '';
  INSERT INTO settings VALUES ('archive_dir', '');
"#;

// v4: the studio's own way of numbering. A photo has one limited run, its artist proofs and
// optionally an open edition, shared by all formats; the format belongs to the print.
// Serials already issued are kept exactly as they are.
const V4: &str = r#"
  ALTER TABLE photos ADD COLUMN le_cap INTEGER;
  ALTER TABLE photos ADD COLUMN ap_count INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE photos ADD COLUMN has_oe INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE photos ADD COLUMN raw_file TEXT NOT NULL DEFAULT '';
  ALTER TABLE photos ADD COLUMN rights_notes TEXT NOT NULL DEFAULT '';
  ALTER TABLE photos ADD COLUMN site_status TEXT NOT NULL DEFAULT 'draft';
  UPDATE photos SET
    le_cap = (SELECT MAX(cap) FROM editions WHERE photo_id = photos.id),
    has_oe = (edition_type = 'OE'),
    ap_count = (SELECT CAST(value AS INTEGER) FROM settings WHERE key = 'ap_limit');

  CREATE TABLE prints_new (
    id INTEGER PRIMARY KEY,
    photo_id INTEGER NOT NULL REFERENCES photos(id),
    size_id INTEGER NOT NULL REFERENCES sizes(id),
    kind TEXT NOT NULL CHECK (kind IN ('LE', 'OE', 'AP')),
    number INTEGER NOT NULL,
    serial TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'reserved', 'sold', 'retired', 'void')),
    paper TEXT NOT NULL DEFAULT '',
    price REAL,
    sold_date TEXT NOT NULL DEFAULT '',
    order_id TEXT NOT NULL DEFAULT '',
    country TEXT NOT NULL DEFAULT '',
    hologram TEXT NOT NULL DEFAULT '',
    coa_note TEXT NOT NULL DEFAULT '',
    void_reason TEXT NOT NULL DEFAULT ''
  );
  INSERT INTO prints_new (id, photo_id, size_id, kind, number, serial, status, sold_date, order_id, coa_note, void_reason)
    SELECT p.id, e.photo_id, e.size_id, p.kind, p.number, p.serial, p.status, p.sold_date, p.order_id, p.coa_note, p.void_reason
    FROM prints p JOIN editions e ON e.id = p.edition_id;
  DROP TABLE prints;
  ALTER TABLE prints_new RENAME TO prints;
  CREATE INDEX prints_photo ON prints (photo_id, kind);
  DROP TABLE editions;
  ALTER TABLE photos DROP COLUMN edition_type;

  UPDATE sizes SET dimensions = '21 x 29.7' WHERE name = 'A4' AND dimensions = '210 × 297 mm';
  UPDATE sizes SET dimensions = '29.7 x 42' WHERE name = 'A3' AND dimensions = '297 × 420 mm';
  UPDATE sizes SET dimensions = '42 x 59.4' WHERE name = 'A2' AND dimensions = '420 × 594 mm';
  INSERT OR IGNORE INTO sizes (name, dimensions) VALUES ('30X45', '30 x 45'), ('60X90', '60 x 90');

  INSERT INTO settings VALUES
    ('verify_url', 'https://petrișor-art.com/verificare?cod=');
"#;

// v5: who bought a print and where it is kept. Both are optional and switched on in Settings.
const V5: &str = r#"
  ALTER TABLE prints ADD COLUMN buyer TEXT NOT NULL DEFAULT '';
  ALTER TABLE prints ADD COLUMN kept_at TEXT NOT NULL DEFAULT '';
"#;

const MIGRATIONS: [&str; 5] = [V1, V2, V3, V4, V5];

pub const SCHEMA_VERSION: i64 = MIGRATIONS.len() as i64;

pub fn user_version(db: &Connection) -> Result<i64> {
    Ok(db.query_row("PRAGMA user_version", [], |r| r.get(0))?)
}

pub fn open(path: &Path, copy_before_upgrade: bool) -> Result<Connection> {
    let db = Connection::open(path)?;
    let version = user_version(&db)?;
    if version > SCHEMA_VERSION {
        return Err(Error::Other(
            "This registry was saved by a newer version of the app. / Registrul a fost salvat de o versiune mai nouă a aplicației.".into(),
        ));
    }
    if version < SCHEMA_VERSION {
        if version > 0 && copy_before_upgrade && path != Path::new(":memory:") {
            let dir = path.parent().unwrap_or(Path::new(".")).join("backups");
            std::fs::create_dir_all(&dir)?;
            let name = format!("before-upgrade-v{version}-{}.db", chrono::Utc::now().timestamp_millis());
            vacuum_into(&db, &dir.join(name))?;
        }
        // Rebuilding a table needs foreign keys off, and SQLite ignores this inside a transaction.
        db.execute_batch("PRAGMA foreign_keys = OFF")?;
        transaction(&db, || {
            for migration in &MIGRATIONS[version as usize..] {
                db.execute_batch(migration)?;
            }
            if !rows(&db, "PRAGMA foreign_key_check", [])?.is_empty() {
                return Err(Error::Other("Database upgrade failed".into()));
            }
            db.execute_batch(&format!("PRAGMA user_version = {SCHEMA_VERSION}"))?;
            Ok(())
        })?;
    }
    db.execute_batch("PRAGMA foreign_keys = ON")?;
    remove_old_settings(&db)?;
    Ok(db)
}

/// The Google Sheets link is gone; its secret key must not stay behind, also after a restore.
pub fn remove_old_settings(db: &Connection) -> Result<()> {
    // Overwrite the deleted bytes, so the key cannot be read from the file.
    db.execute_batch("PRAGMA secure_delete = ON; DELETE FROM settings WHERE key IN ('sheet_url', 'sheet_auto', 'sheet_key')")?;
    Ok(())
}

pub fn vacuum_into(db: &Connection, file: &Path) -> Result<()> {
    db.execute("VACUUM INTO ?1", [file.to_string_lossy()])?;
    Ok(())
}

pub fn transaction<T>(db: &Connection, work: impl FnOnce() -> Result<T>) -> Result<T> {
    db.execute_batch("BEGIN IMMEDIATE")?;
    let result = work().and_then(|value| {
        db.execute_batch("COMMIT")?;
        Ok(value)
    });
    if result.is_err() && !db.is_autocommit() {
        db.execute_batch("ROLLBACK")?;
    }
    result
}

pub type Row = Map<String, Value>;

/// Every row as a JSON object, with the columns in the order they were asked for.
pub fn rows(db: &Connection, sql: &str, params: impl rusqlite::Params) -> Result<Vec<Row>> {
    let mut statement = db.prepare(sql)?;
    let names: Vec<String> = statement.column_names().map(str::to_string).collect();
    let mut found = statement.query(params)?;
    let mut out = Vec::new();
    while let Some(row) = found.next()? {
        let mut object = Map::new();
        for (i, name) in names.iter().enumerate() {
            let value = match row.get_ref(i)? {
                ValueRef::Null => Value::Null,
                ValueRef::Integer(n) => Value::from(n),
                ValueRef::Real(n) => json_number(n),
                ValueRef::Text(t) => Value::from(String::from_utf8_lossy(t).into_owned()),
                ValueRef::Blob(_) => Value::Null,
            };
            object.insert(name.clone(), value);
        }
        out.push(object);
    }
    Ok(out)
}
