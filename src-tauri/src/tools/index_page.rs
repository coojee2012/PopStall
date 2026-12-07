//! Generate a self-contained HTML index for a folder that will be shared.
//! The page is plain HTML/CSS with no external assets or scripts.

use std::fs;
use std::path::{Path, PathBuf};

use percent_encoding::{NON_ALPHANUMERIC, utf8_percent_encode};
use serde::Serialize;

use super::fsutil::{collect_files, extension, folder_label, relative_path};

const INDEX_NAME: &str = "popstall-index.html";
const MAX_FILES: usize = 5000;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexResult {
    pub output: String,
    pub count: usize,
    pub truncated: bool,
}

#[tauri::command]
pub async fn tool_index_generate(input: String) -> Result<IndexResult, String> {
    tokio::task::spawn_blocking(move || run_generate(&input))
        .await
        .map_err(|err| err.to_string())?
}

fn run_generate(input: &str) -> Result<IndexResult, String> {
    let root = PathBuf::from(input);
    if !root.exists() {
        return Err(format!("输入不存在：{input}"));
    }
    if !root.is_dir() {
        return Err("无法读取文件夹：输入不是文件夹".to_string());
    }
    let all_files = collect_files(&root)?;
    let truncated = all_files.len() > MAX_FILES;
    let mut entries = Vec::new();
    for path in all_files.into_iter().take(MAX_FILES) {
        let relative = relative_path(&root, &path);
        if relative == INDEX_NAME {
            continue;
        }
        entries.push(relative);
    }
    entries.sort();

    let title = html_escape(&folder_label(&root));
    let mut sections = String::new();
    for (category, label) in categories() {
        let files = entries
            .iter()
            .filter(|path| category_of(path) == *category)
            .collect::<Vec<_>>();
        if files.is_empty() {
            continue;
        }
        sections.push_str(&format!(
            "<section><h2>{label}<span>{}</span></h2><ul>",
            files.len()
        ));
        for file in files {
            let href = encoded_href(file);
            let name = html_escape(file);
            let badge = html_escape(&extension(Path::new(file)).to_uppercase());
            sections.push_str(&format!(
                "<li><a href=\"{href}\">{name}</a><em>{badge}</em></li>"
            ));
        }
        sections.push_str("</ul></section>");
    }

    let html = format!(
        r#"<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="PopStall">
<title>{title} · 文件夹索引</title>
<style>
:root {{ color-scheme: light dark; --bg:#f5f1e8; --card:#fffdf8; --ink:#25211d; --muted:#7b7268; --line:#ded5c6; --accent:#b4532a; }}
@media (prefers-color-scheme: dark) {{ :root {{ --bg:#171614; --card:#211f1c; --ink:#f1ece3; --muted:#aaa094; --line:#3b3731; --accent:#e39a6f; }} }}
* {{ box-sizing:border-box; }}
body {{ margin:0; background:var(--bg); color:var(--ink); font:15px/1.6 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }}
main {{ width:min(860px, calc(100% - 32px)); margin:0 auto; padding:48px 0 72px; }}
header {{ border-bottom:1px solid var(--line); padding-bottom:24px; margin-bottom:28px; }}
h1 {{ margin:0; font:600 clamp(28px,5vw,44px)/1.15 ui-serif, Georgia, "Songti SC", serif; letter-spacing:-0.02em; }}
p {{ margin:10px 0 0; color:var(--muted); }}
section {{ margin:28px 0; }}
h2 {{ display:flex; align-items:baseline; justify-content:space-between; gap:12px; font-size:13px; letter-spacing:.14em; text-transform:uppercase; color:var(--accent); margin:0 0 12px; }}
h2 span {{ color:var(--muted); font-size:11px; letter-spacing:0; }}
ul {{ list-style:none; margin:0; padding:0; border:1px solid var(--line); border-radius:18px; overflow:hidden; background:var(--card); }}
li {{ display:flex; align-items:center; gap:12px; padding:13px 16px; border-top:1px solid var(--line); }}
li:first-child {{ border-top:0; }}
a {{ color:inherit; text-decoration:none; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }}
a:hover {{ color:var(--accent); text-decoration:underline; }}
em {{ margin-left:auto; flex:none; color:var(--muted); font-style:normal; font-size:10px; letter-spacing:.08em; }}
footer {{ margin-top:40px; color:var(--muted); font-size:12px; }}
</style>
</head>
<body>
<main>
<header><h1>{title}</h1><p>{count} 个文件{truncated} · 由 PopStall 本地生成</p></header>
{sections}
<footer>这个索引页不联网，也不会读取文件夹以外的内容。</footer>
</main>
</body>
</html>
"#,
        title = title,
        count = entries.len(),
        truncated = if truncated {
            "（只列出前 5000 个）"
        } else {
            ""
        },
        sections = sections,
    );

    let output = root.join(INDEX_NAME);
    fs::write(&output, html).map_err(|err| format!("无法写入索引页：{err}"))?;
    Ok(IndexResult {
        output: output.to_string_lossy().into_owned(),
        count: entries.len(),
        truncated,
    })
}

fn categories() -> &'static [(&'static str, &'static str)] {
    &[
        ("image", "图片 Images"),
        ("document", "文档 Documents"),
        ("media", "音视频 Audio & Video"),
        ("archive", "压缩包 Archives"),
        ("other", "其他 Other"),
    ]
}

fn category_of(path: &str) -> &'static str {
    match extension(Path::new(path)).as_str() {
        "jpg" | "jpeg" | "png" | "webp" | "gif" | "bmp" | "svg" | "avif" => "image",
        "pdf" | "doc" | "docx" | "txt" | "md" | "epub" | "mobi" | "azw3" | "rtf" => "document",
        "mp3" | "flac" | "wav" | "m4a" | "ogg" | "opus" | "mp4" | "mkv" | "webm" | "mov" => "media",
        "zip" | "7z" | "rar" | "tar" | "gz" | "bz2" | "xz" => "archive",
        _ => "other",
    }
}

fn encoded_href(relative: &str) -> String {
    relative
        .split('/')
        .map(|part| utf8_percent_encode(part, NON_ALPHANUMERIC).to_string())
        .collect::<Vec<_>>()
        .join("/")
}

fn html_escape(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

#[cfg(test)]
mod tests {
    use super::{INDEX_NAME, run_generate};
    use std::fs;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(name: &str) -> PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!("popstall-index-{name}-{stamp}"));
        fs::create_dir_all(&path).unwrap();
        path
    }

    #[test]
    fn generates_a_link_index_and_escapes_names() {
        let root = temp_dir("root");
        fs::write(root.join("a.txt"), b"hello").unwrap();
        fs::write(root.join("b & c.jpg"), b"jpg").unwrap();
        let result = run_generate(root.to_str().unwrap()).unwrap();
        assert_eq!(result.count, 2);
        assert!(result.output.ends_with(INDEX_NAME));
        let html = fs::read_to_string(root.join(INDEX_NAME)).unwrap();
        assert!(html.contains("a.txt"));
        assert!(html.contains("b &amp; c.jpg"));
        assert!(!html.contains("b & c.jpg"));
        assert!(html.contains("href=\"b%20%26%20c%2Ejpg\""));
    }
}
