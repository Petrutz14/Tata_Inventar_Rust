//! The same cases as the Node version's tests, one for one.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use registru::app::{self, App};
use registru::db::{self, Row};
use registru::input::Input;
use registru::sheet::{Sheet, sheet_rows};
use registru::{Error, Result, folders, registry as r};
use rusqlite::Connection;
use serde_json::{Value, json};

const FIXTURE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/registry-v1.db");
const URL: &str = "https://script.google.com/macros/s/x/exec";

struct Temp(PathBuf);

impl Temp {
    fn new() -> Temp {
        static COUNT: AtomicU32 = AtomicU32::new(0);
        let n = COUNT.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!("registru-test-{}-{n}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir(&dir).unwrap();
        Temp(dir)
    }
}

impl Drop for Temp {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn input(value: Value) -> Input {
    value.as_object().unwrap().clone()
}

fn memory() -> Connection {
    db::open(Path::new(":memory:"), false).unwrap()
}

/// The rule that stopped it.
fn rule<T>(result: Result<T>) -> String {
    match result {
        Err(e @ (Error::Rule(_) | Error::Explained(..) | Error::Row(..))) => e.code().to_string(),
        Err(other) => panic!("not a rule: {other}"),
        Ok(_) => panic!("nothing stopped it"),
    }
}

fn data(db: &Connection) -> Value {
    r::all_data(db).unwrap().into()
}

fn id_of(row: &Row) -> i64 {
    row["id"].as_i64().unwrap()
}

/// A photo with a limited run, or with an open edition only.
struct Setup {
    db: Connection,
    photo: i64,
    kind: &'static str,
}

fn setup_with(kind: &'static str, cap: i64) -> Setup {
    let db = memory();
    let mut photo = json!({ "title": "Pod", "year": 2026 });
    if kind == "LE" {
        photo["le_cap"] = cap.into();
    } else {
        photo["has_oe"] = true.into();
    }
    let photo = id_of(&r::create_photo(&db, &input(photo)).unwrap());
    Setup { db, photo, kind }
}

fn setup() -> Setup {
    setup_with("LE", 30)
}

impl Setup {
    fn size(&self, name: &str) -> Value {
        data(&self.db)["sizes"].as_array().unwrap().iter().find(|s| s["name"] == name).unwrap()["id"].clone()
    }

    fn try_print(&self, size: &str, kind: &str, extra: Value) -> Result<Row> {
        let mut print = json!({ "kind": kind, "size_id": self.size(size) });
        print.as_object_mut().unwrap().extend(input(extra));
        r::create_print(&self.db, self.photo, &input(print))
    }

    fn print(&self, size: &str, kind: &str) -> Row {
        self.try_print(size, kind, json!({})).unwrap()
    }

    fn one(&self) -> Row {
        self.print("A3", self.kind)
    }

    fn update_photo(&self, change: Value) -> Result<Row> {
        r::update_photo(&self.db, self.photo, &input(change))
    }

    fn update(&self, print: &Row, change: Value) -> Result<Row> {
        r::update_print(&self.db, id_of(print), &input(change))
    }

    fn history(&self, print: &Row) -> Vec<Value> {
        r::print_history(&self.db, id_of(print)).unwrap().as_array().unwrap().clone()
    }
}

#[test]
fn one_run_per_photo_across_all_sizes_stopping_at_the_cap() {
    let s = setup_with("LE", 3);
    assert_eq!(s.print("A3", "LE")["serial"], "PA-26-001-LE-01/03");
    assert_eq!(s.print("A2", "LE")["serial"], "PA-26-001-LE-02/03");
    assert_eq!(s.print("60X90", "LE")["serial"], "PA-26-001-LE-03/03");
    assert_eq!(rule(s.try_print("A4", "LE", json!({}))), "cap_reached");
}

#[test]
fn several_prints_are_made_together_or_not_at_all() {
    let s = setup_with("LE", 3);
    let many = |count: Value| {
        let value = json!({ "kind": "LE", "size_id": s.size("A3"), "paper": "Rag", "count": count });
        r::create_prints(&s.db, s.photo, &input(value))
    };
    let made = many(2.into()).unwrap();
    assert_eq!(made.iter().map(|p| p["serial"].clone()).collect::<Vec<_>>(), ["PA-26-001-LE-01/03", "PA-26-001-LE-02/03"]);
    assert_eq!(rule(many(2.into())), "cap_reached");
    assert_eq!(data(&s.db)["prints"].as_array().unwrap().len(), 2);
    for count in [json!(0), json!(1.5), json!(101)] {
        assert_eq!(rule(many(count)), "invalid_number");
    }
}

#[test]
fn open_edition_has_no_cap_four_digits_and_no_artist_proof() {
    let s = setup_with("OE", 0);
    assert_eq!(s.one()["serial"], "PA-26-001-OE-0001");
    assert_eq!(rule(s.try_print("A3", "AP", json!({}))), "ap_only_limited");
    assert_eq!(rule(s.try_print("A3", "LE", json!({}))), "cap_required");
}

#[test]
fn artist_proofs_are_outside_the_cap_and_have_their_own_count() {
    let s = setup_with("LE", 1);
    s.update_photo(json!({ "ap_count": 3 })).unwrap();
    s.one();
    assert_eq!(s.print("A3", "AP")["serial"], "PA-26-001-AP-01/03");
    s.print("A2", "AP");
    s.print("A2", "AP");
    assert_eq!(rule(s.try_print("A3", "AP", json!({}))), "ap_limit_reached");
    assert_eq!(rule(s.try_print("A3", "OE", json!({}))), "no_open_edition");
}

#[test]
fn a_photo_can_have_a_limited_run_and_an_open_edition() {
    let s = setup();
    s.update_photo(json!({ "has_oe": true })).unwrap();
    assert_eq!(s.one()["serial"], "PA-26-001-LE-01/30");
    assert_eq!(s.print("A3", "OE")["serial"], "PA-26-001-OE-0001");
    assert_eq!(rule(s.update_photo(json!({ "has_oe": false }))), "has_prints");
}

#[test]
fn the_initials_in_codes_can_be_changed_without_touching_codes_already_made() {
    let s = setup();
    let dir = Temp::new();
    assert_eq!(data(&s.db)["settings"]["initials"], "PA");
    let first = s.one();
    for bad in ["", "  ", "ABCDEFG", "P-A", "P A", "\u{218}T", "../x"] {
        assert_eq!(rule(r::update_settings(&s.db, &input(json!({ "initials": bad })))), "invalid_value", "{bad}");
    }
    r::update_settings(&s.db, &input(json!({ "initials": " pc " }))).unwrap();
    assert_eq!(data(&s.db)["settings"]["initials"], "PC");
    assert_eq!(s.print("A3", "LE")["serial"], "PC-26-001-LE-02/30");
    assert!(data(&s.db)["prints"].as_array().unwrap().iter().any(|p| p["serial"] == first["serial"]));
    let photo = folders::create(&s.db, s.photo, &dir.0).unwrap();
    assert_eq!(photo["folder"], dir.0.join("PC-001").to_str().unwrap());
}

#[test]
fn reprint_and_retire_never_free_or_create_a_number() {
    let s = setup_with("LE", 2);
    let first = s.one();
    s.update(&first, json!({ "status": "retired" })).unwrap();
    let again = r::reprint(&s.db, id_of(&first), &input(json!({ "note": "scratched" }))).unwrap();
    assert_eq!(again["serial"], first["serial"]);
    assert_eq!(again["status"], "available");
    let types: Vec<Value> = s.history(&first).iter().map(|e| e["type"].clone()).collect();
    assert_eq!(types, ["created", "retired", "damaged", "reprinted"]);
    s.update(&first, json!({ "status": "retired" })).unwrap();
    s.one();
    assert_eq!(rule(s.try_print("A3", "LE", json!({}))), "cap_reached");
}

#[test]
fn a_reprint_of_a_sold_print_stays_sold() {
    let s = setup();
    let p = s.one();
    s.update(&p, json!({ "status": "sold", "sold_date": "2026-12-21", "order_id": "C1" })).unwrap();
    let again = r::reprint(&s.db, id_of(&p), &Input::new()).unwrap();
    assert_eq!(again["status"], "sold");
    assert_eq!(again["order_id"], "C1");
}

#[test]
fn codes_are_never_reused() {
    let s = setup();
    s.update_photo(json!({ "archived": true })).unwrap();
    assert_eq!(r::create_photo(&s.db, &input(json!({ "title": "Nou", "year": 2025 }))).unwrap()["code"], 2);
}

#[test]
fn the_year_and_the_edition_size_lock_once_prints_exist() {
    let s = setup();
    s.update_photo(json!({ "le_cap": 20 })).unwrap();
    s.one();
    assert_eq!(rule(s.update_photo(json!({ "le_cap": 25 }))), "cap_locked");
    assert_eq!(rule(s.update_photo(json!({ "year": 2020 }))), "photo_locked");
    s.update_photo(json!({ "ap_count": 2 })).unwrap(); // no artist proof yet
    s.print("A3", "AP");
    assert_eq!(rule(s.update_photo(json!({ "ap_count": 4 }))), "cap_locked");
    assert_eq!(s.update_photo(json!({ "title": "Alt titlu" })).unwrap()["title"], "Alt titlu");
}

#[test]
fn removing_a_cap_preset_leaves_existing_photos_alone() {
    let s = setup();
    let cap = data(&s.db)["caps"].as_array().unwrap().iter().find(|c| c["value"] == 30).unwrap()["id"].as_i64().unwrap();
    r::delete_cap(&s.db, cap).unwrap();
    assert_eq!(data(&s.db)["photos"][0]["le_cap"], 30);
}

#[test]
fn csv_has_a_bom_romanian_labels_and_no_live_formulas() {
    let s = setup();
    let p = s.one();
    s.update(&p, json!({ "coa_note": "=1+1" })).unwrap();
    let csv = r::export_csv(&s.db, "ro").unwrap();
    assert!(csv.starts_with('\u{feff}'));
    assert!(csv.contains("Tip ediție"));
    assert!(csv.contains("\"'=1+1\""));
}

#[test]
fn backup_is_a_readable_copy() {
    let s = setup();
    let dir = Temp::new();
    let copy = db::open(&r::backup(&s.db, &dir.0, false).unwrap(), false).unwrap();
    assert_eq!(data(&copy)["photos"].as_array().unwrap().len(), 1);
}

#[test]
fn an_unplugged_backup_drive_falls_back_to_the_laptop() {
    let s = setup();
    let dir = Temp::new();
    let unplugged = dir.0.join("unplugged").to_string_lossy().into_owned();
    s.db.execute("UPDATE settings SET value = ?1 WHERE key = 'backup_dir'", [unplugged]).unwrap();
    assert_eq!(rule(r::backup(&s.db, &dir.0, false)), "folder_missing");
    assert!(r::backup(&s.db, &dir.0, true).unwrap().starts_with(&dir.0));
}

fn serve(db: Connection, photos_dir: &Path) -> String {
    let db = Arc::new(Mutex::new(db));
    let server = Arc::new(tiny_http::Server::http("127.0.0.1:0").unwrap());
    let base = format!("http://{}/api", server.server_addr());
    let app = App {
        sheet: Sheet::new(db.clone()),
        db,
        backup_dir: photos_dir.join("backups"),
        photos_dir: photos_dir.to_path_buf(),
        on_quit: None,
    };
    app::serve(Arc::new(app), server);
    base
}

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder().http_status_as_error(false).build().into()
}

#[test]
fn api_reports_rule_errors_and_refuses_cross_site_style_requests() {
    let dir = Temp::new();
    let base = serve(setup().db, &dir.0);
    let mut bad = agent().post(format!("{base}/photos")).header("content-type", "application/json").send("{}").unwrap();
    assert_eq!(bad.status(), 400);
    assert_eq!(bad.body_mut().read_to_string().unwrap(), r#"{"error":"title_required"}"#);
    let form = agent().post(format!("{base}/backup")).send_empty().unwrap();
    assert_eq!(form.status(), 415);
    let elsewhere = agent().get(format!("{base}/data")).header("host", "evil.example").call().unwrap();
    assert_eq!(elsewhere.status(), 403);
}

#[test]
fn a_print_created_by_mistake_needs_a_reason_and_keeps_its_number() {
    let s = setup_with("LE", 2);
    let p = s.one();
    assert_eq!(rule(s.update(&p, json!({ "status": "void", "void_reason": "  " }))), "reason_required");
    let voided = s.update(&p, json!({ "status": "void", "void_reason": "wrong size" })).unwrap();
    assert_eq!(voided["void_reason"], "wrong size");
    assert_eq!(s.history(&p).last().unwrap()["note"], "wrong size");
    assert_eq!(rule(r::reprint(&s.db, id_of(&p), &Input::new())), "print_void");
    assert_eq!(rule(s.update(&p, json!({ "status": "sold" }))), "print_void");
    assert_eq!(s.one()["number"], 2);
    assert_eq!(rule(s.try_print("A3", "LE", json!({}))), "cap_reached");
    assert_eq!(s.update(&p, json!({ "status": "available" })).unwrap()["void_reason"], "");
}

#[test]
fn a_sold_print_cannot_be_marked_as_a_mistake() {
    let s = setup();
    let p = s.one();
    s.update(&p, json!({ "status": "sold" })).unwrap();
    assert_eq!(rule(s.update(&p, json!({ "status": "void", "void_reason": "x" }))), "void_sold");
}

#[test]
fn edits_to_photos_and_order_details_are_kept() {
    let s = setup();
    let p = s.one();
    s.update(&p, json!({ "status": "sold", "order_id": "C1" })).unwrap();
    s.update(&p, json!({ "order_id": "C2" })).unwrap();
    s.update(&p, json!({ "order_id": "C2" })).unwrap();
    let history = s.history(&p);
    assert_eq!(history.iter().map(|e| e["type"].clone()).collect::<Vec<_>>(), ["created", "sold", "edited", "edited"]);
    assert_eq!(history.last().unwrap()["changes"], json!([{ "field": "order_id", "from": "C1", "to": "C2" }]));
    s.update_photo(json!({ "title": "Pod nou" })).unwrap();
    s.update_photo(json!({ "title": "Pod nou" })).unwrap();
    let edits = r::photo_history(&s.db, s.photo).unwrap();
    assert_eq!(edits.as_array().unwrap().len(), 2);
    assert_eq!(edits[1]["type"], "edited");
    assert_eq!(edits[1]["changes"], json!([{ "field": "title", "from": "Pod", "to": "Pod nou" }]));
}

#[test]
fn a_version_1_registry_is_upgraded_without_losing_anything() {
    let dir = Temp::new();
    let file = dir.0.join("registry.db");
    fs::copy(FIXTURE, &file).unwrap();
    let db = db::open(&file, true).unwrap();
    let all = data(&db);
    assert_eq!(all["photos"][0]["title"], "Podul vechi");
    let prints: Vec<Value> =
        all["prints"].as_array().unwrap().iter().map(|p| json!([p["serial"], p["status"], p["order_id"]])).collect();
    assert_eq!(
        Value::from(prints),
        json!([
            ["PA-25-001-AP-A3-1", "available", ""],
            ["PA-25-001-LE-A3-01/15", "sold", "C-7"],
            ["PA-25-001-LE-A3-02/15", "retired", ""],
            ["PA-25-001-LE-A3-03/15", "available", ""],
        ])
    );
    assert_eq!(db.query_row("SELECT COUNT(*) FROM print_events", [], |r| r.get::<_, i64>(0)).unwrap(), 8);
    let photo = &all["photos"][0];
    assert_eq!([&photo["le_cap"], &photo["ap_count"], &photo["has_oe"]], [15, 1, 0]);
    assert!(all["settings"]["sheet_key"].as_str().unwrap().len() >= 32);
    let twice = db.execute_batch(
        "INSERT INTO prints (photo_id, size_id, kind, number, serial) VALUES (1, 1, 'LE', 9, 'PA-25-001-AP-A3-1')",
    );
    assert!(twice.unwrap_err().to_string().contains("UNIQUE"));
    assert_eq!(db.query_row("PRAGMA foreign_keys", [], |r| r.get::<_, i64>(0)).unwrap(), 1);
    drop(db);
    let copies = fs::read_dir(dir.0.join("backups"))
        .unwrap()
        .filter(|e| e.as_ref().unwrap().file_name().to_string_lossy().starts_with("before-upgrade-v1-"))
        .count();
    assert_eq!(copies, 1);
}

#[test]
fn a_database_from_a_newer_app_version_is_refused() {
    let dir = Temp::new();
    let file = dir.0.join("registry.db");
    db::open(&file, true).unwrap().execute_batch("PRAGMA user_version = 99").unwrap();
    assert!(db::open(&file, true).unwrap_err().to_string().contains("newer version"));
}

#[test]
fn restoring_a_backup_brings_the_data_back_and_never_reuses_a_photo_code() {
    let s = setup();
    let dir = Temp::new();
    s.one();
    r::update_settings(&s.db, &input(json!({ "sheet_url": URL, "sheet_auto": "1" }))).unwrap();
    let key = data(&s.db)["settings"]["sheet_key"].clone();
    let file = r::backup(&s.db, &dir.0, false).unwrap();
    let name = file.file_name().unwrap().to_str().unwrap();
    s.one();
    r::create_photo(&s.db, &input(json!({ "title": "Later", "year": 2026 }))).unwrap();
    s.update_photo(json!({ "title": "Changed" })).unwrap();
    let restored = r::restore(&s.db, &dir.0, &input(json!({ "source": "local", "name": name }))).unwrap();
    let all = data(&s.db);
    assert_eq!(all["photos"].as_array().unwrap().len(), 1);
    assert_eq!(all["photos"][0]["title"], "Pod");
    assert_eq!(all["prints"].as_array().unwrap().len(), 1);
    assert_eq!(all["settings"]["sheet_key"], key);
    assert_eq!(all["settings"]["sheet_auto"], "0"); // an older registry must not overwrite the sheet by itself
    assert_eq!(r::create_photo(&s.db, &input(json!({ "title": "Next", "year": 2026 }))).unwrap()["code"], 3);
    let before = db::open(Path::new(restored["safety"].as_str().unwrap()), false).unwrap();
    assert_eq!(data(&before)["prints"].as_array().unwrap().len(), 2);
}

#[test]
fn restore_accepts_an_old_backup_and_refuses_anything_else() {
    let s = setup();
    let dir = Temp::new();
    let old = "registry-20260101-000000-000.db";
    let junk = "registry-20260101-000000-001.db";
    fs::copy(FIXTURE, dir.0.join(old)).unwrap();
    fs::write(dir.0.join(junk), "not a database").unwrap();
    let restore = |name: &str| r::restore(&s.db, &dir.0, &input(json!({ "source": "local", "name": name })));
    assert_eq!(rule(restore(junk)), "backup_invalid");
    assert_eq!(rule(restore("../registry.db")), "invalid_value");
    assert_eq!(data(&s.db)["photos"][0]["title"], "Pod");
    r::update_settings(&s.db, &input(json!({ "sheet_url": URL, "sheet_auto": "1" }))).unwrap();
    let key = data(&s.db)["settings"]["sheet_key"].clone();
    restore(old).unwrap();
    let all = data(&s.db);
    assert_eq!(all["settings"]["sheet_url"], URL);
    assert_eq!(all["settings"]["sheet_key"], key);
    assert_eq!(all["settings"]["sheet_auto"], "0");
    assert_eq!(all["photos"][0]["title"], "Podul vechi");
    assert_eq!(all["prints"].as_array().unwrap().len(), 4);
}

#[test]
fn backup_status_says_when_copies_are_only_on_this_computer() {
    let s = setup();
    let dir = Temp::new();
    let local = dir.0.join("local");
    let synced = dir.0.join("OneDrive");
    fs::create_dir(&synced).unwrap();
    let status = || r::backup_status(&s.db, &local).unwrap();
    assert_eq!(status(), json!({ "last": null, "folderMissing": false, "onlyLocal": true }));
    r::backup(&s.db, &local, false).unwrap();
    assert!(status()["last"].is_string());
    r::update_settings(&s.db, &input(json!({ "backup_dir": synced.to_str().unwrap() }))).unwrap();
    assert_eq!(status()["onlyLocal"], true); // nothing copied there yet
    r::backup(&s.db, &local, false).unwrap();
    assert_eq!(status()["onlyLocal"], false);
    fs::remove_dir_all(&synced).unwrap();
    assert_eq!(status()["folderMissing"], true);
}

fn base64(data: &[u8]) -> String {
    const ABC: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    for chunk in data.chunks(3) {
        let mut n = 0u32;
        for i in 0..3 {
            n = n << 8 | u32::from(*chunk.get(i).unwrap_or(&0));
        }
        for i in 0..4 {
            out.push(if i <= chunk.len() { ABC[(n >> (18 - 6 * i)) as usize & 63] as char } else { '=' });
        }
    }
    out
}

#[test]
fn thumbnails_accept_only_small_jpegs() {
    let s = setup();
    let id = s.photo;
    let dir = Temp::new();
    let url = format!("{}/photos/{id}/thumbnail", serve(s.db, &dir.0));
    let put = |data: String| {
        let body = json!({ "data": data }).to_string();
        agent().put(&url).header("content-type", "application/json").send(body).unwrap().status().as_u16()
    };
    let mut jpeg = vec![0xff, 0xd8, 0xff, 0xe0];
    jpeg.resize(300_004, 0);
    assert_eq!(put(base64(&jpeg)), 200);
    let got = agent().get(&url).call().unwrap().body_mut().read_to_vec().unwrap();
    assert_eq!(got, jpeg);
    assert_eq!(put(base64(b"<svg/>")), 400);
    assert_eq!(put("A".repeat(2_000_000)), 413);
    let removed = agent().delete(&url).header("content-type", "application/json").force_send_body().send_empty().unwrap();
    assert_eq!(removed.status(), 200);
    assert_eq!(agent().get(&url).call().unwrap().status(), 404);
}

#[test]
fn a_new_photo_can_arrive_with_its_thumbnail_and_a_bad_picture_uses_no_code() {
    let db = memory();
    let lot = |thumbnail: String| r::create_photo(&db, &input(json!({ "title": "Lot", "year": 2025, "thumbnail": thumbnail })));
    assert_eq!(rule(lot(base64(b"not a picture"))), "invalid_image");
    let photo = lot(base64(&[0xff, 0xd8, 0xff, 0xd9])).unwrap();
    assert_eq!(photo["code"], 1);
    assert!(photo["thumb_version"].as_i64().unwrap() > 0);
}

#[test]
fn a_capture_date_decides_the_year_and_must_be_a_real_day() {
    let s = setup();
    let dated = r::create_photo(&s.db, &input(json!({ "title": "Dated", "year": 2020, "taken_date": "2024-02-29" }))).unwrap();
    assert_eq!(dated["year"], 2024);
    assert_eq!(rule(s.update_photo(json!({ "taken_date": "2026-02-30" }))), "invalid_date");
    s.one();
    assert_eq!(s.update_photo(json!({ "taken_date": "2026-05-01" })).unwrap()["taken_date"], "2026-05-01");
    assert_eq!(rule(s.update_photo(json!({ "taken_date": "2025-05-01" }))), "photo_locked");
    let history = r::photo_history(&s.db, s.photo).unwrap();
    let changed = |e: &Value| e["changes"].as_array().unwrap().iter().any(|c| c["field"] == "taken_date");
    assert!(history.as_array().unwrap().iter().any(changed));
}

#[test]
fn each_photo_gets_a_folder_with_four_parts_and_a_typed_folder_is_kept() {
    let s = setup();
    let dir = Temp::new();
    let made = folders::create(&s.db, s.photo, &dir.0).unwrap();
    let folder = PathBuf::from(made["folder"].as_str().unwrap());
    assert_eq!(folder, dir.0.join("PA-001"));
    fs::write(folder.join("RAW").join("shot.cr3"), "x").unwrap();
    folders::create(&s.db, s.photo, &dir.0).unwrap(); // again: nothing is lost
    let found = folders::contents(&s.db, s.photo).unwrap();
    let names: Vec<Value> = found["parts"].as_array().unwrap().iter().map(|p| p["name"].clone()).collect();
    assert_eq!(names, ["RAW", "MASTER", "PRINT", "WEB"]);
    assert_eq!(found["parts"][0]["files"], json!(["shot.cr3"]));

    let add = |title: &str, folder: &str| {
        id_of(&r::create_photo(&s.db, &input(json!({ "title": title, "year": 2026, "folder": folder }))).unwrap())
    };
    let own = dir.0.join("mine");
    let typed = add("Own", own.to_str().unwrap());
    assert_eq!(folders::create(&s.db, typed, &dir.0).unwrap()["folder"], own.to_str().unwrap());
    assert_eq!(fs::read_dir(&own).unwrap().count(), 4);

    let relative = add("Rel", "somewhere");
    assert_eq!(rule(folders::create(&s.db, relative, &dir.0)), "folder_unavailable");
    let absent = dir.0.join("absent").to_string_lossy().into_owned();
    assert_eq!(rule(r::update_settings(&s.db, &input(json!({ "archive_dir": absent })))), "folder_missing");
}

#[test]
fn adding_a_photo_through_the_app_makes_its_folder() {
    let dir = Temp::new();
    let base = serve(memory(), &dir.0);
    let mut response = agent()
        .post(format!("{base}/photos"))
        .header("content-type", "application/json")
        .send(json!({ "title": "Web", "year": 2026 }).to_string())
        .unwrap();
    let photo: Value = serde_json::from_str(&response.body_mut().read_to_string().unwrap()).unwrap();
    assert_eq!(photo["folder"], dir.0.join("PA-001").to_str().unwrap());
    assert_eq!(fs::read_dir(dir.0.join("PA-001")).unwrap().count(), 4);
}

#[test]
fn the_sheet_rows_use_the_sheet_words_and_drop_mistakes() {
    let s = setup_with("LE", 25);
    s.update_photo(json!({ "has_oe": true, "public_space": true, "location": "Cluj" })).unwrap();
    let sold = s.try_print("A3", "LE", json!({ "paper": "Rag" })).unwrap();
    s.update(&sold, json!({ "status": "sold", "price": "120,5", "country": "RO", "order_id": "C1" })).unwrap();
    let mistake = s.print("A2", "LE");
    s.update(&mistake, json!({ "status": "void", "void_reason": "x" })).unwrap();
    s.print("A2", "AP");
    let rows: Value = sheet_rows(&s.db).unwrap().into();
    assert_eq!(rows["removed"], json!(["PA-26-001-LE-02/25"]));
    assert_eq!(rows["prints"].as_array().unwrap().len(), 2);
    assert_eq!(rows["prints"][0].as_array().unwrap().len(), 16);
    assert_eq!(rows["prints"][0][8], "AP"); // an available artist proof
    assert_eq!(
        rows["prints"][1].as_array().unwrap()[..14],
        *json!(["PA-26-001-LE-01/25", "001", "Pod", "", "LE", "01/25", "29.7 x 42", "Rag", "Vândut", 120.5, "", "C1", "RO", ""])
            .as_array()
            .unwrap()
    );
    assert!(rows["prints"][1][14].as_str().unwrap().ends_with("?cod=PA-26-001-LE-01/25"));
    assert_eq!(rows["photos"], json!([["001", "Pod", "", "2026", "Cluj", "Spațiu public", "", 25, 1, "Da", "Draft"]]));
    s.update_photo(json!({ "site_status": "archived" })).unwrap();
    assert_eq!(sheet_rows(&s.db).unwrap()["photos"][0][10], "Arhivat");
}

type Sent = Arc<Mutex<Vec<Value>>>;

fn fake_sheet(db: &Arc<Mutex<Connection>>, sent: &Sent, reply: &Arc<Mutex<Value>>, delay: Duration) -> Arc<Sheet> {
    let (sent, reply) = (sent.clone(), reply.clone());
    let send = move |_: &str, body: &str| {
        sent.lock().unwrap().push(serde_json::from_str(body).unwrap());
        reply.lock().unwrap().clone()
    };
    Sheet::with(db.clone(), Box::new(send), delay)
}

#[test]
fn the_sheet_is_sent_only_when_asked_or_set_to_automatic_and_failures_are_reported() {
    let db = Arc::new(Mutex::new(setup().db));
    let sent = Sent::default();
    let reply = Arc::new(Mutex::new(json!({ "ok": true })));
    let sheet = fake_sheet(&db, &sent, &reply, Duration::from_millis(50));
    let settings = |value: Value| r::update_settings(&db.lock().unwrap(), &input(value));
    let wait = || std::thread::sleep(Duration::from_millis(400));
    assert_eq!(rule(sheet.send_now()), "sheet_missing");
    assert_eq!(rule(settings(json!({ "sheet_url": "https://example.com/x" }))), "invalid_sheet_url");
    settings(json!({ "sheet_url": URL })).unwrap();
    sheet.changed().unwrap();
    wait();
    assert_eq!(sent.lock().unwrap().len(), 0);
    settings(json!({ "sheet_auto": "1" })).unwrap();
    sheet.changed().unwrap();
    sheet.changed().unwrap();
    wait();
    assert_eq!(sent.lock().unwrap().len(), 1);
    let key = data(&db.lock().unwrap())["settings"]["sheet_key"].clone();
    assert_eq!(sent.lock().unwrap()[0]["key"], key);
    let at = sheet.status().at;
    assert!(at.is_some());
    *reply.lock().unwrap() = json!({ "ok": false, "error": "key" });
    assert_eq!(rule(sheet.send_now()), "sheet_key");
    assert_eq!(sheet.status().at, at);
    assert_eq!(sheet.status().error.as_deref(), Some("sheet_key"));
}

#[test]
fn a_change_still_waiting_for_the_sheet_is_sent_when_flushed() {
    let s = setup();
    r::update_settings(&s.db, &input(json!({ "sheet_url": URL, "sheet_auto": "1" }))).unwrap();
    s.one();
    let db = Arc::new(Mutex::new(s.db));
    let sent = Sent::default();
    let sheet = fake_sheet(&db, &sent, &Arc::new(Mutex::new(json!({ "ok": true }))), Duration::from_secs(60));
    sheet.changed().unwrap();
    sheet.flush();
    sheet.flush();
    assert_eq!(sent.lock().unwrap().len(), 1);
}

/// Google answers a script's POST with a redirect to the reply, which has to be fetched with GET.
#[test]
fn a_redirect_from_the_script_is_followed_to_its_reply() {
    let server = tiny_http::Server::http("127.0.0.1:0").unwrap();
    let url = format!("http://{}/exec", server.server_addr());
    let seen = std::thread::spawn(move || {
        let mut seen = Vec::new();
        for first in [true, false] {
            let mut request = server.recv().unwrap();
            let mut body = String::new();
            request.as_reader().read_to_string(&mut body).unwrap();
            seen.push((request.method().to_string(), request.url().to_string(), body));
            let response = if first {
                tiny_http::Response::from_string("").with_status_code(302).with_header(
                    tiny_http::Header::from_bytes("Location", "/reply").unwrap(),
                )
            } else {
                tiny_http::Response::from_string(r#"{"ok":true}"#)
            };
            request.respond(response).unwrap();
        }
        seen
    });
    assert_eq!(registru::sheet::post(&url, "rows"), json!({ "ok": true }));
    let seen = seen.join().unwrap();
    assert_eq!(seen[0], ("POST".into(), "/exec".into(), "rows".into()));
    assert_eq!(seen[1], ("GET".into(), "/reply".into(), String::new()));
    // Nothing listens here any more.
    assert_eq!(registru::sheet::post(&url, "rows"), json!({ "ok": false, "error": "unreachable" }));
}

/// What must be untouched when a save is refused: photos, their history and pictures, and the next code.
fn state(db: &Connection) -> String {
    let one = |query: &str| db.query_row(query, [], |row| row.get::<_, String>(0)).unwrap();
    [
        data(db)["photos"].to_string(),
        one("SELECT count(*) || '' FROM photo_events"),
        one("SELECT count(*) || '' FROM thumbnails"),
        one("SELECT group_concat(key || '=' || value) FROM settings"),
    ]
    .join("\n")
}

fn folders_in(dir: &Path) -> usize {
    fs::read_dir(dir).map_or(0, |d| d.count())
}

#[test]
fn several_new_photos_are_saved_all_or_none() {
    let (db, dir) = (memory(), Temp::new());
    let root = dir.0.join("archive");
    let three = |last: &str| ["One", "Two", last].map(|title| input(json!({ "title": title, "year": 2026 })));
    let before = state(&db);

    // Refused by a rule on the third.
    let refused = folders::create_photos(&db, &three(""), &root);
    assert!(matches!(&refused, Err(Error::Row(2, _))));
    assert_eq!(rule(refused), "title_required");
    assert_eq!(state(&db), before);
    assert!(!root.exists(), "no folder is left behind");

    // The database itself failing on the third.
    db.execute_batch("CREATE TRIGGER stop BEFORE INSERT ON photos WHEN NEW.title = 'Three' BEGIN SELECT RAISE(ABORT, 'disk full'); END")
        .unwrap();
    assert!(folders::create_photos(&db, &three("Three"), &root).is_err());
    assert_eq!(state(&db), before);
    assert!(!root.exists());

    db.execute_batch("DROP TRIGGER stop").unwrap();
    assert_eq!(folders::create_photos(&db, &three("Three"), &root).unwrap().len(), 3);
    assert_eq!(folders_in(&root), 3);
}

#[test]
fn a_photo_whose_folder_cannot_be_made_is_not_saved() {
    let (db, dir) = (memory(), Temp::new());
    let blocked = dir.0.join("a-file");
    fs::write(&blocked, "not a folder").unwrap();
    let before = state(&db);
    let refused = folders::create_photos(&db, &[input(json!({ "title": "Pod", "year": 2026 }))], &blocked);
    assert_eq!(rule(refused), "folder_unavailable");
    assert_eq!(state(&db), before);
}

#[test]
fn several_changes_are_saved_all_or_none() {
    let db = memory();
    let ids = ["One", "Two"].map(|title| id_of(&r::create_photo(&db, &input(json!({ "title": title, "year": 2026 }))).unwrap()));
    let before = state(&db);
    let changes = |second: &str| [input(json!({ "id": ids[0], "title": "Changed" })), input(json!({ "id": ids[1], "title": second }))];

    let refused = r::update_photos(&db, &changes(""));
    assert!(matches!(&refused, Err(Error::Row(1, _))));
    assert_eq!(state(&db), before);

    r::update_photos(&db, &changes("Also changed")).unwrap();
    assert_ne!(state(&db), before);
}
