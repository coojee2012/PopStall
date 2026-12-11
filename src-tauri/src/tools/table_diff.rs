//! Compare two spreadsheets by a key column and write an Excel difference report.
//! Sources are read-only; all output goes to a new folder.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use super::csv_tool::{EncodingChoice, read_csv};
use super::fsutil::{create_output_dir, extension, folder_label, sanitize_filename, sanitize_label};
use super::xlsx_tool::{read_first_sheet, read_xlsx, write_xlsx_sheets};

const MAX_ROWS: usize = 200_000;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TableDiffOptions {
    pub key_column: String,
    pub sheet: String,
}

impl Default for TableDiffOptions {
    fn default() -> Self {
        Self {
            key_column: String::new(),
            sheet: String::new(),
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TableDiffResult {
    pub output: String,
    pub total_left: usize,
    pub total_right: usize,
    pub left_only: usize,
    pub right_only: usize,
    pub changed_rows: usize,
    pub changed_fields: usize,
    pub errors: Vec<String>,
}

#[tauri::command]
pub async fn tool_table_diff(
    app: AppHandle,
    left: String,
    right: String,
    options: TableDiffOptions,
) -> Result<TableDiffResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_diff(&left, &right, &options, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

fn run_diff(
    left: &str,
    right: &str,
    options: &TableDiffOptions,
    data_dir: &Path,
) -> Result<TableDiffResult, String> {
    let left_path = PathBuf::from(left);
    let right_path = PathBuf::from(right);
    for path in [&left_path, &right_path] {
        if !path.is_file() {
            return Err(format!("请选择两个表格文件：{}", path.display()));
        }
    }
    if left_path == right_path {
        return Err("请选择两个不同的表格文件。".to_string());
    }

    let (left_headers, left_rows) = load_table(&left_path, &options.sheet)?;
    let (right_headers, right_rows) = load_table(&right_path, &options.sheet)?;
    let right_indexes = header_map(&left_headers, &right_headers)?;

    let key_index = if options.key_column.trim().is_empty() {
        0
    } else {
        let wanted = options.key_column.trim();
        left_headers
            .iter()
            .position(|value| value.trim() == wanted)
            .ok_or_else(|| format!("左表里找不到主键列：{wanted}"))?
    };

    let mut left_map = index_rows(&left_rows, key_index, "左表")?;
    let mut right_map = index_rows(&right_rows, key_index, "右表")?;

    let mut left_only_rows = Vec::new();
    let mut right_only_rows = Vec::new();
    let mut changed = Vec::new();
    let mut changed_keys = 0usize;

    for (key, row) in &left_map {
        if !right_map.contains_key(key) {
            left_only_rows.push(row.clone());
        }
    }
    for (key, row) in &right_map {
        if !left_map.contains_key(key) {
            right_only_rows.push(row.clone());
        }
    }
    let mut keys = left_map.keys().cloned().collect::<Vec<_>>();
    keys.sort();
    for key in keys {
        let Some(left_row) = left_map.remove(&key) else {
            continue;
        };
        let Some(right_row) = right_map.remove(&key) else {
            continue;
        };
        let mut row_changed = false;
        for (index, header) in left_headers.iter().enumerate() {
            if index == key_index {
                continue;
            }
            let right_index = right_indexes[index];
            let left_value = left_row.get(index).map(String::as_str).unwrap_or("").trim();
            let right_value = right_row.get(right_index).map(String::as_str).unwrap_or("").trim();
            if left_value != right_value {
                row_changed = true;
                changed.push(vec![
                    key.to_string(),
                    header.to_string(),
                    left_value.to_string(),
                    right_value.to_string(),
                ]);
            }
        }
        if row_changed {
            changed_keys += 1;
        }
    }

    let root = left_path
        .parent()
        .filter(|path| !path.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let stamp = timestamp();
    let name = format!(
        "{stamp}-表格对账-{}",
        sanitize_label(&folder_label(root))
    );
    let output_dir = create_output_dir(root, data_dir, "table-diff", &name)?;
    let target = output_dir.join(sanitize_filename("表格对账.xlsx"));

    let summary = vec![
        vec!["项目".to_string(), "数量".to_string()],
        vec!["左表行数".to_string(), left_rows.len().to_string()],
        vec!["右表行数".to_string(), right_rows.len().to_string()],
        vec!["仅左表".to_string(), left_only_rows.len().to_string()],
        vec!["仅右表".to_string(), right_only_rows.len().to_string()],
        vec!["字段不同的行".to_string(), changed_keys.to_string()],
        vec!["不同的字段".to_string(), changed.len().to_string()],
        vec!["主键列".to_string(), left_headers[key_index].to_string()],
    ];
    let mut changed_header = vec!["主键".to_string(), "字段".to_string()];
    changed_header.push("左表值".to_string());
    changed_header.push("右表值".to_string());
    let mut changed_sheet = vec![changed_header];
    changed_sheet.extend(changed.iter().cloned());

    write_xlsx_sheets(
        &target,
        &[
            ("摘要".to_string(), summary),
            ("仅左表".to_string(), with_header(&left_headers, &left_only_rows)),
            ("仅右表".to_string(), with_header(&right_headers, &right_only_rows)),
            ("字段不同".to_string(), changed_sheet),
        ],
    )?;

    Ok(TableDiffResult {
        output: target.to_string_lossy().into_owned(),
        total_left: left_rows.len(),
        total_right: right_rows.len(),
        left_only: left_only_rows.len(),
        right_only: right_only_rows.len(),
        changed_rows: changed_keys,
        changed_fields: changed.len(),
        errors: Vec::new(),
    })
}

fn load_table(path: &Path, sheet: &str) -> Result<(Vec<String>, Vec<Vec<String>>), String> {
    let (headers, rows) = match extension(path).as_str() {
        "xlsx" => {
            if sheet.trim().is_empty() {
                let rows = read_first_sheet(path)?;
                split_header(rows)
            } else {
                let sheets = read_xlsx(path, Some(sheet.trim()))?;
                let rows = sheets
                    .into_iter()
                    .next()
                    .map(|(_, rows)| rows)
                    .ok_or_else(|| "找不到工作表。".to_string())?;
                split_header(rows)
            }
        }
        "csv" => read_csv(path, EncodingChoice::Auto)?,
        _ => return Err(format!("只支持 .xlsx 或 .csv：{}", path.display())),
    };
    if headers.is_empty() {
        return Err(format!("表格没有表头：{}", path.display()));
    }
    if rows.len() > MAX_ROWS {
        return Err(format!("表格行数超过 {MAX_ROWS}，请先拆分。"));
    }
    Ok((headers, rows))
}

fn split_header(mut rows: Vec<Vec<String>>) -> (Vec<String>, Vec<Vec<String>>) {
    if rows.is_empty() {
        return (Vec::new(), Vec::new());
    }
    let header = rows.remove(0);
    (header, rows)
}

fn header_map(left: &[String], right: &[String]) -> Result<Vec<usize>, String> {
    let left = left.iter().map(|value| value.trim()).collect::<Vec<_>>();
    let right = right.iter().map(|value| value.trim()).collect::<Vec<_>>();
    let mut result = Vec::with_capacity(left.len());
    for name in &left {
        let found = right
            .iter()
            .position(|value| value == name)
            .ok_or_else(|| format!("右表缺少列：{name}"))?;
        result.push(found);
    }
    if result.len() != right.len() {
        return Err("两个表的列数不一致，请先统一列名。".to_string());
    }
    Ok(result)
}

fn index_rows(
    rows: &[Vec<String>],
    key_index: usize,
    label: &str,
) -> Result<BTreeMap<String, Vec<String>>, String> {
    let mut map = BTreeMap::new();
    let mut empty = 0usize;
    let mut duplicates = 0usize;
    for row in rows {
        let key = row.get(key_index).map(|value| value.trim()).unwrap_or("");
        if key.is_empty() {
            empty += 1;
            continue;
        }
        if map.insert(key.to_string(), row.clone()).is_some() {
            duplicates += 1;
        }
    }
    if empty > 0 || duplicates > 0 {
        return Err(format!(
            "{label}有 {empty} 行主键为空、{duplicates} 行主键重复，请先整理后再对账。"
        ));
    }
    Ok(map)
}

fn with_header(headers: &[String], rows: &[Vec<String>]) -> Vec<Vec<String>> {
    let mut table = Vec::with_capacity(rows.len() + 1);
    table.push(headers.to_vec());
    table.extend(rows.iter().cloned());
    table
}

fn timestamp() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::{header_map, index_rows};

    #[test]
    fn detects_duplicate_keys() {
        let rows = vec![
            vec!["A".to_string(), "1".to_string()],
            vec!["A".to_string(), "2".to_string()],
        ];
        assert!(index_rows(&rows, 0, "左表").is_err());
    }

    #[test]
    fn accepts_reordered_headers() {
        assert_eq!(header_map(&["a".into(), "b".into()], &["b".into(), "a".into()]).unwrap(), vec![1, 0]);
        assert!(header_map(&["a".into(), "b".into()], &["a".into(), "c".into()]).is_err());
    }
}
