//! Compare two documents line by line and write a local HTML/TXT report.
//! Supported inputs: TXT, Markdown, PDF, and DOCX.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use similar::{ChangeTag, TextDiff};
use tauri::{AppHandle, Manager};

use super::doc_text::extract_pdf;
use super::fsutil::{create_output_dir, extension, folder_label, sanitize_label};
use super::office::{docx_text, read_docx};

const MAX_TEXT_BYTES: usize = 8 * 1024 * 1024;
const MAX_LINES: usize = 20_000;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocDiffResult {
    pub output: String,
    pub html: String,
    pub text: String,
    pub added: usize,
    pub removed: usize,
    pub shared: usize,
    pub truncated: bool,
}

#[tauri::command]
pub async fn tool_doc_diff(
    app: AppHandle,
    left: String,
    right: String,
) -> Result<DocDiffResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_diff(&left, &right, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

fn run_diff(left: &str, right: &str, data_dir: &Path) -> Result<DocDiffResult, String> {
    let left_path = PathBuf::from(left);
    let right_path = PathBuf::from(right);
    for path in [&left_path, &right_path] {
        if !path.is_file() {
            return Err(format!("请选择两个文档：{}", path.display()));
        }
    }
    let left_text = load_text(&left_path)?;
    let right_text = load_text(&right_path)?;

    let left_lines = split_lines(&left_text);
    let right_lines = split_lines(&right_text);
    let truncated = left_lines.len() > MAX_LINES || right_lines.len() > MAX_LINES;
    let left_limited = truncate_lines(&left_text, MAX_LINES);
    let right_limited = truncate_lines(&right_text, MAX_LINES);
    let diff = TextDiff::from_lines(&left_limited, &right_limited);

    let mut added = 0usize;
    let mut removed = 0usize;
    let mut shared = 0usize;
    let mut rows = String::new();
    let mut plain = String::new();

    for change in diff.iter_all_changes() {
        let value = change.value().trim_end_matches(['\r', '\n']);
        let escaped = escape_html(value);
        match change.tag() {
            ChangeTag::Delete => {
                removed += 1;
                rows.push_str(&format!(
                    "<tr class=\"del\"><td class=\"ln\"></td><td>{escaped}</td><td class=\"ln\"></td><td></td></tr>"
                ));
                plain.push_str(&format!("- {value}\n"));
            }
            ChangeTag::Insert => {
                added += 1;
                rows.push_str(&format!(
                    "<tr class=\"ins\"><td class=\"ln\"></td><td></td><td class=\"ln\"></td><td>{escaped}</td></tr>"
                ));
                plain.push_str(&format!("+ {value}\n"));
            }
            ChangeTag::Equal => {
                shared += 1;
                rows.push_str(&format!(
                    "<tr><td class=\"ln\"></td><td>{escaped}</td><td class=\"ln\"></td><td>{escaped}</td></tr>"
                ));
                plain.push_str(&format!("  {value}\n"));
            }
        }
    }

    let title_left = escape_html(&file_title(&left_path));
    let title_right = escape_html(&file_title(&right_path));
    let note = if truncated {
        format!("<p class=\"note\">仅对比前 {MAX_LINES} 行。</p>")
    } else {
        String::new()
    };
    let html = format!(
        "<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\">\
<title>文档版本对比</title><style>\
body{{margin:0;padding:24px;background:#faf8f4;color:#28231e;font:13px/1.6 -apple-system,'Segoe UI',sans-serif}}\
h1{{font-size:20px;margin:0 0 4px}}p.sub,p.note{{color:#7a7169;margin:0 0 16px;font-size:12px}}\
table{{width:100%;border-collapse:collapse;background:#fffdf8;border:1px solid #e6ded2}}\
th{{position:sticky;top:0;background:#f0e9de;text-align:left;padding:8px 10px;font-size:12px}}\
td{{padding:4px 10px;border-top:1px solid #f0ebe2;vertical-align:top;white-space:pre-wrap;word-break:break-word}}\
td.ln{{width:1%;color:#a79c8f;text-align:right;user-select:none}}\
tr.del td{{background:#fff1ec;color:#9c3b25}}tr.ins td{{background:#edf6ec;color:#2c6538}}\
</style></head><body><h1>文档版本对比</h1>\
<p class=\"sub\">左：{title_left} · 右：{title_right} · 新增 {added} 行 · 删除 {removed} 行</p>{note}\
<table><thead><tr><th></th><th>{title_left}</th><th></th><th>{title_right}</th></tr></thead><tbody>{rows}</tbody></table>\
</body></html>"
    );

    let root = left_path
        .parent()
        .filter(|path| !path.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let stamp = timestamp();
    let name = format!(
        "{stamp}-版本对比-{}",
        sanitize_label(&folder_label(root))
    );
    let output_dir = create_output_dir(root, data_dir, "doc-diff", &name)?;
    let html_path = output_dir.join("版本对比.html");
    let text_path = output_dir.join("版本对比.txt");
    fs::write(&html_path, html.as_bytes()).map_err(|err| format!("无法保存对比报告：{err}"))?;
    fs::write(&text_path, plain.as_bytes()).map_err(|err| format!("无法保存对比文本：{err}"))?;

    Ok(DocDiffResult {
        output: html_path.to_string_lossy().into_owned(),
        html: html_path.to_string_lossy().into_owned(),
        text: text_path.to_string_lossy().into_owned(),
        added,
        removed,
        shared,
        truncated,
    })
}

fn load_text(path: &Path) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|err| format!("无法读取文档：{err}"))?;
    if bytes.len() > MAX_TEXT_BYTES {
        return Err("文档太大，请先拆分后再对比。".to_string());
    }
    match extension(path).as_str() {
        "txt" | "md" | "markdown" => decode_text(&bytes),
        "pdf" => extract_pdf(path).map(|(text, _)| text),
        "docx" => {
            let parts = read_docx(path)?;
            docx_text(&parts)
        }
        _ => Err(format!("不支持的文档类型：{}", path.display())),
    }
}

fn decode_text(bytes: &[u8]) -> Result<String, String> {
    if let Ok(text) = std::str::from_utf8(bytes) {
        return Ok(text.to_string());
    }
    let (text, _, _) = encoding_rs::GBK.decode(bytes);
    Ok(text.into_owned())
}

fn split_lines(text: &str) -> Vec<&str> {
    text.lines().collect()
}

fn truncate_lines(text: &str, limit: usize) -> String {
    let mut out = String::new();
    for line in text.lines().take(limit) {
        out.push_str(line);
        out.push('\n');
    }
    out
}

fn file_title(path: &Path) -> String {
    path.file_name()
        .map(|value| value.to_string_lossy().into_owned())
        .unwrap_or_else(|| "document".to_string())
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

#[cfg(test)]
mod tests {
    use super::{decode_text, escape_html, truncate_lines};

    #[test]
    fn escapes_html_content() {
        assert_eq!(escape_html("<a & \"b\">"), "&lt;a &amp; &quot;b&quot;&gt;");
    }

    #[test]
    fn decodes_utf8_text() {
        assert_eq!(decode_text("你好".as_bytes()).unwrap(), "你好");
    }

    #[test]
    fn truncates_long_text() {
        assert_eq!(truncate_lines("a\nb\nc", 2), "a\nb\n");
    }
}
