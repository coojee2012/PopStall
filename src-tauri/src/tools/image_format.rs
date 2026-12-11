//! Batch image format conversion and date-based renaming. Source images are
//! never touched; results are written to a sibling output folder.

use std::fs::{self, File};
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use super::fsutil::{
    collect_files, create_output_dir, extension, folder_label, sanitize_filename, sanitize_label,
    unique_target,
};

const MAX_IMAGES: usize = 1000;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ImageFormatOptions {
    pub mode: String,
    pub format: String,
    pub quality: u8,
    pub use_file_time: bool,
}

impl Default for ImageFormatOptions {
    fn default() -> Self {
        Self {
            mode: "format".to_string(),
            format: "jpg".to_string(),
            quality: 85,
            use_file_time: false,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageFormatResult {
    pub output: String,
    pub files: usize,
    pub renamed: usize,
    pub errors: Vec<String>,
}

#[tauri::command]
pub async fn tool_image_format(
    app: AppHandle,
    input: String,
    options: ImageFormatOptions,
) -> Result<ImageFormatResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_format(&input, &options, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

fn run_format(
    input: &str,
    options: &ImageFormatOptions,
    data_dir: &Path,
) -> Result<ImageFormatResult, String> {
    let mode = match options.mode.trim().to_ascii_lowercase().as_str() {
        "format" | "convert" => "format",
        "date" | "date_name" => "date",
        _ => return Err("未知的图片处理方式。".to_string()),
    };
    let target_format = options.format.trim().to_ascii_lowercase();
    if mode == "format" && !matches!(target_format.as_str(), "jpg" | "jpeg" | "png" | "webp") {
        return Err("目标格式只能是 JPG、PNG 或 WEBP。".to_string());
    }
    let quality = options.quality.clamp(1, 100);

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
            return Err("不支持的图片格式。".to_string());
        }
        let root = source
            .parent()
            .filter(|path| !path.as_os_str().is_empty())
            .unwrap_or_else(|| Path::new("."))
            .to_path_buf();
        (root, vec![source.clone()])
    };
    if files.is_empty() {
        return Err("没有找到可处理的图片。".to_string());
    }
    if files.len() > MAX_IMAGES {
        return Err(format!("图片太多，最多一次处理 {MAX_IMAGES} 张。"));
    }

    let stamp = timestamp();
    let label = if mode == "format" {
        format!("格式转换-{}", target_format.to_uppercase())
    } else {
        "按日期命名".to_string()
    };
    let name = format!("{stamp}-{label}-{}", sanitize_label(&folder_label(&root)));
    let output_dir = create_output_dir(&root, data_dir, "image-format", &name)?;
    let mut errors = Vec::new();
    let mut done = 0usize;
    let mut renamed = 0usize;

    for path in &files {
        let stem = path
            .file_stem()
            .and_then(|value| value.to_str())
            .unwrap_or("image");
        let result = if mode == "format" {
            let suffix = if target_format == "jpeg" { "jpg" } else { &target_format };
            let target = unique_target(
                &output_dir,
                Path::new(&sanitize_filename(&format!("{stem}.{suffix}"))),
            );
            write_converted(path, &target, &target_format, quality)
        } else {
            let stamp = match photo_stamp(path, options.use_file_time) {
                Some(value) => value,
                None => {
                    errors.push(format!("{stem}：找不到拍摄时间，已跳过。"));
                    continue;
                }
            };
            let suffix = extension(path);
            let target = unique_target(
                &output_dir,
                Path::new(&sanitize_filename(&format!("{stamp}.{suffix}"))),
            );
            fs::copy(path, &target)
                .map(|_| {
                    renamed += 1;
                })
                .map_err(|err| err.to_string())
        };
        match result {
            Ok(()) => done += 1,
            Err(err) => {
                if errors.len() < 20 {
                    errors.push(format!("{stem}：{err}"));
                }
            }
        }
    }

    Ok(ImageFormatResult {
        output: output_dir.to_string_lossy().into_owned(),
        files: done,
        renamed,
        errors,
    })
}

fn is_supported_image(path: &Path) -> bool {
    matches!(
        extension(path).as_str(),
        "jpg" | "jpeg" | "png" | "webp" | "bmp" | "gif"
    )
}

fn write_converted(
    source: &Path,
    target: &Path,
    format: &str,
    quality: u8,
) -> Result<(), String> {
    let image = image::ImageReader::open(source)
        .map_err(|err| err.to_string())?
        .decode()
        .map_err(|err| err.to_string())?;
    match format {
        "jpg" | "jpeg" => {
            let file = File::create(target).map_err(|err| format!("无法写入图片：{err}"))?;
            let encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(file, quality);
            image::DynamicImage::ImageRgb8(image.to_rgb8())
                .write_with_encoder(encoder)
                .map_err(|err| err.to_string())
        }
        "png" => image
            .write_to(&mut File::create(target).map_err(|err| err.to_string())?, image::ImageFormat::Png)
            .map_err(|err| err.to_string()),
        "webp" => {
            let file = File::create(target).map_err(|err| format!("无法写入图片：{err}"))?;
            let encoder = image::codecs::webp::WebPEncoder::new_lossless(file);
            image::DynamicImage::ImageRgba8(image.to_rgba8())
                .write_with_encoder(encoder)
                .map_err(|err| err.to_string())
        }
        _ => Err("不支持的目标格式。".to_string()),
    }
}

pub(crate) fn photo_stamp(path: &Path, use_file_time: bool) -> Option<String> {
    if !use_file_time {
        if let Some(stamp) = exif_stamp(path) {
            return Some(stamp);
        }
    }
    let modified = fs::metadata(path).ok()?.modified().ok()?;
    let seconds = modified
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_secs())
        .unwrap_or(0);
    Some(unix_stamp(seconds))
}

fn exif_stamp(path: &Path) -> Option<String> {
    let file = File::open(path).ok()?;
    let mut reader = BufReader::new(file);
    let metadata = exif::Reader::new().read_from_container(&mut reader).ok()?;
    let field = metadata
        .get_field(exif::Tag::DateTimeOriginal, exif::In::PRIMARY)
        .or_else(|| metadata.get_field(exif::Tag::DateTime, exif::In::PRIMARY))?;
    let raw = field.display_value().to_string();
    let digits = raw
        .chars()
        .filter(|character| character.is_ascii_digit())
        .collect::<String>();
    if digits.len() < 14 {
        return None;
    }
    Some(format!(
        "{}_{}",
        &digits[0..8],
        &digits[8..14]
    ))
}

fn unix_stamp(seconds: u64) -> String {
    let days = seconds / 86_400;
    let rest = seconds % 86_400;
    let (year, month, day) = civil_from_days(days as i64);
    format!(
        "{year:04}{month:02}{day:02}_{:02}{:02}{:02}",
        rest / 3600,
        (rest % 3600) / 60,
        rest % 60
    )
}

fn civil_from_days(days: i64) -> (i64, i64, i64) {
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let year = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    (year + i64::from(month <= 2), month, day)
}

fn timestamp() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::{civil_from_days, unix_stamp};

    #[test]
    fn converts_unix_time_to_file_stamp() {
        assert_eq!(civil_from_days(0), (1970, 1, 1));
        assert_eq!(unix_stamp(0), "19700101_000000");
    }
}
