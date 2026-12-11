//! Local text toolbox: batch find/replace, encoding conversion, and line filtering.
//! All work happens on this device; source files are never modified.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use regex::RegexBuilder;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use super::fsutil::{
    collect_files, create_output_dir, extension, folder_label, sanitize_label, unique_target,
};

const MAX_FILES: usize = 500;
const MAX_BYTES: u64 = 20 * 1024 * 1024;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TextOptions {
    pub mode: String,
    pub find: String,
    pub replacement: String,
    pub regex: bool,
    pub case_sensitive: bool,
    pub from: String,
    pub to: String,
    pub contains: String,
    pub extensions: String,
}

impl Default for TextOptions {
    fn default() -> Self {
        Self {
            mode: "replace".to_string(),
            find: String::new(),
            replacement: String::new(),
            regex: false,
            case_sensitive: false,
            from: "auto".to_string(),
            to: "utf-8".to_string(),
            contains: String::new(),
            extensions: "txt,md,csv,log,json,xml,html,htm,ini,yaml,yml,toml".to_string(),
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextFileResult {
    pub name: String,
    pub output: String,
    pub matches: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextResult {
    pub output: String,
    pub files: u32,
    pub written: u32,
    pub matches: u32,
    pub results: Vec<TextFileResult>,
    pub errors: Vec<String>,
}

#[tauri::command]
pub async fn tool_text_tool(
    app: AppHandle,
    input: String,
    options: TextOptions,
) -> Result<TextResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_text(&input, &options, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Mode {
    Replace,
    Encoding,
    Filter,
}

impl Mode {
    fn parse(value: &str) -> Result<Self, String> {
        match value.trim() {
            "replace" => Ok(Self::Replace),
            "encoding" => Ok(Self::Encoding),
            "filter" => Ok(Self::Filter),
            _ => Err("未知的文本处理方式。".to_string()),
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Encoding {
    Auto,
    Utf8,
    Gbk,
}

impl Encoding {
    fn parse(value: &str) -> Result<Self, String> {
        match value.trim().to_ascii_lowercase().as_str() {
            "auto" | "detect" => Ok(Self::Auto),
            "utf-8" | "utf8" => Ok(Self::Utf8),
            "gbk" | "gb18030" => Ok(Self::Gbk),
            _ => Err("未知的编码。".to_string()),
        }
    }
}

fn decode(bytes: &[u8], encoding: Encoding) -> Result<String, String> {
    let text = match encoding {
        Encoding::Utf8 => decode_utf8(bytes)?,
        Encoding::Gbk => decode_gbk(bytes)?,
        Encoding::Auto => match decode_utf8(bytes) {
            Ok(text) => text,
            Err(_) => decode_gbk(bytes)?,
        },
    };
    Ok(text)
}

fn decode_utf8(bytes: &[u8]) -> Result<String, String> {
    let text = std::str::from_utf8(bytes).map_err(|_| "不是有效的 UTF-8 编码。".to_string())?;
    Ok(text.strip_prefix('\u{feff}').unwrap_or(text).to_string())
}

fn decode_gbk(bytes: &[u8]) -> Result<String, String> {
    let (text, _, had_errors) = encoding_rs::GBK.decode(bytes);
    if had_errors {
        Err("无法按 GBK 解码这个文件。".to_string())
    } else {
        Ok(text.into_owned())
    }
}

fn encode(text: &str, encoding: Encoding) -> Result<Vec<u8>, String> {
    match encoding {
        Encoding::Gbk => {
            let (bytes, _, had_errors) = encoding_rs::GBK.encode(text);
            if had_errors {
                return Err("这个编码无法表示部分文字。".to_string());
            }
            Ok(bytes.into_owned())
        }
        _ => Ok(format!("\u{feff}{text}").into_bytes()),
    }
}

fn run_text(input: &str, options: &TextOptions, data_dir: &Path) -> Result<TextResult, String> {
    let mode = Mode::parse(&options.mode)?;
    let from = Encoding::parse(&options.from)?;
    let to = Encoding::parse(&options.to)?;
    let source = PathBuf::from(input);
    if !source.exists() {
        return Err("请选择文件或文件夹。".to_string());
    }

    let extensions = options
        .extensions
        .split([',', ' ', '，'])
        .map(|value| value.trim().trim_start_matches('.').to_ascii_lowercase())
        .filter(|value| !value.is_empty())
        .collect::<Vec<_>>();
    if extensions.is_empty() {
        return Err("请至少填写一种文件扩展名。".to_string());
    }

    let pattern = if mode == Mode::Replace {
        if options.find.is_empty() {
            return Err("请填写要查找的内容。".to_string());
        }
        Some(if options.regex {
            RegexBuilder::new(&options.find)
                .case_insensitive(!options.case_sensitive)
                .build()
                .map_err(|err| format!("正则表达式无效：{err}"))?
        } else {
            let escaped = regex::escape(&options.find);
            RegexBuilder::new(&escaped)
                .case_insensitive(!options.case_sensitive)
                .build()
                .map_err(|err| err.to_string())?
        })
    } else {
        None
    };
    if mode == Mode::Filter && options.contains.trim().is_empty() {
        return Err("请填写要保留的行包含的文字。".to_string());
    }
    if mode == Mode::Encoding && from == Encoding::Auto && to == Encoding::Auto {
        return Err("请选择目标编码。".to_string());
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
    sources.retain(|path| extensions.contains(&extension(path)));
    if sources.is_empty() {
        return Err("没有找到可处理的文本文件。".to_string());
    }
    if sources.len() > MAX_FILES {
        return Err(format!("文件太多，最多一次处理 {MAX_FILES} 个。"));
    }

    let stamp = timestamp();
    let name = format!("{stamp}-文本-{}", sanitize_label(&folder_label(&root)));
    let output_dir = create_output_dir(&root, data_dir, "text-tool", &name)?;
    let mut results = Vec::new();
    let mut errors = Vec::new();
    let mut total_matches = 0u32;

    for path in &sources {
        let bytes = match fs::read(path) {
            Ok(bytes) => bytes,
            Err(err) => {
                errors.push(format!("{}：{err}", path.display()));
                continue;
            }
        };
        if bytes.len() as u64 > MAX_BYTES {
            errors.push(format!("{}：文件超过 20 MB，已跳过。", path.display()));
            continue;
        }
        let text = match decode(&bytes, from) {
            Ok(text) => text,
            Err(err) => {
                errors.push(format!("{}：{err}", path.display()));
                continue;
            }
        };

        let (output_text, matches) = match mode {
            Mode::Replace => {
                let pattern = pattern.as_ref().expect("replace mode has a pattern");
                let count = pattern.find_iter(&text).count() as u32;
                (pattern.replace_all(&text, options.replacement.as_str()).into_owned(), count)
            }
            Mode::Encoding => (text, 0),
            Mode::Filter => {
                let needle = options.contains.trim();
                let mut kept = Vec::new();
                let mut count = 0u32;
                for line in text.lines() {
                    if options.case_sensitive {
                        if line.contains(needle) {
                            kept.push(line);
                            count += 1;
                        }
                    } else if line.to_lowercase().contains(&needle.to_lowercase()) {
                        kept.push(line);
                        count += 1;
                    }
                }
                (kept.join("\n"), count)
            }
        };

        let encoded = match encode(&output_text, to) {
            Ok(bytes) => bytes,
            Err(err) => {
                errors.push(format!("{}：{err}", path.display()));
                continue;
            }
        };
        let stem = path
            .file_stem()
            .and_then(|value| value.to_str())
            .unwrap_or("text");
        let file_name = format!("{stem}.{}", if to == Encoding::Gbk { "gbk.txt" } else { "txt" });
        let target = unique_target(&output_dir, Path::new(&file_name));
        if let Err(err) = fs::write(&target, &encoded) {
            errors.push(format!("{file_name}：{err}"));
            continue;
        }
        total_matches += matches;
        results.push(TextFileResult {
            name: file_name,
            output: target.to_string_lossy().into_owned(),
            matches,
        });
    }

    Ok(TextResult {
        output: output_dir.to_string_lossy().into_owned(),
        files: sources.len() as u32,
        written: results.len() as u32,
        matches: total_matches,
        results,
        errors,
    })
}

fn timestamp() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::{decode, encode, Encoding};

    #[test]
    fn decodes_gbk_and_encodes_back() {
        let bytes = encode("姓名", Encoding::Gbk).expect("gbk bytes");
        assert_eq!(decode(&bytes, Encoding::Gbk).expect("text"), "姓名");
    }

    #[test]
    fn auto_prefers_utf8() {
        let bytes = "hello".as_bytes();
        assert_eq!(decode(bytes, Encoding::Auto).expect("text"), "hello");
    }
}
