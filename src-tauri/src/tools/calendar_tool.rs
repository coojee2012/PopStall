//! Turn a CSV/XLSX schedule into an iCalendar (.ics) file for Outlook or system calendars.
//! Dates, times and text are local; nothing is uploaded.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use chrono::{DateTime, NaiveDate, NaiveDateTime, TimeZone, Utc};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use super::csv_tool::{EncodingChoice, read_csv};
use super::fsutil::{
    collect_files, create_output_dir, extension, folder_label, sanitize_filename, sanitize_label,
    unique_target,
};
use super::xlsx_tool::read_xlsx;

const MAX_ROWS: usize = 2000;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CalendarOptions {
    pub encoding: String,
    pub sheet: String,
    pub title_column: String,
    pub start_column: String,
    pub end_column: String,
    pub all_day: bool,
}

impl Default for CalendarOptions {
    fn default() -> Self {
        Self {
            encoding: "auto".to_string(),
            sheet: String::new(),
            title_column: String::new(),
            start_column: String::new(),
            end_column: String::new(),
            all_day: false,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarOutput {
    pub name: String,
    pub output: String,
    pub events: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarResult {
    pub output: String,
    pub files: u32,
    pub outputs: Vec<CalendarOutput>,
    pub errors: Vec<String>,
}

#[tauri::command]
pub async fn tool_calendar_ics(
    app: AppHandle,
    input: String,
    options: CalendarOptions,
) -> Result<CalendarResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_ics(&input, &options, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

fn run_ics(input: &str, options: &CalendarOptions, data_dir: &Path) -> Result<CalendarResult, String> {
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

    let stamp = timestamp();
    let name = format!("{stamp}-日历-{}", sanitize_label(&folder_label(&root)));
    let output_dir = create_output_dir(&root, data_dir, "calendar-tool", &name)?;
    let mut outputs = Vec::new();
    let mut errors = Vec::new();

    for path in &sources {
        let rows = if extension(path) == "csv" {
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
        let rows = match rows {
            Ok(rows) => rows,
            Err(err) => {
                errors.push(format!("{}：{err}", path.display()));
                continue;
            }
        };
        if rows.len() < 2 {
            errors.push(format!("{}：没有数据行。", path.display()));
            continue;
        }

        let header = &rows[0];
        let title_index = resolve(header, &options.title_column, 0);
        let start_index = resolve(header, &options.start_column, 1);
        let end_index = resolve(header, &options.end_column, 2);
        let mut events = Vec::new();
        for row in rows.iter().skip(1).take(MAX_ROWS) {
            let title = cell(row, title_index).trim().to_string();
            if title.is_empty() {
                continue;
            }
            let start_raw = cell(row, start_index);
            let end_raw = cell(row, end_index);
            let Ok(start) = parse_time(start_raw) else {
                errors.push(format!("{}：无法识别开始时间「{}」。", path.display(), start_raw.trim()));
                continue;
            };
            let end = if end_raw.trim().is_empty() {
                None
            } else {
                match parse_time(end_raw) {
                    Ok(value) => Some(value),
                    Err(_) => {
                        errors.push(format!("{}：无法识别结束时间「{}」。", path.display(), end_raw.trim()));
                        None
                    }
                }
            };
            events.push((title, start, end));
        }
        if events.is_empty() {
            errors.push(format!("{}：没有可生成的有效日程。", path.display()));
            continue;
        }

        let stem = path
            .file_stem()
            .and_then(|value| value.to_str())
            .unwrap_or("calendar");
        let file_name = sanitize_filename(&format!("{stem}.ics"));
        let target = unique_target(&output_dir, Path::new(&file_name));
        let body = render_ics(&events, options.all_day);
        if let Err(err) = fs::write(&target, body.as_bytes()) {
            errors.push(format!("{file_name}：{err}"));
            continue;
        }
        outputs.push(CalendarOutput {
            name: file_name,
            output: target.to_string_lossy().into_owned(),
            events: events.len() as u32,
        });
    }

    Ok(CalendarResult {
        output: output_dir.to_string_lossy().into_owned(),
        files: sources.len() as u32,
        outputs,
        errors,
    })
}

fn cell(row: &[String], index: usize) -> &str {
    row.get(index).map(String::as_str).unwrap_or("")
}

fn resolve(header: &[String], requested: &str, fallback: usize) -> usize {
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

enum ParsedTime {
    Date(NaiveDate),
    DateTime(NaiveDateTime),
}

fn parse_time(value: &str) -> Result<ParsedTime, String> {
    let value = value.trim();
    if value.is_empty() {
        return Err("时间为空".to_string());
    }
    let compact = value.replace(['/', '年', '月'], "-").replace('日', "").replace('时', ":").replace('分', "");
    let compact = compact.trim();
    if let Ok(date) = NaiveDate::parse_from_str(compact, "%Y-%m-%d") {
        return Ok(ParsedTime::Date(date));
    }
    let normalized = if compact.len() == 10 {
        format!("{compact}T00:00")
    } else {
        compact.replacen(' ', "T", 1)
    };
    if let Ok(date_time) = NaiveDateTime::parse_from_str(&normalized, "%Y-%m-%dT%H:%M") {
        return Ok(ParsedTime::DateTime(date_time));
    }
    if let Ok(date_time) = NaiveDateTime::parse_from_str(&normalized, "%Y-%m-%dT%H:%M:%S") {
        return Ok(ParsedTime::DateTime(date_time));
    }
    Err("无法识别的时间".to_string())
}

fn ics_escape(value: &str) -> String {
    value
        .replace('\\', "\\\\")
        .replace(';', "\\;")
        .replace(',', "\\,")
        .replace("\r\n", "\\n")
        .replace('\n', "\\n")
}

fn ics_stamp(value: &ParsedTime, all_day: bool) -> String {
    match value {
        ParsedTime::Date(date) => date.format("%Y%m%d").to_string(),
        ParsedTime::DateTime(date_time) => {
            if all_day {
                date_time.date().format("%Y%m%d").to_string()
            } else {
                date_time.format("%Y%m%dT%H%M%S").to_string()
            }
        }
    }
}

fn ics_value_type(value: &ParsedTime, all_day: bool) -> &'static str {
    if all_day || matches!(value, ParsedTime::Date(_)) {
        "DATE"
    } else {
        "DATE-TIME"
    }
}

fn render_ics(events: &[(String, ParsedTime, Option<ParsedTime>)], all_day: bool) -> String {
    let now: DateTime<Utc> = Utc.timestamp_opt(timestamp() as i64 / 1000, 0).unwrap();
    let mut out = String::from("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//PopStall//Calendar//CN\r\nCALSCALE:GREGORIAN\r\n");
    for (index, (title, start, end)) in events.iter().enumerate() {
        out.push_str("BEGIN:VEVENT\r\n");
        out.push_str(&format!("UID:popstall-{}-{index}@local\r\n", now.format("%Y%m%dT%H%M%S")));
        out.push_str(&format!("DTSTAMP:{}\r\n", now.format("%Y%m%dT%H%M%SZ")));
        out.push_str(&format!("DTSTART;VALUE={}:{}\r\n", ics_value_type(start, all_day), ics_stamp(start, all_day)));
        if let Some(end) = end {
            out.push_str(&format!("DTEND;VALUE={}:{}\r\n", ics_value_type(end, all_day), ics_stamp(end, all_day)));
        }
        out.push_str(&format!("SUMMARY:{}\r\n", ics_escape(title)));
        out.push_str("END:VEVENT\r\n");
    }
    out.push_str("END:VCALENDAR\r\n");
    out
}

fn timestamp() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::{ics_escape, parse_time};

    #[test]
    fn parses_dates_and_date_times() {
        assert!(parse_time("2026-12-20").is_ok());
        assert!(parse_time("2026/12/20 09:30").is_ok());
        assert!(parse_time("not a date").is_err());
    }

    #[test]
    fn escapes_ics_text() {
        assert_eq!(ics_escape("会议, 重要; 备注"), "会议\\, 重要\\; 备注");
    }
}
