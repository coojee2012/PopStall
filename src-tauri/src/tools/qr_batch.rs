//! Local QR code generator for text, Wi-Fi credentials, and CSV batches.
//! Outputs PNG or SVG files without any network service.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use image::{Rgb, RgbImage};
use qrcode::render::svg;
use qrcode::{Color as QrColor, EcLevel, QrCode};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use super::csv_tool::{EncodingChoice, read_csv};
use super::fsutil::{create_output_dir, folder_label, sanitize_filename, sanitize_label};

const MAX_BYTES: usize = 2200;
const MAX_CODES: usize = 200;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct QrBatchOptions {
    pub mode: String,
    pub text: String,
    pub ssid: String,
    pub password: String,
    pub auth: String,
    pub name_column: String,
    pub text_column: String,
    pub format: String,
    pub label: String,
}

impl Default for QrBatchOptions {
    fn default() -> Self {
        Self {
            mode: "text".to_string(),
            text: String::new(),
            ssid: String::new(),
            password: String::new(),
            auth: "WPA".to_string(),
            name_column: String::new(),
            text_column: String::new(),
            format: "svg".to_string(),
            label: String::new(),
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QrBatchResult {
    pub output: String,
    pub files: usize,
    pub errors: Vec<String>,
}

#[tauri::command]
pub async fn tool_qr_batch(
    app: AppHandle,
    input: String,
    options: QrBatchOptions,
) -> Result<QrBatchResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run(&input, &options, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

fn run(input: &str, options: &QrBatchOptions, data_dir: &Path) -> Result<QrBatchResult, String> {
    let format = match options.format.trim().to_ascii_lowercase().as_str() {
        "png" => "png",
        "svg" => "svg",
        _ => return Err("二维码格式只能是 PNG 或 SVG。".to_string()),
    };
    let (root, label, entries) = match options.mode.trim().to_ascii_lowercase().as_str() {
        "text" => {
            let value = options.text.trim();
            if value.is_empty() {
                return Err("请输入要生成二维码的文字或网址。".to_string());
            }
            let label = if options.label.trim().is_empty() {
                "二维码".to_string()
            } else {
                options.label.trim().to_string()
            };
            (
                input_root(input, data_dir)?,
                label.clone(),
                vec![(label, value.to_string())],
            )
        }
        "wifi" => {
            if options.ssid.trim().is_empty() {
                return Err("请输入 Wi-Fi 名称。".to_string());
            }
            let auth = match options.auth.trim().to_uppercase().as_str() {
                "WPA" | "WEP" => options.auth.trim().to_uppercase(),
                "NOPASS" | "" => "nopass".to_string(),
                _ => return Err("Wi-Fi 加密方式只能是 WPA、WEP 或无密码。".to_string()),
            };
            let ssid = wifi_escape(&options.ssid);
            let value = if auth == "nopass" {
                format!("WIFI:T:nopass;S:{ssid};;")
            } else {
                format!(
                    "WIFI:T:{auth};S:{ssid};P:{};;",
                    wifi_escape(&options.password)
                )
            };
            let label = if options.label.trim().is_empty() {
                format!("Wi-Fi-{}", sanitize_label(&options.ssid))
            } else {
                options.label.trim().to_string()
            };
            (input_root(input, data_dir)?, label.clone(), vec![(label, value)])
        }
        "csv" => {
            let path = PathBuf::from(input);
            if !path.is_file() {
                return Err("请选择包含二维码内容的 CSV 文件。".to_string());
            }
            let root = path
                .parent()
                .filter(|value| !value.as_os_str().is_empty())
                .unwrap_or_else(|| Path::new("."))
                .to_path_buf();
            let label = folder_label(&path);
            let (headers, rows) = read_csv(&path, EncodingChoice::Auto)?;
            let name_index = column_index(&headers, &options.name_column).unwrap_or(0);
            let text_index = column_index(&headers, &options.text_column).or_else(|| {
                if headers.len() > 1 {
                    Some(1)
                } else {
                    Some(0)
                }
            });
            let Some(text_index) = text_index else {
                return Err("CSV 里没有找到内容列。".to_string());
            };
            let entries = rows
                .into_iter()
                .enumerate()
                .map(|(index, row)| {
                    let name = row
                        .get(name_index)
                        .map(|value| value.trim().to_string())
                        .filter(|value| !value.is_empty())
                        .unwrap_or_else(|| format!("二维码-{}", index + 1));
                    let value = row
                        .get(text_index)
                        .map(|value| value.trim().to_string())
                        .unwrap_or_default();
                    (name, value)
                })
                .collect::<Vec<_>>();
            (root, label, entries)
        }
        _ => return Err("未知的二维码来源。".to_string()),
    };

    if entries.is_empty() {
        return Err("没有找到要生成二维码的内容。".to_string());
    }
    if entries.len() > MAX_CODES {
        return Err(format!("一次最多生成 {MAX_CODES} 个二维码。"));
    }

    let stamp = timestamp();
    let dir_name = format!("{stamp}-二维码-{}", sanitize_label(&label));
    let output_dir = create_output_dir(&root, data_dir, "qr-batch", &dir_name)?;
    let mut errors = Vec::new();
    let mut files = 0usize;
    for (index, (name, value)) in entries.iter().enumerate() {
        if value.trim().is_empty() {
            errors.push(format!("第 {} 行内容为空，已跳过。", index + 1));
            continue;
        }
        if value.len() > MAX_BYTES {
            errors.push(format!("{name}：内容太长，无法生成二维码。"));
            continue;
        }
        let code = match QrCode::with_error_correction_level(value.as_bytes(), EcLevel::M) {
            Ok(code) => code,
            Err(err) => {
                errors.push(format!("{name}：{err}"));
                continue;
            }
        };
        let file_name = sanitize_filename(&format!(
            "{}.{}",
            if name.trim().is_empty() {
                format!("二维码-{}", index + 1)
            } else {
                name.trim().to_string()
            },
            format
        ));
        let target = output_dir.join(file_name);
        let saved = if format == "png" {
            write_png(&code, &target)
        } else {
            write_svg(&code, &target)
        };
        match saved {
            Ok(()) => files += 1,
            Err(err) => errors.push(format!("{name}：{err}")),
        }
    }
    if files == 0 {
        return Err(format!("没有生成二维码：{}", errors.join("；")));
    }
    Ok(QrBatchResult {
        output: output_dir.to_string_lossy().into_owned(),
        files,
        errors,
    })
}

fn input_root(input: &str, data_dir: &Path) -> Result<PathBuf, String> {
    if input.trim().is_empty() {
        return Ok(data_dir.to_path_buf());
    }
    let path = PathBuf::from(input);
    if !path.exists() {
        return Err(format!("输出文件夹不存在：{input}"));
    }
    if path.is_dir() {
        Ok(path)
    } else {
        path.parent()
            .filter(|value| !value.as_os_str().is_empty())
            .map(Path::to_path_buf)
            .ok_or_else(|| "无法读取输出文件夹。".to_string())
    }
}

fn column_index(headers: &[String], wanted: &str) -> Option<usize> {
    if wanted.trim().is_empty() {
        return None;
    }
    headers
        .iter()
        .position(|value| value.trim() == wanted.trim())
}

fn wifi_escape(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for character in value.chars() {
        if matches!(character, '\\' | ';' | ',' | ':' | '"') {
            out.push('\\');
        }
        out.push(character);
    }
    out
}

fn write_svg(code: &QrCode, target: &Path) -> Result<(), String> {
    let svg = code
        .render::<svg::Color>()
        .min_dimensions(320, 320)
        .dark_color(svg::Color("#28231e"))
        .light_color(svg::Color("#fffdf8"))
        .build();
    fs::write(target, svg.as_bytes()).map_err(|err| format!("无法保存二维码：{err}"))
}

fn write_png(code: &QrCode, target: &Path) -> Result<(), String> {
    let colors = code.to_colors();
    let width = code.width();
    if colors.len() != width * width {
        return Err("二维码数据异常。".to_string());
    }
    let quiet = 4usize;
    let scale = if width > 60 { 4u32 } else { 8u32 };
    let side = (width + quiet * 2) as u32 * scale;
    let mut image = RgbImage::new(side, side);
    for (index, color) in colors.iter().enumerate() {
        if *color != QrColor::Dark {
            continue;
        }
        let x = index % width;
        let y = index / width;
        for dy in 0..scale {
            for dx in 0..scale {
                let px = ((x + quiet) as u32) * scale + dx;
                let py = ((y + quiet) as u32) * scale + dy;
                image.put_pixel(px, py, Rgb([40, 35, 30]));
            }
        }
    }
    image
        .save(target)
        .map_err(|err| format!("无法保存二维码：{err}"))
}

fn timestamp() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::wifi_escape;

    #[test]
    fn escapes_wifi_special_characters() {
        assert_eq!(wifi_escape("a;b"), "a\\;b");
        assert_eq!(wifi_escape("a\\b"), "a\\\\b");
    }
}
