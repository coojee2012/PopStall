//! Split a large ZIP into sized parts for email/file-sharing limits, and join
//! them back. Parts can be encrypted one by one with the existing AES-GCM format.

use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use zip::write::FileOptions;
use zip::{CompressionMethod, ZipWriter};

use super::archive_tool::{decrypt_bytes, encrypt_bytes};
use super::fsutil::{
    collect_files, create_output_dir, folder_label, safe_relative, sanitize_filename, sanitize_label,
};

const MAX_TOTAL_BYTES: u64 = 4 * 1024 * 1024 * 1024;
const MAX_PARTS: usize = 2000;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SplitOptions {
    pub mode: String,
    pub part_mb: u32,
    pub password: String,
}

impl Default for SplitOptions {
    fn default() -> Self {
        Self {
            mode: "split".to_string(),
            part_mb: 20,
            password: String::new(),
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SplitArchiveResult {
    pub output: String,
    pub parts: usize,
    pub bytes: u64,
    pub errors: Vec<String>,
}

#[tauri::command]
pub async fn tool_split_archive(
    app: AppHandle,
    input: String,
    options: SplitOptions,
) -> Result<SplitArchiveResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run(&input, &options, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

fn run(input: &str, options: &SplitOptions, data_dir: &Path) -> Result<SplitArchiveResult, String> {
    let source = PathBuf::from(input);
    if !source.exists() {
        return Err("请选择文件或文件夹。".to_string());
    }
    let mode = match options.mode.as_str() {
        "split" => "split",
        "join" => "join",
        _ => return Err("未知的分卷方式。".to_string()),
    };
    if mode == "join" {
        if !source.is_dir() {
            return Err("合并分卷请选择包含分卷的文件夹。".to_string());
        }
        return join_parts(&source, &options.password, data_dir);
    }

    if options.part_mb == 0 || options.part_mb > 100 {
        return Err("每个分卷大小需在 1 到 100 MB 之间。".to_string());
    }
    if options.password.chars().count() > 128 {
        return Err("密码最多 128 个字符。".to_string());
    }

    let (root, files, label) = if source.is_dir() {
        let files = collect_files(&source)?;
        let label = folder_label(&source);
        (source.clone(), files, label)
    } else {
        let root = source
            .parent()
            .filter(|path| !path.as_os_str().is_empty())
            .unwrap_or_else(|| Path::new("."))
            .to_path_buf();
        let label = source
            .file_stem()
            .and_then(|value| value.to_str())
            .unwrap_or("archive")
            .to_string();
        (root, vec![source.clone()], label)
    };
    if files.is_empty() {
        return Err("没有找到可打包的文件。".to_string());
    }

    let stamp = timestamp();
    let name = format!("{stamp}-分卷-{}", sanitize_label(&label));
    let output_dir = create_output_dir(&root, data_dir, "split-archive", &name)?;
    let temp_zip = output_dir.join("archive-temp.zip");
    let file = File::create(&temp_zip).map_err(|err| format!("无法创建临时压缩包：{err}"))?;
    let mut writer = ZipWriter::new(file);
    let zip_options: FileOptions<'_, '_, ()> = FileOptions::default()
        .compression_method(CompressionMethod::Deflated)
        .large_file(true);
    let mut errors = Vec::new();
    let mut total = 0u64;

    for path in &files {
        let relative = path.strip_prefix(&root).unwrap_or(path);
        let entry = relative
            .components()
            .filter_map(|part| part.as_os_str().to_str())
            .collect::<Vec<_>>()
            .join("/");
        if entry.is_empty() || safe_relative(&entry).is_none() {
            errors.push(format!("跳过不安全的路径：{}", path.display()));
            continue;
        }
        let size = match fs::metadata(path) {
            Ok(size) => size.len(),
            Err(err) => {
                errors.push(format!("{}：{err}", path.display()));
                continue;
            }
        };
        total = total.saturating_add(size);
        if total > MAX_TOTAL_BYTES {
            errors.push("原始文件总大小超过 4 GB，已停止打包。".to_string());
            break;
        }
        let mut source = match File::open(path) {
            Ok(source) => source,
            Err(err) => {
                errors.push(format!("{}：{err}", path.display()));
                continue;
            }
        };
        if let Err(err) = writer.start_file(&entry, zip_options) {
            errors.push(format!("{entry}：{err}"));
            continue;
        }
        let mut buffer = [0u8; 64 * 1024];
        loop {
            let read = match source.read(&mut buffer) {
                Ok(read) => read,
                Err(err) => {
                    errors.push(format!("{entry}：{err}"));
                    break;
                }
            };
            if read == 0 {
                break;
            }
            if let Err(err) = writer.write_all(&buffer[..read]) {
                errors.push(format!("{entry}：{err}"));
                break;
            }
        }
    }
    let finished = writer
        .finish()
        .map_err(|err| format!("无法保存压缩包：{err}"))?;
    drop(finished);

    let zip_bytes = fs::metadata(&temp_zip)
        .map_err(|err| format!("无法读取压缩包：{err}"))?
        .len();
    if zip_bytes == 0 {
        let _ = fs::remove_file(&temp_zip);
        return Err("压缩包是空的。".to_string());
    }
    let chunk_size = options.part_mb as usize * 1024 * 1024;
    let parts = usize::try_from(zip_bytes.div_ceil(chunk_size as u64)).unwrap_or(MAX_PARTS + 1);
    if parts > MAX_PARTS {
        let _ = fs::remove_file(&temp_zip);
        return Err(format!("分卷太多，请把每卷调大到至少 {} MB。", zip_bytes.div_ceil(MAX_PARTS as u64) / (1024 * 1024) + 1));
    }

    let encrypted = !options.password.trim().is_empty();
    let mut input = File::open(&temp_zip).map_err(|err| format!("无法读取压缩包：{err}"))?;
    let mut buffer = vec![0u8; chunk_size];
    for index in 1..=parts {
        let read = read_exact_up_to(&mut input, &mut buffer)?;
        if read == 0 {
            break;
        }
        let suffix = if encrypted { ".part.enc" } else { ".part" };
        let file_name = sanitize_filename(&format!("{label}.{index:03}{suffix}"));
        let target = output_dir.join(file_name);
        let bytes = &buffer[..read];
        let output = if encrypted {
            encrypt_bytes(bytes, options.password.trim())?
        } else {
            bytes.to_vec()
        };
        fs::write(&target, &output).map_err(|err| format!("无法保存分卷：{err}"))?;
    }
    let _ = fs::remove_file(&temp_zip);

    Ok(SplitArchiveResult {
        output: output_dir.to_string_lossy().into_owned(),
        parts,
        bytes: zip_bytes,
        errors,
    })
}

fn read_exact_up_to(file: &mut File, buffer: &mut [u8]) -> Result<usize, String> {
    let mut filled = 0usize;
    while filled < buffer.len() {
        let read = file
            .read(&mut buffer[filled..])
            .map_err(|err| format!("无法读取压缩包：{err}"))?;
        if read == 0 {
            break;
        }
        filled += read;
    }
    Ok(filled)
}

fn join_parts(source: &Path, password: &str, data_dir: &Path) -> Result<SplitArchiveResult, String> {
    let mut found: Vec<(String, usize, bool, PathBuf)> = Vec::new();
    for entry in fs::read_dir(source).map_err(|err| format!("无法读取文件夹：{err}"))? {
        let entry = match entry {
            Ok(entry) => entry,
            Err(_) => continue,
        };
        if !entry.path().is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        if let Some((base, number, encrypted)) = parse_part_name(&name) {
            found.push((base, number, encrypted, entry.path()));
        }
    }
    if found.is_empty() {
        return Err("这个文件夹里没有找到分卷文件。".to_string());
    }
    found.sort_by(|a, b| a.1.cmp(&b.1));
    let base = found[0].0.clone();
    if found.iter().any(|item| item.0 != base) {
        return Err("文件夹里有多个分卷组，请每组单独放在一个文件夹。".to_string());
    }
    let encrypted = found.iter().any(|item| item.2);
    if encrypted && password.trim().is_empty() {
        return Err("分卷已加密，请输入密码。".to_string());
    }
    for (index, item) in found.iter().enumerate() {
        if item.1 != index + 1 {
            return Err(format!("分卷编号不连续，缺少第 {} 卷。", index + 1));
        }
    }

    let root = source
        .parent()
        .filter(|path| !path.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let stamp = timestamp();
    let name = format!("{stamp}-合并分卷-{}", sanitize_label(&base));
    let output_dir = create_output_dir(root, data_dir, "split-join", &name)?;
    let target = output_dir.join(sanitize_filename(&format!("{base}.zip")));
    let mut output = File::create(&target).map_err(|err| format!("无法创建合并文件：{err}"))?;
    let mut total = 0u64;
    for (_, _, part_encrypted, path) in &found {
        let bytes = fs::read(path).map_err(|err| format!("无法读取分卷：{err}"))?;
        let plain = if *part_encrypted {
            decrypt_bytes(&bytes, password.trim())?
        } else {
            bytes
        };
        output
            .write_all(&plain)
            .map_err(|err| format!("无法写入合并文件：{err}"))?;
        total = total.saturating_add(plain.len() as u64);
    }
    Ok(SplitArchiveResult {
        output: target.to_string_lossy().into_owned(),
        parts: found.len(),
        bytes: total,
        errors: Vec::new(),
    })
}

fn parse_part_name(name: &str) -> Option<(String, usize, bool)> {
    let mut rest = name;
    let mut encrypted = false;
    if let Some(value) = rest.strip_suffix(".enc") {
        encrypted = true;
        rest = value;
    }
    rest = rest.strip_suffix(".part")?;
    let split = rest.rfind('.')?;
    let prefix = &rest[..split];
    let number = rest[split + 1..].parse::<usize>().ok()?;
    if prefix.is_empty() || number == 0 {
        return None;
    }
    Some((prefix.to_string(), number, encrypted))
}

fn timestamp() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::parse_part_name;

    #[test]
    fn parses_plain_and_encrypted_parts() {
        assert_eq!(
            parse_part_name("report.003.part"),
            Some(("report".to_string(), 3, false))
        );
        assert_eq!(
            parse_part_name("report.002.part.enc"),
            Some(("report".to_string(), 2, true))
        );
        assert_eq!(parse_part_name("report.zip"), None);
    }
}
