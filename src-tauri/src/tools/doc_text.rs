//! Extract readable text from PDF and DOCX files into TXT or Markdown.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Manager};

use super::fsutil::{
    collect_files, create_output_dir, extension, folder_label, relative_path, sanitize_filename,
    sanitize_label,
};
use super::office::{docx_text, read_docx};

const MAX_FILES: usize = 500;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocTextOutput {
    pub name: String,
    pub output: String,
    pub chars: usize,
    pub pages: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocTextResult {
    pub output: String,
    pub outputs: Vec<DocTextOutput>,
    pub count: usize,
    pub pages: u32,
    pub chars: usize,
    pub skipped: usize,
    pub truncated: bool,
    pub errors: Vec<String>,
}

#[tauri::command]
pub async fn tool_doc_text_extract(
    app: AppHandle,
    input: String,
    format: String,
) -> Result<DocTextResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_extract(&input, &format, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

fn run_extract(input: &str, format: &str, data_dir: &Path) -> Result<DocTextResult, String> {
    let format = match format.trim().to_lowercase().as_str() {
        "txt" | "text" => "txt",
        "md" | "markdown" => "md",
        _ => return Err("输出格式只能是 TXT 或 Markdown。".to_string()),
    };
    let source = PathBuf::from(input);
    if !source.exists() {
        return Err(format!("输入不存在：{input}"));
    }
    let root = if source.is_dir() {
        source.clone()
    } else {
        source
            .parent()
            .filter(|path| !path.as_os_str().is_empty())
            .unwrap_or_else(|| Path::new("."))
            .to_path_buf()
    };
    let mut sources = if source.is_dir() {
        collect_files(&source)?
            .into_iter()
            .filter(|path| matches!(extension(path).as_str(), "pdf" | "docx"))
            .collect::<Vec<_>>()
    } else {
        let ext = extension(&source);
        if !matches!(ext.as_str(), "pdf" | "docx") {
            return Err("请选择 PDF、DOCX 文件或包含它们的文件夹。".to_string());
        }
        vec![source.clone()]
    };
    sources.sort();
    let truncated = sources.len() > MAX_FILES;
    sources.truncate(MAX_FILES);
    if sources.is_empty() {
        return Err("没有找到可提取文字的 PDF 或 DOCX。".to_string());
    }

    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0);
    let name = format!("{stamp}-提取文字-{}", sanitize_label(&folder_label(&root)));
    let output_dir = create_output_dir(&root, data_dir, "doc-text", &name)?;

    let mut outputs = Vec::new();
    let mut pages = 0u32;
    let mut chars = 0usize;
    let mut skipped = 0usize;
    let mut errors = Vec::new();

    for path in sources {
        let relative = relative_path(&root, &path);
        let stem = path
            .file_stem()
            .and_then(|value| value.to_str())
            .filter(|value| !value.is_empty())
            .unwrap_or("document");
        let file_name = sanitize_filename(&format!("{stem}.{format}"));
        let target = output_dir.join(&relative).with_file_name(file_name);

        let extracted = match extension(&path).as_str() {
            "pdf" => extract_pdf(&path),
            "docx" => extract_docx(&path),
            _ => Err("不支持的文件类型".to_string()),
        };
        let (text, page_count) = match extracted {
            Ok(value) => value,
            Err(err) => {
                skipped += 1;
                if errors.len() < 12 {
                    errors.push(format!("{relative}：{err}"));
                }
                continue;
            }
        };
        if text.trim().is_empty() {
            skipped += 1;
            if errors.len() < 12 {
                errors.push(format!("{relative}：没有可提取的文字"));
            }
            continue;
        }
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|err| format!("无法创建输出目录：{err}"))?;
        }
        let body = if format == "md" {
            format!("# {stem}\n\n{text}\n")
        } else {
            format!("{text}\n")
        };
        fs::write(&target, body.as_bytes()).map_err(|err| format!("无法保存文字：{err}"))?;
        let char_count = body.chars().count();
        chars += char_count;
        pages += page_count;
        outputs.push(DocTextOutput {
            name: target
                .file_name()
                .and_then(|value| value.to_str())
                .unwrap_or("")
                .to_string(),
            output: target.to_string_lossy().into_owned(),
            chars: char_count,
            pages: page_count,
        });
    }

    if outputs.is_empty() {
        return Err(if errors.is_empty() {
            "没有提取到文字。".to_string()
        } else {
            format!("没有提取到文字：{}", errors.join("；"))
        });
    }

    Ok(DocTextResult {
        output: output_dir.to_string_lossy().into_owned(),
        count: outputs.len(),
        outputs,
        pages,
        chars,
        skipped,
        truncated,
        errors,
    })
}

pub(crate) fn extract_pdf(path: &Path) -> Result<(String, u32), String> {
    let bytes = fs::read(path).map_err(|err| format!("无法读取 PDF：{err}"))?;
    let pages = pdf_extract::extract_text_from_mem_by_pages(&bytes)
        .map_err(|err| format!("无法提取 PDF 文字：{err}"))?;
    let text = pages
        .iter()
        .map(|page| page.trim())
        .filter(|page| !page.is_empty())
        .collect::<Vec<_>>()
        .join("\n\n---\n\n");
    Ok((text, pages.len() as u32))
}

pub(crate) fn extract_docx(path: &Path) -> Result<(String, u32), String> {
    let parts = read_docx(path)?;
    let text = docx_text(&parts)?;
    Ok((text, 0))
}

#[cfg(test)]
mod tests {
    use super::run_extract;
    use crate::tools::zipio::{ZipPart, write_zip};
    use std::fs;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(name: &str) -> PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!("popstall-doc-text-{name}-{stamp}"));
        fs::create_dir_all(&path).unwrap();
        path
    }

    #[test]
    fn extracts_docx_text_to_markdown() {
        let root = temp_dir("root");
        let data = temp_dir("data");
        let docx = root.join("note.docx");
        let parts = vec![ZipPart {
            name: "word/document.xml".to_string(),
            data: b"<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body><w:p><w:r><w:t>Hello</w:t></w:r></w:p></w:body></w:document>".to_vec(),
        }];
        write_zip(&docx, &parts).unwrap();

        let result = run_extract(root.to_str().unwrap(), "md", &data).unwrap();
        assert_eq!(result.count, 1);
        assert_eq!(result.skipped, 0);
        assert_eq!(result.pages, 0);
        assert!(!result.truncated);

        let output = PathBuf::from(&result.outputs[0].output);
        let text = fs::read_to_string(output).unwrap();
        assert!(text.starts_with("# note\n\n"));
        assert!(text.contains("Hello"));
    }
}
