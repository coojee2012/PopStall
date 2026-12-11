//! General-purpose image OCR tool. The platform engines live in `tools/ocr`;
//! this module only batches files and writes readable text output.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use super::fsutil::{
    collect_files, create_output_dir, extension, folder_label, sanitize_filename, sanitize_label,
    unique_target,
};
use super::ocr;

const MAX_IMAGES: usize = 500;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrToolProgress {
    pub done: usize,
    pub total: usize,
    pub name: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrToolResult {
    pub output: String,
    pub files: usize,
    pub chars: usize,
    pub engine: String,
    pub errors: Vec<String>,
}

#[tauri::command]
pub async fn tool_ocr_images(
    app: AppHandle,
    input: String,
    format: String,
) -> Result<OcrToolResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_ocr(&app, &input, &format, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

fn run_ocr(
    app: &AppHandle,
    input: &str,
    format: &str,
    data_dir: &Path,
) -> Result<OcrToolResult, String> {
    let markdown = match format.trim().to_ascii_lowercase().as_str() {
        "txt" | "" => false,
        "md" | "markdown" => true,
        _ => return Err("输出格式只能是 txt 或 md。".to_string()),
    };
    let source = PathBuf::from(input);
    if !source.exists() {
        return Err("请选择图片文件或文件夹。".to_string());
    }
    let (root, files) = if source.is_dir() {
        let files = collect_files(&source)?
            .into_iter()
            .filter(|path| is_supported_image(path))
            .collect::<Vec<_>>();
        (source.clone(), files)
    } else {
        if !is_supported_image(&source) {
            return Err("只支持 jpg、jpeg、png、webp、bmp 图片。".to_string());
        }
        let root = source
            .parent()
            .filter(|path| !path.as_os_str().is_empty())
            .unwrap_or_else(|| Path::new("."))
            .to_path_buf();
        (root, vec![source.clone()])
    };
    if files.is_empty() {
        return Err("没有找到可识别的图片。".to_string());
    }
    if files.len() > MAX_IMAGES {
        return Err(format!("图片太多，最多一次处理 {MAX_IMAGES} 张。"));
    }

    let stamp = timestamp();
    let name = format!("{stamp}-文字识别-{}", sanitize_label(&folder_label(&root)));
    let output_dir = create_output_dir(&root, data_dir, "ocr-tool", &name)?;
    let suffix = if markdown { "md" } else { "txt" };
    let total = files.len();
    let mut combined = String::new();
    let mut errors = Vec::new();
    let mut chars = 0usize;
    let mut files_done = 0usize;

    for (index, path) in files.iter().enumerate() {
        let stem = path
            .file_stem()
            .and_then(|value| value.to_str())
            .unwrap_or("image");
        let _ = app.emit(
            "ocr-tool-progress",
            OcrToolProgress {
                done: index,
                total,
                name: stem.to_string(),
            },
        );
        match ocr::recognize_image(app, path) {
            Ok(text) => {
                chars = chars.saturating_add(text.chars().count());
                if markdown {
                    combined.push_str(&format!("# {stem}\n\n{text}\n\n"));
                } else {
                    combined.push_str(&format!("【{stem}】\n{text}\n\n"));
                }
                let target = unique_target(
                    &output_dir,
                    Path::new(&sanitize_filename(&format!("{stem}.{suffix}"))),
                );
                if let Err(err) = fs::write(&target, text.as_bytes()) {
                    errors.push(format!("{stem}：无法保存识别结果：{err}"));
                } else {
                    files_done += 1;
                }
            }
            Err(err) => {
                if errors.len() < 20 {
                    errors.push(format!("{stem}：{err}"));
                }
            }
        }
    }
    let _ = app.emit(
        "ocr-tool-progress",
        OcrToolProgress {
            done: total,
            total,
            name: String::new(),
        },
    );

    if files_done == 0 {
        return Err("没有图片能识别出文字。".to_string());
    }
    let summary = unique_target(
        &output_dir,
        Path::new(&format!("OCR汇总.{suffix}")),
    );
    fs::write(&summary, combined.as_bytes())
        .map_err(|err| format!("无法保存汇总文件：{err}"))?;

    Ok(OcrToolResult {
        output: output_dir.to_string_lossy().into_owned(),
        files: files_done,
        chars,
        engine: ocr::engine_name().to_string(),
        errors,
    })
}

fn is_supported_image(path: &Path) -> bool {
    matches!(
        extension(path).as_str(),
        "jpg" | "jpeg" | "png" | "webp" | "bmp"
    )
}

fn timestamp() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0)
}
