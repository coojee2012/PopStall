//! Image metadata cleanup: re-encode photos into a new folder so EXIF,
//! GPS, XMP, and IPTC blocks are not carried into a shared copy.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Manager};

use super::fsutil::{
    collect_files, create_output_dir, folder_label, is_image, reencode_image, relative_path,
    sanitize_label,
};

const MAX_FILES: usize = 1000;
const JPEG_QUALITY: u8 = 92;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MetadataCleanResult {
    pub output: String,
    pub scanned: usize,
    pub cleaned: usize,
    pub copied: usize,
    pub failed: usize,
    pub before_bytes: u64,
    pub after_bytes: u64,
    pub truncated: bool,
    pub errors: Vec<String>,
}

#[tauri::command]
pub async fn tool_metadata_clean(
    app: AppHandle,
    input: String,
) -> Result<MetadataCleanResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_clean(&input, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

fn run_clean(input: &str, data_dir: &Path) -> Result<MetadataCleanResult, String> {
    let root = PathBuf::from(input);
    if !root.exists() {
        return Err(format!("输入不存在：{input}"));
    }
    if !root.is_dir() {
        return Err("无法读取文件夹：输入不是文件夹".to_string());
    }

    let all_files = collect_files(&root)?;
    if all_files.is_empty() {
        return Err("没有找到可处理的文件".to_string());
    }
    let truncated = all_files.len() > MAX_FILES;
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0);
    let name = format!("{stamp}-{}", sanitize_label(&folder_label(&root)));
    let output = create_output_dir(&root, data_dir, "metadata-clean", &name)?;

    let mut scanned = 0usize;
    let mut cleaned = 0usize;
    let mut copied = 0usize;
    let mut failed = 0usize;
    let mut before_bytes = 0u64;
    let mut after_bytes = 0u64;
    let mut errors = Vec::new();

    for source in all_files.into_iter().take(MAX_FILES) {
        let relative = relative_path(&root, &source);
        let target = output.join(&relative);
        if let Some(parent) = target.parent() {
            if let Err(err) = fs::create_dir_all(parent) {
                failed += 1;
                if errors.len() < 12 {
                    errors.push(format!("{relative}：{err}"));
                }
                continue;
            }
        }
        let before = fs::metadata(&source).map(|m| m.len()).unwrap_or(0);
        before_bytes = before_bytes.saturating_add(before);
        scanned += 1;

        if is_image(&source) {
            match reencode_image(&source, &target, JPEG_QUALITY) {
                Ok(()) => cleaned += 1,
                Err(err) => {
                    failed += 1;
                    let _ = fs::remove_file(&target);
                    if let Err(copy_err) = fs::copy(&source, &target) {
                        if errors.len() < 12 {
                            errors.push(format!("{relative}：{copy_err}"));
                        }
                        continue;
                    }
                    if errors.len() < 12 {
                        errors.push(format!("{relative}：{err}"));
                    }
                }
            }
        } else {
            match fs::copy(&source, &target) {
                Ok(_) => copied += 1,
                Err(err) => {
                    failed += 1;
                    if errors.len() < 12 {
                        errors.push(format!("{relative}：{err}"));
                    }
                    continue;
                }
            }
        }

        let after = fs::metadata(&target).map(|m| m.len()).unwrap_or(0);
        after_bytes = after_bytes.saturating_add(after);
    }

    Ok(MetadataCleanResult {
        output: output.to_string_lossy().into_owned(),
        scanned,
        cleaned,
        copied,
        failed,
        before_bytes,
        after_bytes,
        truncated,
        errors,
    })
}

#[cfg(test)]
mod tests {
    use super::run_clean;
    use std::fs;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(name: &str) -> PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!("popstall-metadata-{name}-{stamp}"));
        fs::create_dir_all(&path).unwrap();
        path
    }

    #[test]
    fn reencodes_images_and_copies_other_files() {
        let root = temp_dir("root");
        let data = temp_dir("data");
        image::RgbaImage::new(8, 8)
            .save(root.join("photo.png"))
            .unwrap();
        fs::write(root.join("notes.txt"), b"hello").unwrap();

        let result = run_clean(root.to_str().unwrap(), &data).unwrap();
        assert_eq!(result.scanned, 2);
        assert_eq!(result.cleaned, 1);
        assert_eq!(result.copied, 1);
        assert_eq!(result.failed, 0);
        assert!(
            PathBuf::from(&result.output)
                .parent()
                .unwrap()
                .ends_with("整理")
        );
        assert!(PathBuf::from(&result.output).join("photo.png").exists());
        assert!(PathBuf::from(&result.output).join("notes.txt").exists());
    }
}
