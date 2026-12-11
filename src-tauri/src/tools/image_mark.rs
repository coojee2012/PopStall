//! Add text watermarks to images or stitch several images into a long picture.
//! Uses a locally installed font; no network or cloud service is involved.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use ab_glyph::{Font, FontVec, PxScale, ScaleFont};
use image::{DynamicImage, GenericImage, GenericImageView, Rgba, RgbaImage};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use super::fsutil::{
    collect_files, create_output_dir, folder_label, is_image, sanitize_filename, sanitize_label,
    unique_target,
};

const MAX_FILES: usize = 300;
const MAX_PIXELS: u32 = 40_000_000;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ImageMarkOptions {
    pub mode: String,
    pub text: String,
    pub font_path: String,
    pub font_size: u32,
    pub opacity: u32,
    pub color: String,
    pub position: String,
    pub direction: String,
    pub gap: u32,
    pub width: u32,
    pub background: String,
}

impl Default for ImageMarkOptions {
    fn default() -> Self {
        Self {
            mode: "watermark".to_string(),
            text: "PopStall".to_string(),
            font_path: String::new(),
            font_size: 36,
            opacity: 45,
            color: "white".to_string(),
            position: "bottom-right".to_string(),
            direction: "vertical".to_string(),
            gap: 16,
            width: 0,
            background: "white".to_string(),
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageMarkOutput {
    pub name: String,
    pub output: String,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageMarkResult {
    pub output: String,
    pub files: u32,
    pub outputs: Vec<ImageMarkOutput>,
    pub errors: Vec<String>,
}

#[tauri::command]
pub async fn tool_image_mark(
    app: AppHandle,
    input: String,
    options: ImageMarkOptions,
) -> Result<ImageMarkResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_mark(&input, &options, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Mode {
    Watermark,
    Stitch,
}

impl Mode {
    fn parse(value: &str) -> Result<Self, String> {
        match value.trim() {
            "watermark" => Ok(Self::Watermark),
            "stitch" => Ok(Self::Stitch),
            _ => Err("未知的图片处理方式。".to_string()),
        }
    }
}

fn run_mark(input: &str, options: &ImageMarkOptions, data_dir: &Path) -> Result<ImageMarkResult, String> {
    let mode = Mode::parse(&options.mode)?;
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
    sources.retain(|path| is_image(path));
    if sources.is_empty() {
        return Err("没有找到 JPG、PNG 或 WEBP 图片。".to_string());
    }
    if sources.len() > MAX_FILES {
        return Err(format!("文件太多，最多一次处理 {MAX_FILES} 张图片。"));
    }

    let stamp = timestamp();
    let label = if mode == Mode::Stitch {
        "长图"
    } else {
        "水印"
    };
    let name = format!("{stamp}-{label}-{}", sanitize_label(&folder_label(&root)));
    let output_dir = create_output_dir(&root, data_dir, "image-mark", &name)?;
    let mut outputs = Vec::new();
    let mut errors = Vec::new();

    match mode {
        Mode::Watermark => {
            if options.text.trim().is_empty() {
                return Err("请填写水印文字。".to_string());
            }
            let font = load_font(&options.font_path)?;
            let color = parse_color(&options.color);
            let opacity = (options.opacity.clamp(0, 100) as f32) / 100.0;
            let scale = PxScale::from(options.font_size.clamp(8, 240) as f32);
            for path in &sources {
                let image = match open_image(path) {
                    Ok(image) => image,
                    Err(err) => {
                        errors.push(format!("{}：{err}", path.display()));
                        continue;
                    }
                };
                let (width, height) = image.dimensions();
                let mut rgba = image.to_rgba8();
                draw_watermark(&mut rgba, &font, scale, &options.text, &options.position, color, opacity);
                let stem = path
                    .file_stem()
                    .and_then(|value| value.to_str())
                    .unwrap_or("image");
                let file_name = sanitize_filename(&format!("{stem}-水印.png"));
                let target = unique_target(&output_dir, Path::new(&file_name));
                if let Err(err) = save_png(&DynamicImage::ImageRgba8(rgba), &target) {
                    errors.push(format!("{file_name}：{err}"));
                    continue;
                }
                outputs.push(ImageMarkOutput {
                    name: file_name,
                    output: target.to_string_lossy().into_owned(),
                    width,
                    height,
                });
            }
        }
        Mode::Stitch => {
            if sources.len() < 2 {
                return Err("拼接至少需要两张图片。".to_string());
            }
            let vertical = options.direction.trim() != "horizontal";
            let gap = options.gap.min(200);
            let background = parse_color(&options.background);
            let mut decoded = Vec::with_capacity(sources.len());
            for path in &sources {
                match open_image(path) {
                    Ok(image) => decoded.push(image.to_rgba8()),
                    Err(err) => errors.push(format!("{}：{err}", path.display())),
                }
            }
            if decoded.len() < 2 {
                return Err("可读图片不足两张，无法拼接。".to_string());
            }
            let target_size = options.width.min(6000);
            let resized = if target_size > 0 {
                decoded
                    .iter()
                    .map(|image| resize_for_stitch(image, target_size, vertical))
                    .collect::<Vec<_>>()
            } else {
                decoded
            };
            let stitched = stitch(&resized, vertical, gap, background)?;
            let (width, height) = stitched.dimensions();
            let target = output_dir.join("拼接长图.png");
            if let Err(err) = save_png(&DynamicImage::ImageRgba8(stitched), &target) {
                return Err(format!("无法保存长图：{err}"));
            }
            outputs.push(ImageMarkOutput {
                name: "拼接长图.png".to_string(),
                output: target.to_string_lossy().into_owned(),
                width,
                height,
            });
        }
    }

    Ok(ImageMarkResult {
        output: output_dir.to_string_lossy().into_owned(),
        files: sources.len() as u32,
        outputs,
        errors,
    })
}

fn open_image(path: &Path) -> Result<DynamicImage, String> {
    let image = image::ImageReader::open(path)
        .map_err(|err| err.to_string())?
        .decode()
        .map_err(|err| err.to_string())?;
    if image.width() as u64 * image.height() as u64 > MAX_PIXELS as u64 {
        return Err("图片像素太大，已跳过。".to_string());
    }
    Ok(image)
}

fn save_png(image: &DynamicImage, path: &Path) -> Result<(), String> {
    let file = fs::File::create(path).map_err(|err| err.to_string())?;
    let encoder = image::codecs::png::PngEncoder::new(file);
    image
        .write_with_encoder(encoder)
        .map_err(|err| err.to_string())
}

#[derive(Clone, Copy)]
struct Rgb(u8, u8, u8);

fn parse_color(value: &str) -> Rgb {
    match value.trim().to_ascii_lowercase().as_str() {
        "black" => Rgb(20, 20, 20),
        "ember" => Rgb(214, 92, 54),
        "blue" => Rgb(48, 88, 160),
        _ => Rgb(255, 255, 255),
    }
}

fn load_font(requested: &str) -> Result<FontVec, String> {
    let candidates = if requested.trim().is_empty() {
        font_candidates()
    } else {
        vec![PathBuf::from(requested.trim())]
    };
    for path in candidates {
        if !path.is_file() {
            continue;
        }
        let data = match fs::read(&path) {
            Ok(data) => data,
            Err(_) => continue,
        };
        if let Ok(font) = FontVec::try_from_vec_and_index(data, 0) {
            return Ok(font);
        }
    }
    Err("没有找到可用的中文字体。可在字体路径里指定一个 .ttf 或 .otf 文件。".to_string())
}

fn font_candidates() -> Vec<PathBuf> {
    let mut paths = Vec::new();
    if let Some(windows) = std::env::var_os("WINDIR") {
        let fonts = PathBuf::from(windows).join("Fonts");
        paths.push(fonts.join("simhei.ttf"));
        paths.push(fonts.join("msyh.ttc"));
        paths.push(fonts.join("arial.ttf"));
    }
    paths.push(PathBuf::from("C:/Windows/Fonts/simhei.ttf"));
    paths.push(PathBuf::from("C:/Windows/Fonts/msyh.ttc"));
    paths.push(PathBuf::from("/System/Library/Fonts/PingFang.ttc"));
    paths.push(PathBuf::from("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"));
    paths
}

fn text_width(font: &FontVec, text: &str, scale: PxScale) -> f32 {
    let scaled = font.as_scaled(scale);
    text.chars().map(|character| scaled.h_advance(font.glyph_id(character))).sum()
}

fn draw_watermark(
    image: &mut RgbaImage,
    font: &FontVec,
    scale: PxScale,
    text: &str,
    position: &str,
    color: Rgb,
    opacity: f32,
) {
    let (width, height) = image.dimensions();
    let text_width = text_width(font, text, scale).ceil() as i32;
    let text_height = scale.y.ceil() as i32;
    let margin = (scale.y * 0.6).ceil() as i32;
    let (x, y) = match position.trim() {
        "top-left" => (margin, margin + text_height),
        "top-right" => (width as i32 - text_width - margin, margin + text_height),
        "center" => ((width as i32 - text_width) / 2, (height as i32 + text_height) / 2),
        "bottom-left" => (margin, height as i32 - margin),
        _ => (width as i32 - text_width - margin, height as i32 - margin),
    };

    let mut cursor = x as f32;
    for character in text.chars() {
        let glyph = font.glyph_id(character).with_scale_and_position(scale, ab_glyph::point(cursor, y as f32));
        let scaled = font.as_scaled(scale);
        cursor += scaled.h_advance(font.glyph_id(character));
        let Some(outline) = font.outline_glyph(glyph) else {
            continue;
        };
        let bounds = outline.px_bounds();
        outline.draw(|offset_x, offset_y, coverage| {
            let pixel_x = bounds.min.x as i32 + offset_x as i32;
            let pixel_y = bounds.min.y as i32 + offset_y as i32;
            if pixel_x < 0 || pixel_y < 0 || pixel_x >= width as i32 || pixel_y >= height as i32 {
                return;
            }
            let alpha = (coverage * opacity).clamp(0.0, 1.0);
            if alpha <= 0.0 {
                return;
            }
            let pixel = image.get_pixel_mut(pixel_x as u32, pixel_y as u32);
            let base_alpha = pixel.0[3] as f32 / 255.0;
            let new_alpha = alpha + base_alpha * (1.0 - alpha);
            for channel in 0..3 {
                let foreground = match channel {
                    0 => color.0 as f32,
                    1 => color.1 as f32,
                    _ => color.2 as f32,
                };
                let blended = (foreground * alpha + pixel.0[channel] as f32 * base_alpha * (1.0 - alpha))
                    / new_alpha.max(0.001);
                pixel.0[channel] = blended.clamp(0.0, 255.0) as u8;
            }
            pixel.0[3] = (new_alpha * 255.0).clamp(0.0, 255.0) as u8;
        });
    }
}

fn resize_for_stitch(image: &RgbaImage, target: u32, vertical: bool) -> RgbaImage {
    let (width, height) = image.dimensions();
    if vertical {
        if width == target {
            return image.clone();
        }
        let new_height = (height as u64 * target as u64 / width as u64).max(1).min(MAX_PIXELS as u64) as u32;
        DynamicImage::ImageRgba8(image.clone())
            .resize_exact(target, new_height, image::imageops::FilterType::Lanczos3)
            .to_rgba8()
    } else {
        if height == target {
            return image.clone();
        }
        let new_width = (width as u64 * target as u64 / height as u64).max(1).min(MAX_PIXELS as u64) as u32;
        DynamicImage::ImageRgba8(image.clone())
            .resize_exact(new_width, target, image::imageops::FilterType::Lanczos3)
            .to_rgba8()
    }
}

fn stitch(images: &[RgbaImage], vertical: bool, gap: u32, background: Rgb) -> Result<RgbaImage, String> {
    if images.is_empty() {
        return Err("没有可拼接的图片。".to_string());
    }
    if vertical {
        let width = images.iter().map(|image| image.width()).max().unwrap_or(0);
        let height = images.iter().map(|image| image.height()).sum::<u32>()
            + gap * (images.len() as u32 - 1);
        let mut canvas = RgbaImage::from_pixel(width, height, Rgba([background.0, background.1, background.2, 255]));
        let mut offset = 0u32;
        for image in images {
            canvas
                .copy_from(image, (width - image.width()) / 2, offset)
                .map_err(|err| err.to_string())?;
            offset += image.height() + gap;
        }
        Ok(canvas)
    } else {
        let height = images.iter().map(|image| image.height()).max().unwrap_or(0);
        let width = images.iter().map(|image| image.width()).sum::<u32>()
            + gap * (images.len() as u32 - 1);
        let mut canvas = RgbaImage::from_pixel(width, height, Rgba([background.0, background.1, background.2, 255]));
        let mut offset = 0u32;
        for image in images {
            canvas
                .copy_from(image, offset, (height - image.height()) / 2)
                .map_err(|err| err.to_string())?;
            offset += image.width() + gap;
        }
        Ok(canvas)
    }
}

fn timestamp() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::parse_color;

    #[test]
    fn parses_watermark_colors() {
        assert_eq!(parse_color("white").0, 255);
        assert_eq!(parse_color("black").0, 20);
    }
}
