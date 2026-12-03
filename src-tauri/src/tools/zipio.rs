use std::fs;
use std::io::Write;
use std::path::Path;
use std::sync::OnceLock;

use flate2::Compression;
use flate2::write::DeflateEncoder;

pub(crate) struct ZipPart {
    pub(crate) name: String,
    pub(crate) data: Vec<u8>,
}

struct ZipEntry {
    name: Vec<u8>,
    method: u16,
    crc: u32,
    size: u32,
    packed: Vec<u8>,
    offset: u32,
}

fn crc32(data: &[u8]) -> u32 {
    static TABLE: OnceLock<[u32; 256]> = OnceLock::new();
    let table = TABLE.get_or_init(|| {
        let mut values = [0u32; 256];
        for (index, value) in values.iter_mut().enumerate() {
            let mut crc = index as u32;
            for _ in 0..8 {
                crc = if crc & 1 != 0 {
                    0xedb8_8320 ^ (crc >> 1)
                } else {
                    crc >> 1
                };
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

pub(crate) fn write_zip(path: &Path, parts: &[ZipPart]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|err| format!("无法创建输出目录：{err}"))?;
    }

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
            (
                8u16,
                encoder
                    .finish()
                    .map_err(|err| format!("无法压缩文档内容：{err}"))?,
            )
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
        bytes.extend_from_slice(&20u16.to_le_bytes());
        bytes.extend_from_slice(&0u16.to_le_bytes());
        bytes.extend_from_slice(&entry.method.to_le_bytes());
        bytes.extend_from_slice(&0u16.to_le_bytes());
        bytes.extend_from_slice(&0u16.to_le_bytes());
        bytes.extend_from_slice(&entry.crc.to_le_bytes());
        bytes.extend_from_slice(&(entry.packed.len() as u32).to_le_bytes());
        bytes.extend_from_slice(&entry.size.to_le_bytes());
        bytes.extend_from_slice(&(entry.name.len() as u16).to_le_bytes());
        bytes.extend_from_slice(&0u16.to_le_bytes());
        bytes.extend_from_slice(&entry.name);
        bytes.extend_from_slice(&entry.packed);
    }

    let central_start = bytes.len() as u32;
    for entry in &entries {
        bytes.extend_from_slice(&0x0201_4b50u32.to_le_bytes());
        bytes.extend_from_slice(&20u16.to_le_bytes());
        bytes.extend_from_slice(&20u16.to_le_bytes());
        bytes.extend_from_slice(&0u16.to_le_bytes());
        bytes.extend_from_slice(&entry.method.to_le_bytes());
        bytes.extend_from_slice(&0u16.to_le_bytes());
        bytes.extend_from_slice(&0u16.to_le_bytes());
        bytes.extend_from_slice(&entry.crc.to_le_bytes());
        bytes.extend_from_slice(&(entry.packed.len() as u32).to_le_bytes());
        bytes.extend_from_slice(&entry.size.to_le_bytes());
        bytes.extend_from_slice(&(entry.name.len() as u16).to_le_bytes());
        bytes.extend_from_slice(&0u16.to_le_bytes());
        bytes.extend_from_slice(&0u16.to_le_bytes());
        bytes.extend_from_slice(&0u16.to_le_bytes());
        bytes.extend_from_slice(&0u16.to_le_bytes());
        bytes.extend_from_slice(&0u32.to_le_bytes());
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
    fs::write(path, bytes).map_err(|err| format!("无法保存文件：{err}"))
}

pub(crate) fn xml_part(body: &str) -> Vec<u8> {
    format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>{body}").into_bytes()
}
