//! Clean personal metadata from DOCX files without changing the document body.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Manager};

use super::fsutil::{
    collect_files, create_output_dir, extension, folder_label, relative_path, sanitize_label,
    unique_target,
};
use super::office::{clean_docx_metadata, read_docx};
use super::zipio::write_zip;

const MAX_FILES: usize = 500;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocMetaResult {
    pub output: String,
    pub scanned: usize,
    pub cleaned: usize,
    pub copied: usize,
    pub failed: usize,
    pub errors: Vec<String>,
}

#[tauri::command]
pub async fn tool_doc_metadata_clean(
    app: AppHandle,
    input: String,
) -> Result<DocMetaResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_clean(&input, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

fn run_clean(input: &str, data_dir: &Path) -> Result<DocMetaResult, String> {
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
    let mut files = if source.is_dir() {
        collect_files(&source)?
            .into_iter()
            .filter(|path| extension(path) == "docx")
            .collect::<Vec<_>>()
    } else {
        if extension(&source) != "docx" {
            return Err("请选择 DOCX 文件或包含 DOCX 的文件夹。".to_string());
        }
        vec![source.clone()]
    };
    files.sort();
    files.truncate(MAX_FILES);
    if files.is_empty() {
        return Err("没有找到 DOCX 文件。".to_string());
    }

    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0);
    let name = format!(
        "{stamp}-文档元数据-{}",
        sanitize_label(&folder_label(&root))
    );
    let output_dir = create_output_dir(&root, data_dir, "doc-meta", &name)?;

    let mut scanned = 0usize;
    let mut cleaned = 0usize;
    let mut copied = 0usize;
    let mut failed = 0usize;
    let mut errors = Vec::new();

    for path in files {
        scanned += 1;
        let relative = relative_path(&root, &path);
        let target = unique_target(&output_dir, Path::new(&relative));
        if let Some(parent) = target.parent() {
            if let Err(err) = fs::create_dir_all(parent) {
                failed += 1;
                if errors.len() < 12 {
                    errors.push(format!("{relative}：{err}"));
                }
                continue;
            }
        }
        match read_docx(&path) {
            Ok(mut parts) => {
                let changed = clean_docx_metadata(&mut parts);
                if let Err(err) = write_zip(&target, &parts) {
                    failed += 1;
                    let _ = fs::remove_file(&target);
                    if errors.len() < 12 {
                        errors.push(format!("{relative}：{err}"));
                    }
                } else if changed > 0 {
                    cleaned += 1;
                } else {
                    copied += 1;
                }
            }
            Err(err) => {
                failed += 1;
                if errors.len() < 12 {
                    errors.push(format!("{relative}：{err}"));
                }
            }
        }
    }

    Ok(DocMetaResult {
        output: output_dir.to_string_lossy().into_owned(),
        scanned,
        cleaned,
        copied,
        failed,
        errors,
    })
}

#[cfg(test)]
mod tests {
    use super::run_clean;
    use crate::tools::office::read_docx;
    use crate::tools::zipio::{ZipPart, write_zip};
    use std::fs;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(name: &str) -> PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!("popstall-docmeta-{name}-{stamp}"));
        fs::create_dir_all(&path).unwrap();
        path
    }

    #[test]
    fn cleans_docx_metadata() {
        let root = temp_dir("root");
        let data = temp_dir("data");
        let docx = root.join("note.docx");
        let parts = vec![
            ZipPart {
                name: "[Content_Types].xml".to_string(),
                data: b"<Types/>".to_vec(),
            },
            ZipPart {
                name: "word/document.xml".to_string(),
                data: b"<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body><w:p><w:r><w:t>Hello</w:t></w:r></w:p></w:body></w:document>".to_vec(),
            },
            ZipPart {
                name: "docProps/core.xml".to_string(),
                data: b"<cp:coreProperties><dc:creator>Alice</dc:creator></cp:coreProperties>".to_vec(),
            },
            ZipPart {
                name: "docProps/app.xml".to_string(),
                data: b"<Properties><Company>Acme</Company></Properties>".to_vec(),
            },
        ];
        write_zip(&docx, &parts).unwrap();

        let result = run_clean(root.to_str().unwrap(), &data).unwrap();
        assert_eq!(result.scanned, 1);
        assert_eq!(result.cleaned, 1);
        assert_eq!(result.failed, 0);
        let output = PathBuf::from(&result.output).join("note.docx");
        let cleaned = read_docx(&output).unwrap();
        let joined = cleaned
            .iter()
            .map(|part| String::from_utf8_lossy(&part.data).into_owned())
            .collect::<String>();
        assert!(!joined.contains("Alice"));
        assert!(!joined.contains("Acme"));
        assert!(joined.contains("Hello"));
    }
}
