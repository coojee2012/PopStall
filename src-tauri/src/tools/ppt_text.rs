//! Extract text from PowerPoint slides, page by page, into TXT or Markdown.
//! PPTX files are ZIP containers with XML slides; no Office binary is required.

use std::fs;
use std::io::{Cursor, Read};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use quick_xml::events::Event;
use quick_xml::Reader;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use zip::ZipArchive;

use super::fsutil::{
    collect_files, create_output_dir, extension, folder_label, sanitize_filename, sanitize_label,
    unique_target,
};

const MAX_FILES: usize = 200;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PptTextOptions {
    pub format: String,
}

impl Default for PptTextOptions {
    fn default() -> Self {
        Self {
            format: "md".to_string(),
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PptTextOutput {
    pub name: String,
    pub output: String,
    pub slides: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PptTextResult {
    pub output: String,
    pub files: u32,
    pub slides: u32,
    pub outputs: Vec<PptTextOutput>,
    pub errors: Vec<String>,
}

#[tauri::command]
pub async fn tool_ppt_text(
    app: AppHandle,
    input: String,
    options: PptTextOptions,
) -> Result<PptTextResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_extract(&input, &options, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

fn run_extract(input: &str, options: &PptTextOptions, data_dir: &Path) -> Result<PptTextResult, String> {
    let markdown = match options.format.trim().to_ascii_lowercase().as_str() {
        "md" | "markdown" => true,
        "txt" | "text" => false,
        _ => return Err("未知的输出格式。".to_string()),
    };
    let source = PathBuf::from(input);
    if !source.exists() {
        return Err("请选择文件或文件夹。".to_string());
    }

    let (root, mut sources) = if source.is_dir() {
        (source.clone(), collect_files(&source)?)
    } else {
        let root = source
            .parent()
            .filter(|path| !path.as_os_str().is_empty())
            .unwrap_or_else(|| Path::new("."))
            .to_path_buf();
        (root, vec![source.clone()])
    };
    sources.retain(|path| matches!(extension(path).as_str(), "pptx" | "ppt"));
    if sources.is_empty() {
        return Err("没有找到 PPTX 文件（旧版 .ppt 不支持）。".to_string());
    }
    if sources.len() > MAX_FILES {
        return Err(format!("文件太多，最多一次处理 {MAX_FILES} 个。"));
    }

    let stamp = timestamp();
    let name = format!("{stamp}-演示文稿-{}", sanitize_label(&folder_label(&root)));
    let output_dir = create_output_dir(&root, data_dir, "ppt-text", &name)?;
    let mut outputs = Vec::new();
    let mut errors = Vec::new();
    let mut total_slides = 0u32;

    for path in &sources {
        if extension(path) == "ppt" {
            errors.push(format!("{}：旧版 .ppt 不支持，请先另存为 .pptx。", path.display()));
            continue;
        }
        match read_slides(path) {
            Ok(slides) => {
                let stem = path
                    .file_stem()
                    .and_then(|value| value.to_str())
                    .unwrap_or("slides");
                let file_name = sanitize_filename(&format!("{stem}.{}", if markdown { "md" } else { "txt" }));
                let target = unique_target(&output_dir, Path::new(&file_name));
                let body = render(&slides, stem, markdown);
                if let Err(err) = fs::write(&target, body.as_bytes()) {
                    errors.push(format!("{file_name}：{err}"));
                    continue;
                }
                total_slides += slides.len() as u32;
                outputs.push(PptTextOutput {
                    name: file_name,
                    output: target.to_string_lossy().into_owned(),
                    slides: slides.len() as u32,
                });
            }
            Err(err) => errors.push(format!("{}：{err}", path.display())),
        }
    }

    Ok(PptTextResult {
        output: output_dir.to_string_lossy().into_owned(),
        files: sources.len() as u32,
        slides: total_slides,
        outputs,
        errors,
    })
}

fn render(slides: &[String], title: &str, markdown: bool) -> String {
    let mut out = String::new();
    if markdown {
        out.push_str(&format!("# {title}\n\n"));
    } else {
        out.push_str(title);
        out.push_str("\n\n");
    }
    for (index, text) in slides.iter().enumerate() {
        if markdown {
            out.push_str(&format!("## 第 {} 页\n\n", index + 1));
        } else {
            out.push_str(&format!("--- 第 {} 页 ---\n", index + 1));
        }
        if text.trim().is_empty() {
            out.push_str("（这一页没有可提取的文字）\n");
        } else {
            out.push_str(text.trim());
            out.push('\n');
        }
        out.push('\n');
    }
    out
}

fn read_slides(path: &Path) -> Result<Vec<String>, String> {
    let bytes = fs::read(path).map_err(|err| format!("无法读取 PPTX：{err}"))?;
    let mut archive =
        ZipArchive::new(Cursor::new(bytes)).map_err(|err| format!("无法打开 PPTX：{err}"))?;
    let mut names = Vec::new();
    for index in 0..archive.len() {
        let entry = archive
            .by_index(index)
            .map_err(|err| format!("无法读取 PPTX 内容：{err}"))?;
        let name = entry
            .name()
            .map_err(|err| format!("无法读取 PPTX 文件名：{err}"))?
            .into_owned();
        if is_slide_xml(&name) {
            names.push(name);
        }
    }
    names.sort_by(|left, right| slide_number(left).cmp(&slide_number(right)));
    if names.is_empty() {
        return Err("演示文稿里没有幻灯片。".to_string());
    }

    let mut slides = Vec::with_capacity(names.len());
    for name in names {
        let mut entry = archive
            .by_name(&name)
            .map_err(|err| format!("无法读取 {name}：{err}"))?;
        let mut data = Vec::new();
        entry
            .read_to_end(&mut data)
            .map_err(|err| format!("无法读取 {name}：{err}"))?;
        slides.push(parse_slide_xml(&data)?);
    }
    Ok(slides)
}

fn is_slide_xml(name: &str) -> bool {
    let Some(rest) = name.strip_prefix("ppt/slides/slide") else {
        return false;
    };
    let Some(stem) = rest.strip_suffix(".xml") else {
        return false;
    };
    !stem.is_empty() && stem.chars().all(|character| character.is_ascii_digit())
}

fn slide_number(name: &str) -> u32 {
    name.strip_prefix("ppt/slides/slide")
        .and_then(|value| value.strip_suffix(".xml"))
        .and_then(|value| value.parse().ok())
        .unwrap_or(u32::MAX)
}

fn parse_slide_xml(data: &[u8]) -> Result<String, String> {
    let mut reader = Reader::from_reader(data);
    reader.config_mut().trim_text(false);
    let mut lines = Vec::new();
    let mut current = String::new();
    let mut in_text = false;

    loop {
        match reader.read_event() {
            Ok(Event::Start(event)) => match local_name(event.name().as_ref()) {
                "p" => {
                    if !current.trim().is_empty() {
                        lines.push(current.trim().to_string());
                    }
                    current.clear();
                }
                "t" => in_text = true,
                "br" => current.push('\n'),
                _ => {}
            },
            Ok(Event::Empty(event)) => {
                if local_name(event.name().as_ref()) == "br" {
                    current.push('\n');
                }
            }
            Ok(Event::Text(event)) => {
                if in_text {
                    let decoded = quick_xml::escape::unescape(event.as_ref())
                        .map_err(|err| format!("无法解析幻灯片文字：{err}"))?;
                    current.push_str(&decoded);
                }
            }
            Ok(Event::End(event)) => match local_name(event.name().as_ref()) {
                "t" => in_text = false,
                "p" => {
                    if !current.trim().is_empty() {
                        lines.push(current.trim().to_string());
                    }
                    current.clear();
                }
                _ => {}
            },
            Ok(Event::Eof) => break,
            Ok(_) => {}
            Err(err) => return Err(format!("无法解析幻灯片：{err}")),
        }
    }
    if !current.trim().is_empty() {
        lines.push(current.trim().to_string());
    }
    Ok(lines.join("\n"))
}

fn local_name(name: &str) -> &str {
    name.rsplit(':').next().unwrap_or(name)
}

fn timestamp() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::{is_slide_xml, parse_slide_xml, slide_number};

    #[test]
    fn detects_slide_parts_and_sorts_numerically() {
        assert!(is_slide_xml("ppt/slides/slide2.xml"));
        assert!(!is_slide_xml("ppt/slides/_rels/slide2.xml.rels"));
        assert!(slide_number("ppt/slides/slide10.xml") > slide_number("ppt/slides/slide2.xml"));
    }

    #[test]
    fn extracts_text_runs_in_order() {
        let xml = "<p:sld><a:p><a:r><a:t>你好</a:t></a:r><a:r><a:t>世界</a:t></a:r></a:p></p:sld>";
        assert_eq!(parse_slide_xml(xml.as_bytes()).expect("slide text"), "你好世界");
    }
}
