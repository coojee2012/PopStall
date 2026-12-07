use std::fs::{self, File};
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub(crate) const WINDOWS_RESERVED: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

pub(crate) struct TrashMove {
    pub trash: String,
    pub moved: Vec<String>,
    pub errors: Vec<String>,
}

pub(crate) fn collect_files(root: &Path) -> Result<Vec<PathBuf>, String> {
    let mut directories = vec![root.to_path_buf()];
    let mut files = Vec::new();
    while let Some(directory) = directories.pop() {
        let entries = fs::read_dir(&directory).map_err(|err| format!("无法读取文件夹：{err}"))?;
        for entry in entries {
            let entry = match entry {
                Ok(entry) => entry,
                Err(_) => continue,
            };
            let path = entry.path();
            let file_type = match entry.file_type() {
                Ok(file_type) => file_type,
                Err(_) => continue,
            };
            if file_type.is_symlink() {
                continue;
            }
            if file_type.is_dir() {
                directories.push(path);
            } else if file_type.is_file() {
                files.push(path);
            }
        }
    }
    files.sort();
    Ok(files)
}

pub(crate) fn digest_file(path: &Path) -> std::io::Result<(u64, String)> {
    let mut file = File::open(path)?;
    let mut hasher = blake3::Hasher::new();
    let mut buffer = [0u8; 64 * 1024];
    let mut size = 0u64;
    loop {
        let read = file.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        size = size.saturating_add(read as u64);
        hasher.update(&buffer[..read]);
    }
    Ok((size, hasher.finalize().to_hex().to_string()))
}

pub(crate) fn safe_relative(value: &str) -> Option<PathBuf> {
    if value.is_empty() || (cfg!(windows) && value.contains('\\')) {
        return None;
    }
    let path = Path::new(value);
    if path.is_absolute() {
        return None;
    }
    let mut relative = PathBuf::new();
    for component in path.components() {
        match component {
            Component::Normal(part) => relative.push(part),
            _ => return None,
        }
    }
    if relative.as_os_str().is_empty() {
        None
    } else {
        Some(relative)
    }
}

pub(crate) fn relative_path(root: &Path, path: &Path) -> String {
    let relative = path.strip_prefix(root).unwrap_or(path);
    relative
        .components()
        .filter_map(|component| match component {
            Component::Normal(part) => Some(part.to_string_lossy().into_owned()),
            _ => None,
        })
        .collect::<Vec<_>>()
        .join("/")
}

pub(crate) fn folder_label(root: &Path) -> String {
    root.file_name()
        .map(|value| value.to_string_lossy().into_owned())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| "folder".to_string())
}

pub(crate) fn sanitize_label(label: &str) -> String {
    let mut output = String::new();
    let mut last_dash = false;
    for character in label.chars() {
        if character.is_alphanumeric() || character == '-' || character == '_' {
            output.push(character);
            last_dash = false;
        } else if !last_dash && !output.is_empty() {
            output.push('-');
            last_dash = true;
        }
    }
    let trimmed = output.trim_matches('-');
    let limited = trimmed.chars().take(48).collect::<String>();
    let limited = limited.trim_matches('-').to_string();
    if limited.is_empty() {
        "folder".to_string()
    } else {
        limited
    }
}

pub(crate) fn create_output_dir(
    root: &Path,
    fallback: &Path,
    kind: &str,
    name: &str,
) -> Result<PathBuf, String> {
    if let Some(parent) = root.parent().filter(|path| !path.as_os_str().is_empty()) {
        let base = parent.join("整理");
        if base != root {
            let candidate = base.join(name);
            if fs::create_dir_all(&candidate).is_ok() {
                return Ok(candidate);
            }
        }
    }
    let candidate = fallback.join(kind).join(name);
    fs::create_dir_all(&candidate).map_err(|err| format!("无法创建输出目录：{err}"))?;
    Ok(candidate)
}

pub(crate) fn extension(path: &Path) -> String {
    path.extension()
        .map(|value| value.to_string_lossy().to_lowercase())
        .unwrap_or_default()
}

pub(crate) fn is_image(path: &Path) -> bool {
    matches!(extension(path).as_str(), "jpg" | "jpeg" | "png" | "webp")
}

pub(crate) fn collect_directories(root: &Path) -> Result<Vec<PathBuf>, String> {
    let mut pending = vec![root.to_path_buf()];
    let mut directories = Vec::new();
    while let Some(directory) = pending.pop() {
        let entries = fs::read_dir(&directory).map_err(|err| format!("无法读取文件夹：{err}"))?;
        for entry in entries {
            let entry = match entry {
                Ok(entry) => entry,
                Err(_) => continue,
            };
            let file_type = match entry.file_type() {
                Ok(file_type) => file_type,
                Err(_) => continue,
            };
            if file_type.is_symlink() || !file_type.is_dir() {
                continue;
            }
            let path = entry.path();
            pending.push(path.clone());
            directories.push(path);
        }
    }
    directories.sort();
    Ok(directories)
}

pub(crate) fn unsafe_filename_reason(name: &str) -> Option<&'static str> {
    if name.is_empty() {
        return Some("文件名为空");
    }
    if name.chars().any(char::is_control) {
        return Some("文件名含控制字符");
    }
    if name.chars().any(|character| {
        matches!(
            character,
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*'
        )
    }) {
        return Some("文件名含 Windows 不允许的字符");
    }
    if name.ends_with(' ') || name.ends_with('.') {
        return Some("文件名不能以空格或点结尾");
    }
    let stem = name.split('.').next().unwrap_or(name).trim().to_uppercase();
    if WINDOWS_RESERVED.contains(&stem.as_str()) {
        return Some("文件名是 Windows 保留名");
    }
    if name.len() > 240 {
        return Some("文件名太长");
    }
    None
}

pub(crate) fn sanitize_filename(name: &str) -> String {
    let mut output = String::new();
    for character in name.chars() {
        if character.is_control()
            || matches!(
                character,
                '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*'
            )
        {
            output.push('_');
        } else {
            output.push(character);
        }
    }
    let mut output = output
        .trim()
        .trim_matches(|character: char| character == ' ' || character == '.')
        .to_string();
    if output.is_empty() {
        output.push_str("untitled");
    }
    let stem = output
        .split('.')
        .next()
        .unwrap_or(&output)
        .trim()
        .to_uppercase();
    if WINDOWS_RESERVED.contains(&stem.as_str()) {
        output.insert(0, '_');
    }
    if output.len() > 240 {
        let path = Path::new(&output);
        let extension = path
            .extension()
            .map(|value| value.to_string_lossy().into_owned())
            .unwrap_or_default();
        let stem = path
            .file_stem()
            .map(|value| value.to_string_lossy().into_owned())
            .unwrap_or_else(|| "untitled".to_string());
        let keep = 240usize.saturating_sub(extension.len() + usize::from(!extension.is_empty()));
        let short_stem = stem.chars().take(keep).collect::<String>();
        output = if extension.is_empty() {
            short_stem
        } else {
            format!("{short_stem}.{extension}")
        };
    }
    output
}

pub(crate) fn unique_target(base: &Path, relative: &Path) -> PathBuf {
    let mut target = base.join(relative);
    if !target.exists() {
        return target;
    }
    let parent = target.parent().unwrap_or(base).to_path_buf();
    let stem = target
        .file_stem()
        .map(|value| value.to_string_lossy().into_owned())
        .unwrap_or_else(|| "file".to_string());
    let extension = target
        .extension()
        .map(|value| format!(".{}", value.to_string_lossy()))
        .unwrap_or_default();
    let mut index = 1usize;
    loop {
        target = parent.join(format!("{stem}-{index}{extension}"));
        if !target.exists() {
            return target;
        }
        index += 1;
    }
}

pub(crate) fn move_paths_to_trash(
    root: &Path,
    relative_paths: &[String],
    data_dir: &Path,
    category: &str,
) -> Result<TrashMove, String> {
    let root = fs::canonicalize(root).map_err(|err| format!("无法读取文件夹：{err}"))?;
    if !root.is_dir() {
        return Err("无法读取文件夹：输入不是文件夹".to_string());
    }
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0);
    let trash = data_dir
        .join(category)
        .join(format!("{stamp}-{}", sanitize_label(&folder_label(&root))));
    fs::create_dir_all(&trash).map_err(|err| format!("无法创建回收目录：{err}"))?;

    let mut moved = Vec::new();
    let mut errors = Vec::new();
    for relative in relative_paths {
        let Some(safe) = safe_relative(relative) else {
            errors.push(format!("路径不安全：{relative}"));
            continue;
        };
        let source = match fs::canonicalize(root.join(&safe)) {
            Ok(path) => path,
            Err(err) => {
                errors.push(format!("{relative}：{err}"));
                continue;
            }
        };
        if !source.starts_with(&root) {
            errors.push(format!("路径越界：{relative}"));
            continue;
        }
        if !source.is_file() && !source.is_dir() {
            errors.push(format!("不是文件或文件夹：{relative}"));
            continue;
        }
        let target = unique_target(&trash, &safe);
        if let Some(parent) = target.parent() {
            if let Err(err) = fs::create_dir_all(parent) {
                errors.push(format!("{relative}：{err}"));
                continue;
            }
        }
        match move_path(&source, &target) {
            Ok(()) => moved.push(relative.clone()),
            Err(err) => errors.push(format!("{relative}：{err}")),
        }
    }

    Ok(TrashMove {
        trash: trash.to_string_lossy().into_owned(),
        moved,
        errors,
    })
}

fn move_path(source: &Path, target: &Path) -> Result<(), String> {
    match fs::rename(source, target) {
        Ok(()) => Ok(()),
        Err(_) => {
            if source.is_dir() {
                copy_directory(source, target)?;
                fs::remove_dir_all(source).map_err(|err| err.to_string())
            } else {
                fs::copy(source, target).map_err(|err| err.to_string())?;
                fs::remove_file(source).map_err(|err| err.to_string())
            }
        }
    }
}

fn copy_directory(source: &Path, target: &Path) -> Result<(), String> {
    fs::create_dir_all(target).map_err(|err| err.to_string())?;
    for entry in fs::read_dir(source).map_err(|err| err.to_string())? {
        let entry = entry.map_err(|err| err.to_string())?;
        let path = entry.path();
        let target_path = target.join(entry.file_name());
        let file_type = entry.file_type().map_err(|err| err.to_string())?;
        if file_type.is_symlink() {
            continue;
        }
        if file_type.is_dir() {
            copy_directory(&path, &target_path)?;
        } else if file_type.is_file() {
            fs::copy(&path, &target_path).map_err(|err| err.to_string())?;
        }
    }
    Ok(())
}

pub(crate) fn reencode_image(source: &Path, target: &Path, quality: u8) -> Result<(), String> {
    let image = image::ImageReader::open(source)
        .map_err(|err| err.to_string())?
        .decode()
        .map_err(|err| err.to_string())?;
    let extension = extension(source);
    let file = File::create(target).map_err(|err| err.to_string())?;
    match extension.as_str() {
        "jpg" | "jpeg" => {
            let encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(file, quality);
            image::DynamicImage::ImageRgb8(image.to_rgb8())
                .write_with_encoder(encoder)
                .map_err(|err| err.to_string())
        }
        "png" => {
            let encoder = image::codecs::png::PngEncoder::new(file);
            image
                .write_with_encoder(encoder)
                .map_err(|err| err.to_string())
        }
        "webp" => {
            let encoder = image::codecs::webp::WebPEncoder::new_lossless(file);
            image::DynamicImage::ImageRgba8(image.to_rgba8())
                .write_with_encoder(encoder)
                .map_err(|err| err.to_string())
        }
        _ => Err("不支持的图片格式".to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::{safe_relative, sanitize_label};

    #[test]
    fn labels_are_safe_path_segments() {
        assert_eq!(sanitize_label("我的 文件夹/.."), "我的-文件夹");
        assert_eq!(sanitize_label("   "), "folder");
        assert_eq!(sanitize_label("a_b-c"), "a_b-c");
    }

    #[test]
    fn manifest_paths_cannot_escape_the_root() {
        assert!(safe_relative("a/b.txt").is_some());
        assert!(safe_relative("../secret").is_none());
        assert!(safe_relative("/etc/passwd").is_none());
        assert!(safe_relative("a/../../b").is_none());
        #[cfg(not(windows))]
        assert!(safe_relative("a\\b").is_some());
        #[cfg(windows)]
        assert!(safe_relative("a\\b").is_none());
        assert!(safe_relative("").is_none());
    }
}
