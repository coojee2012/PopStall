//! Render a share code as a QR SVG. The frontend draws the SVG into the share
//! card; no network request or third-party service is involved.

use qrcode::render::svg;
use qrcode::{EcLevel, QrCode};

const MAX_QR_BYTES: usize = 2200;

#[tauri::command]
pub async fn tool_share_qr_svg(text: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || run_svg(&text))
        .await
        .map_err(|err| err.to_string())?
}

fn run_svg(text: &str) -> Result<String, String> {
    let value = text.trim();
    if value.is_empty() {
        return Err("分享码为空".to_string());
    }
    if value.len() > MAX_QR_BYTES {
        return Err("分享码太长，无法生成二维码".to_string());
    }
    let code = QrCode::with_error_correction_level(value.as_bytes(), EcLevel::M)
        .map_err(|err| format!("分享码无法生成二维码：{err}"))?;
    Ok(code
        .render::<svg::Color>()
        .min_dimensions(320, 320)
        .dark_color(svg::Color("#28231e"))
        .light_color(svg::Color("#fffdf8"))
        .build())
}

#[cfg(test)]
mod tests {
    use super::run_svg;

    #[test]
    fn renders_an_svg_for_a_share_code() {
        let svg = run_svg("popstall-share-code").unwrap();
        assert!(svg.contains("<svg"));
        assert!(svg.contains("</svg>"));
    }

    #[test]
    fn rejects_empty_and_oversized_values() {
        assert!(run_svg("   ").is_err());
        assert!(run_svg(&"x".repeat(2201)).is_err());
    }
}
