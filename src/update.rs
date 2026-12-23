//! Replaces the program with a newer published one, only when asked.

use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde_json::{Value, json};
use sha2::{Digest, Sha256};

use crate::error::fail;
use crate::{Error, Result};

/// Where new versions are published. It is built into the program, so the repository must stay public.
const RELEASES: &str = "https://api.github.com/repos/Petrutz14/Tata_Inventar_Rust/releases/latest";
/// The file a release must carry.
const ASSET: &str = "Registru.exe";
const VERSION: &str = env!("CARGO_PKG_VERSION");
const LOCAL: &str = "http://127.0.0.1:";

struct Release {
    version: String,
    url: String,
    size: u64,
    sha256: String,
}

/// Another address is accepted only on this computer, for testing.
fn source() -> String {
    std::env::var("UPDATE_URL").ok().filter(|url| url.starts_with(LOCAL)).unwrap_or_else(|| RELEASES.into())
}

fn broken<E: std::fmt::Display>(code: &'static str) -> impl Fn(E) -> Error {
    move |e| Error::Explained(code.into(), e.to_string())
}

fn download(url: &str, limit: u64) -> Result<Vec<u8>> {
    let agent: ureq::Agent = ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(180))).build().into();
    let mut response = agent.get(url).header("User-Agent", "Registru").call().map_err(|e| match e {
        // Also what a private repository answers.
        ureq::Error::StatusCode(404) => Error::Explained("update_none".into(), format!("{url}: HTTP 404")),
        other => Error::Explained("update_unreachable".into(), format!("{url}: {other}")),
    })?;
    response.body_mut().with_config().limit(limit).read_to_vec().map_err(broken("update_unreachable"))
}

/// `v1.10.0` as numbers, so it sorts after `v1.9.0`.
fn numbers(version: &str) -> Option<[u64; 3]> {
    let mut parts = version.strip_prefix('v').unwrap_or(version).split('.').map(|p| p.parse().ok());
    let found = [parts.next()??, parts.next()??, parts.next()??];
    parts.next().is_none().then_some(found)
}

fn newer(version: &str) -> bool {
    numbers(version) > numbers(VERSION)
}

fn latest() -> Result<Release> {
    let body = download(&source(), 1024 * 1024)?;
    let release: Value = serde_json::from_slice(&body).map_err(broken("update_unreachable"))?;
    let bad = |what: &str| Error::Explained("update_bad_release".into(), what.to_string());
    let tag = release["tag_name"].as_str().ok_or_else(|| bad("no tag"))?;
    let version = tag.strip_prefix('v').unwrap_or(tag).to_string();
    if numbers(&version).is_none() {
        return Err(bad(&format!("the tag {tag} is not a version such as v1.2.0")));
    }
    let asset = release["assets"].as_array().and_then(|all| all.iter().find(|a| a["name"] == ASSET));
    let asset = asset.ok_or_else(|| bad(&format!("the release has no file named {ASSET}")))?;
    let url = asset["browser_download_url"].as_str().ok_or_else(|| bad("no download address"))?;
    if !(url.starts_with("https://") || (source().starts_with(LOCAL) && url.starts_with(LOCAL))) {
        return Err(bad("the download address is not secure"));
    }
    let sha256 = asset["digest"].as_str().and_then(|d| d.strip_prefix("sha256:"));
    Ok(Release {
        version,
        url: url.into(),
        size: asset["size"].as_u64().ok_or_else(|| bad("no file size"))?,
        sha256: sha256.ok_or_else(|| bad("GitHub gave no checksum for the file"))?.to_lowercase(),
    })
}

pub fn check() -> Result<Value> {
    let release = latest()?;
    Ok(json!({ "current": VERSION, "latest": release.version, "available": newer(&release.version) }))
}

/// The downloaded program, checked and waiting beside the running one.
pub struct Staged {
    pub version: String,
    file: PathBuf,
}

impl Drop for Staged {
    /// A download that was not used is removed. After the swap there is nothing left under this name.
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.file);
    }
}

pub fn stage(exe: &Path) -> Result<Staged> {
    let release = latest()?;
    if !newer(&release.version) {
        return fail("update_current");
    }
    let bytes = download(&release.url, 200 * 1024 * 1024)?;
    let sum: String = Sha256::digest(&bytes).iter().map(|b| format!("{b:02x}")).collect();
    if bytes.len() as u64 != release.size || sum != release.sha256 {
        return Err(Error::Explained("update_damaged".into(), format!("got {} bytes with sha256 {sum}", bytes.len())));
    }
    let file = exe.with_extension("new.exe");
    std::fs::write(&file, &bytes).map_err(broken("update_no_write"))?;
    // It has to run on this computer and be the version it claims, before it takes the old one's place.
    match version_of(&file) {
        Ok(said) if said == format!("Registru {}", release.version) => Ok(Staged { version: release.version, file }),
        outcome => {
            let _ = std::fs::remove_file(&file);
            let detail = match outcome {
                Ok(said) => format!("the new program answered \"{said}\""),
                Err(e) => e.to_string(),
            };
            Err(Error::Explained("update_wont_run".into(), detail))
        }
    }
}

fn version_of(file: &Path) -> std::io::Result<String> {
    // NO_OPEN keeps a program that does not know the question from opening a window.
    let mut child = Command::new(file).arg("--version").env("NO_OPEN", "1").stdout(Stdio::piped()).spawn()?;
    let deadline = Instant::now() + Duration::from_secs(20);
    while child.try_wait()?.is_none() {
        if Instant::now() > deadline {
            child.kill()?;
            child.wait()?;
            return Err(std::io::Error::other("the new program did not answer"));
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    let mut said = String::new();
    if let Some(mut out) = child.stdout.take() {
        out.read_to_string(&mut said)?;
    }
    Ok(said.trim().to_string())
}

/// Puts the new program under the old name and starts it. The old one is kept as `-previous`.
/// Whatever fails, the old program ends up back in its place.
pub fn swap(exe: &Path, staged: &Staged) -> Result<()> {
    let name = exe.file_stem().unwrap_or_default().to_string_lossy();
    let previous = exe.with_file_name(format!("{name}-previous.exe"));
    let _ = std::fs::remove_file(&previous);
    // Windows lets a running program be renamed, though not overwritten.
    std::fs::rename(exe, &previous).map_err(broken("update_no_write"))?;
    let back = |e: std::io::Error| {
        let _ = std::fs::rename(&previous, exe);
        Error::Explained("update_no_write".into(), e.to_string())
    };
    std::fs::rename(&staged.file, exe).map_err(back)?;
    if let Err(e) = Command::new(exe).arg("--after-update").spawn() {
        let _ = std::fs::rename(exe, &staged.file);
        return Err(back(e));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_compare_as_numbers() {
        assert!(numbers("v1.10.0") > numbers("1.9.0"));
        assert!(!newer(VERSION) && !newer("v0.9.9") && newer("v99.0.0"));
        assert_eq!(numbers("1.2"), None);
        assert_eq!(numbers("1.2.0.1"), None);
    }
}
