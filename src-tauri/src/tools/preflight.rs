//! Local sharing preflight: find OS junk, empty folders, unsafe filenames,
//! large files, sensitive names, and photo metadata before sharing a folder.
//! Cleanup moves junk into the in-app trash and only renames files.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, Manager};

use super::audit;
use super::fsutil::{
    collect_directories, collect_files, folder_label, move_paths_to_trash, relative_path,
    sanitize_filename, unique_target, unsafe_filename_reason,
};

const MAX_FILES: usize = 5000;
const MAX_ISSUES: usize = 320;

const JUNK_FILES: &[&str] = &[
    ".ds_store",
    "thumbs.db",
    "desktop.ini",
    "ehthumbs.db",
    ".localized",
];
const JUNK_DIRS: &[&str] = &[
    "__macosx",
    ".spotlight-v100",
    ".trashes",
    ".fseventsd",
    ".temporaryitems",
];

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreflightIssue {
    pub kind: String,
    pub severity: String,
    pub path: String,
    pub detail: String,
    pub fixable: bool,
    pub suggested: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreflightScan {
    pub root: String,
    pub label: String,
    pub file_count: usize,
    pub directory_count: usize,
    pub total_bytes: u64,
    pub issue_count: usize,
    pub fixable_count: usize,
    pub junk_count: usize,
    pub junk_bytes: u64,
    pub empty_dir_count: usize,
    pub unsafe_name_count: usize,
    pub large_file_count: usize,
    pub sensitive_count: usize,
    pub metadata_count: usize,
    pub issues: Vec<PreflightIssue>,
    pub truncated: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreflightCleanResult {
    pub moved_junk: usize,
    pub removed_empty_dirs: usize,
    pub renamed: usize,
    pub trash: String,
    pub errors: Vec<String>,
}

#[tauri::command]
pub async fn tool_preflight_scan(input: String) -> Result<PreflightScan, String> {
    tokio::task::spawn_blocking(move || run_scan(&input))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn tool_preflight_clean(
    app: AppHandle,
    input: String,
) -> Result<PreflightCleanResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_clean(&input, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

fn run_scan(input: &str) -> Result<PreflightScan, String> {
    let root = PathBuf::from(input);
    if !root.exists() {
        return Err(format!("输入不存在：{input}"));
    }
    if !root.is_dir() {
        return Err("无法读取文件夹：输入不是文件夹".to_string());
    }

    let all_files = collect_files(&root)?;
    let all_directories = collect_directories(&root)?;
    let truncated = all_files.len() > MAX_FILES;
    let files = all_files.iter().take(MAX_FILES);
    let mut total_bytes = 0u64;
    for path in files.clone() {
        total_bytes = total_bytes.saturating_add(fs::metadata(path).map(|m| m.len()).unwrap_or(0));
    }

    let mut issues = Vec::new();
    let mut fixable_count = 0usize;
    let mut junk_count = 0usize;
    let mut junk_bytes = 0u64;
    let mut empty_dir_count = 0usize;
    let mut unsafe_name_count = 0usize;
    let mut large_file_count = 0usize;
    let mut sensitive_count = 0usize;
    let mut metadata_count = 0usize;
    let mut junk_directories = HashSet::new();

    for directory in &all_directories {
        if has_junk_ancestor(&root, directory, &junk_directories) {
            continue;
        }
        let name = file_name(directory);
        if is_junk_name(&name, true) {
            junk_directories.insert(directory.clone());
            junk_count += 1;
            fixable_count += 1;
            push_issue(
                &mut issues,
                issue(
                    "junk",
                    "warning",
                    &relative_path(&root, directory),
                    "系统生成的临时文件夹",
                    true,
                    None,
                ),
            );
            continue;
        }
        if is_empty_directory(directory) {
            empty_dir_count += 1;
            fixable_count += 1;
            push_issue(
                &mut issues,
                issue(
                    "emptyDir",
                    "info",
                    &relative_path(&root, directory),
                    "空文件夹",
                    true,
                    None,
                ),
            );
        }
        if unsafe_filename_reason(&name).is_some() {
            unsafe_name_count += 1;
            push_issue(
                &mut issues,
                issue(
                    "unsafeName",
                    "warning",
                    &relative_path(&root, directory),
                    "文件夹名在 Windows 上可能无法创建",
                    false,
                    Some(sanitize_filename(&name)),
                ),
            );
        }
    }

    for path in files {
        if has_junk_ancestor(&root, path, &junk_directories) {
            continue;
        }
        let name = file_name(path);
        let bytes = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
        if is_junk_name(&name, false) {
            junk_count += 1;
            junk_bytes = junk_bytes.saturating_add(bytes);
            fixable_count += 1;
            push_issue(
                &mut issues,
                issue(
                    "junk",
                    "warning",
                    &relative_path(&root, path),
                    "系统生成的临时文件",
                    true,
                    None,
                ),
            );
            continue;
        }
        if let Some(reason) = unsafe_filename_reason(&name) {
            unsafe_name_count += 1;
            fixable_count += 1;
            push_issue(
                &mut issues,
                issue(
                    "unsafeName",
                    "warning",
                    &relative_path(&root, path),
                    reason,
                    true,
                    Some(sanitize_filename(&name)),
                ),
            );
        }
    }

    if let Ok(audit) = audit::run_scan(input) {
        for file in audit.files {
            for detection in file.issues {
                match detection.kind.as_str() {
                    "largeFile" => large_file_count += 1,
                    "sensitiveName" => sensitive_count += 1,
                    "exif" | "gps" | "xmpIptc" => metadata_count += 1,
                    _ => {}
                }
                push_issue(
                    &mut issues,
                    issue(
                        &detection.kind,
                        &detection.severity,
                        &detection.path,
                        detection.detail,
                        false,
                        None,
                    ),
                );
            }
        }
    }

    Ok(PreflightScan {
        root: root.to_string_lossy().into_owned(),
        label: folder_label(&root),
        file_count: all_files.len(),
        directory_count: all_directories.len(),
        total_bytes,
        issue_count: issues.len(),
        fixable_count,
        junk_count,
        junk_bytes,
        empty_dir_count,
        unsafe_name_count,
        large_file_count,
        sensitive_count,
        metadata_count,
        issues,
        truncated,
    })
}

fn run_clean(input: &str, data_dir: &Path) -> Result<PreflightCleanResult, String> {
    let root = PathBuf::from(input);
    if !root.exists() {
        return Err(format!("输入不存在：{input}"));
    }
    if !root.is_dir() {
        return Err("无法读取文件夹：输入不是文件夹".to_string());
    }

    let mut junk_paths = Vec::new();
    let mut junk_directories = HashSet::new();
    for directory in collect_directories(&root)? {
        if has_junk_ancestor(&root, &directory, &junk_directories) {
            continue;
        }
        if is_junk_name(&file_name(&directory), true) {
            junk_directories.insert(directory.clone());
            junk_paths.push(relative_path(&root, &directory));
        }
    }
    for path in collect_files(&root)? {
        if has_junk_ancestor(&root, &path, &junk_directories) {
            continue;
        }
        if is_junk_name(&file_name(&path), false) {
            junk_paths.push(relative_path(&root, &path));
        }
    }

    let (moved_junk, trash, mut errors) = if junk_paths.is_empty() {
        (0usize, String::new(), Vec::new())
    } else {
        let moved = move_paths_to_trash(&root, &junk_paths, data_dir, "preflight-trash")?;
        (moved.moved.len(), moved.trash, moved.errors)
    };

    let mut removed_empty_dirs = 0usize;
    let mut directories = collect_directories(&root)?;
    directories.sort_by_key(|path| std::cmp::Reverse(path.components().count()));
    for directory in directories {
        if !is_empty_directory(&directory) {
            continue;
        }
        match fs::remove_dir(&directory) {
            Ok(()) => removed_empty_dirs += 1,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
            Err(err) => {
                if errors.len() < 12 {
                    errors.push(format!("{}：{err}", relative_path(&root, &directory)));
                }
            }
        }
    }

    let mut renamed = 0usize;
    for path in collect_files(&root)? {
        let name = file_name(&path);
        if unsafe_filename_reason(&name).is_none() {
            continue;
        }
        let suggested = sanitize_filename(&name);
        if suggested == name {
            continue;
        }
        let Some(parent) = path.parent() else {
            continue;
        };
        let target = unique_target(parent, Path::new(&suggested));
        match fs::rename(&path, &target) {
            Ok(()) => renamed += 1,
            Err(err) => {
                if errors.len() < 12 {
                    errors.push(format!("{}：{err}", relative_path(&root, &path)));
                }
            }
        }
    }

    Ok(PreflightCleanResult {
        moved_junk,
        removed_empty_dirs,
        renamed,
        trash,
        errors,
    })
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|value| value.to_string_lossy().into_owned())
        .unwrap_or_default()
}

fn is_junk_name(name: &str, directory: bool) -> bool {
    let lower = name.to_lowercase();
    if directory {
        JUNK_DIRS.contains(&lower.as_str())
    } else {
        JUNK_FILES.contains(&lower.as_str())
    }
}

fn is_empty_directory(path: &Path) -> bool {
    fs::read_dir(path)
        .map(|mut entries| entries.next().is_none())
        .unwrap_or(false)
}

fn has_junk_ancestor(root: &Path, path: &Path, junk_directories: &HashSet<PathBuf>) -> bool {
    let mut current = path.parent();
    while let Some(parent) = current {
        if junk_directories.contains(parent) {
            return true;
        }
        if parent == root {
            break;
        }
        current = parent.parent();
    }
    false
}

fn push_issue(issues: &mut Vec<PreflightIssue>, value: PreflightIssue) {
    if issues.len() < MAX_ISSUES {
        issues.push(value);
    }
}

fn issue(
    kind: &str,
    severity: &str,
    path: &str,
    detail: impl Into<String>,
    fixable: bool,
    suggested: Option<String>,
) -> PreflightIssue {
    PreflightIssue {
        kind: kind.to_string(),
        severity: severity.to_string(),
        path: path.to_string(),
        detail: detail.into(),
        fixable,
        suggested,
    }
}

#[cfg(test)]
mod tests {
    use super::{run_clean, run_scan};
    use std::fs;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(name: &str) -> PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!("popstall-preflight-{name}-{stamp}"));
        fs::create_dir_all(&path).unwrap();
        path
    }

    #[test]
    fn scan_finds_junk_empty_folders_and_unsafe_names() {
        let root = temp_dir("root");
        fs::write(root.join(".DS_Store"), b"junk").unwrap();
        fs::write(root.join("bad:name.txt"), b"hello").unwrap();
        fs::create_dir_all(root.join("empty")).unwrap();
        fs::write(root.join("notes.txt"), b"hello").unwrap();

        let scan = run_scan(root.to_str().unwrap()).unwrap();
        assert_eq!(scan.junk_count, 1);
        assert_eq!(scan.empty_dir_count, 1);
        assert_eq!(scan.unsafe_name_count, 1);
        assert!(scan.fixable_count >= 3);
        assert!(scan.issues.iter().any(|issue| issue.kind == "junk"));
        assert!(scan.issues.iter().any(|issue| issue.kind == "emptyDir"));
        assert!(scan.issues.iter().any(|issue| issue.kind == "unsafeName"));
    }

    #[test]
    fn clean_moves_junk_removes_empty_folders_and_renames_files() {
        let root = temp_dir("root");
        let data = temp_dir("data");
        fs::write(root.join(".DS_Store"), b"junk").unwrap();
        fs::write(root.join("bad:name.txt"), b"hello").unwrap();
        fs::create_dir_all(root.join("empty")).unwrap();

        let result = run_clean(root.to_str().unwrap(), &data).unwrap();
        assert_eq!(result.moved_junk, 1);
        assert_eq!(result.removed_empty_dirs, 1);
        assert_eq!(result.renamed, 1);
        assert!(root.join("bad_name.txt").exists());
        assert!(!root.join(".DS_Store").exists());
        assert!(!root.join("empty").exists());
        assert!(PathBuf::from(result.trash).join(".DS_Store").exists());
    }
}
