//! WeChat screenshot -> Word tool.
//!
//! Cross-platform part of temp/organize-wechat-screenshots.py: extract images
//! from a folder / .doc / .docx, sort them by OCR-detected chat time (via the
//! platform-native engine in `ocr`) or by natural filename order, and build a
//! Word document with N screenshots per page.

use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

use flate2::read::DeflateDecoder;
use flate2::write::DeflateEncoder;
use flate2::Compression;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use super::ocr;

const IMAGE_SUFFIXES: [&str; 5] = ["jpg", "jpeg", "png", "webp", "bmp"];

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenshotEntry {
    pub name: String,
    pub path: String,
    pub time: Option<String>,
    pub order: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrItem {
    pub path: String,
    pub text: String,
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrBatch {
    pub items: Vec<OcrItem>,
    pub engine: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct OcrProgressEvent {
    done: usize,
    total: usize,
    name: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenshotPlan {
    pub input: String,
    pub count: usize,
    pub by_time: bool,
    pub note: String,
    pub entries: Vec<ScreenshotEntry>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildResult {
    pub output: String,
    pub count: usize,
    pub pages: usize,
}

fn natural_key(path: &Path) -> (u64, String, String, String) {
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_lowercase();
    let suffix = path.extension().and_then(|s| s.to_str()).unwrap_or("").to_lowercase();
    match stem.chars().take_while(|c| c.is_ascii_digit()).collect::<String>().parse::<u64>() {
        Ok(number) => {
            let rest = stem[number.to_string().len()..].to_string();
            (number, rest, stem, suffix)
        }
        Err(_) => (u64::MAX, stem.clone(), stem, suffix),
    }
}

fn image_suffix(path: &Path) -> Option<String> {
    let ext = path.extension().and_then(|s| s.to_str())?.to_lowercase();
    if IMAGE_SUFFIXES.contains(&ext.as_str()) {
        Some(ext)
    } else {
        None
    }
}

fn fresh_work_dir() -> Result<PathBuf, String> {
    let nano = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
    let dir = std::env::temp_dir().join(format!("popstall-wechat-{}-{}", std::process::id(), nano));
    fs::create_dir_all(&dir).map_err(|err| format!("无法创建临时目录：{err}"))?;
    Ok(dir)
}

fn collect_images(input: &Path, work: &Path) -> Result<Vec<PathBuf>, String> {
    if input.is_dir() {
        let mut paths: Vec<PathBuf> = fs::read_dir(input)
            .map_err(|err| format!("无法读取目录：{err}"))?
            .filter_map(|entry| entry.ok().map(|item| item.path()))
            .filter(|path| path.is_file() && image_suffix(path).is_some())
            .collect();
        paths.sort_by_key(|path| natural_key(path));
        return Ok(paths);
    }

    if !input.is_file() {
        return Err(format!("输入不存在：{}", input.display()));
    }

    let suffix = input.extension().and_then(|s| s.to_str()).unwrap_or("").to_lowercase();
    let extracted = work.join("images");
    match suffix.as_str() {
        "doc" => scan_legacy_doc(input, &extracted),
        "docx" => extract_docx_images(input, &extracted),
        _ if image_suffix(input).is_some() => {
            fs::create_dir_all(&extracted).map_err(|err| format!("无法创建临时目录：{err}"))?;
            let target = extracted.join(input.file_name().unwrap_or_default());
            fs::copy(input, &target).map_err(|err| format!("无法复制图片：{err}"))?;
            Ok(vec![target])
        }
        _ => Err(format!("不支持的输入格式：{}", input.display())),
    }
}

fn scan_legacy_doc(input: &Path, out_dir: &Path) -> Result<Vec<PathBuf>, String> {
    let data = fs::read(input).map_err(|err| format!("无法读取 .doc：{err}"))?;
    fs::create_dir_all(out_dir).map_err(|err| format!("无法创建临时目录：{err}"))?;
    let mut starts = Vec::new();
    let mut cursor = 0usize;
    while cursor + 3 <= data.len() {
        if let Some(found) = data[cursor..].windows(3).position(|w| w == [0xff, 0xd8, 0xff]) {
            let at = cursor + found;
            starts.push(at);
            cursor = at + 3;
        } else {
            break;
        }
    }
    let mut paths = Vec::new();
    for (index, start) in starts.iter().enumerate() {
        if let Some(found) = data[*start + 3..].windows(2).position(|w| w == [0xff, 0xd9]) {
            let end = *start + 3 + found + 2;
            let path = out_dir.join(format!("img_{:03}.jpg", index + 1));
            fs::write(&path, &data[*start..end]).map_err(|err| format!("无法保存图片：{err}"))?;
            paths.push(path);
        }
    }
    if paths.is_empty() {
        return Err("这个 .doc 里没有找到内嵌的 JPEG 图片".to_string());
    }
    Ok(paths)
}

fn u16at(data: &[u8], at: usize) -> Option<u16> {
    let slice = data.get(at..at + 2)?;
    Some(u16::from_le_bytes([slice[0], slice[1]]))
}

fn u32at(data: &[u8], at: usize) -> Option<u32> {
    let slice = data.get(at..at + 4)?;
    Some(u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

fn extract_docx_images(input: &Path, out_dir: &Path) -> Result<Vec<PathBuf>, String> {
    let data = fs::read(input).map_err(|err| format!("无法读取 .docx：{err}"))?;
    if data.len() < 22 {
        return Err("这个 .docx 文件不完整".to_string());
    }
    let eocd = (0..=data.len() - 4)
        .rev()
        .find(|at| data[*at..*at + 4] == [0x50, 0x4b, 0x05, 0x06])
        .ok_or_else(|| "这个 .docx 不是有效的 zip 文件".to_string())?;
    let count = u16at(&data, eocd + 10).unwrap_or(0) as usize;
    let mut cursor = u32at(&data, eocd + 16).unwrap_or(0) as usize;
    fs::create_dir_all(out_dir).map_err(|err| format!("无法创建临时目录：{err}"))?;

    let mut paths = Vec::new();
    for _ in 0..count {
        if cursor + 46 > data.len() || data[cursor..cursor + 4] != [0x50, 0x4b, 0x01, 0x02] {
            break;
        }
        let method = u16at(&data, cursor + 10).unwrap_or(0);
        let compressed = u32at(&data, cursor + 20).unwrap_or(0) as usize;
        let name_len = u16at(&data, cursor + 28).unwrap_or(0) as usize;
        let extra_len = u16at(&data, cursor + 30).unwrap_or(0) as usize;
        let comment_len = u16at(&data, cursor + 32).unwrap_or(0) as usize;
        let local = u32at(&data, cursor + 42).unwrap_or(0) as usize;
        let name_start = cursor + 46;
        let name_end = name_start + name_len;
        if name_end > data.len() {
            break;
        }
        let name = String::from_utf8_lossy(&data[name_start..name_end]).to_string();
        if name.starts_with("word/media/") {
            if let Some(suffix) = image_suffix(Path::new(&name)) {
                if local + 30 <= data.len() && data[local..local + 4] == [0x50, 0x4b, 0x03, 0x04] {
                    let local_name_len = u16at(&data, local + 26).unwrap_or(0) as usize;
                    let local_extra_len = u16at(&data, local + 28).unwrap_or(0) as usize;
                    let start = local + 30 + local_name_len + local_extra_len;
                    if start + compressed <= data.len() {
                        let raw = &data[start..start + compressed];
                        let mut bytes = Vec::new();
                        let result = if method == 8 {
                            DeflateDecoder::new(raw).read_to_end(&mut bytes)
                        } else {
                            bytes.extend_from_slice(raw);
                            Ok(raw.len())
                        };
                        if result.is_ok() && !bytes.is_empty() {
                            let path = out_dir.join(format!("img_{:03}.{}", paths.len() + 1, suffix));
                            fs::write(&path, &bytes).map_err(|err| format!("无法保存图片：{err}"))?;
                            paths.push(path);
                        }
                    }
                }
            }
        }
        cursor = name_end + extra_len + comment_len;
    }
    if paths.is_empty() {
        return Err("这个 .docx 里没有找到图片".to_string());
    }
    paths.sort_by_key(|path| natural_key(path));
    Ok(paths)
}

static WORK_DIRS: OnceLock<Mutex<HashMap<String, PathBuf>>> = OnceLock::new();

fn remember_work(input: &str, work: PathBuf) {
    let map = WORK_DIRS.get_or_init(|| Mutex::new(HashMap::new()));
    if let Ok(mut map) = map.lock() {
        if let Some(old) = map.insert(input.to_string(), work) {
            let _ = fs::remove_dir_all(old);
        }
    }
}

fn take_work(input: &str) -> Option<PathBuf> {
    let map = WORK_DIRS.get_or_init(|| Mutex::new(HashMap::new()));
    map.lock().ok()?.remove(input)
}

fn peek_work(input: &str) -> Option<PathBuf> {
    let map = WORK_DIRS.get_or_init(|| Mutex::new(HashMap::new()));
    map.lock().ok()?.get(input).cloned()
}

fn reorder_by_names(paths: Vec<PathBuf>, names: &[String]) -> Vec<PathBuf> {
    let positions: HashMap<&str, usize> =
        names.iter().enumerate().fold(HashMap::new(), |mut map, (index, name)| {
            map.entry(name.as_str()).or_insert(index);
            map
        });
    let mut indexed: Vec<(usize, usize, PathBuf)> = paths
        .into_iter()
        .enumerate()
        .map(|(index, path)| {
            let position = path
                .file_name()
                .and_then(|name| name.to_str())
                .and_then(|name| positions.get(name))
                .copied()
                .unwrap_or(usize::MAX - index);
            (position, index, path)
        })
        .collect();
    indexed.sort_by_key(|(position, index, _)| (*position, *index));
    indexed.into_iter().map(|(_, _, path)| path).collect()
}

#[tauri::command]
pub async fn tool_wechat_plan(app: AppHandle, input: String) -> Result<ScreenshotPlan, String> {
    let source = PathBuf::from(&input);
    let work = fresh_work_dir()?;
    // The webview reads these files through the asset protocol for OCR.
    let scope = app.asset_protocol_scope();
    if source.is_dir() {
        let _ = scope.allow_directory(&source, true);
    } else {
        let _ = scope.allow_file(&source);
    }
    let _ = scope.allow_directory(&work, true);
    remember_work(&input, work.clone());
    tokio::task::spawn_blocking(move || {
        let result = (|| -> Result<ScreenshotPlan, String> {
            let paths = collect_images(&source, &work)?;
            if paths.is_empty() {
                return Err("没有找到图片。请选择图片文件夹、.doc / .docx 或单张图片。".to_string());
            }
            let mut indexed: Vec<(usize, PathBuf)> = paths.into_iter().enumerate().collect();
            indexed.sort_by(|a, b| {
                natural_key(&a.1)
                    .cmp(&natural_key(&b.1))
                    .then(a.0.cmp(&b.0))
            });
            let count = indexed.len();
            let entries = indexed
                .into_iter()
                .enumerate()
                .map(|(index, (_, path))| ScreenshotEntry {
                    name: path.file_name().and_then(|s| s.to_str()).unwrap_or("").to_string(),
                    path: path.to_string_lossy().to_string(),
                    time: None,
                    order: index + 1,
                })
                .collect();
            Ok(ScreenshotPlan {
                input,
                count,
                by_time: false,
                note: "已按文件名自然序排列。选择「按聊天时间」后，应用内 OCR 会重新排序；未识别的放在最后。".to_string(),
                entries,
            })
        })();
        result
    })
    .await
    .map_err(|err| err.to_string())?
}

/// Run the platform-native OCR engine over every image. Results come back in
/// one IPC call; progress is streamed as `wechat-ocr-progress` events so the
/// UI never looks stuck during a large folder.
#[tauri::command]
pub async fn tool_wechat_recognize(app: AppHandle, input: String) -> Result<OcrBatch, String> {
    tokio::task::spawn_blocking(move || {
        let source = PathBuf::from(&input);
        let work = match peek_work(&input) {
            Some(work) => work,
            None => {
                let work = fresh_work_dir()?;
                remember_work(&input, work.clone());
                work
            }
        };
        let paths = collect_images(&source, &work)?;
        let total = paths.len();
        let mut items = Vec::with_capacity(total);
        for (index, path) in paths.iter().enumerate() {
            let name = path.file_name().and_then(|s| s.to_str()).unwrap_or("").to_string();
            let _ = app.emit(
                "wechat-ocr-progress",
                OcrProgressEvent {
                    done: index,
                    total,
                    name: name.clone(),
                },
            );
            let (text, error) = match ocr::recognize_image(&app, path) {
                Ok(text) => (text, None),
                Err(err) => (String::new(), Some(err)),
            };
            items.push(OcrItem {
                path: path.to_string_lossy().to_string(),
                text,
                error,
            });
        }
        let _ = app.emit(
            "wechat-ocr-progress",
            OcrProgressEvent {
                done: total,
                total,
                name: String::new(),
            },
        );
        Ok(OcrBatch {
            items,
            engine: ocr::engine_name().to_string(),
        })
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn tool_wechat_build(
    app: AppHandle,
    input: String,
    output: String,
    per_page: i32,
    order: Option<Vec<String>>,
) -> Result<BuildResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || {
        let work = match take_work(&input) {
            Some(work) => work,
            None => fresh_work_dir()?,
        };
        let result = (|| -> Result<BuildResult, String> {
            let source = PathBuf::from(&input);
            let mut paths = collect_images(&source, &work)?;
            if paths.is_empty() {
                return Err("没有找到图片。请选择图片文件夹、.doc / .docx 或单张图片。".to_string());
            }
            // Reuse the order produced by the webview OCR pass; without a
            // preview, fall back to the natural filename order.
            if let Some(names) = order.filter(|names| !names.is_empty()) {
                paths = reorder_by_names(paths, &names);
            } else {
                paths.sort_by_key(|path| natural_key(path));
            }
            let per_page = if !(1..=12).contains(&per_page) { 4 } else { per_page as usize };
            let stem = if source.is_dir() {
                source.file_name().and_then(|s| s.to_str()).unwrap_or("截图").to_string()
            } else {
                source.file_stem().and_then(|s| s.to_str()).unwrap_or("截图").to_string()
            };
            let target = if output.trim().is_empty() {
                data_dir.join(format!("{stem}-整理.docx"))
            } else {
                PathBuf::from(output.trim())
            };
            let pages = build_docx(&paths, &target, per_page)?;
            Ok(BuildResult {
                output: target.to_string_lossy().to_string(),
                count: paths.len(),
                pages,
            })
        })();
        let _ = fs::remove_dir_all(&work);
        result
    })
    .await
    .map_err(|err| err.to_string())?
}

fn crc32(data: &[u8]) -> u32 {
    static TABLE: OnceLock<[u32; 256]> = OnceLock::new();
    let table = TABLE.get_or_init(|| {
        let mut values = [0u32; 256];
        for (index, value) in values.iter_mut().enumerate() {
            let mut crc = index as u32;
            for _ in 0..8 {
                crc = if crc & 1 != 0 { 0xedb8_8320 ^ (crc >> 1) } else { crc >> 1 };
            }
            *value = crc;
        }
        values
    });
    let mut crc = 0xffff_ffffu32;
    for byte in data {
        crc = table[((crc ^ *byte as u32) & 0xff) as usize] ^ (crc >> 8);
    }
    crc ^ 0xffff_ffff
}

struct ZipPart {
    name: String,
    data: Vec<u8>,
}

struct ZipEntry {
    name: Vec<u8>,
    method: u16,
    crc: u32,
    size: u32,
    packed: Vec<u8>,
    offset: u32,
}

fn write_zip(path: &Path, parts: &[ZipPart]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|err| format!("无法创建输出目录：{err}"))?;
    }

    // XML parts are highly repetitive; deflate them. Images are already
    // compressed formats, so store them as-is to avoid wasting CPU time.
    let mut entries = Vec::with_capacity(parts.len());
    let mut offset = 0u32;
    for part in parts {
        let name = part.name.as_bytes().to_vec();
        let crc = crc32(&part.data);
        let size = part.data.len() as u32;
        let compress = name.ends_with(b".xml") || name.ends_with(b".rels");
        let (method, packed) = if compress {
            let mut encoder = DeflateEncoder::new(Vec::new(), Compression::default());
            encoder
                .write_all(&part.data)
                .map_err(|err| format!("无法压缩文档内容：{err}"))?;
            (8u16, encoder.finish().map_err(|err| format!("无法压缩文档内容：{err}"))?)
        } else {
            (0u16, part.data.clone())
        };
        let name_len = name.len() as u32;
        let packed_len = packed.len() as u32;
        entries.push(ZipEntry {
            name,
            method,
            crc,
            size,
            packed,
            offset,
        });
        offset += 30 + name_len + packed_len;
    }

    let mut bytes: Vec<u8> = Vec::with_capacity(offset as usize + 1024);
    for entry in &entries {
        bytes.extend_from_slice(&0x0403_4b50u32.to_le_bytes());
        bytes.extend_from_slice(&20u16.to_le_bytes()); // version needed
        bytes.extend_from_slice(&0u16.to_le_bytes()); // flags
        bytes.extend_from_slice(&entry.method.to_le_bytes());
        bytes.extend_from_slice(&0u16.to_le_bytes()); // mod time
        bytes.extend_from_slice(&0u16.to_le_bytes()); // mod date
        bytes.extend_from_slice(&entry.crc.to_le_bytes());
        bytes.extend_from_slice(&(entry.packed.len() as u32).to_le_bytes());
        bytes.extend_from_slice(&entry.size.to_le_bytes());
        bytes.extend_from_slice(&(entry.name.len() as u16).to_le_bytes());
        bytes.extend_from_slice(&0u16.to_le_bytes()); // extra length
        bytes.extend_from_slice(&entry.name);
        bytes.extend_from_slice(&entry.packed);
    }

    let central_start = bytes.len() as u32;
    for entry in &entries {
        bytes.extend_from_slice(&0x0201_4b50u32.to_le_bytes());
        bytes.extend_from_slice(&20u16.to_le_bytes()); // version made by
        bytes.extend_from_slice(&20u16.to_le_bytes()); // version needed
        bytes.extend_from_slice(&0u16.to_le_bytes()); // flags
        bytes.extend_from_slice(&entry.method.to_le_bytes());
        bytes.extend_from_slice(&0u16.to_le_bytes()); // mod time
        bytes.extend_from_slice(&0u16.to_le_bytes()); // mod date
        bytes.extend_from_slice(&entry.crc.to_le_bytes());
        bytes.extend_from_slice(&(entry.packed.len() as u32).to_le_bytes());
        bytes.extend_from_slice(&entry.size.to_le_bytes());
        bytes.extend_from_slice(&(entry.name.len() as u16).to_le_bytes());
        bytes.extend_from_slice(&0u16.to_le_bytes()); // extra length
        bytes.extend_from_slice(&0u16.to_le_bytes()); // comment length
        bytes.extend_from_slice(&0u16.to_le_bytes()); // disk number
        bytes.extend_from_slice(&0u16.to_le_bytes()); // internal attributes
        bytes.extend_from_slice(&0u32.to_le_bytes()); // external attributes
        bytes.extend_from_slice(&entry.offset.to_le_bytes());
        bytes.extend_from_slice(&entry.name);
    }
    let central_size = bytes.len() as u32 - central_start;
    bytes.extend_from_slice(&0x0605_4b50u32.to_le_bytes());
    bytes.extend_from_slice(&0u16.to_le_bytes());
    bytes.extend_from_slice(&0u16.to_le_bytes());
    bytes.extend_from_slice(&(entries.len() as u16).to_le_bytes());
    bytes.extend_from_slice(&(entries.len() as u16).to_le_bytes());
    bytes.extend_from_slice(&central_size.to_le_bytes());
    bytes.extend_from_slice(&central_start.to_le_bytes());
    bytes.extend_from_slice(&0u16.to_le_bytes());
    fs::write(path, bytes).map_err(|err| format!("无法保存 Word 文档：{err}"))
}

fn xml_part(body: &str) -> Vec<u8> {
    format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>{body}").into_bytes()
}

fn build_docx(paths: &[PathBuf], output: &Path, per_page: usize) -> Result<usize, String> {
    const PAGE_W: u32 = 11_906;
    const PAGE_H: u32 = 16_838;
    const MARGIN: u32 = 567;
    const GAP: u32 = 170;
    // Word requires a paragraph after every table. Reserving space for it
    // keeps the table from overflowing onto the next page, which otherwise
    // turns every second page into an empty one.
    const TAIL_H: u32 = 200;
    let usable_w = PAGE_W - MARGIN * 2;
    let usable_h = PAGE_H - MARGIN * 2 - TAIL_H;
    let (cols, rows) = match per_page {
        1 => (1, 1),
        2 => (2, 1),
        4 => (2, 2),
        other => (2, (other + 1) / 2),
    };
    let cell_w = (usable_w - GAP * (cols - 1) as u32) / cols as u32;
    let cell_h = (usable_h - GAP * (rows - 1) as u32) / rows as u32;

    let mut document = String::from(
        "<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" xmlns:wp=\"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing\" xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" xmlns:pic=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><w:body>",
    );
    let mut media: Vec<(String, Vec<u8>)> = Vec::new();
    let mut media_by_hash: HashMap<u64, usize> = HashMap::new();
    let mut drawing_id = 0usize;
    let mut relationships = String::from("<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">");

    let pages = (paths.len() + per_page - 1) / per_page;
    for page in 0..pages {
        let batch = &paths[page * per_page..(page * per_page + per_page).min(paths.len())];
        document.push_str("<w:tbl><w:tblPr><w:tblW w:w=\"0\" w:type=\"auto\"/><w:tblLayout w:type=\"fixed\"/></w:tblPr><w:tblGrid>");
        for _ in 0..cols {
            document.push_str(&format!("<w:gridCol w:w=\"{cell_w}\"/>"));
        }
        document.push_str("</w:tblGrid>");
        for row in 0..rows {
            document.push_str(&format!("<w:tr><w:trPr><w:trHeight w:val=\"{cell_h}\" w:hRule=\"exact\"/></w:trPr>"));
            for col in 0..cols {
                let index = row * cols + col;
                document.push_str(&format!(
                    "<w:tc><w:tcPr><w:tcW w:w=\"{cell_w}\" w:type=\"dxa\"/></w:tcPr><w:p><w:pPr><w:jc w:val=\"center\"/><w:spacing w:before=\"0\" w:after=\"0\" w:line=\"240\" w:lineRule=\"auto\"/></w:pPr>"
                ));
                if let Some(path) = batch.get(index) {
                    let suffix = image_suffix(path).unwrap_or_else(|| "png".to_string());
                    let (px_w, px_h) = image::image_dimensions(path).unwrap_or((1000, 1000));
                    let ratio = px_w as f64 / px_h.max(1) as f64;
                    let max_w = cell_w as f64 * 635.0 * 0.96;
                    let max_h = cell_h as f64 * 635.0 * 0.96;
                    let mut width = max_w;
                    let mut height = width / ratio;
                    if height > max_h {
                        height = max_h;
                        width = height * ratio;
                    }
                    let (width, height) = (width.round() as u64, height.round() as u64);
                    let bytes = fs::read(path).map_err(|err| format!("无法读取图片：{err}"))?;
                    let digest = blake3::hash(&bytes);
                    let key = u64::from_le_bytes(digest.as_bytes()[..8].try_into().unwrap());
                    let media_index = if let Some(&index) = media_by_hash.get(&key) {
                        index
                    } else {
                        let index = media.len();
                        let name = format!("image{}.{}", index + 1, suffix);
                        relationships.push_str(&format!(
                            "<Relationship Id=\"rId{}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/image\" Target=\"media/{}\"/>",
                            index + 1,
                            name,
                        ));
                        media.push((name, bytes));
                        media_by_hash.insert(key, index);
                        index
                    };
                    let rel_id = format!("rId{}", media_index + 1);
                    let media_name = media[media_index].0.clone();
                    drawing_id += 1;
                    document.push_str(&format!(
                        "<w:r><w:drawing><wp:inline distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\"><wp:extent cx=\"{width}\" cy=\"{height}\"/><wp:docPr id=\"{}\" name=\"{}\"/><a:graphic><a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><pic:pic><pic:nvPicPr><pic:cNvPr id=\"{}\" name=\"{}\"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed=\"{}\"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"{width}\" cy=\"{height}\"/></a:xfrm><a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>",
                        drawing_id,
                        media_name,
                        drawing_id,
                        media_name,
                        rel_id,
                    ));
                }
                document.push_str("</w:p></w:tc>");
            }
            document.push_str("</w:tr>");
        }
        document.push_str("</w:tbl>");
        // Mandatory trailing paragraph, collapsed to a single point. On all
        // but the last page it also carries the page break, so no extra
        // full-height paragraph is ever pushed onto the following page.
        document.push_str(
            "<w:p><w:pPr><w:spacing w:before=\"0\" w:after=\"0\" w:line=\"20\" w:lineRule=\"exact\"/></w:pPr><w:r><w:rPr><w:sz w:val=\"2\"/><w:szCs w:val=\"2\"/></w:rPr>",
        );
        if page + 1 < pages {
            document.push_str("<w:br w:type=\"page\"/>");
        }
        document.push_str("</w:r></w:p>");
    }
    document.push_str(&format!(
        "<w:sectPr><w:pgSz w:w=\"{PAGE_W}\" w:h=\"{PAGE_H}\"/><w:pgMar w:top=\"{MARGIN}\" w:right=\"{MARGIN}\" w:bottom=\"{MARGIN}\" w:left=\"{MARGIN}\" w:header=\"0\" w:footer=\"0\" w:gutter=\"0\"/></w:sectPr></w:body></w:document>"
    ));
    relationships.push_str("</Relationships>");

    let content_types = String::from(
        "<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Default Extension=\"jpeg\" ContentType=\"image/jpeg\"/><Default Extension=\"jpg\" ContentType=\"image/jpeg\"/><Default Extension=\"png\" ContentType=\"image/png\"/><Default Extension=\"webp\" ContentType=\"image/webp\"/><Default Extension=\"bmp\" ContentType=\"image/bmp\"/><Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/></Types>",
    );

    let mut parts = Vec::with_capacity(media.len() + 4);
    parts.push(ZipPart {
        name: "[Content_Types].xml".to_string(),
        data: xml_part(&content_types),
    });
    parts.push(ZipPart {
        name: "_rels/.rels".to_string(),
        data: xml_part("<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/></Relationships>"),
    });
    parts.push(ZipPart {
        name: "word/document.xml".to_string(),
        data: xml_part(&document),
    });
    parts.push(ZipPart {
        name: "word/_rels/document.xml.rels".to_string(),
        data: xml_part(&relationships),
    });
    for (name, bytes) in media {
        parts.push(ZipPart {
            name: format!("word/media/{name}"),
            data: bytes,
        });
    }
    write_zip(output, &parts)?;
    Ok(pages)
}

#[cfg(test)]
mod tests {
    use super::natural_key;
    use std::path::Path;

    #[test]
    fn natural_order_supports_inserted_letters() {
        let mut paths = vec![
            Path::new("010.jpg").to_path_buf(),
            Path::new("001b.jpg").to_path_buf(),
            Path::new("001.jpg").to_path_buf(),
            Path::new("001a.jpg").to_path_buf(),
        ];
        paths.sort_by_key(natural_key);
        assert_eq!(
            paths.iter().map(|p| p.file_name().unwrap().to_str().unwrap()).collect::<Vec<_>>(),
            vec!["001.jpg", "001a.jpg", "001b.jpg", "010.jpg"]
        );
    }
}
