//! Build Excel-native charts from CSV or XLSX data. Charts stay editable in Excel.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use rust_xlsxwriter::{Chart, ChartType, Workbook};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use super::csv_tool::{EncodingChoice, read_csv};
use super::fsutil::{
    collect_files, create_output_dir, extension, folder_label, sanitize_filename, sanitize_label,
    unique_target,
};
use super::xlsx_tool::read_xlsx;

const MAX_FILES: usize = 100;
const MAX_ROWS: usize = 5000;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ChartOptions {
    pub chart_type: String,
    pub encoding: String,
    pub sheet: String,
    pub label_column: String,
    pub value_columns: String,
    pub title: String,
}

impl Default for ChartOptions {
    fn default() -> Self {
        Self {
            chart_type: "column".to_string(),
            encoding: "auto".to_string(),
            sheet: String::new(),
            label_column: String::new(),
            value_columns: String::new(),
            title: "图表".to_string(),
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChartOutput {
    pub name: String,
    pub output: String,
    pub rows: u32,
    pub series: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChartResult {
    pub output: String,
    pub files: u32,
    pub outputs: Vec<ChartOutput>,
    pub errors: Vec<String>,
}

#[tauri::command]
pub async fn tool_chart_build(
    app: AppHandle,
    input: String,
    options: ChartOptions,
) -> Result<ChartResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_chart(&input, &options, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

#[derive(Clone, Copy)]
enum ChartKind {
    Column,
    Bar,
    Line,
    Pie,
}

impl ChartKind {
    fn parse(value: &str) -> Result<Self, String> {
        match value.trim().to_ascii_lowercase().as_str() {
            "column" | "bar" => Ok(Self::Column),
            "horizontal" => Ok(Self::Bar),
            "line" => Ok(Self::Line),
            "pie" => Ok(Self::Pie),
            _ => Err("未知的图表类型。".to_string()),
        }
    }

    fn xlsx_type(self) -> ChartType {
        match self {
            Self::Column => ChartType::Column,
            Self::Bar => ChartType::Bar,
            Self::Line => ChartType::Line,
            Self::Pie => ChartType::Pie,
        }
    }
}

fn column_letter(index: usize) -> String {
    let mut value = index + 1;
    let mut letters = Vec::new();
    while value > 0 {
        let remainder = (value - 1) % 26;
        letters.push((b'A' + remainder as u8) as char);
        value = (value - 1) / 26;
    }
    letters.iter().rev().collect()
}

fn run_chart(input: &str, options: &ChartOptions, data_dir: &Path) -> Result<ChartResult, String> {
    let kind = ChartKind::parse(&options.chart_type)?;
    let encoding = EncodingChoice::parse(&options.encoding)?;
    let source = PathBuf::from(input);
    if !source.exists() {
        return Err("请选择文件或文件夹。".to_string());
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
    sources.retain(|path| matches!(extension(path).as_str(), "csv" | "xlsx"));
    if sources.is_empty() {
        return Err("没有找到 CSV 或 XLSX 文件。".to_string());
    }
    if sources.len() > MAX_FILES {
        return Err(format!("文件太多，最多一次处理 {MAX_FILES} 个。"));
    }

    let stamp = timestamp();
    let name = format!("{stamp}-图表-{}", sanitize_label(&folder_label(&root)));
    let output_dir = create_output_dir(&root, data_dir, "chart-tool", &name)?;
    let mut outputs = Vec::new();
    let mut errors = Vec::new();

    for path in &sources {
        let table = if extension(path) == "csv" {
            read_csv(path, encoding).map(|(headers, rows)| {
                let mut table = vec![headers];
                table.extend(rows);
                table
            })
        } else {
            let sheet = if options.sheet.trim().is_empty() {
                None
            } else {
                Some(options.sheet.trim())
            };
            read_xlsx(path, sheet)
                .map(|sheets| sheets.into_iter().next().map(|(_, rows)| rows).unwrap_or_default())
        };

        let rows = match table {
            Ok(rows) => rows,
            Err(err) => {
                errors.push(format!("{}：{err}", path.display()));
                continue;
            }
        };
        if rows.len() < 2 {
            errors.push(format!("{}：数据至少需要表头和一行内容。", path.display()));
            continue;
        }
        if rows.len() > MAX_ROWS {
            errors.push(format!("{}：超过 {MAX_ROWS} 行，请先筛选数据。", path.display()));
            continue;
        }
        let data = fit_table(rows, MAX_ROWS);

        let header = &data[0];
        let label_index = resolve_column(header, &options.label_column, 0);
        let value_indices = resolve_values(header, &options.value_columns, label_index);
        if value_indices.is_empty() {
            errors.push(format!("{}：没有找到可画图的数据列。", path.display()));
            continue;
        }

        let stem = path
            .file_stem()
            .and_then(|value| value.to_str())
            .unwrap_or("chart");
        let file_name = sanitize_filename(&format!("{stem}-图表.xlsx"));
        let target = unique_target(&output_dir, Path::new(&file_name));
        match write_chart_book(&target, &data, label_index, &value_indices, kind, &options.title) {
            Ok(()) => outputs.push(ChartOutput {
                name: file_name,
                output: target.to_string_lossy().into_owned(),
                rows: (data.len() - 1) as u32,
                series: value_indices.len() as u32,
            }),
            Err(err) => errors.push(format!("{file_name}：{err}")),
        }
    }

    Ok(ChartResult {
        output: output_dir.to_string_lossy().into_owned(),
        files: sources.len() as u32,
        outputs,
        errors,
    })
}

fn fit_table(rows: Vec<Vec<String>>, limit: usize) -> Vec<Vec<String>> {
    let mut data = rows;
    data.truncate(limit);
    let width = data.iter().map(Vec::len).max().unwrap_or(0);
    for row in &mut data {
        row.resize(width, String::new());
    }
    data
}

fn resolve_column(header: &[String], requested: &str, fallback: usize) -> usize {
    let requested = requested.trim();
    if requested.is_empty() {
        return fallback.min(header.len().saturating_sub(1));
    }
    if let Ok(index) = requested.parse::<usize>() {
        if index > 0 && index <= header.len() {
            return index - 1;
        }
    }
    header
        .iter()
        .position(|value| value.trim() == requested)
        .unwrap_or_else(|| fallback.min(header.len().saturating_sub(1)))
}

fn resolve_values(header: &[String], requested: &str, label_index: usize) -> Vec<usize> {
    let requested = requested.trim();
    let mut indices = if requested.is_empty() {
        (0..header.len()).filter(|index| *index != label_index).collect::<Vec<_>>()
    } else {
        requested
            .split([',', '，', ' '])
            .filter(|value| !value.trim().is_empty())
            .map(|value| resolve_column(header, value, header.len()))
            .filter(|index| *index != label_index && *index < header.len())
            .collect::<Vec<_>>()
    };
    indices.sort_unstable();
    indices.dedup();
    indices
}

fn write_chart_book(
    path: &Path,
    data: &[Vec<String>],
    label_index: usize,
    value_indices: &[usize],
    kind: ChartKind,
    title: &str,
) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|err| format!("无法创建输出目录：{err}"))?;
    }
    let mut book = Workbook::new();
    {
        let data_sheet = book.add_worksheet();
        data_sheet
            .set_name("Data")
            .map_err(|err| format!("无法命名工作表：{err}"))?;
        for (row_index, row) in data.iter().enumerate() {
            for (column_index, value) in row.iter().enumerate() {
                if column_index == label_index || value.trim().is_empty() {
                    data_sheet
                        .write_string(row_index as u32, column_index as u16, value)
                        .map_err(|err| err.to_string())?;
                    continue;
                }
                let number = value.trim().replace(',', "");
                if let Ok(number) = number.parse::<f64>() {
                    if number.is_finite() {
                        data_sheet
                            .write_number(row_index as u32, column_index as u16, number)
                            .map_err(|err| err.to_string())?;
                        continue;
                    }
                }
                data_sheet
                    .write_string(row_index as u32, column_index as u16, value)
                    .map_err(|err| err.to_string())?;
            }
        }
    }

    let last_row = data.len();
    let label_range = format!("=Data!${}$2:${}${}", column_letter(label_index), column_letter(label_index), last_row);
    let mut chart = Chart::new(kind.xlsx_type());
    chart
        .title()
        .set_name(if title.trim().is_empty() { "图表" } else { title.trim() });
    if matches!(kind, ChartKind::Pie) && value_indices.len() == 1 {
        chart.legend().set_hidden();
    }
    for index in value_indices {
        let letter = column_letter(*index);
        let value_range = format!("=Data!${letter}$2:${letter}${last_row}");
        let name = data
            .first()
            .and_then(|header| header.get(*index))
            .map(String::as_str)
            .unwrap_or("数据");
        chart
            .add_series()
            .set_name(name)
            .set_categories(&label_range)
            .set_values(&value_range);
    }
    let chart_sheet = book.add_worksheet();
    chart_sheet
        .set_name("Chart")
        .map_err(|err| format!("无法命名工作表：{err}"))?;
    chart_sheet
        .insert_chart(2, 2, &chart)
        .map_err(|err| format!("无法插入图表：{err}"))?;
    book.save(path).map_err(|err| format!("无法保存 Excel：{err}"))
}

fn timestamp() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::{column_letter, resolve_values};

    #[test]
    fn builds_excel_column_letters() {
        assert_eq!(column_letter(0), "A");
        assert_eq!(column_letter(25), "Z");
        assert_eq!(column_letter(26), "AA");
    }

    #[test]
    fn resolves_requested_value_columns() {
        let header = vec!["月份".to_string(), "销售额".to_string(), "成本".to_string()];
        assert_eq!(resolve_values(&header, "销售额,成本", 0), vec![1, 2]);
    }
}
