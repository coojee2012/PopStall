//! Scan a folder for the largest files and group total size by file type.
//! Read-only: produces an HTML/TXT report without touching any source file.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use super::fsutil::{collect_files, create_output_dir, extension, folder_label, sanitize_label};

const DEFAULT_LIMIT: usize = 50;
const MAX_LIMIT: usize = 500;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct BigFilesOptions {
    pub limit: usize,
}

impl Default for BigFilesOptions {
    fn default() -> Self {
        Self {
            limit: DEFAULT_LIMIT,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BigFileItem {
    pub path: String,
    pub size: u64,
    pub modified: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BigFilesGroup {
    pub kind: String,
    pub count: u32,
    pub bytes: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BigFilesResult {
    pub output: String,
    pub report: String,
    pub listing: String,
    pub scanned: u32,
    pub total_bytes: u64,
    pub items: Vec<BigFileItem>,
    pub groups: Vec<BigFilesGroup>,
}

#[tauri::command]
pub async fn tool_big_files(
    app: AppHandle,
    input: String,
    options: BigFilesOptions,
) -> Result<BigFilesResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_scan(&input, &options, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

fn run_scan(input: &str, options: &BigFilesOptions, data_dir: &Path) -> Result<BigFilesResult, String> {
    let root = PathBuf::from(input);
    if !root.is_dir() {
        return Err("请选择一个文件夹。".to_string());
    }
    let limit = if options.limit == 0 {
        DEFAULT_LIMIT
    } else {
        options.limit.min(MAX_LIMIT)
    };

    let files = collect_files(&root)?;
    let mut entries = Vec::with_capacity(files.len());
    let mut groups: BTreeMap<String, (u32, u64)> = BTreeMap::new();
    let mut total = 0u64;

    for path in &files {
        let metadata = match fs::metadata(path) {
            Ok(metadata) => metadata,
            Err(_) => continue,
        };
        if !metadata.is_file() {
            continue;
        }
        let size = metadata.len();
        total = total.saturating_add(size);
        let kind = {
            let ext = extension(path);
            if ext.is_empty() {
                "其他".to_string()
            } else {
                ext
            }
        };
        let group = groups.entry(kind).or_insert((0, 0));
        group.0 += 1;
        group.1 = group.1.saturating_add(size);
        let modified = metadata
            .modified()
            .ok()
            .and_then(|value| value.duration_since(UNIX_EPOCH).ok())
            .map(|value| format_epoch(value.as_secs()))
            .unwrap_or_default();
        let relative = path
            .strip_prefix(&root)
            .unwrap_or(path)
            .to_string_lossy()
            .replace('\\', "/");
        entries.push(BigFileItem {
            path: relative,
            size,
            modified,
        });
    }

    entries.sort_by(|left, right| right.size.cmp(&left.size).then_with(|| left.path.cmp(&right.path)));
    let items = entries.into_iter().take(limit).collect::<Vec<_>>();

    let stamp = timestamp();
    let name = format!("{stamp}-大文件-{}", sanitize_label(&folder_label(&root)));
    let output_dir = create_output_dir(&root, data_dir, "big-files", &name)?;
    let report = output_dir.join("大文件报告.html");
    let listing = output_dir.join("大文件清单.txt");
    let group_rows = groups
        .iter()
        .map(|(kind, (count, bytes))| (kind.clone(), *count, *bytes))
        .collect::<Vec<_>>();

    let html = render_html(total, files.len(), &items, &group_rows);
    let text = render_txt(&root, total, files.len(), &items, &group_rows);
    fs::write(&report, html.as_bytes()).map_err(|err| format!("无法写入报告：{err}"))?;
    fs::write(&listing, text.as_bytes()).map_err(|err| format!("无法写入清单：{err}"))?;

    let group_result = group_rows
        .into_iter()
        .map(|(kind, count, bytes)| BigFilesGroup {
            kind,
            count,
            bytes,
        })
        .collect();

    Ok(BigFilesResult {
        output: output_dir.to_string_lossy().into_owned(),
        report: report.to_string_lossy().into_owned(),
        listing: listing.to_string_lossy().into_owned(),
        scanned: files.len() as u32,
        total_bytes: total,
        items,
        groups: group_result,
    })
}

fn format_epoch(seconds: u64) -> String {
    let days = seconds / 86_400;
    let years = 1970 + days / 365;
    let remaining = days % 365;
    format!("{years}-{:02}-{:02}", remaining / 31 + 1, remaining % 31 + 1)
}

fn human_size(bytes: u64) -> String {
    const UNITS: [&str; 4] = ["B", "KB", "MB", "GB"];
    let mut value = bytes as f64;
    let mut unit = 0;
    while value >= 1024.0 && unit < UNITS.len() - 1 {
        value /= 1024.0;
        unit += 1;
    }
    format!("{value:.1} {}", UNITS[unit])
}

fn escape(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn render_html(
    total: u64,
    scanned: usize,
    items: &[BigFileItem],
    groups: &[(String, u32, u64)],
) -> String {
    let rows = items
        .iter()
        .enumerate()
        .map(|(index, item)| {
            format!(
                "<tr><td class=\"num\">{}</td><td>{}</td><td class=\"num\">{}</td><td>{}</td></tr>",
                index + 1,
                escape(&item.path),
                human_size(item.size),
                escape(&item.modified)
            )
        })
        .collect::<String>();
    let group_rows = groups
        .iter()
        .map(|(kind, count, bytes)| {
            format!(
                "<tr><td>{}</td><td class=\"num\">{count}</td><td class=\"num\">{}</td></tr>",
                escape(kind),
                human_size(*bytes)
            )
        })
        .collect::<String>();
    format!(
        "<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\">\
<title>大文件报告</title><style>body{{font-family:system-ui,sans-serif;margin:32px;color:#25211e;background:#faf8f5}}h1{{font-size:22px}}h2{{font-size:16px;margin-top:28px}}table{{border-collapse:collapse;width:100%;font-size:13px}}th,td{{padding:7px 10px;border-bottom:1px solid #e7e1da;text-align:left}}.num{{text-align:right;font-variant-numeric:tabular-nums}}th{{background:#f3eee7}}</style></head><body>\
<h1>大文件报告</h1><p>文件数：{scanned}　总大小：{}</p><h2>最大的 {} 个文件</h2>\
<table><thead><tr><th>#</th><th>路径</th><th>大小</th><th>修改时间</th></tr></thead><tbody>{rows}</tbody></table>\
<h2>按类型汇总</h2><table><thead><tr><th>类型</th><th>数量</th><th>总大小</th></tr></thead><tbody>{group_rows}</tbody></table>\
</body></html>",
        human_size(total),
        items.len(),
        group_rows = group_rows,
    )
}

fn render_txt(
    root: &Path,
    total: u64,
    scanned: usize,
    items: &[BigFileItem],
    groups: &[(String, u32, u64)],
) -> String {
    let mut out = format!(
        "大文件扫描\n文件夹：{}\n文件数：{scanned}\n总大小：{}\n\n最大的文件：\n",
        root.display(),
        human_size(total)
    );
    for (index, item) in items.iter().enumerate() {
        out.push_str(&format!(
            "{}. {}\t{}\t{}\n",
            index + 1,
            human_size(item.size),
            item.modified,
            item.path
        ));
    }
    out.push_str("\n按类型汇总：\n");
    for (kind, count, bytes) in groups {
        out.push_str(&format!("{}\t{} 个\t{}\n", kind, count, human_size(*bytes)));
    }
    out
}

fn timestamp() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::human_size;

    #[test]
    fn formats_human_sizes() {
        assert_eq!(human_size(512), "512.0 B");
        assert_eq!(human_size(2048), "2.0 KB");
    }
}
