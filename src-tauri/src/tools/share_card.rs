//! Save a locally rendered share card. Rendering happens in the WebView;
//! the backend only validates the PNG signature and writes the chosen path.

use std::fs;
use std::path::PathBuf;

const PNG_SIGNATURE: &[u8] = &[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];

#[tauri::command]
pub async fn tool_share_card_save(path: String, bytes: Vec<u8>) -> Result<String, String> {
    tokio::task::spawn_blocking(move || run_save(&path, &bytes))
        .await
        .map_err(|err| err.to_string())?
}

fn run_save(path: &str, bytes: &[u8]) -> Result<String, String> {
    if path.trim().is_empty() {
        return Err("没有选择保存位置".to_string());
    }
    if !bytes.starts_with(PNG_SIGNATURE) {
        return Err("生成的内容不是有效的 PNG 图片".to_string());
    }
    let mut target = PathBuf::from(path);
    if target
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.eq_ignore_ascii_case("png"))
        != Some(true)
    {
        target.set_extension("png");
    }
    if let Some(parent) = target.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|err| format!("无法创建保存目录：{err}"))?;
        }
    }
    fs::write(&target, bytes).map_err(|err| format!("无法写入分享卡片：{err}"))?;
    Ok(target.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::run_save;
    use std::fs;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn saves_a_png_and_adds_the_extension() {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let folder = std::env::temp_dir().join(format!("popstall-share-card-{stamp}"));
        fs::create_dir_all(&folder).unwrap();
        let path = folder.join("card");
        let output = run_save(path.to_str().unwrap(), b"\x89PNG\r\n\x1a\nrest").unwrap();
        assert_eq!(PathBuf::from(output).extension().unwrap(), "png");
        assert!(folder.join("card.png").exists());
    }

    #[test]
    fn rejects_non_png_payloads() {
        let error = run_save("/tmp/nope.png", b"not png").unwrap_err();
        assert!(error.contains("PNG"));
    }
}
