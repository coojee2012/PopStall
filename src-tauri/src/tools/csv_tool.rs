//! Local CSV toolbox: encode to UTF-8, merge, split by rows, and dedupe.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use super::fsutil::{
    collect_files, create_output_dir, extension, folder_label, relative_path, sanitize_filename,
    sanitize_label, unique_target,
};

const MAX_FILES: usize = 500;
const MAX_SPLIT_ROWS: u32 = 200_000;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CsvOptions {
    pub mode: String,
    pub encoding: String,
    pub rows: u32,
}

impl Default for CsvOptions {
    fn default() -> Self {
        Self {
            mode: "normalize".to_string(),
            encoding: "auto".to_string(),
            rows: 1000,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CsvOutput {
    pub name: String,
    pub output: String,
    pub rows: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CsvResult {
    pub output: String,
    pub outputs: Vec<CsvOutput>,
    pub rows: u32,
    pub files: u32,
    pub errors: Vec<String>,
}

#[tauri::command]
pub async fn tool_csv_tool(
    app: AppHandle,
    input: String,
    options: CsvOptions,
) -> Result<CsvResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_csv(&input, &options, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Mode {
    Normalize,
    Merge,
    Split,
    Dedupe,
}

impl Mode {
    fn parse(value: &str) -> Result<Self, String> {
        match value.trim().to_ascii_lowercase().as_str() {
            "normalize" | "convert" => Ok(Self::Normalize),
            "merge" => Ok(Self::Merge),
            "split" => Ok(Self::Split),
            "dedupe" => Ok(Self::Dedupe),
            _ => Err("未知的表格处理方式。".to_string()),
        }
    }
}

#[derive(Clone, Copy)]
pub(crate) enum EncodingChoice {
    Auto,
    Utf8,
    Gbk,
}

impl EncodingChoice {
    pub(crate) fn parse(value: &str) -> Result<Self, String> {
        match value.trim().to_ascii_lowercase().as_str() {
            "auto" => Ok(Self::Auto),
            "utf-8" | "utf8" => Ok(Self::Utf8),
            "gbk" | "gb18030" => Ok(Self::Gbk),
            _ => Err("未知的 CSV 编码。".to_string()),
        }
    }
}

fn run_csv(input: &str, options: &CsvOptions, data_dir: &Path) -> Result<CsvResult, String> {
    let mode = Mode::parse(&options.mode)?;
    let encoding = EncodingChoice::parse(&options.encoding)?;
    let source = PathBuf::from(input);
    if !source.exists() {
        return Err("请选择 CSV 文件或文件夹。".to_string());
    }

    let (root, sources) = if source.is_dir() {
        let mut files = collect_files(&source)?
            .into_iter()
            .filter(|path| extension(path) == "csv")
            .collect::<Vec<_>>();
        files.sort();
        (source.clone(), files)
    } else {
        if extension(&source) != "csv" {
            return Err("只能处理 CSV 文件。".to_string());
        }
        let root = source
            .parent()
            .filter(|path| !path.as_os_str().is_empty())
            .unwrap_or_else(|| Path::new("."))
            .to_path_buf();
        (root, vec![source.clone()])
    };

    if sources.is_empty() {
        return Err("没有找到 CSV 文件。".to_string());
    }
    if sources.len() > MAX_FILES {
        return Err(format!("CSV 文件太多，最多一次处理 {MAX_FILES} 个。"));
    }
    if mode == Mode::Merge && !source.is_dir() {
        return Err("合并 CSV 请选择一个文件夹。".to_string());
    }

    let stamp = timestamp();
    let name = format!("{stamp}-表格-{}", sanitize_label(&folder_label(&root)));
    let output_dir = create_output_dir(&root, data_dir, "csv-tool", &name)?;

    let mut outputs = Vec::new();
    let mut errors = Vec::new();
    let mut total_rows = 0u32;
    let mut files = 0u32;

    if mode == Mode::Merge {
        files = sources.len() as u32;
        let (headers, rows) = merge_sources(&sources, encoding)?;
        let target = unique_target(&output_dir, Path::new("合并结果.csv"));
        write_csv(&target, &headers, &rows)?;
        total_rows = rows.len() as u32;
        outputs.push(CsvOutput {
            name: "合并结果.csv".to_string(),
            output: target.to_string_lossy().into_owned(),
            rows: total_rows,
        });
    } else {
        for path in &sources {
            files += 1;
            match process_source(path, &root, &output_dir, mode, encoding, options.rows) {
                Ok(mut produced) => {
                    for item in &produced {
                        total_rows = total_rows.saturating_add(item.rows);
                    }
                    outputs.append(&mut produced);
                }
                Err(err) => errors.push(format!("{}：{err}", relative_path(&root, path))),
            }
        }
    }

    if outputs.is_empty() {
        let detail = if errors.is_empty() {
            "没有生成文件。".to_string()
        } else {
            errors.join("；")
        };
        return Err(detail);
    }

    Ok(CsvResult {
        output: output_dir.to_string_lossy().into_owned(),
        outputs,
        rows: total_rows,
        files,
        errors,
    })
}

fn process_source(
    path: &Path,
    root: &Path,
    output_dir: &Path,
    mode: Mode,
    encoding: EncodingChoice,
    split_rows: u32,
) -> Result<Vec<CsvOutput>, String> {
    let (headers, records) = read_csv(path, encoding)?;
    let relative = relative_path(root, path);
    let relative_path = Path::new(&relative);
    let parent = relative_path
        .parent()
        .filter(|value| !value.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new(""));
    let base = output_dir.join(parent);
    fs::create_dir_all(&base).map_err(|err| format!("无法创建输出目录：{err}"))?;
    let stem = path
        .file_stem()
        .and_then(|value| value.to_str())
        .filter(|value| !value.is_empty())
        .unwrap_or("table");

    match mode {
        Mode::Normalize => {
            let target = unique_target(output_dir, relative_path);
            write_csv(&target, &headers, &records)?;
            Ok(vec![CsvOutput {
                name: relative,
                output: target.to_string_lossy().into_owned(),
                rows: records.len() as u32,
            }])
        }
        Mode::Dedupe => {
            let mut seen = HashSet::new();
            let unique = records
                .into_iter()
                .filter(|row| seen.insert(row.clone()))
                .collect::<Vec<_>>();
            let target = unique_target(output_dir, relative_path);
            write_csv(&target, &headers, &unique)?;
            Ok(vec![CsvOutput {
                name: relative,
                output: target.to_string_lossy().into_owned(),
                rows: unique.len() as u32,
            }])
        }
        Mode::Split => {
            let size = split_rows.clamp(1, MAX_SPLIT_ROWS) as usize;
            let safe_stem = sanitize_filename(stem);
            let mut produced = Vec::new();
            if records.is_empty() {
                let file_name = format!("{safe_stem}-1.csv");
                let target = unique_target(&base, Path::new(&file_name));
                write_csv(&target, &headers, &[])?;
                produced.push(CsvOutput {
                    name: file_name,
                    output: target.to_string_lossy().into_owned(),
                    rows: 0,
                });
            } else {
                for (index, chunk) in records.chunks(size).enumerate() {
                    let file_name = format!("{safe_stem}-{}.csv", index + 1);
                    let target = unique_target(&base, Path::new(&file_name));
                    write_csv(&target, &headers, chunk)?;
                    produced.push(CsvOutput {
                        name: file_name,
                        output: target.to_string_lossy().into_owned(),
                        rows: chunk.len() as u32,
                    });
                }
            }
            Ok(produced)
        }
        Mode::Merge => unreachable!("merge is handled before per-file processing"),
    }
}

fn merge_sources(
    sources: &[PathBuf],
    encoding: EncodingChoice,
) -> Result<(Vec<String>, Vec<Vec<String>>), String> {
    let mut headers: Option<Vec<String>> = None;
    let mut rows = Vec::new();
    for path in sources {
        let (file_headers, file_rows) =
            read_csv(path, encoding).map_err(|err| format!("{}：{err}", path.display()))?;
        match &headers {
            None => headers = Some(file_headers),
            Some(expected) if expected == &file_headers => {}
            Some(_) => return Err(format!("表头不一致：{}", path.display())),
        }
        rows.extend(file_rows);
    }
    Ok((headers.unwrap_or_default(), rows))
}

pub(crate) fn read_csv(
    path: &Path,
    encoding: EncodingChoice,
) -> Result<(Vec<String>, Vec<Vec<String>>), String> {
    let bytes = fs::read(path).map_err(|err| format!("无法读取 CSV：{err}"))?;
    let text = decode_bytes(&bytes, encoding)?;
    let mut reader = csv::ReaderBuilder::new()
        .has_headers(true)
        .flexible(true)
        .from_reader(text.as_bytes());
    let headers = reader
        .headers()
        .map_err(|err| format!("无法读取表头：{err}"))?
        .iter()
        .map(|value| value.to_string())
        .collect::<Vec<_>>();
    let mut records = Vec::new();
    for record in reader.records() {
        let record = record.map_err(|err| format!("无法读取 CSV 内容：{err}"))?;
        records.push(record.iter().map(|value| value.to_string()).collect());
    }
    Ok((headers, records))
}

fn write_csv(path: &Path, headers: &[String], rows: &[Vec<String>]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|err| format!("无法创建输出目录：{err}"))?;
    }
    let mut writer = csv::WriterBuilder::new()
        .flexible(true)
        .from_path(path)
        .map_err(|err| format!("无法写入 CSV：{err}"))?;
    writer
        .write_record(headers)
        .map_err(|err| format!("无法写入表头：{err}"))?;
    for row in rows {
        writer
            .write_record(row)
            .map_err(|err| format!("无法写入 CSV 行：{err}"))?;
    }
    writer.flush().map_err(|err| format!("无法保存 CSV：{err}"))
}

fn decode_bytes(bytes: &[u8], choice: EncodingChoice) -> Result<String, String> {
    match choice {
        EncodingChoice::Utf8 => decode_utf8(bytes),
        EncodingChoice::Gbk => decode_gbk(bytes),
        EncodingChoice::Auto => decode_utf8(bytes).or_else(|_| decode_gbk(bytes)),
    }
}

fn decode_utf8(bytes: &[u8]) -> Result<String, String> {
    let text = std::str::from_utf8(bytes).map_err(|_| "不是有效的 UTF-8 编码。".to_string())?;
    Ok(text.strip_prefix('\u{feff}').unwrap_or(text).to_string())
}

fn decode_gbk(bytes: &[u8]) -> Result<String, String> {
    let (text, _, had_errors) = encoding_rs::GBK.decode(bytes);
    if had_errors {
        Err("无法按 GBK 解码这个 CSV。".to_string())
    } else {
        Ok(text.into_owned())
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
    use super::{CsvOptions, run_csv};
    use std::fs;
    use std::path::{Path, PathBuf};
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(name: &str) -> PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!("popstall-csv-{name}-{stamp}"));
        fs::create_dir_all(&path).unwrap();
        path
    }

    fn options(mode: &str, encoding: &str, rows: u32) -> CsvOptions {
        CsvOptions {
            mode: mode.to_string(),
            encoding: encoding.to_string(),
            rows,
        }
    }

    fn read(path: &Path) -> String {
        fs::read_to_string(path).unwrap()
    }

    #[test]
    fn normalizes_gbk_to_utf8() {
        let root = temp_dir("gbk");
        let data = temp_dir("data");
        let bytes = encoding_rs::GBK
            .encode("姓名,城市\n张三,北京\n")
            .0
            .into_owned();
        let input = root.join("people.csv");
        fs::write(&input, bytes).unwrap();

        let result = run_csv(
            &input.to_string_lossy(),
            &options("normalize", "gbk", 1000),
            &data,
        )
        .unwrap();
        assert_eq!(result.rows, 1);
        assert_eq!(result.outputs.len(), 1);
        let text = read(Path::new(&result.outputs[0].output));
        assert!(text.contains("姓名,城市"));
        assert!(text.contains("张三,北京"));
    }

    #[test]
    fn merges_same_headers() {
        let root = temp_dir("merge");
        let data = temp_dir("data");
        fs::write(root.join("a.csv"), "name,city\nAlice,Paris\n").unwrap();
        fs::write(root.join("b.csv"), "name,city\nBob,Tokyo\n").unwrap();

        let result = run_csv(
            &root.to_string_lossy(),
            &options("merge", "auto", 1000),
            &data,
        )
        .unwrap();
        assert_eq!(result.files, 2);
        assert_eq!(result.rows, 2);
        assert_eq!(result.outputs.len(), 1);
        let text = read(Path::new(&result.outputs[0].output));
        assert!(text.contains("Alice,Paris"));
        assert!(text.contains("Bob,Tokyo"));
    }

    #[test]
    fn splits_by_row_count() {
        let root = temp_dir("split");
        let data = temp_dir("data");
        let mut content = String::from("n\n");
        for value in 1..=5 {
            content.push_str(&format!("{value}\n"));
        }
        let input = root.join("numbers.csv");
        fs::write(&input, content).unwrap();

        let result = run_csv(
            &input.to_string_lossy(),
            &options("split", "auto", 2),
            &data,
        )
        .unwrap();
        assert_eq!(result.rows, 5);
        assert_eq!(result.outputs.len(), 3);
        assert_eq!(result.outputs[0].rows, 2);
        assert_eq!(result.outputs[1].rows, 2);
        assert_eq!(result.outputs[2].rows, 1);
        for item in &result.outputs {
            assert!(read(Path::new(&item.output)).starts_with("n\n"));
        }
    }

    #[test]
    fn dedupes_identical_rows() {
        let root = temp_dir("dedupe");
        let data = temp_dir("data");
        let input = root.join("rows.csv");
        fs::write(&input, "a,b\n1,2\n1,2\n3,4\n").unwrap();

        let result = run_csv(
            &input.to_string_lossy(),
            &options("dedupe", "auto", 1000),
            &data,
        )
        .unwrap();
        assert_eq!(result.rows, 2);
        let text = read(Path::new(&result.outputs[0].output));
        assert_eq!(text.matches("1,2").count(), 1);
        assert!(text.contains("3,4"));
    }
}
