//! Local spreadsheet toolbox: Excel/workbook files and CSV interchange.
//! All work happens on this device; source files are never modified.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use calamine::{Reader, Xlsx, open_workbook};
use rust_xlsxwriter::Workbook;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use super::csv_tool::{EncodingChoice, read_csv};
use super::fsutil::{
    collect_files, create_output_dir, extension, folder_label, sanitize_filename, sanitize_label,
    unique_target,
};

const MAX_FILES: usize = 300;
const MAX_SPLIT_ROWS: u32 = 200_000;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct XlsxOptions {
    pub mode: String,
    pub sheet: Option<String>,
    pub encoding: String,
    pub rows: u32,
}

impl Default for XlsxOptions {
    fn default() -> Self {
        Self {
            mode: "to_csv".to_string(),
            sheet: None,
            encoding: "auto".to_string(),
            rows: 1000,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct XlsxOutput {
    pub name: String,
    pub output: String,
    pub rows: u32,
    pub sheets: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct XlsxResult {
    pub output: String,
    pub outputs: Vec<XlsxOutput>,
    pub files: u32,
    pub rows: u32,
    pub errors: Vec<String>,
}

#[tauri::command]
pub async fn tool_xlsx_tool(
    app: AppHandle,
    input: String,
    options: XlsxOptions,
) -> Result<XlsxResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_tool(&input, &options, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Mode {
    ToCsv,
    ToXlsx,
    Merge,
    Split,
    Dedupe,
}

impl Mode {
    fn parse(value: &str) -> Result<Self, String> {
        match value.trim().to_ascii_lowercase().as_str() {
            "to_csv" | "xlsx-to-csv" => Ok(Self::ToCsv),
            "to_xlsx" | "csv-to-xlsx" => Ok(Self::ToXlsx),
            "merge" => Ok(Self::Merge),
            "split" => Ok(Self::Split),
            "dedupe" => Ok(Self::Dedupe),
            _ => Err("未知的表格处理方式。".to_string()),
        }
    }
}

fn run_tool(input: &str, options: &XlsxOptions, data_dir: &Path) -> Result<XlsxResult, String> {
    let mode = Mode::parse(&options.mode)?;
    let encoding = EncodingChoice::parse(&options.encoding)?;
    let source = PathBuf::from(input);
    if !source.exists() {
        return Err("请选择文件或文件夹。".to_string());
    }

    let wanted = if mode == Mode::ToXlsx { "csv" } else { "xlsx" };
    let (root, sources) = if source.is_dir() {
        let mut files = collect_files(&source)?
            .into_iter()
            .filter(|path| extension(path) == wanted)
            .collect::<Vec<_>>();
        files.sort();
        (source.clone(), files)
    } else {
        if extension(&source) != wanted {
            return Err(format!("只能处理 .{wanted} 文件。"));
        }
        let root = source
            .parent()
            .filter(|path| !path.as_os_str().is_empty())
            .unwrap_or_else(|| Path::new("."))
            .to_path_buf();
        (root, vec![source.clone()])
    };

    if sources.is_empty() {
        return Err(format!("没有找到 .{wanted} 文件。"));
    }
    if sources.len() > MAX_FILES {
        return Err(format!("文件太多，最多一次处理 {MAX_FILES} 个。"));
    }
    if matches!(mode, Mode::Merge) && sources.len() < 2 {
        return Err("合并至少需要两个工作簿。".to_string());
    }
    if mode == Mode::Split {
        if options.rows == 0 || options.rows > MAX_SPLIT_ROWS {
            return Err(format!("每个文件的行数需在 1 到 {MAX_SPLIT_ROWS} 之间。"));
        }
    }

    let stamp = timestamp();
    let name = format!("{stamp}-表格-{}", sanitize_label(&folder_label(&root)));
    let output_dir = create_output_dir(&root, data_dir, "xlsx-tool", &name)?;
    let mut outputs = Vec::new();
    let mut errors = Vec::new();
    let mut total_rows = 0u32;

    match mode {
        Mode::ToCsv => {
            for path in &sources {
                match read_xlsx(path, options.sheet.as_deref()) {
                    Ok(sheets) => {
                        for (sheet, rows) in sheets {
                            let stem = path
                                .file_stem()
                                .and_then(|value| value.to_str())
                                .unwrap_or("sheet");
                            let file_name = sanitize_filename(&format!("{stem}-{sheet}.csv"));
                            let target = unique_target(&output_dir, Path::new(&file_name));
                            if let Err(err) = write_rows(&target, &rows) {
                                errors.push(format!("{sheet}：{err}"));
                                continue;
                            }
                            total_rows += rows.len().saturating_sub(1) as u32;
                            outputs.push(XlsxOutput {
                                name: file_name,
                                output: target.to_string_lossy().into_owned(),
                                rows: rows.len().saturating_sub(1) as u32,
                                sheets: 1,
                            });
                        }
                    }
                    Err(err) => errors.push(format!("{}：{err}", path.display())),
                }
            }
        }
        Mode::ToXlsx => {
            for path in &sources {
                match read_csv(path, encoding) {
                    Ok((headers, rows)) => {
                        let mut table = Vec::with_capacity(rows.len() + 1);
                        table.push(headers);
                        table.extend(rows);
                        let stem = path
                            .file_stem()
                            .and_then(|value| value.to_str())
                            .unwrap_or("sheet");
                        let file_name = sanitize_filename(&format!("{stem}.xlsx"));
                        let target = unique_target(&output_dir, Path::new(&file_name));
                        if let Err(err) = write_xlsx_file(&target, "Sheet1", &table) {
                            errors.push(format!("{stem}：{err}"));
                            continue;
                        }
                        total_rows += table.len().saturating_sub(1) as u32;
                        outputs.push(XlsxOutput {
                            name: file_name,
                            output: target.to_string_lossy().into_owned(),
                            rows: table.len().saturating_sub(1) as u32,
                            sheets: 1,
                        });
                    }
                    Err(err) => errors.push(format!("{}：{err}", path.display())),
                }
            }
        }
        Mode::Merge => {
            let mut table: Option<Vec<Vec<String>>> = None;
            let mut failed = false;
            for path in &sources {
                match read_first_sheet(path) {
                    Ok(rows) => match &mut table {
                        None => table = Some(rows),
                        Some(existing) => {
                            if existing.first() != rows.first() {
                                errors.push(format!("表头不一致：{}", path.display()));
                                failed = true;
                                break;
                            }
                            existing.extend(rows.into_iter().skip(1));
                        }
                    },
                    Err(err) => {
                        errors.push(format!("{}：{err}", path.display()));
                        failed = true;
                        break;
                    }
                }
            }
            if !failed {
                if let Some(rows) = table {
                    let target = unique_target(&output_dir, Path::new("合并结果.xlsx"));
                    if let Err(err) = write_xlsx_file(&target, "合并结果", &rows) {
                        errors.push(err);
                    } else {
                        total_rows = rows.len().saturating_sub(1) as u32;
                        outputs.push(XlsxOutput {
                            name: "合并结果.xlsx".to_string(),
                            output: target.to_string_lossy().into_owned(),
                            rows: total_rows,
                            sheets: 1,
                        });
                    }
                }
            }
        }
        Mode::Split | Mode::Dedupe => {
            let path = &sources[0];
            match read_first_sheet(path) {
                Ok(rows) => {
                    if rows.is_empty() {
                        errors.push("表格是空的。".to_string());
                    } else {
                        let stem = path
                            .file_stem()
                            .and_then(|value| value.to_str())
                            .unwrap_or("sheet");
                        if mode == Mode::Dedupe {
                            let mut table = vec![rows[0].clone()];
                            let mut seen = HashSet::new();
                            for row in rows.iter().skip(1) {
                                if seen.insert(row.join("\u{1f}")) {
                                    table.push(row.clone());
                                }
                            }
                            let file_name = sanitize_filename(&format!("{stem}-去重.xlsx"));
                            let target = unique_target(&output_dir, Path::new(&file_name));
                            if let Err(err) = write_xlsx_file(&target, "去重结果", &table) {
                                errors.push(err);
                            } else {
                                total_rows = table.len().saturating_sub(1) as u32;
                                outputs.push(XlsxOutput {
                                    name: file_name,
                                    output: target.to_string_lossy().into_owned(),
                                    rows: total_rows,
                                    sheets: 1,
                                });
                            }
                        } else {
                            let header = &rows[0];
                            let chunks = rows.len().saturating_sub(1).div_ceil(options.rows as usize);
                            let mut index = 1usize;
                            for chunk in rows[1..].chunks(options.rows as usize) {
                                let mut table = vec![header.clone()];
                                table.extend(chunk.iter().cloned());
                                let file_name =
                                    sanitize_filename(&format!("{stem}-{index}.xlsx"));
                                let target = unique_target(&output_dir, Path::new(&file_name));
                                if let Err(err) = write_xlsx_file(&target, "Sheet1", &table) {
                                    errors.push(err);
                                    continue;
                                }
                                total_rows += chunk.len() as u32;
                                outputs.push(XlsxOutput {
                                    name: file_name,
                                    output: target.to_string_lossy().into_owned(),
                                    rows: chunk.len() as u32,
                                    sheets: 1,
                                });
                                index += 1;
                            }
                            if chunks != outputs.len() {
                                errors.push("部分分表写入失败。".to_string());
                            }
                        }
                    }
                }
                Err(err) => errors.push(format!("{}：{err}", path.display())),
            }
        }
    }

    Ok(XlsxResult {
        output: output_dir.to_string_lossy().into_owned(),
        outputs,
        files: sources.len() as u32,
        rows: total_rows,
        errors,
    })
}

pub(crate) fn read_xlsx(path: &Path, sheet: Option<&str>) -> Result<Vec<(String, Vec<Vec<String>>)>, String> {
    let mut workbook: Xlsx<_> =
        open_workbook(path).map_err(|err| format!("无法读取工作簿：{err}"))?;
    let names = workbook.sheet_names();
    let selected = match sheet {
        Some(name) => {
            if !names.iter().any(|item| item == name) {
                return Err(format!("找不到工作表：{name}"));
            }
            vec![name.to_string()]
        }
        None => names,
    };
    let mut result = Vec::with_capacity(selected.len());
    for name in selected {
        let range = workbook
            .worksheet_range(&name)
            .map_err(|err| format!("无法读取工作表 {name}：{err}"))?;
        let rows = range
            .rows()
            .map(|row| row.iter().map(cell_text).collect::<Vec<_>>())
            .collect::<Vec<_>>();
        result.push((name, rows));
    }
    Ok(result)
}

pub(crate) fn read_first_sheet(path: &Path) -> Result<Vec<Vec<String>>, String> {
    let sheets = read_xlsx(path, None)?;
    sheets
        .into_iter()
        .next()
        .map(|(_, rows)| rows)
        .ok_or_else(|| "工作簿没有工作表。".to_string())
}

fn cell_text(cell: &calamine::Data) -> String {
    format!("{cell}")
}

fn write_rows(path: &Path, rows: &[Vec<String>]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|err| format!("无法创建输出目录：{err}"))?;
    }
    let mut writer = csv::WriterBuilder::new()
        .flexible(true)
        .from_path(path)
        .map_err(|err| format!("无法写入 CSV：{err}"))?;
    for row in rows {
        writer
            .write_record(row)
            .map_err(|err| format!("无法写入 CSV 行：{err}"))?;
    }
    writer.flush().map_err(|err| format!("无法保存 CSV：{err}"))
}

pub(crate) fn write_xlsx_file(path: &Path, sheet: &str, rows: &[Vec<String>]) -> Result<(), String> {
    write_xlsx_sheets(path, &[(sheet.to_string(), rows.to_vec())])
}

pub(crate) fn write_xlsx_sheets(
    path: &Path,
    sheets: &[(String, Vec<Vec<String>>)],
) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|err| format!("无法创建输出目录：{err}"))?;
    }
    let mut book = Workbook::new();
    for (name, rows) in sheets {
        let sheet_handle = book.add_worksheet();
        sheet_handle
            .set_name(name)
            .map_err(|err| format!("无法命名工作表：{err}"))?;
        for (row_index, row) in rows.iter().enumerate() {
            for (column_index, value) in row.iter().enumerate() {
                if let Some(number) = numeric_value(value) {
                    sheet_handle
                        .write_number(row_index as u32, column_index as u16, number)
                        .map_err(|err| format!("无法写入数字：{err}"))?;
                } else {
                    sheet_handle
                        .write_string(row_index as u32, column_index as u16, value)
                        .map_err(|err| format!("无法写入文字：{err}"))?;
                }
            }
        }
    }
    book.save(path).map_err(|err| format!("无法保存 Excel：{err}"))
}

fn numeric_value(value: &str) -> Option<f64> {
    let trimmed = value.trim();
    if trimmed.is_empty() || trimmed.len() > 15 {
        return None;
    }
    if trimmed.starts_with('0') && !trimmed.starts_with("0.") && trimmed != "0" {
        return None;
    }
    let number = trimmed.parse::<f64>().ok()?;
    number.is_finite().then_some(number)
}

fn timestamp() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::numeric_value;

    #[test]
    fn preserves_identifiers_that_look_like_numbers() {
        assert_eq!(numeric_value("00123"), None);
        assert_eq!(numeric_value("A-1"), None);
        assert_eq!(numeric_value(""), None);
        assert_eq!(numeric_value("12.5"), Some(12.5));
    }
}
