// One double-click starts the app with no window; it is closed from the app itself.
#![cfg_attr(windows, windows_subsystem = "windows")]

use std::net::TcpListener;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use registru::app::{self, App, log};
use registru::registry::Moment;
use registru::{Error, Result, db, registry};

fn var(name: &str) -> Option<String> {
    std::env::var(name).ok().filter(|v| !v.is_empty())
}

fn open_browser(url: &str) {
    if var("NO_OPEN").is_some() {
        return;
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let _ = std::process::Command::new("cmd").args(["/c", "start", "", url]).creation_flags(CREATE_NO_WINDOW).status();
    }
    #[cfg(not(windows))]
    let _ = url;
}

/// A program without a window has to show a start-up failure in a box.
fn show_failure(message: &str) {
    log(message);
    #[cfg(windows)]
    if var("NO_OPEN").is_none() {
        #[link(name = "user32")]
        unsafe extern "system" {
            fn MessageBoxW(window: *mut core::ffi::c_void, text: *const u16, title: *const u16, kind: u32) -> i32;
        }
        let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
        const ICON_ERROR: u32 = 0x10;
        unsafe {
            MessageBoxW(std::ptr::null_mut(), wide(message).as_ptr(), wide("Registru").as_ptr(), ICON_ERROR);
        }
    }
}

fn start() -> Result<()> {
    // Next to the program, wherever it was started from.
    let data = match var("DATA_DIR") {
        Some(dir) => PathBuf::from(dir),
        None => std::env::current_exe()?.parent().map(PathBuf::from).unwrap_or_default().join("data"),
    };
    let data = std::path::absolute(data)?;
    std::fs::create_dir_all(&data)?;
    app::log_to(data.join("server.log"));
    std::panic::set_hook(Box::new(|info| log(&format!("Crash: {info}"))));

    let port: u16 = var("PORT").and_then(|p| p.parse().ok()).filter(|p| *p != 0).unwrap_or(4321);
    let host = var("HOST").unwrap_or_else(|| "127.0.0.1".into());
    let url = format!("http://127.0.0.1:{port}");

    // After an update the old program needs a moment to let go of the port.
    let after_update = std::env::args().any(|a| a == "--after-update");
    let mut bound = TcpListener::bind((host.as_str(), port));
    for _ in 0..300 {
        if !after_update || bound.is_ok() {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
        bound = TcpListener::bind((host.as_str(), port));
    }

    // The port comes first, so a second start never touches the data.
    let listener = match bound {
        Ok(listener) => listener,
        Err(e) if e.kind() == std::io::ErrorKind::AddrInUse && !after_update => {
            log(&format!("Already running / Rulează deja: {url}"));
            open_browser(&url);
            return Ok(());
        }
        Err(e) => return Err(e.into()),
    };
    let database = Arc::new(Mutex::new(db::open(&data.join("registry.db"), true)?));
    let backups = data.join("backups");

    let auto_backup = {
        let (database, backups) = (database.clone(), backups.clone());
        // None: no copy was due. Some(None): made. Some(message): it failed.
        move |moment| {
            let db = database.lock().unwrap_or_else(|e| e.into_inner());
            match registry::auto_backup(&db, &backups, moment) {
                Ok(made) => made.map(|_| None),
                Err(e) => {
                    let message = format!("Backup failed / Copia de siguranță a eșuat: {e}");
                    log(&message);
                    Some(Some(message))
                }
            }
        }
    };
    let on_close = auto_backup.clone();
    // Copies made without pressing the button, as often as the settings say.
    *app::problem() = auto_backup(Moment::Start).flatten();

    let app = Arc::new(App {
        db: database,
        backup_dir: backups,
        photos_dir: data.join("photos"),
        exe: if cfg!(windows) { std::env::current_exe().ok() } else { None },
        on_quit: Some(Box::new(move || {
            // There is no screen left to show it on.
            if let Some(message) = on_close(Moment::Close).flatten() {
                show_failure(&message);
            }
            // Gives the answer to the Close button time to leave.
            std::thread::sleep(std::time::Duration::from_millis(300));
            std::process::exit(0);
        })),
    });
    let server = tiny_http::Server::from_listener(listener, None).map_err(|e| Error::Other(e.to_string()))?;
    app::serve(app, Arc::new(server));
    log(&format!("Print registry / Registru: {url}"));
    // After an update the page that asked for it is still open.
    if !after_update {
        open_browser(&url);
    }
    loop {
        std::thread::sleep(std::time::Duration::from_secs(60 * 60));
        if let Some(outcome) = auto_backup(Moment::Hour) {
            *app::problem() = outcome;
        }
    }
}

fn main() {
    // Asked by an older version before it lets this one take its place.
    if std::env::args().any(|a| a == "--version") {
        println!("Registru {}", env!("CARGO_PKG_VERSION"));
        return;
    }
    if let Err(e) = start() {
        show_failure(&format!("The app could not start. / Aplicația nu a putut porni.\n\n{e}"));
        std::process::exit(1);
    }
}
