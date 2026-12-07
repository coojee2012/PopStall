//! Local duplicate finder: group files by size and BLAKE3, then move
//! selected duplicates into an in-app trash folder instead of deleting them.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Manager};

use super::fsutil::{
    collect_files, digest_file, folder_label, relative_path, safe_relative, sanitize_label,
};

const MAX_FILES: usize = 2000;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DedupeGroup {
    pub digest: String,
    pub size: u64,
    pub wasted_bytes: u64,
    pub files: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DedupeScan {
    pub root: String,
    pub label: String,
    pub file_count: usize,
    pub group_count: usize,
    pub duplicate_count: usize,
    pub wasted_bytes: u64,
    pub groups: Vec<DedupeGroup>,
    pub truncated: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DedupeRemoveResult {
    pub moved: usize,
    pub trash: String,
    pub files: Vec<String>,
    pub errors: Vec<String>,
}

#[tauri::command]
pub async fn tool_dedupe_scan(input: String) -> Result<DedupeScan, String> {
    tokio::task::spawn_blocking(move || run_scan(&input))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn tool_dedupe_remove(
    app: AppHandle,
    input: String,
    paths: Vec<String>,
) -> Result<DedupeRemoveResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_remove(&input, paths, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

fn run_scan(input: &str) -> Result<DedupeScan, String> {
    let root = PathBuf::from(input);
    if !root.exists() {
        return Err(format!("输入不存在：{input}"));
    }
    if !root.is_dir() {
        return Err("无法读取文件夹：输入不是文件夹".to_string());
    }
    let all_files = collect_files(&root)?;
    let truncated = all_files.len() > MAX_FILES;
    let mut by_size: BTreeMap<u64, Vec<PathBuf>> = BTreeMap::new();
    for path in all_files.into_iter().take(MAX_FILES) {
        let Ok(metadata) = fs::metadata(&path) else {
            continue;
        };
        if !metadata.is_file() || metadata.len() == 0 {
            continue;
        }
        by_size.entry(metadata.len()).or_default().push(path);
    }

    let mut by_digest: BTreeMap<(u64, String), Vec<String>> = BTreeMap::new();
    for (size, paths) in by_size {
        if paths.len() < 2 {
            continue;
        }
        for path in paths {
            let Ok((actual_size, digest)) = digest_file(&path) else {
                continue;
            };
            if actual_size != size {
                continue;
            }
            by_digest
                .entry((size, digest))
                .or_default()
                .push(relative_path(&root, &path));
        }
    }

    let file_count = by_digest.values().map(Vec::len).sum::<usize>();
    let mut groups = Vec::new();
    for ((size, digest), mut files) in by_digest {
        if files.len() < 2 {
            continue;
        }
        files.sort();
        groups.push(DedupeGroup {
            digest,
            size,
            wasted_bytes: size.saturating_mul(files.len().saturating_sub(1) as u64),
            files,
        });
    }
    groups.sort_by(|left, right| {
        right
            .wasted_bytes
            .cmp(&left.wasted_bytes)
            .then_with(|| left.files.first().cmp(&right.files.first()))
    });

    let duplicate_count = groups
        .iter()
        .map(|group| group.files.len().saturating_sub(1))
        .sum();
    let wasted_bytes = groups.iter().map(|group| group.wasted_bytes).sum();

    Ok(DedupeScan {
        root: input.to_string(),
        label: folder_label(&root),
        file_count,
        group_count: groups.len(),
        duplicate_count,
        wasted_bytes,
        groups,
        truncated,
    })
}

fn run_remove(
    input: &str,
    paths: Vec<String>,
    data_dir: &Path,
) -> Result<DedupeRemoveResult, String> {
    if paths.is_empty() {
        return Err("没有选择要移走的副本".to_string());
    }
    let root = fs::canonicalize(input).map_err(|err| format!("无法读取文件夹：{err}"))?;
    if !root.is_dir() {
        return Err("无法读取文件夹：输入不是文件夹".to_string());
    }
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0);
    let trash = data_dir
        .join("dedupe-trash")
        .join(format!("{stamp}-{}", sanitize_label(&folder_label(&root))));
    fs::create_dir_all(&trash).map_err(|err| format!("无法创建回收目录：{err}"))?;

    let mut moved = 0usize;
    let mut moved_files = Vec::new();
    let mut errors = Vec::new();
    for relative in paths {
        let Some(safe) = safe_relative(&relative) else {
            errors.push(format!("路径不安全：{relative}"));
            continue;
        };
        let source = root.join(&safe);
        let canonical = match fs::canonicalize(&source) {
            Ok(path) => path,
            Err(err) => {
                errors.push(format!("{relative}：{err}"));
                continue;
            }
        };
        if !canonical.starts_with(&root) {
            errors.push(format!("路径越界：{relative}"));
            continue;
        }
        if !canonical.is_file() {
            errors.push(format!("不是文件：{relative}"));
            continue;
        }
        let target = unique_target(&trash, &safe);
        if let Some(parent) = target.parent() {
            if let Err(err) = fs::create_dir_all(parent) {
                errors.push(format!("{relative}：{err}"));
                continue;
            }
        }
        match move_file(&canonical, &target) {
            Ok(()) => {
                moved += 1;
                moved_files.push(relative);
            }
            Err(err) => errors.push(format!("{relative}：{err}")),
        }
    }

    Ok(DedupeRemoveResult {
        moved,
        trash: trash.to_string_lossy().into_owned(),
        files: moved_files,
        errors,
    })
}

fn unique_target(trash: &Path, relative: &Path) -> PathBuf {
    let mut target = trash.join(relative);
    if !target.exists() {
        return target;
    }
    let parent = target.parent().unwrap_or(trash).to_path_buf();
    let stem = target
        .file_stem()
        .map(|value| value.to_string_lossy().into_owned())
        .unwrap_or_else(|| "file".to_string());
    let extension = target
        .extension()
        .map(|value| format!(".{}", value.to_string_lossy()))
        .unwrap_or_default();
    let mut index = 1usize;
    loop {
        target = parent.join(format!("{stem}-{index}{extension}"));
        if !target.exists() {
            return target;
        }
        index += 1;
    }
}

fn move_file(source: &Path, target: &Path) -> Result<(), String> {
    match fs::rename(source, target) {
        Ok(()) => Ok(()),
        Err(_) => {
            fs::copy(source, target).map_err(|err| err.to_string())?;
            fs::remove_file(source).map_err(|err| err.to_string())?;
            Ok(())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{run_remove, run_scan};
    use std::fs;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(name: &str) -> PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!("popstall-dedupe-{name}-{stamp}"));
        fs::create_dir_all(&path).unwrap();
        path
    }

    #[test]
    fn finds_and_moves_duplicates_without_deleting_them() {
        let root = temp_dir("root");
        let data = temp_dir("data");
        fs::write(root.join("a.txt"), b"same bytes").unwrap();
        fs::write(root.join("b.txt"), b"same bytes").unwrap();
        fs::write(root.join("c.txt"), b"other bytes").unwrap();

        let scan = run_scan(root.to_str().unwrap()).unwrap();
        assert_eq!(scan.group_count, 1);
        assert_eq!(scan.duplicate_count, 1);
        assert_eq!(scan.groups[0].files.len(), 2);

        let moved = run_remove(root.to_str().unwrap(), vec!["b.txt".to_string()], &data).unwrap();
        assert_eq!(moved.moved, 1);
        assert!(root.join("a.txt").exists());
        assert!(!root.join("b.txt").exists());
        assert!(PathBuf::from(&moved.trash).join("b.txt").exists());
    }
}
