//! Local archive and file encryption utilities. Zip entries are validated
//! before extraction, and encryption uses Argon2id + AES-256-GCM.

use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use aes_gcm::aead::{Aead, Payload};
use aes_gcm::{Aes256Gcm, KeyInit, Nonce};
use argon2::{Algorithm, Argon2, Params, Version};
use serde::Serialize;
use tauri::{AppHandle, Manager};
use zeroize::Zeroizing;
use zip::{CompressionMethod, ZipArchive, ZipWriter};
use zip::write::FileOptions;

use super::fsutil::{
    collect_files, create_output_dir, extension, folder_label, safe_relative, sanitize_filename,
    sanitize_label, unique_target,
};

const MAGIC: &[u8; 16] = b"POPSTALL-ENC-v1\0";
const SALT_LEN: usize = 16;
const NONCE_LEN: usize = 12;
const MAX_ARCHIVE_FILES: usize = 5000;
const MAX_UNPACK_BYTES: u64 = 2 * 1024 * 1024 * 1024;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveResult {
    pub output: String,
    pub files: usize,
    pub bytes: u64,
    pub errors: Vec<String>,
}

#[tauri::command]
pub async fn tool_archive_pack(app: AppHandle, input: String) -> Result<ArchiveResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_pack(&input, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn tool_archive_unpack(app: AppHandle, input: String) -> Result<ArchiveResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_unpack(&input, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn tool_crypto_encrypt(
    app: AppHandle,
    input: String,
    password: String,
) -> Result<ArchiveResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_crypto(&input, &password, true, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn tool_crypto_decrypt(
    app: AppHandle,
    input: String,
    password: String,
) -> Result<ArchiveResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_crypto(&input, &password, false, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

fn run_pack(input: &str, data_dir: &Path) -> Result<ArchiveResult, String> {
    let source = PathBuf::from(input);
    if !source.exists() {
        return Err("请选择文件或文件夹。".to_string());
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
            .unwrap_or("file")
            .to_string();
        (root, vec![source.clone()], label)
    };
    if files.is_empty() {
        return Err("没有找到可打包的文件。".to_string());
    }
    if files.len() > MAX_ARCHIVE_FILES {
        return Err(format!("文件太多，最多一次打包 {MAX_ARCHIVE_FILES} 个。"));
    }

    let stamp = timestamp();
    let safe_label = sanitize_label(&label);
    let name = format!("{stamp}-压缩包-{safe_label}");
    let output_dir = create_output_dir(&root, data_dir, "archive-pack", &name)?;
    let target = unique_target(&output_dir, Path::new(&format!("{label}.zip")));
    let file = File::create(&target).map_err(|err| format!("无法创建压缩包：{err}"))?;
    let mut writer = ZipWriter::new(file);
    let options: FileOptions<'_, '_, ()> = FileOptions::default()
        .compression_method(CompressionMethod::Deflated)
        .large_file(true);
    let mut errors = Vec::new();
    let mut bytes = 0u64;
    for path in &files {
        let relative = path.strip_prefix(&root).unwrap_or(path);
        let entry = relative
            .components()
            .filter_map(|part| match part.as_os_str().to_str() {
                Some(value) if !value.is_empty() => Some(value.to_string()),
                _ => None,
            })
            .collect::<Vec<_>>()
            .join("/");
        if entry.is_empty() || safe_relative(&entry).is_none() {
            errors.push(format!("跳过不安全的路径：{}", path.display()));
            continue;
        }
        let data = match fs::read(path) {
            Ok(data) => data,
            Err(err) => {
                errors.push(format!("{}：{err}", path.display()));
                continue;
            }
        };
        if let Err(err) = writer.start_file(&entry, options) {
            errors.push(format!("{entry}：{err}"));
            continue;
        }
        if let Err(err) = writer.write_all(&data) {
            errors.push(format!("{entry}：{err}"));
            continue;
        }
        bytes = bytes.saturating_add(data.len() as u64);
    }
    writer
        .finish()
        .map_err(|err| format!("无法保存压缩包：{err}"))?;

    Ok(ArchiveResult {
        output: target.to_string_lossy().into_owned(),
        files: files.len() - errors.len(),
        bytes,
        errors,
    })
}

fn run_unpack(input: &str, data_dir: &Path) -> Result<ArchiveResult, String> {
    let source = PathBuf::from(input);
    if !source.is_file() || extension(&source) != "zip" {
        return Err("请选择一个 ZIP 压缩包。".to_string());
    }
    let root = source
        .parent()
        .filter(|path| !path.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let stem = source
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("archive");
    let stamp = timestamp();
    let safe_stem = sanitize_label(stem);
    let name = format!("{stamp}-解包-{safe_stem}");
    let output_dir = create_output_dir(root, data_dir, "archive-unpack", &name)?;
    let file = File::open(&source).map_err(|err| format!("无法打开压缩包：{err}"))?;
    let mut archive =
        ZipArchive::new(file).map_err(|err| format!("无法读取压缩包：{err}"))?;
    let mut errors = Vec::new();
    let mut bytes = 0u64;
    let mut files = 0usize;

    for index in 0..archive.len() {
        if files >= MAX_ARCHIVE_FILES {
            errors.push("文件太多，已停止解压。".to_string());
            break;
        }
        let mut entry = archive
            .by_index(index)
            .map_err(|err| format!("无法读取压缩包条目：{err}"))?;
        let raw_name = entry
            .name()
            .map_err(|err| format!("无法读取压缩包条目名称：{err}"))?
            .replace('\\', "/");
        let Some(relative) = safe_relative(&raw_name) else {
            errors.push(format!("跳过不安全的路径：{raw_name}"));
            continue;
        };
        if entry.is_dir() {
            if let Err(err) = fs::create_dir_all(output_dir.join(&relative)) {
                errors.push(format!("{raw_name}：{err}"));
            }
            continue;
        }
        if !entry.is_file() {
            errors.push(format!("跳过不支持的条目：{raw_name}"));
            continue;
        }
        let target = output_dir.join(&relative);
        if let Some(parent) = target.parent() {
            if let Err(err) = fs::create_dir_all(parent) {
                errors.push(format!("{raw_name}：{err}"));
                continue;
            }
        }
        let mut buffer = Vec::new();
        if let Err(err) = entry.read_to_end(&mut buffer) {
            errors.push(format!("{raw_name}：{err}"));
            continue;
        }
        bytes = bytes.saturating_add(buffer.len() as u64);
        if bytes > MAX_UNPACK_BYTES {
            errors.push("解压内容过大，已停止。".to_string());
            break;
        }
        if let Err(err) = fs::write(&target, &buffer) {
            errors.push(format!("{raw_name}：{err}"));
            continue;
        }
        files += 1;
    }

    Ok(ArchiveResult {
        output: output_dir.to_string_lossy().into_owned(),
        files,
        bytes,
        errors,
    })
}

fn run_crypto(
    input: &str,
    password: &str,
    encrypt: bool,
    data_dir: &Path,
) -> Result<ArchiveResult, String> {
    if password.is_empty() {
        return Err("请输入密码。".to_string());
    }
    if password.chars().count() > 128 {
        return Err("密码最多 128 个字符。".to_string());
    }
    let source = PathBuf::from(input);
    if !source.exists() {
        return Err("请选择文件或文件夹。".to_string());
    }
    let (root, files) = if source.is_dir() {
        let files = collect_files(&source)?
            .into_iter()
            .filter(|path| encrypt || extension(path) == "enc")
            .filter(|path| !encrypt || extension(path) != "enc")
            .collect::<Vec<_>>();
        (source.clone(), files)
    } else {
        let root = source
            .parent()
            .filter(|path| !path.as_os_str().is_empty())
            .unwrap_or_else(|| Path::new("."))
            .to_path_buf();
        (root, vec![source.clone()])
    };
    if files.is_empty() {
        return Err(if encrypt {
            "没有找到可加密的文件。"
        } else {
            "没有找到 .enc 文件。"
        }
        .to_string());
    }
    if files.len() > MAX_ARCHIVE_FILES {
        return Err(format!("文件太多，最多一次处理 {MAX_ARCHIVE_FILES} 个。"));
    }

    let label = folder_label(&root);
    let stamp = timestamp();
    let kind = if encrypt { "加密" } else { "解密" };
    let safe_label = sanitize_label(&label);
    let name = format!("{stamp}-{kind}-{safe_label}");
    let output_dir = create_output_dir(&root, data_dir, if encrypt { "crypto-encrypt" } else { "crypto-decrypt" }, &name)?;
    let mut errors = Vec::new();
    let mut bytes = 0u64;
    let mut done = 0usize;

    for path in &files {
        let relative = path.strip_prefix(&root).unwrap_or(path);
        let file_name = relative
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("file");
        let target_name = if encrypt {
            format!("{file_name}.enc")
        } else {
            file_name.strip_suffix(".enc").unwrap_or(file_name).to_string()
        };
        let parent = relative.parent().unwrap_or_else(|| Path::new(""));
        let target = unique_target(&output_dir, &parent.join(sanitize_filename(&target_name)));
        if let Some(parent) = target.parent() {
            if let Err(err) = fs::create_dir_all(parent) {
                errors.push(format!("{file_name}：{err}"));
                continue;
            }
        }
        let result = if encrypt {
            encrypt_file(path, &target, password)
        } else {
            decrypt_file(path, &target, password)
        };
        match result {
            Ok(size) => {
                bytes = bytes.saturating_add(size as u64);
                done += 1;
            }
            Err(err) => {
                if errors.len() < 20 {
                    errors.push(format!("{file_name}：{err}"));
                }
            }
        }
    }

    Ok(ArchiveResult {
        output: output_dir.to_string_lossy().into_owned(),
        files: done,
        bytes,
        errors,
    })
}

fn derive_key(password: &str, salt: &[u8; SALT_LEN]) -> Result<Zeroizing<[u8; 32]>, String> {
    let params = Params::new(19_456, 2, 1, Some(32))
        .map_err(|err| format!("无法初始化密钥派生：{err}"))?;
    let argon = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    let mut key = Zeroizing::new([0u8; 32]);
    argon
        .hash_password_into(password.as_bytes(), salt, &mut *key)
        .map_err(|err| format!("无法派生密钥：{err}"))?;
    Ok(key)
}

fn encrypt_file(source: &Path, target: &Path, password: &str) -> Result<usize, String> {
    let plaintext = fs::read(source).map_err(|err| format!("无法读取文件：{err}"))?;
    let output = encrypt_bytes(&plaintext, password)?;
    fs::write(target, &output).map_err(|err| format!("无法保存加密文件：{err}"))?;
    Ok(output.len())
}

fn decrypt_file(source: &Path, target: &Path, password: &str) -> Result<usize, String> {
    let data = fs::read(source).map_err(|err| format!("无法读取文件：{err}"))?;
    let plaintext = decrypt_bytes(&data, password)?;
    fs::write(target, &plaintext).map_err(|err| format!("无法保存解密文件：{err}"))?;
    Ok(plaintext.len())
}

pub(crate) fn encrypt_bytes(plaintext: &[u8], password: &str) -> Result<Vec<u8>, String> {
    let mut salt = [0u8; SALT_LEN];
    let mut nonce = [0u8; NONCE_LEN];
    getrandom::fill(&mut salt).map_err(|err| format!("无法生成随机 salt：{err}"))?;
    getrandom::fill(&mut nonce).map_err(|err| format!("无法生成随机 nonce：{err}"))?;
    let key = derive_key(password, &salt)?;
    let cipher = Aes256Gcm::new_from_slice(&key[..]).map_err(|err| format!("无法初始化加密：{err}"))?;
    let ciphertext = cipher
        .encrypt(
            Nonce::from_slice(&nonce),
            Payload {
                msg: plaintext,
                aad: MAGIC,
            },
        )
        .map_err(|_| "加密失败。".to_string())?;
    let mut output = Vec::with_capacity(MAGIC.len() + SALT_LEN + NONCE_LEN + ciphertext.len());
    output.extend_from_slice(MAGIC);
    output.extend_from_slice(&salt);
    output.extend_from_slice(&nonce);
    output.extend_from_slice(&ciphertext);
    Ok(output)
}

pub(crate) fn decrypt_bytes(data: &[u8], password: &str) -> Result<Vec<u8>, String> {
    let header = MAGIC.len() + SALT_LEN + NONCE_LEN;
    if data.len() < header || &data[..MAGIC.len()] != MAGIC {
        return Err("不是本工具加密的文件。".to_string());
    }
    let mut salt = [0u8; SALT_LEN];
    let mut nonce = [0u8; NONCE_LEN];
    salt.copy_from_slice(&data[MAGIC.len()..MAGIC.len() + SALT_LEN]);
    nonce.copy_from_slice(&data[MAGIC.len() + SALT_LEN..header]);
    let key = derive_key(password, &salt)?;
    let cipher = Aes256Gcm::new_from_slice(&key[..]).map_err(|err| format!("无法初始化解密：{err}"))?;
    cipher
        .decrypt(
            Nonce::from_slice(&nonce),
            Payload {
                msg: &data[header..],
                aad: MAGIC,
            },
        )
        .map_err(|_| "密码错误，或文件已损坏。".to_string())
}

fn timestamp() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::{decrypt_file, encrypt_file, MAGIC};
    use std::fs;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_file(name: &str) -> PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("popstall-crypto-{name}-{stamp}"))
    }

    #[test]
    fn round_trips_and_rejects_wrong_password() {
        let source = temp_file("source");
        let encrypted = temp_file("encrypted");
        let decrypted = temp_file("decrypted");
        fs::write(&source, b"hello popstall").unwrap();
        encrypt_file(&source, &encrypted, "correct horse").unwrap();
        assert!(fs::read(&encrypted).unwrap().starts_with(MAGIC));
        assert!(decrypt_file(&encrypted, &decrypted, "wrong").is_err());
        decrypt_file(&encrypted, &decrypted, "correct horse").unwrap();
        assert_eq!(fs::read(&decrypted).unwrap(), b"hello popstall");
        let _ = fs::remove_file(source);
        let _ = fs::remove_file(encrypted);
        let _ = fs::remove_file(decrypted);
    }
}
