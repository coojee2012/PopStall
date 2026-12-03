use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, Manager};

use super::zipio::{ZipPart, write_zip, xml_part};

const CONTENT_TYPES: &str = "<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/></Types>";
const ROOT_RELS: &str = "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/></Relationships>";
const DOC_RELS: &str =
    "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"/>";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConvertOutput {
    pub name: String,
    pub output: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConvertResult {
    pub outputs: Vec<ConvertOutput>,
    pub count: usize,
    pub pages: usize,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Direction {
    PdfToWord,
    WordToPdf,
}

impl Direction {
    fn source_ext(self) -> &'static str {
        match self {
            Self::PdfToWord => "pdf",
            Self::WordToPdf => "docx",
        }
    }

    fn output_ext(self) -> &'static str {
        match self {
            Self::PdfToWord => "docx",
            Self::WordToPdf => "pdf",
        }
    }
}

#[tauri::command]
pub async fn tool_convert_pdf_to_word(
    app: AppHandle,
    input: String,
    output: Option<String>,
) -> Result<ConvertResult, String> {
    convert(app, input, output, Direction::PdfToWord).await
}

#[tauri::command]
pub async fn tool_convert_word_to_pdf(
    app: AppHandle,
    input: String,
    output: Option<String>,
) -> Result<ConvertResult, String> {
    convert(app, input, output, Direction::WordToPdf).await
}

async fn convert(
    app: AppHandle,
    input: String,
    output: Option<String>,
    direction: Direction,
) -> Result<ConvertResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || {
        run_convert(&input, output.as_deref(), direction, &data_dir)
    })
    .await
    .map_err(|err| err.to_string())?
}

fn run_convert(
    input: &str,
    output: Option<&str>,
    direction: Direction,
    data_dir: &Path,
) -> Result<ConvertResult, String> {
    let source = PathBuf::from(input);
    if !source.exists() {
        return Err(format!("输入不存在：{input}"));
    }
    if direction == Direction::WordToPdf && source.is_file() && has_ext(&source, "doc") {
        return Err("暂不支持旧版 .doc，请先用 Word 另存为 .docx".to_string());
    }

    let sources = collect_sources(&source, direction.source_ext())?;
    if sources.is_empty() {
        return Err(match direction {
            Direction::PdfToWord => "这个文件夹里没有 PDF 文件".to_string(),
            Direction::WordToPdf => {
                "这个文件夹里没有 .docx 文件；旧版 .doc 请先另存为 .docx".to_string()
            }
        });
    }

    let targets = plan_targets(&source, &sources, output, direction.output_ext(), data_dir)?;
    let mut outputs = Vec::with_capacity(targets.len());
    let mut pages = 0usize;

    for (source_path, target) in targets {
        let bytes = fs::read(&source_path)
            .map_err(|err| format!("无法读取 {}：{err}", source_path.display()))?;
        match direction {
            Direction::PdfToWord => {
                let (parts, page_count) = pdf_to_word_parts(&bytes)?;
                pages += page_count;
                write_zip(&target, &parts)?;
            }
            Direction::WordToPdf => {
                let pdf = word_to_pdf(&bytes)?;
                write_file(&target, &pdf)?;
            }
        }
        outputs.push(ConvertOutput {
            name: target
                .file_name()
                .and_then(|name| name.to_str())
                .unwrap_or("")
                .to_string(),
            output: target.to_string_lossy().to_string(),
        });
    }

    Ok(ConvertResult {
        count: outputs.len(),
        pages,
        outputs,
    })
}

fn collect_sources(input: &Path, ext: &str) -> Result<Vec<PathBuf>, String> {
    if input.is_dir() {
        let mut files: Vec<PathBuf> = fs::read_dir(input)
            .map_err(|err| format!("无法读取文件夹：{err}"))?
            .filter_map(|entry| entry.ok().map(|item| item.path()))
            .filter(|path| path.is_file() && has_ext(path, ext))
            .collect();
        files.sort_by(|a, b| file_name(a).cmp(&file_name(b)));
        return Ok(files);
    }

    if input.is_file() {
        if has_ext(input, ext) {
            return Ok(vec![input.to_path_buf()]);
        }
        return Err(format!("请选择 .{ext} 文件或包含 .{ext} 的文件夹"));
    }

    Err(format!("输入不存在：{}", input.display()))
}

fn plan_targets(
    input_arg: &Path,
    sources: &[PathBuf],
    output: Option<&str>,
    out_ext: &str,
    data_dir: &Path,
) -> Result<Vec<(PathBuf, PathBuf)>, String> {
    if let Some(raw) = output.map(str::trim).filter(|value| !value.is_empty()) {
        if sources.len() > 1 {
            return Err("批量转换会写入新的子文件夹，不能指定单个输出文件".to_string());
        }
        let mut target = PathBuf::from(raw);
        if !has_ext(&target, out_ext) {
            target.set_extension(out_ext);
        }
        return Ok(vec![(sources[0].clone(), target)]);
    }

    if input_arg.is_dir() {
        let dir = if cfg!(target_os = "android") {
            data_dir.join("converted")
        } else {
            input_arg.join(format!("converted-{out_ext}"))
        };
        return Ok(sources
            .iter()
            .map(|source| {
                (
                    source.clone(),
                    dir.join(format!("{}.{}", file_stem(source), out_ext)),
                )
            })
            .collect());
    }

    let parent = input_arg
        .parent()
        .filter(|path| !path.as_os_str().is_empty())
        .map(Path::to_path_buf)
        .unwrap_or_else(|| data_dir.to_path_buf());
    Ok(vec![(
        sources[0].clone(),
        parent.join(format!("{}.{}", file_stem(input_arg), out_ext)),
    )])
}

fn pdf_to_word_parts(bytes: &[u8]) -> Result<(Vec<ZipPart>, usize), String> {
    let pages = pdf_extract::extract_text_from_mem_by_pages(bytes)
        .map_err(|err| format!("无法读取 PDF：{err}"))?;
    if pages.is_empty() {
        return Err("这个 PDF 没有可读取的页面".to_string());
    }
    if pages.iter().all(|page| page.trim().is_empty()) {
        return Err("这个 PDF 没有可提取的文字。若是扫描版或图片版，请先做 OCR。".to_string());
    }
    Ok((text_docx_parts(&pages), pages.len()))
}

fn text_docx_parts(pages: &[String]) -> Vec<ZipPart> {
    let mut body = String::from(
        "<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body>",
    );

    for (index, page) in pages.iter().enumerate() {
        let mut wrote_line = false;
        for line in page.lines() {
            let text = escape_xml(line);
            body.push_str("<w:p><w:pPr><w:spacing w:before=\"0\" w:after=\"0\" w:line=\"276\" w:lineRule=\"auto\"/></w:pPr>");
            if !text.is_empty() {
                body.push_str("<w:r><w:rPr><w:sz w:val=\"22\"/><w:szCs w:val=\"22\"/></w:rPr><w:t xml:space=\"preserve\">");
                body.push_str(&text);
                body.push_str("</w:t></w:r>");
                wrote_line = true;
            }
            body.push_str("</w:p>");
        }
        if !wrote_line {
            body.push_str("<w:p/>");
        }
        if index + 1 < pages.len() {
            body.push_str("<w:p><w:r><w:br w:type=\"page\"/></w:r></w:p>");
        }
    }

    body.push_str("<w:sectPr><w:pgSz w:w=\"11906\" w:h=\"16838\"/><w:pgMar w:top=\"1134\" w:right=\"1134\" w:bottom=\"1134\" w:left=\"1134\" w:header=\"0\" w:footer=\"0\" w:gutter=\"0\"/></w:sectPr></w:body></w:document>");

    vec![
        ZipPart {
            name: "[Content_Types].xml".to_string(),
            data: xml_part(CONTENT_TYPES),
        },
        ZipPart {
            name: "_rels/.rels".to_string(),
            data: xml_part(ROOT_RELS),
        },
        ZipPart {
            name: "word/document.xml".to_string(),
            data: xml_part(&body),
        },
        ZipPart {
            name: "word/_rels/document.xml.rels".to_string(),
            data: xml_part(DOC_RELS),
        },
    ]
}

fn word_to_pdf(bytes: &[u8]) -> Result<Vec<u8>, String> {
    jubarte_render::convert::docx_to_pdf(bytes).map_err(|err| format!("无法转换 Word：{err}"))
}

fn write_file(path: &Path, data: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|err| format!("无法创建输出目录：{err}"))?;
    }
    fs::write(path, data).map_err(|err| format!("无法写入输出文件：{err}"))
}

fn has_ext(path: &Path, ext: &str) -> bool {
    path.extension()
        .and_then(|value| value.to_str())
        .map(|value| value.eq_ignore_ascii_case(ext))
        .unwrap_or(false)
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("")
        .to_lowercase()
}

fn file_stem(path: &Path) -> String {
    path.file_stem()
        .and_then(|value| value.to_str())
        .filter(|value| !value.is_empty())
        .unwrap_or("converted")
        .to_string()
}

fn escape_xml(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for ch in text.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            '\t' => out.push('\t'),
            ch if (ch as u32) < 0x20 || ch == '\u{fffe}' || ch == '\u{ffff}' => {}
            ch => out.push(ch),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn escape_xml_handles_markup_characters() {
        assert_eq!(escape_xml("a&b<c>\"d\""), "a&amp;b&lt;c&gt;&quot;d&quot;");
        assert_eq!(escape_xml("line\u{1}break"), "linebreak");
    }

    #[test]
    fn generated_docx_renders_to_pdf() {
        let parts = text_docx_parts(&["Hello, PopStall.".to_string(), "Second page.".to_string()]);
        let path =
            std::env::temp_dir().join(format!("popstall-convert-test-{}.docx", std::process::id()));
        write_zip(&path, &parts).expect("write docx");
        let bytes = std::fs::read(&path).expect("read docx");
        let pdf = word_to_pdf(&bytes).expect("render pdf");
        let _ = std::fs::remove_file(&path);
        assert!(pdf.starts_with(b"%PDF"));
    }

    #[test]
    fn generated_pdf_extracts_back_to_docx_text() {
        let parts = text_docx_parts(&["Round trip text.".to_string()]);
        let path = std::env::temp_dir().join(format!(
            "popstall-roundtrip-test-{}.docx",
            std::process::id()
        ));
        write_zip(&path, &parts).expect("write docx");
        let docx = std::fs::read(&path).expect("read docx");
        let _ = std::fs::remove_file(&path);
        let pdf = word_to_pdf(&docx).expect("render pdf");
        let (word_parts, pages) = pdf_to_word_parts(&pdf).expect("extract pdf text");
        assert_eq!(pages, 1);
        let document = word_parts
            .iter()
            .find(|part| part.name == "word/document.xml")
            .expect("document part");
        let xml = String::from_utf8(document.data.clone()).expect("utf8 document");
        assert!(xml.contains("Round"), "document.xml was {xml}");
        assert!(xml.contains("trip"), "document.xml was {xml}");
    }
}
