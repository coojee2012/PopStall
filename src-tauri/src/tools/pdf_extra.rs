//! Extra PDF utilities: raster pages, image-based compression, and text marks.
//! Rendering is pure Rust; encrypted PDFs are not supported by the rasterizer.

use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use lopdf::content::{Content, Operation};
use lopdf::{Dictionary, Document, Object, Stream, StringFormat, dictionary};
use pdf_render::pdf_interpret::InterpreterSettings;
use pdf_render::pdf_interpret::pdf_syntax::Pdf;
use pdf_render::vello_cpu::color::palette::css::WHITE;
use pdf_render::{RenderSettings, render};
use serde::Serialize;
use tauri::{AppHandle, Manager};

use super::fsutil::{
    create_output_dir, extension, sanitize_filename, sanitize_label, unique_target,
};
use super::pdf::add_image_page;

const MAX_PAGES: usize = 300;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfRenderResult {
    pub output: String,
    pub pages: usize,
    pub errors: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfCompressResult {
    pub output: String,
    pub pages: usize,
    pub before_bytes: u64,
    pub after_bytes: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfMarkResult {
    pub output: String,
    pub pages: usize,
}

#[tauri::command]
pub async fn tool_pdf_render(
    app: AppHandle,
    input: String,
    scale: f32,
    format: String,
) -> Result<PdfRenderResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_render(&input, scale, &format, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn tool_pdf_compress(
    app: AppHandle,
    input: String,
    quality: u8,
) -> Result<PdfCompressResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_compress(&input, quality, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn tool_pdf_mark(
    app: AppHandle,
    input: String,
    mode: String,
    text: String,
    size: u32,
) -> Result<PdfMarkResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_mark(&input, &mode, &text, size, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

fn check_pdf(source: &Path) -> Result<(PathBuf, Vec<u8>), String> {
    if !source.is_file() || extension(source) != "pdf" {
        return Err("请选择一个 PDF 文件。".to_string());
    }
    let bytes = fs::read(source).map_err(|err| format!("无法读取 PDF：{err}"))?;
    let root = source
        .parent()
        .filter(|path| !path.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."))
        .to_path_buf();
    Ok((root, bytes))
}

fn output_folder(root: &Path, data_dir: &Path, kind: &str, stem: &str) -> Result<PathBuf, String> {
    let name = format!("{}-{}-{}", timestamp(), kind, sanitize_label(stem));
    create_output_dir(root, data_dir, kind, &name)
}

fn load_pdf(bytes: &[u8]) -> Result<Pdf, String> {
    Pdf::new(bytes.to_vec()).map_err(|err| format!("无法解析 PDF：{err:?}"))
}

fn render_pages(
    pdf: &Pdf,
    dir: &Path,
    stem: &str,
    scale: f32,
    format: &str,
    quality: u8,
) -> (Vec<PathBuf>, Vec<String>) {
    let settings = RenderSettings {
        x_scale: scale,
        y_scale: scale,
        bg_color: WHITE,
        ..Default::default()
    };
    let interpreter = InterpreterSettings::default();
    let mut outputs = Vec::new();
    let mut errors = Vec::new();
    for (index, page) in pdf.pages().iter().enumerate() {
        if index >= MAX_PAGES {
            errors.push(format!("超过 {MAX_PAGES} 页，已停止。"));
            break;
        }
        let pixmap = render(page, &interpreter, &settings);
        let width = pixmap.width() as u32;
        let height = pixmap.height() as u32;
        let data = pixmap.data_as_u8_slice();
        let Some(rgba) = image::RgbaImage::from_raw(width, height, data.to_vec()) else {
            errors.push(format!("第 {} 页无法生成图片。", index + 1));
            continue;
        };
        let name = sanitize_filename(&format!("{stem}-{}.{format}", index + 1));
        let target = unique_target(dir, Path::new(&name));
        let file = match File::create(&target) {
            Ok(file) => file,
            Err(err) => {
                errors.push(format!("第 {} 页：{err}", index + 1));
                continue;
            }
        };
        let write = if format == "png" {
            let mut file = file;
            image::DynamicImage::ImageRgba8(rgba)
                .write_to(&mut file, image::ImageFormat::Png)
        } else {
            let encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(file, quality);
            image::DynamicImage::ImageRgb8(
                image::DynamicImage::ImageRgba8(rgba).to_rgb8(),
            )
            .write_with_encoder(encoder)
        };
        match write {
            Ok(()) => outputs.push(target),
            Err(err) => errors.push(format!("第 {} 页：{err}", index + 1)),
        }
    }
    (outputs, errors)
}

fn run_render(
    input: &str,
    scale: f32,
    format: &str,
    data_dir: &Path,
) -> Result<PdfRenderResult, String> {
    let format = match format.trim().to_ascii_lowercase().as_str() {
        "png" => "png",
        "" | "jpg" | "jpeg" => "jpg",
        _ => return Err("图片格式只能是 JPG 或 PNG。".to_string()),
    };
    let scale = if scale.is_finite() && scale > 0.0 {
        scale.clamp(0.5, 3.0)
    } else {
        1.5
    };
    let source = PathBuf::from(input);
    let (root, bytes) = check_pdf(&source)?;
    let stem = source
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("document");
    let dir = output_folder(&root, data_dir, "pdf-render", stem)?;
    let pdf = load_pdf(&bytes)?;
    let (outputs, errors) = render_pages(&pdf, &dir, stem, scale, format, 90);
    if outputs.is_empty() {
        return Err("没有页面能转换成图片。".to_string());
    }
    Ok(PdfRenderResult {
        output: dir.to_string_lossy().into_owned(),
        pages: outputs.len(),
        errors,
    })
}

fn run_compress(input: &str, quality: u8, data_dir: &Path) -> Result<PdfCompressResult, String> {
    let quality = quality.clamp(30, 95);
    let source = PathBuf::from(input);
    let (root, bytes) = check_pdf(&source)?;
    let stem = source
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("document");
    let dir = output_folder(&root, data_dir, "pdf-compress", stem)?;
    let work = dir.join(".pages");
    fs::create_dir_all(&work).map_err(|err| format!("无法创建临时目录：{err}"))?;
    let pdf = load_pdf(&bytes)?;
    let (images, errors) = render_pages(&pdf, &work, "page", 1.5, "jpg", quality);
    if images.is_empty() {
        let _ = fs::remove_dir_all(&work);
        return Err(format!(
            "没有页面能重新压缩。{}",
            errors.first().cloned().unwrap_or_default()
        ));
    }

    let mut doc = Document::with_version("1.5");
    let pages_id = doc.new_object_id();
    let mut page_ids = Vec::new();
    for image in &images {
        if let Ok(page_id) = add_image_page(&mut doc, image, pages_id) {
            page_ids.push(page_id);
        }
    }
    let pages_dict = dictionary! {
        "Type" => "Pages",
        "Count" => page_ids.len() as u32,
        "Kids" => page_ids.into_iter().map(Object::Reference).collect::<Vec<_>>(),
    };
    doc.objects.insert(pages_id, Object::Dictionary(pages_dict));
    let catalog_id = doc.add_object(dictionary! {
        "Type" => "Catalog",
        "Pages" => pages_id,
    });
    doc.trailer.set("Root", catalog_id);
    doc.compress();
    let target = unique_target(&dir, Path::new(&format!("{stem}-瘦身.pdf")));
    doc.save(&target)
        .map_err(|err| format!("无法保存压缩后的 PDF：{err}"))?;
    let after_bytes = fs::metadata(&target).map(|value| value.len()).unwrap_or(0);
    let _ = fs::remove_dir_all(&work);

    Ok(PdfCompressResult {
        output: target.to_string_lossy().into_owned(),
        pages: images.len(),
        before_bytes: bytes.len() as u64,
        after_bytes,
    })
}

fn run_mark(
    input: &str,
    mode: &str,
    text: &str,
    size: u32,
    data_dir: &Path,
) -> Result<PdfMarkResult, String> {
    let page_mode = match mode.trim().to_ascii_lowercase().as_str() {
        "page" => true,
        "" | "watermark" => false,
        _ => return Err("标记方式只能是水印或页码。".to_string()),
    };
    let size = size.clamp(8, 120);
    let source = PathBuf::from(input);
    let (root, _) = check_pdf(&source)?;
    let stem = source
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("document");
    let dir = output_folder(&root, data_dir, "pdf-mark", stem)?;
    let mut doc = Document::load(&source).map_err(|err| format!("无法读取 PDF：{err}"))?;
    let pages = doc.get_pages();
    if pages.is_empty() {
        return Err("这个 PDF 没有可读取的页面。".to_string());
    }
    let total = pages.len();
    let font_id = doc.add_object(dictionary! {
        "Type" => "Font",
        "Subtype" => "Type1",
        "BaseFont" => "Helvetica",
        "Encoding" => "WinAnsiEncoding",
    });

    // Build every content stream first so the document is never mutably
    // borrowed while a new object is being appended.
    let mut plans: Vec<(lopdf::ObjectId, Vec<u8>, Option<Object>)> = Vec::new();
    for (index, page_id) in pages.values().copied().enumerate() {
        let page = doc
            .get_object(page_id)
            .and_then(Object::as_dict)
            .map_err(|err| format!("无法读取页面：{err}"))?;
        let (page_width, page_height) = page
            .get(b"MediaBox")
            .ok()
            .and_then(|value| value.as_array().ok())
            .and_then(|items| {
                if items.len() >= 4 {
                    Some((items[2].as_f64().ok()?, items[3].as_f64().ok()?))
                } else {
                    None
                }
            })
            .unwrap_or((595.0, 842.0));
        let label = if page_mode {
            format!("{} / {}", index + 1, total)
        } else {
            ascii_only(text)
        };
        if label.is_empty() {
            continue;
        }
        let escaped = label
            .replace('\\', "\\\\")
            .replace('(', "\\(")
            .replace(')', "\\)");
        let font_size = if page_mode { size.min(36) } else { size };
        let x = if page_mode {
            (page_width / 2.0 - label.len() as f64 * font_size as f64 * 0.26).max(12.0)
        } else {
            48.0
        };
        let y = if page_mode { 36.0 } else { page_height / 2.0 };
        let content = Content {
            operations: vec![
                Operation::new("q", vec![]),
                Operation::new("rg", vec![0.45.into(), 0.45.into(), 0.45.into()]),
                Operation::new("BT", vec![]),
                Operation::new(
                    "Tf",
                    vec![Object::Name(b"F1".to_vec()), (font_size as f64).into()],
                ),
                Operation::new(
                    "Tm",
                    vec![
                        1.0.into(),
                        0.0.into(),
                        0.0.into(),
                        1.0.into(),
                        x.into(),
                        y.into(),
                    ],
                ),
                Operation::new(
                    "Tj",
                    vec![Object::String(escaped.into_bytes(), StringFormat::Literal)],
                ),
                Operation::new("ET", vec![]),
                Operation::new("Q", vec![]),
            ],
        };
        let encoded = content
            .encode()
            .map_err(|err| format!("无法生成 PDF 标记：{err}"))?;
        plans.push((page_id, encoded, page.get(b"Contents").ok().cloned()));
    }

    for (page_id, encoded, existing) in plans {
        let content_id = doc.add_object(Stream::new(dictionary! {}, encoded));
        let page = doc
            .get_object_mut(page_id)
            .and_then(Object::as_dict_mut)
            .map_err(|err| format!("无法读取页面：{err}"))?;
        if page.get(b"Resources").is_err() {
            page.set("Resources", Object::Dictionary(Dictionary::new()));
        }
        let resources = page
            .get_mut(b"Resources")
            .and_then(Object::as_dict_mut)
            .map_err(|err| format!("无法读取页面资源：{err}"))?;
        if resources.get(b"Font").is_err() {
            resources.set("Font", Object::Dictionary(Dictionary::new()));
        }
        let fonts = resources
            .get_mut(b"Font")
            .and_then(Object::as_dict_mut)
            .map_err(|err| format!("无法读取页面字体：{err}"))?;
        fonts.set("F1", Object::Reference(font_id));

        match existing {
            Some(Object::Reference(old)) => {
                page.set(
                    "Contents",
                    Object::Array(vec![Object::Reference(old), Object::Reference(content_id)]),
                );
            }
            Some(Object::Array(mut items)) => {
                items.push(Object::Reference(content_id));
                page.set("Contents", Object::Array(items));
            }
            _ => page.set("Contents", Object::Reference(content_id)),
        }
    }

    doc.compress();
    let file_name = if page_mode {
        format!("{stem}-页码.pdf")
    } else {
        format!("{stem}-水印.pdf")
    };
    let target = unique_target(&dir, Path::new(&sanitize_filename(&file_name)));
    doc.save(&target)
        .map_err(|err| format!("无法保存标记后的 PDF：{err}"))?;
    Ok(PdfMarkResult {
        output: target.to_string_lossy().into_owned(),
        pages: total,
    })
}

fn ascii_only(text: &str) -> String {
    text.chars()
        .filter(|character| character.is_ascii_graphic() || *character == ' ')
        .take(80)
        .collect()
}

fn timestamp() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0)
}
