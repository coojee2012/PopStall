//! Writable scratch paths. On Android, `std::env::temp_dir()` is often
//! `/data/local/tmp` which the app cannot create files in (EACCES / os error 13).
//! Prefer the Tauri app data directory initialized at startup.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

static APP_DATA: OnceLock<PathBuf> = OnceLock::new();

pub fn init(data_dir: &Path) {
    let media = data_dir.join("media-cache");
    let thumbs = data_dir.join("thumbs");
    let _ = std::fs::create_dir_all(&media);
    let _ = std::fs::create_dir_all(&thumbs);
    let _ = APP_DATA.set(data_dir.to_path_buf());
}

fn scratch_dir(name: &str) -> PathBuf {
    if let Some(root) = APP_DATA.get() {
        let dir = root.join(name);
        let _ = std::fs::create_dir_all(&dir);
        return dir;
    }
    // Unit tests / early calls before setup: fall back to process temp.
    let dir = std::env::temp_dir().join(format!("popstall-{name}"));
    let _ = std::fs::create_dir_all(&dir);
    dir
}

pub fn media_cache_file(seq: u64) -> PathBuf {
    scratch_dir("media-cache").join(format!("popstall-{}-{seq}.media", std::process::id()))
}

pub fn thumb_cache_file(name: &str) -> PathBuf {
    scratch_dir("thumbs").join(name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn media_cache_falls_back_before_init() {
        let path = media_cache_file(42);
        assert!(path.to_string_lossy().contains("popstall-"));
        assert!(path.extension().is_some_and(|ext| ext == "media"));
    }
}
