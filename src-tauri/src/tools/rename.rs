//! Safe batch rename with a preview and an undo manifest. Renames never leave
//! the selected folder and never overwrite an existing file.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use super::fsutil::{
    collect_files, relative_path, safe_relative, sanitize_filename, unsafe_filename_reason,
};

const MAX_FILES: usize = 1000;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RenameOptions {
    pub prefix: String,
    pub suffix: String,
    pub find: String,
    pub replace: String,
    pub sequence: bool,
    pub start: u32,
    pub padding: u32,
}

impl Default for RenameOptions {
    fn default() -> Self {
        Self {
            prefix: String::new(),
            suffix: String::new(),
            find: String::new(),
            replace: String::new(),
            sequence: false,
            start: 1,
            padding: 3,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenamePlanItem {
    pub from: String,
    pub to: String,
    pub old_name: String,
    pub new_name: String,
    pub conflict: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenamePlan {
    pub root: String,
    pub items: Vec<RenamePlanItem>,
    pub conflicts: usize,
    pub changed: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenameApplyResult {
    pub undo: String,
    pub renamed: usize,
    pub items: Vec<RenamePlanItem>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenameUndoResult {
    pub restored: usize,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UndoManifest {
    root: String,
    pairs: Vec<UndoPair>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UndoPair {
    from: String,
    to: String,
}

#[tauri::command]
pub fn tool_rename_plan(input: String, options: RenameOptions) -> Result<RenamePlan, String> {
    run_plan(&input, &options)
}

#[tauri::command]
pub async fn tool_rename_apply(
    app: AppHandle,
    input: String,
    options: RenameOptions,
) -> Result<RenameApplyResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_apply(&input, &options, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn tool_rename_undo(app: AppHandle, undo: String) -> Result<RenameUndoResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_undo(&undo, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

fn run_plan(input: &str, options: &RenameOptions) -> Result<RenamePlan, String> {
    let root = canonical_root(input)?;
    let mut files = collect_files(&root)?;
    files.truncate(MAX_FILES);
    if files.is_empty() {
        return Err("这个文件夹里没有文件。".to_string());
    }
    let mut items = Vec::with_capacity(files.len());
    let mut targets = std::collections::BTreeMap::<String, usize>::new();
    let padding = options.padding.clamp(1, 8) as usize;

    for (index, path) in files.iter().enumerate() {
        let old_name = path
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("")
            .to_string();
        let current_stem = path
            .file_stem()
            .and_then(|value| value.to_str())
            .unwrap_or("");
        let extension = path
            .extension()
            .and_then(|value| value.to_str())
            .unwrap_or("");
        let replaced = if options.find.is_empty() {
            current_stem.to_string()
        } else {
            current_stem.replace(&options.find, &options.replace)
        };
        let mut stem = format!("{}{}{}", options.prefix, replaced, options.suffix);
        if options.sequence {
            let number = options.start.saturating_add(index as u32);
            stem.push_str(&format!("-{number:0padding$}"));
        }
        let new_name = sanitize_filename(&if extension.is_empty() {
            stem
        } else {
            format!("{stem}.{extension}")
        });
        if let Some(reason) = unsafe_filename_reason(&new_name) {
            return Err(format!("{old_name} 的新文件名不安全：{reason}"));
        }
        let to_relative = path
            .parent()
            .map(|parent| relative_path(&root, &parent.join(&new_name)))
            .unwrap_or_else(|| new_name.clone());
        let from_relative = relative_path(&root, path);
        let key = to_relative.to_lowercase();
        let duplicate = targets.insert(key, index).is_some();
        let target = root.join(&to_relative);
        let conflict = duplicate || (target.exists() && target != *path);
        items.push(RenamePlanItem {
            from: from_relative,
            to: to_relative,
            old_name,
            new_name,
            conflict,
        });
    }

    let conflicts = items.iter().filter(|item| item.conflict).count();
    let changed = items.iter().filter(|item| item.from != item.to).count();
    Ok(RenamePlan {
        root: root.to_string_lossy().into_owned(),
        items,
        conflicts,
        changed,
    })
}

fn run_apply(
    input: &str,
    options: &RenameOptions,
    data_dir: &Path,
) -> Result<RenameApplyResult, String> {
    let plan = run_plan(input, options)?;
    if plan.changed == 0 {
        return Err("没有文件需要重命名。".to_string());
    }
    if plan.conflicts > 0 {
        return Err(format!(
            "有 {} 个目标文件名冲突，请先调整规则。",
            plan.conflicts
        ));
    }
    let root = PathBuf::from(&plan.root);
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0);
    let undo_dir = data_dir.join("rename-undo");
    fs::create_dir_all(&undo_dir).map_err(|err| format!("无法创建撤销目录：{err}"))?;
    let undo_path = undo_dir.join(format!("{stamp}-rename.json"));
    let manifest = UndoManifest {
        root: plan.root.clone(),
        pairs: plan
            .items
            .iter()
            .filter(|item| item.from != item.to)
            .map(|item| UndoPair {
                from: item.from.clone(),
                to: item.to.clone(),
            })
            .collect(),
    };
    let json =
        serde_json::to_vec_pretty(&manifest).map_err(|err| format!("无法保存撤销清单：{err}"))?;
    fs::write(&undo_path, json).map_err(|err| format!("无法保存撤销清单：{err}"))?;

    let mut renamed = Vec::new();
    for item in &plan.items {
        if item.from == item.to {
            continue;
        }
        let source = root.join(&item.from);
        let target = root.join(&item.to);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|err| format!("无法创建目录：{err}"))?;
        }
        match fs::rename(&source, &target) {
            Ok(()) => renamed.push((source, target)),
            Err(err) => {
                for (from, to) in renamed.into_iter().rev() {
                    let _ = fs::rename(to, from);
                }
                let _ = fs::remove_file(&undo_path);
                return Err(format!("重命名失败：{err}"));
            }
        }
    }

    Ok(RenameApplyResult {
        undo: undo_path.to_string_lossy().into_owned(),
        renamed: plan.changed,
        items: plan.items,
    })
}

fn run_undo(undo: &str, data_dir: &Path) -> Result<RenameUndoResult, String> {
    let undo_dir = data_dir
        .join("rename-undo")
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

    // Verify every move first so a conflict cannot leave a half-restored folder.
    for pair in manifest.pairs.iter().rev() {
        let Some(from) = safe_relative(&pair.from) else {
            return Err("撤销清单里有不安全路径。".to_string());
        };
        let Some(to) = safe_relative(&pair.to) else {
            return Err("撤销清单里有不安全路径。".to_string());
        };
        let source = root.join(&to);
        let target = root.join(&from);
        if !source.is_file() {
            return Err(format!("找不到要撤销的文件：{}", pair.to));
        }
        if target.exists() && target != source {
            return Err(format!("撤销目标已存在：{}", pair.from));
        }
    }

    let mut restored = 0usize;
    for pair in manifest.pairs.iter().rev() {
        let from =
            safe_relative(&pair.from).ok_or_else(|| "撤销清单里有不安全路径。".to_string())?;
        let to = safe_relative(&pair.to).ok_or_else(|| "撤销清单里有不安全路径。".to_string())?;
        fs::rename(root.join(to), root.join(from)).map_err(|err| format!("撤销失败：{err}"))?;
        restored += 1;
    }
    let _ = fs::remove_file(manifest_path);
    Ok(RenameUndoResult { restored })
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

#[cfg(test)]
mod tests {
    use super::{RenameOptions, run_apply, run_plan, run_undo};
    use std::fs;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(name: &str) -> PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!("popstall-rename-{name}-{stamp}"));
        fs::create_dir_all(&path).unwrap();
        path
    }

    #[test]
    fn plans_and_applies_with_undo() {
        let root = temp_dir("root");
        let data = temp_dir("data");
        fs::write(root.join("a.txt"), b"a").unwrap();
        fs::write(root.join("b.txt"), b"b").unwrap();
        let options = RenameOptions {
            prefix: "doc-".to_string(),
            suffix: String::new(),
            find: String::new(),
            replace: String::new(),
            sequence: true,
            start: 1,
            padding: 2,
        };
        let plan = run_plan(root.to_str().unwrap(), &options).unwrap();
        assert_eq!(plan.changed, 2);
        assert_eq!(plan.conflicts, 0);
        assert_eq!(plan.items[0].new_name, "doc-a-01.txt");
        let applied = run_apply(root.to_str().unwrap(), &options, &data).unwrap();
        assert_eq!(applied.renamed, 2);
        assert!(root.join("doc-a-01.txt").exists());
        let undone = run_undo(&applied.undo, &data).unwrap();
        assert_eq!(undone.restored, 2);
        assert!(root.join("a.txt").exists());
        assert!(root.join("b.txt").exists());
    }

    #[test]
    fn undo_only_restores_changed_files() {
        let root = temp_dir("unchanged");
        let data = temp_dir("unchanged-data");
        fs::write(root.join("a-old.txt"), b"a").unwrap();
        fs::write(root.join("b.txt"), b"b").unwrap();
        let options = RenameOptions {
            prefix: String::new(),
            suffix: String::new(),
            find: "old".to_string(),
            replace: "new".to_string(),
            sequence: false,
            start: 1,
            padding: 3,
        };
        let plan = run_plan(root.to_str().unwrap(), &options).unwrap();
        assert_eq!(plan.changed, 1);
        let applied = run_apply(root.to_str().unwrap(), &options, &data).unwrap();
        assert_eq!(applied.renamed, 1);
        assert!(root.join("a-new.txt").exists());
        assert!(root.join("b.txt").exists());
        let undone = run_undo(&applied.undo, &data).unwrap();
        assert_eq!(undone.restored, 1);
        assert!(root.join("a-old.txt").exists());
        assert!(!root.join("a-new.txt").exists());
        assert!(root.join("b.txt").exists());
    }

    #[test]
    fn refuses_to_overwrite() {
        let root = temp_dir("conflict");
        fs::write(root.join("a.txt"), b"a").unwrap();
        fs::write(root.join("taken.txt"), b"b").unwrap();
        let options = RenameOptions {
            prefix: String::new(),
            suffix: String::new(),
            find: "a".to_string(),
            replace: "taken".to_string(),
            sequence: false,
            start: 1,
            padding: 3,
        };
        let plan = run_plan(root.to_str().unwrap(), &options).unwrap();
        assert_eq!(plan.conflicts, 1);
    }
}
