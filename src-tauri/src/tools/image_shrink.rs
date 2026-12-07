//! Batch image slimming: resize oversized images and re-encode them into a
//! new output folder. Originals are never overwritten.

use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Manager};

use super::fsutil::{
    collect_files, create_output_dir, extension, folder_label, is_image, relative_path,
    sanitize_label,
};

const MAX_IMAGES: usize = 500;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageShrinkResult {
    pub output: String,
    pub scanned: usize,
    pub shrunk: usize,
    pub copied: usize,
    pub failed: usize,
    pub before_bytes: u64,
    pub after_bytes: u64,
    pub truncated: bool,
    pub errors: Vec<String>,
}

#[tauri::command]
pub async fn tool_image_shrink(
    app: AppHandle,
    input: String,
    max_edge: u32,
    quality: u8,
) -> Result<ImageShrinkResult, String> {
    if !(320..=4096).contains(&max_edge) {
        return Err("最长边需要在 320 到 4096 之间".to_string());
    }
    if !(50..=100).contains(&quality) {
        return Err("质量需要在 50 到 100 之间".to_string());
    }
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_shrink(&input, max_edge, quality, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

fn run_shrink(
    input: &str,
    max_edge: u32,
    quality: u8,
    data_dir: &Path,
) -> Result<ImageShrinkResult, String> {
    let root = PathBuf::from(input);
    if !root.exists() {
        return Err(format!("输入不存在：{input}"));
    }
    if !root.is_dir() {
        return Err("无法读取文件夹：输入不是文件夹".to_string());
    }
    let all_images = collect_files(&root)?
        .into_iter()
        .filter(|path| is_image(path))
        .collect::<Vec<_>>();
    let truncated = all_images.len() > MAX_IMAGES;
    if all_images.is_empty() {
        return Err("没有找到可处理的图片".to_string());
    }
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0);
    let name = format!("{stamp}-{}", sanitize_label(&folder_label(&root)));
    let output = create_output_dir(&root, data_dir, "image-shrink", &name)?;

    let mut scanned = 0usize;
    let mut shrunk = 0usize;
    let mut copied = 0usize;
    let mut failed = 0usize;
    let mut before_bytes = 0u64;
    let mut after_bytes = 0u64;
    let mut errors = Vec::new();

    for source in all_images.into_iter().take(MAX_IMAGES) {
        let relative = relative_path(&root, &source);
        let target = output.join(&relative);
        if let Some(parent) = target.parent() {
            if let Err(err) = fs::create_dir_all(parent) {
                failed += 1;
                errors.push(format!("{relative}：{err}"));
                continue;
            }
        }
        match shrink_one(&source, &target, max_edge, quality) {
            Ok((before, after, did_shrink)) => {
                scanned += 1;
                before_bytes = before_bytes.saturating_add(before);
                after_bytes = after_bytes.saturating_add(after);
                if did_shrink {
                    shrunk += 1;
                } else {
                    copied += 1;
                }
            }
            Err(err) => {
                failed += 1;
                let _ = fs::remove_file(&target);
                if errors.len() < 12 {
                    errors.push(format!("{relative}：{err}"));
                }
            }
        }
    }

    Ok(ImageShrinkResult {
        output: output.to_string_lossy().into_owned(),
        scanned,
        shrunk,
        copied,
        failed,
        before_bytes,
        after_bytes,
        truncated,
        errors,
    })
}

fn shrink_one(
    source: &Path,
    target: &Path,
    max_edge: u32,
    quality: u8,
) -> Result<(u64, u64, bool), String> {
    let before = fs::metadata(source).map_err(|err| err.to_string())?.len();
    let decoded = image::ImageReader::open(source)
        .map_err(|err| err.to_string())?
        .decode()
        .map_err(|err| err.to_string())?;
    let resized = if decoded.width() > max_edge || decoded.height() > max_edge {
        decoded.thumbnail(max_edge, max_edge)
    } else {
        decoded
    };

    let extension = extension(source);
    let file = File::create(target).map_err(|err| err.to_string())?;
    match extension.as_str() {
        "jpg" | "jpeg" => {
            let encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(file, quality);
            image::DynamicImage::ImageRgb8(resized.to_rgb8())
                .write_with_encoder(encoder)
                .map_err(|err| err.to_string())?;
        }
        "png" => {
            let encoder = image::codecs::png::PngEncoder::new(file);
            resized
                .write_with_encoder(encoder)
                .map_err(|err| err.to_string())?;
        }
        "webp" => {
            let encoder = image::codecs::webp::WebPEncoder::new_lossless(file);
            image::DynamicImage::ImageRgba8(resized.to_rgba8())
                .write_with_encoder(encoder)
                .map_err(|err| err.to_string())?;
        }
        _ => return Err("不支持的图片格式".to_string()),
    }

    let mut after = fs::metadata(target).map_err(|err| err.to_string())?.len();
    if after >= before {
        fs::remove_file(target).map_err(|err| err.to_string())?;
        fs::copy(source, target).map_err(|err| err.to_string())?;
        after = before;
        return Ok((before, after, false));
    }
    Ok((before, after, true))
}

#[cfg(test)]
mod tests {
    use super::run_shrink;
    use std::fs;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(name: &str) -> PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!("popstall-image-shrink-{name}-{stamp}"));
        fs::create_dir_all(&path).unwrap();
        path
    }

    #[test]
    fn resizes_images_into_a_new_folder() {
        let root = temp_dir("root");
        let data = temp_dir("data");
        let source = root.join("photo.png");
        image::RgbaImage::from_pixel(64, 64, image::Rgba([220, 90, 40, 255]))
            .save(&source)
            .unwrap();
        let result = run_shrink(root.to_str().unwrap(), 32, 80, &data).unwrap();
        assert_eq!(result.scanned, 1);
        assert!(
            PathBuf::from(&result.output)
                .parent()
                .unwrap()
                .ends_with("整理")
        );
        assert!(PathBuf::from(&result.output).join("photo.png").exists());
        let (width, height) =
            image::image_dimensions(PathBuf::from(&result.output).join("photo.png")).unwrap();
        assert!(width <= 32 && height <= 32);
        assert!(result.after_bytes <= result.before_bytes);
    }
}
