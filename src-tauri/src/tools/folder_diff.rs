//! Compare two folders by relative path and BLAKE3 content hash.
//! Produces a local HTML/TXT report; source folders are never modified.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Manager};

use super::fsutil::{
    collect_files, create_output_dir, digest_file, folder_label, relative_path, sanitize_label,
};

const MAX_FILES: usize = 10_000;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderDiffChange {
    pub path: String,
    pub left_size: u64,
    pub right_size: u64,
    pub left_hash: String,
    pub right_hash: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderDiffResult {
    pub output: String,
    pub report: String,
    pub left_total: usize,
    pub right_total: usize,
    pub left_only: Vec<String>,
    pub right_only: Vec<String>,
    pub changed: Vec<FolderDiffChange>,
    pub same: usize,
    pub truncated: bool,
}

#[tauri::command]
pub async fn tool_folder_diff(
    app: AppHandle,
    left: String,
    right: String,
) -> Result<FolderDiffResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_diff(&left, &right, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

fn run_diff(left: &str, right: &str, data_dir: &Path) -> Result<FolderDiffResult, String> {
    let left_root = canonical_dir(left)?;
    let right_root = canonical_dir(right)?;
    if left_root == right_root {
        return Err("请选择两个不同的文件夹。".to_string());
    }

    let mut left_files = collect_files(&left_root)?;
    let mut right_files = collect_files(&right_root)?;
    let truncated = left_files.len() > MAX_FILES || right_files.len() > MAX_FILES;
    left_files.truncate(MAX_FILES);
    right_files.truncate(MAX_FILES);

    let mut left_map = BTreeMap::new();
    let mut right_map = BTreeMap::new();
    let mut errors = Vec::new();
    for path in &left_files {
        let relative = relative_path(&left_root, path);
        match digest_file(path) {
            Ok(value) => {
                left_map.insert(relative, value);
            }
            Err(err) => errors.push(format!("{relative}：{err}")),
        }
    }
    for path in &right_files {
        let relative = relative_path(&right_root, path);
        match digest_file(path) {
            Ok(value) => {
                right_map.insert(relative, value);
            }
            Err(err) => errors.push(format!("{relative}：{err}")),
        }
    }

    let mut left_only = Vec::new();
    let mut right_only = Vec::new();
    let mut changed = Vec::new();
    let mut same = 0usize;
    for path in left_map.keys() {
        if !right_map.contains_key(path) {
            left_only.push(path.clone());
        }
    }
    for path in right_map.keys() {
        if !left_map.contains_key(path) {
            right_only.push(path.clone());
        }
    }
    let mut common = left_map.keys().collect::<Vec<_>>();
    common.sort();
    for path in common {
        let (left_size, left_hash) = &left_map[path];
        let (right_size, right_hash) = &right_map[path];
        if left_hash == right_hash {
            same += 1;
        } else {
            changed.push(FolderDiffChange {
                path: path.clone(),
                left_size: *left_size,
                right_size: *right_size,
                left_hash: left_hash.clone(),
                right_hash: right_hash.clone(),
            });
        }
    }

    let stamp = timestamp();
    let name = format!(
        "{stamp}-文件夹对比-{}",
        sanitize_label(&folder_label(&left_root))
    );
    let output_dir = create_output_dir(&left_root, data_dir, "folder-diff", &name)?;
    let html_path = output_dir.join("文件夹对比.html");
    let text_path = output_dir.join("文件夹对比.txt");
    let html = render_html(
        &left_root,
        &right_root,
        &left_only,
        &right_only,
        &changed,
        same,
        truncated,
    );
    fs::write(&html_path, html.as_bytes()).map_err(|err| format!("无法保存对比报告：{err}"))?;
    let mut plain = format!(
        "左：{}\n右：{}\n仅左：{}\n仅右：{}\n内容不同：{}\n内容相同：{}\n",
        left_root.display(),
        right_root.display(),
        left_only.len(),
        right_only.len(),
        changed.len(),
        same
    );
    plain.push_str("\n[仅左表]\n");
    for item in &left_only {
        plain.push_str(item);
        plain.push('\n');
    }
    plain.push_str("\n[仅右表]\n");
    for item in &right_only {
        plain.push_str(item);
        plain.push('\n');
    }
    plain.push_str("\n[内容不同]\n");
    for item in &changed {
        plain.push_str(&format!(
            "{} · {} B / {} B\n",
            item.path, item.left_size, item.right_size
        ));
    }
    if !errors.is_empty() {
        plain.push_str("\n[读取失败]\n");
        for item in errors.iter().take(20) {
            plain.push_str(item);
            plain.push('\n');
        }
    }
    fs::write(&text_path, plain.as_bytes()).map_err(|err| format!("无法保存对比文本：{err}"))?;

    Ok(FolderDiffResult {
        output: html_path.to_string_lossy().into_owned(),
        report: text_path.to_string_lossy().into_owned(),
        left_total: left_map.len(),
        right_total: right_map.len(),
        left_only,
        right_only,
        changed,
        same,
        truncated,
    })
}

fn canonical_dir(input: &str) -> Result<PathBuf, String> {
    let path = PathBuf::from(input);
    if !path.exists() {
        return Err(format!("输入不存在：{input}"));
    }
    let path = fs::canonicalize(&path).map_err(|err| format!("无法读取文件夹：{err}"))?;
    if !path.is_dir() {
        return Err("请选择文件夹。".to_string());
    }
    Ok(path)
}

fn render_html(
    left_root: &Path,
    right_root: &Path,
    left_only: &[String],
    right_only: &[String],
    changed: &[FolderDiffChange],
    same: usize,
    truncated: bool,
) -> String {
    let mut rows = String::new();
    for item in left_only {
        rows.push_str(&format!(
            "<tr class=\"del\"><td>仅左</td><td>{}</td><td></td></tr>",
            escape_html(item)
        ));
    }
    for item in right_only {
        rows.push_str(&format!(
            "<tr class=\"ins\"><td>仅右</td><td></td><td>{}</td></tr>",
            escape_html(item)
        ));
    }
    for item in changed {
        rows.push_str(&format!(
            "<tr class=\"chg\"><td>内容不同</td><td>{} · {} B</td><td>{} · {} B</td></tr>",
            escape_html(&item.path),
            item.left_size,
            escape_html(&item.path),
            item.right_size
        ));
    }
    let note = if truncated {
        format!("<p class=\"note\">每侧仅对比前 {MAX_FILES} 个文件。</p>")
    } else {
        String::new()
    };
    format!(
        "<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\">\
<title>文件夹对比</title><style>\
body{{margin:0;padding:24px;background:#faf8f4;color:#28231e;font:13px/1.6 -apple-system,'Segoe UI',sans-serif}}\
h1{{font-size:20px;margin:0 0 4px}}p.sub,p.note{{color:#7a7169;margin:0 0 16px;font-size:12px}}\
table{{width:100%;border-collapse:collapse;background:#fffdf8;border:1px solid #e6ded2}}\
th{{background:#f0e9de;text-align:left;padding:8px 10px;font-size:12px}}\
td{{padding:5px 10px;border-top:1px solid #f0ebe2;word-break:break-all}}\
tr.del td{{background:#fff1ec;color:#9c3b25}}tr.ins td{{background:#edf6ec;color:#2c6538}}\
tr.chg td{{background:#fff8e8;color:#8a5a16}}</style></head><body>\
<h1>文件夹对比</h1><p class=\"sub\">左：{} · 右：{} · 仅左 {} · 仅右 {} · 内容不同 {} · 相同 {}</p>{note}\
<table><thead><tr><th>状态</th><th>左</th><th>右</th></tr></thead><tbody>{}</tbody></table>\
</body></html>",
        escape_html(&left_root.to_string_lossy()),
        escape_html(&right_root.to_string_lossy()),
        left_only.len(),
        right_only.len(),
        changed.len(),
        same,
        rows
    )
}

fn escape_html(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn timestamp() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0)
}
