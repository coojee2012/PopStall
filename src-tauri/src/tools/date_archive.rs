//! Archive loose files into year/month (or day) folders using EXIF or file
//! modification dates. Preview, apply, and undo are separate commands.

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use super::fsutil::{collect_files, relative_path, safe_relative};
use super::image_format::photo_stamp;

const MAX_FILES: usize = 5000;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct DateArchiveOptions {
    pub source: String,
    pub granularity: String,
}

impl Default for DateArchiveOptions {
    fn default() -> Self {
        Self {
            source: "exif".to_string(),
            granularity: "month".to_string(),
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DateArchiveItem {
    pub from: String,
    pub to: String,
    pub date: String,
    pub conflict: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DateArchivePlan {
    pub root: String,
    pub items: Vec<DateArchiveItem>,
    pub changed: usize,
    pub conflicts: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DateArchiveApplyResult {
    pub undo: String,
    pub moved: usize,
    pub items: Vec<DateArchiveItem>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DateArchiveUndoResult {
    pub restored: usize,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UndoManifest {
    root: String,
    pairs: Vec<(String, String)>,
}

#[tauri::command]
pub fn tool_date_archive_plan(input: String, options: DateArchiveOptions) -> Result<DateArchivePlan, String> {
    run_plan(&input, &options)
}

#[tauri::command]
pub async fn tool_date_archive_apply(
    app: AppHandle,
    input: String,
    options: DateArchiveOptions,
) -> Result<DateArchiveApplyResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_apply(&input, &options, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn tool_date_archive_undo(app: AppHandle, undo: String) -> Result<DateArchiveUndoResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_undo(&undo, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

fn run_plan(input: &str, options: &DateArchiveOptions) -> Result<DateArchivePlan, String> {
    let root = canonical_root(input)?;
    let use_exif = match options.source.as_str() {
        "exif" => true,
        "modified" => false,
        _ => return Err("未知的日期来源。".to_string()),
    };
    let by_day = match options.granularity.as_str() {
        "month" => false,
        "day" => true,
        _ => return Err("未知的归档粒度。".to_string()),
    };

    let files = collect_files(&root)?;
    if files.is_empty() {
        return Err("这个文件夹里没有文件。".to_string());
    }
    let files = if files.len() > MAX_FILES {
        &files[..MAX_FILES]
    } else {
        &files[..]
    };

    let mut items = Vec::with_capacity(files.len());
    let mut taken = BTreeSet::new();
    let mut conflicts = 0usize;
    let mut changed = 0usize;
    for path in files {
        let from = relative_path(&root, path);
        let date = photo_stamp(path, !use_exif).unwrap_or_default();
        if date.len() < 8 {
            continue;
        }
        let year = &date[0..4];
        let month = &date[4..6];
        let day = &date[6..8];
        let folder = if by_day {
            format!("{year}/{year}-{month}/{year}-{month}-{day}")
        } else {
            format!("{year}/{year}-{month}")
        };
        let name = path
            .file_name()
            .map(|value| value.to_string_lossy().into_owned())
            .unwrap_or_else(|| "file".to_string());
        let to = format!("{folder}/{name}");
        if from == to {
            continue;
        }
        let conflict = root.join(&to).exists() || !taken.insert(to.clone());
        if conflict {
            conflicts += 1;
        } else {
            changed += 1;
        }
        items.push(DateArchiveItem {
            from,
            to,
            date: date[..8].to_string(),
            conflict,
        });
    }
    if items.is_empty() {
        return Err("没有需要归档的文件。".to_string());
    }
    Ok(DateArchivePlan {
        root: root.to_string_lossy().into_owned(),
        items,
        changed,
        conflicts,
    })
}

fn run_apply(
    input: &str,
    options: &DateArchiveOptions,
    data_dir: &Path,
) -> Result<DateArchiveApplyResult, String> {
    let plan = run_plan(input, options)?;
    if plan.conflicts > 0 {
        return Err(format!(
            "有 {} 个目标文件已存在，请换一个文件夹或先整理重名文件。",
            plan.conflicts
        ));
    }
    if plan.changed == 0 {
        return Err("没有文件需要归档。".to_string());
    }
    let root = PathBuf::from(&plan.root);
    let stamp = timestamp();
    let undo_dir = data_dir.join("date-archive-undo");
    fs::create_dir_all(&undo_dir).map_err(|err| format!("无法创建撤销目录：{err}"))?;
    let undo_path = undo_dir.join(format!("{stamp}-date-archive.json"));
    let pairs = plan
        .items
        .iter()
        .map(|item| (item.from.clone(), item.to.clone()))
        .collect::<Vec<_>>();
    let manifest = UndoManifest {
        root: plan.root.clone(),
        pairs: pairs.clone(),
    };
    let json = serde_json::to_vec_pretty(&manifest).map_err(|err| format!("无法保存撤销清单：{err}"))?;
    fs::write(&undo_path, json).map_err(|err| format!("无法保存撤销清单：{err}"))?;

    let mut moved = Vec::new();
    for pair in &pairs {
        let source = root.join(&pair.0);
        let target = root.join(&pair.1);
        if let Some(parent) = target.parent() {
            if let Err(err) = fs::create_dir_all(parent) {
                rollback(&root, &moved);
                let _ = fs::remove_file(&undo_path);
                return Err(format!("无法创建归档目录：{err}"));
            }
        }
        if let Err(err) = fs::rename(&source, &target) {
            rollback(&root, &moved);
            let _ = fs::remove_file(&undo_path);
            return Err(format!("归档失败：{err}"));
        }
        moved.push(pair.clone());
    }

    Ok(DateArchiveApplyResult {
        undo: undo_path.to_string_lossy().into_owned(),
        moved: moved.len(),
        items: plan.items,
    })
}

fn rollback(root: &Path, pairs: &[(String, String)]) {
    for pair in pairs.iter().rev() {
        let _ = fs::rename(root.join(&pair.1), root.join(&pair.0));
    }
}

fn run_undo(undo: &str, data_dir: &Path) -> Result<DateArchiveUndoResult, String> {
    let undo_dir = data_dir
        .join("date-archive-undo")
        .canonicalize()
        .map_err(|err| format!("无法读取撤销目录：{err}"))?;
    let manifest_path = PathBuf::from(undo)
        .canonicalize()
        .map_err(|err| format!("无法读取撤销清单：{err}"))?;
    if !manifest_path.starts_with(&undo_dir) {
        return Err("撤销清单不在允许的目录里。".to_string());
    }
    let bytes = fs::read(&manifest_path).map_err(|err| format!("无法读取撤销清单：{err}"))?;
    let manifest: UndoManifest =
        serde_json::from_slice(&bytes).map_err(|err| format!("撤销清单格式不对：{err}"))?;
    let root = canonical_root(&manifest.root)?;

    for pair in manifest.pairs.iter().rev() {
        let from = safe_relative(&pair.0).ok_or_else(|| "撤销清单里有不安全路径。".to_string())?;
        let to = safe_relative(&pair.1).ok_or_else(|| "撤销清单里有不安全路径。".to_string())?;
        if !root.join(&to).is_file() {
            return Err(format!("找不到要撤销的文件：{}", pair.1));
        }
        if root.join(&from).exists() {
            return Err(format!("撤销目标已存在：{}", pair.0));
        }
    }
    let mut restored = 0usize;
    for pair in manifest.pairs.iter().rev() {
        let from = safe_relative(&pair.0).ok_or_else(|| "撤销清单里有不安全路径。".to_string())?;
        let to = safe_relative(&pair.1).ok_or_else(|| "撤销清单里有不安全路径。".to_string())?;
        fs::rename(root.join(to), root.join(from)).map_err(|err| format!("撤销失败：{err}"))?;
        restored += 1;
    }
    let _ = fs::remove_file(manifest_path);
    Ok(DateArchiveUndoResult { restored })
}

fn canonical_root(input: &str) -> Result<PathBuf, String> {
    let path = PathBuf::from(input);
    if !path.exists() {
        return Err(format!("输入不存在：{input}"));
    }
    let path = fs::canonicalize(&path).map_err(|err| format!("无法读取文件夹：{err}"))?;
    if !path.is_dir() {
        return Err("请选择一个文件夹。".to_string());
    }
    Ok(path)
}

fn timestamp() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    #[test]
    fn manifest_paths_are_validated() {
        assert!(super::safe_relative("2026/2026-12/a.txt").is_some());
        assert!(super::safe_relative("../outside.txt").is_none());
    }
}
