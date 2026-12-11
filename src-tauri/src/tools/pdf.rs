//! Local PDF toolbox: merge PDFs, split by page ranges, and turn images into
//! a PDF. Everything is processed in memory or in a temporary output folder.

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use lopdf::content::{Content, Operation};
use lopdf::{Dictionary, Document, Object, Stream, dictionary, xobject};
use serde::Serialize;
use tauri::{AppHandle, Manager};

use super::fsutil::{
    collect_files, create_output_dir, extension, folder_label, is_image, sanitize_filename,
    sanitize_label, unique_target,
};

const MAX_PDF_INPUTS: usize = 200;
const MAX_IMAGE_INPUTS: usize = 500;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfMergeResult {
    pub output: String,
    pub pages: u32,
    pub inputs: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfSplitOutput {
    pub name: String,
    pub output: String,
    pub pages: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfSplitResult {
    pub output: String,
    pub outputs: Vec<PdfSplitOutput>,
    pub pages: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfImagesResult {
    pub output: String,
    pub pages: u32,
    pub skipped: usize,
    pub errors: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfOrganizeResult {
    pub output: String,
    pub pages: u32,
    pub source_pages: u32,
}

#[tauri::command]
pub async fn tool_pdf_merge(
    app: AppHandle,
    inputs: Vec<String>,
    output: Option<String>,
) -> Result<PdfMergeResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_merge(&inputs, output.as_deref(), &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn tool_pdf_split(
    app: AppHandle,
    input: String,
    ranges: String,
) -> Result<PdfSplitResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_split(&input, &ranges, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn tool_pdf_images(
    app: AppHandle,
    inputs: Vec<String>,
) -> Result<PdfImagesResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_images(&inputs, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn tool_pdf_organize(
    app: AppHandle,
    input: String,
    pages: String,
    rotate: i32,
) -> Result<PdfOrganizeResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_organize(&input, &pages, rotate, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

fn run_merge(
    inputs: &[String],
    output: Option<&str>,
    data_dir: &Path,
) -> Result<PdfMergeResult, String> {
    let files = expand_pdf_inputs(inputs)?;
    let first = files
        .first()
        .ok_or_else(|| "至少选择两个 PDF 文件".to_string())?;
    let output = match output.filter(|value| !value.trim().is_empty()) {
        Some(path) => PathBuf::from(path),
        None => {
            let root = first
                .parent()
                .filter(|path| !path.as_os_str().is_empty())
                .unwrap_or_else(|| Path::new("."));
            let stamp = timestamp();
            let name = format!("{stamp}-PDF合并-{}", sanitize_label(&folder_label(root)));
            let dir = create_output_dir(root, data_dir, "pdf-merge", &name)?;
            unique_target(&dir, Path::new("合并结果.pdf"))
        }
    };
    if let Some(parent) = output.parent() {
        fs::create_dir_all(parent).map_err(|err| format!("无法创建输出目录：{err}"))?;
    }

    let mut merged = Document::with_version("1.5");
    let mut page_dicts: Vec<Dictionary> = Vec::new();
    let mut next_id = 1u32;

    for file in &files {
        let mut doc = Document::load(file)
            .map_err(|err| format!("无法读取 PDF {}：{err}", file.display()))?;
        doc.renumber_objects_with(next_id);
        next_id = doc.max_id.saturating_add(1);
        for (id, object) in &doc.objects {
            match object.type_name().unwrap_or(b"") {
                b"Catalog" | b"Pages" | b"Page" | b"Outlines" | b"Outline" => continue,
                _ => {}
            }
            merged.objects.insert(*id, object.clone());
            merged.max_id = merged.max_id.max(id.0);
        }
        for page_id in doc.get_pages().into_values() {
            let mut page = doc
                .get_object(page_id)
                .and_then(Object::as_dict)
                .map_err(|err| format!("无法读取 PDF 页面：{err}"))?
                .clone();
            page.remove(b"Parent");
            page_dicts.push(page);
        }
    }

    if page_dicts.is_empty() {
        return Err("这些 PDF 没有可合并的页面。".to_string());
    }

    let pages_id = merged.new_object_id();
    let mut page_ids = Vec::with_capacity(page_dicts.len());
    for mut page in page_dicts {
        page.set("Parent", Object::Reference(pages_id));
        page_ids.push(merged.add_object(page));
    }
    let page_count = page_ids.len() as u32;
    let pages_dict = dictionary! {
        "Type" => "Pages",
        "Count" => page_count,
        "Kids" => page_ids.into_iter().map(Object::Reference).collect::<Vec<_>>(),
    };
    merged
        .objects
        .insert(pages_id, Object::Dictionary(pages_dict));
    let catalog_id = merged.add_object(dictionary! {
        "Type" => "Catalog",
        "Pages" => pages_id,
    });
    merged.trailer.set("Root", catalog_id);
    merged.compress();
    merged
        .save(&output)
        .map_err(|err| format!("无法保存合并后的 PDF：{err}"))?;

    Ok(PdfMergeResult {
        output: output.to_string_lossy().into_owned(),
        pages: page_count,
        inputs: files.len(),
    })
}

fn run_split(input: &str, ranges: &str, data_dir: &Path) -> Result<PdfSplitResult, String> {
    let source = PathBuf::from(input);
    if !source.is_file() {
        return Err("请选择一个 PDF 文件。".to_string());
    }
    if extension(&source) != "pdf" {
        return Err("只能拆分 PDF 文件。".to_string());
    }
    let bytes = fs::read(&source).map_err(|err| format!("无法读取 PDF：{err}"))?;
    let probe = Document::load_mem(&bytes).map_err(|err| format!("无法读取 PDF：{err}"))?;
    let total = probe.get_pages().len() as u32;
    if total == 0 {
        return Err("这个 PDF 没有可读取的页面。".to_string());
    }
    let ranges = parse_ranges(ranges, total)?;
    let stem = source
        .file_stem()
        .and_then(|value| value.to_str())
        .filter(|value| !value.is_empty())
        .unwrap_or("document");
    let root = source
        .parent()
        .filter(|path| !path.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let stamp = timestamp();
    let name = format!("{stamp}-PDF拆分-{}", sanitize_label(stem));
    let output_dir = create_output_dir(root, data_dir, "pdf-split", &name)?;

    let mut outputs = Vec::with_capacity(ranges.len());
    let mut selected_pages = 0u32;
    for (start, end) in ranges {
        let mut doc = Document::load_mem(&bytes).map_err(|err| format!("无法读取 PDF：{err}"))?;
        let all_pages = doc.get_pages().keys().copied().collect::<Vec<_>>();
        let keep = (start..=end).collect::<BTreeSet<_>>();
        let remove = all_pages
            .into_iter()
            .filter(|page| !keep.contains(page))
            .collect::<Vec<_>>();
        if !remove.is_empty() {
            doc.delete_pages(&remove);
        }
        doc.compress();
        let file_name = sanitize_filename(&format!("{stem}-{start}-{end}.pdf"));
        let target = unique_target(&output_dir, Path::new(&file_name));
        doc.save(&target)
            .map_err(|err| format!("无法保存拆分后的 PDF：{err}"))?;
        let pages = end - start + 1;
        selected_pages += pages;
        outputs.push(PdfSplitOutput {
            name: file_name,
            output: target.to_string_lossy().into_owned(),
            pages,
        });
    }

    Ok(PdfSplitResult {
        output: output_dir.to_string_lossy().into_owned(),
        outputs,
        pages: selected_pages,
    })
}

fn run_organize(
    input: &str,
    pages: &str,
    rotate: i32,
    data_dir: &Path,
) -> Result<PdfOrganizeResult, String> {
    let source = PathBuf::from(input);
    if !source.is_file() || extension(&source) != "pdf" {
        return Err("请选择一个 PDF 文件。".to_string());
    }
    if !matches!(rotate, 0 | 90 | 180 | 270) {
        return Err("旋转角度只能是 0、90、180 或 270。".to_string());
    }

    let mut doc = Document::load(&source).map_err(|err| format!("无法读取 PDF：{err}"))?;
    let page_map = doc.get_pages();
    let total = page_map.len() as u32;
    if total == 0 {
        return Err("这个 PDF 没有可读取的页面。".to_string());
    }
    let selected = parse_page_list(pages, total)?;
    if selected.is_empty() {
        return Err("请填写要保留的页码。".to_string());
    }

    let pages_id = doc.new_object_id();
    let mut kids = Vec::with_capacity(selected.len());
    for page_number in &selected {
        let page_id = *page_map
            .get(page_number)
            .ok_or_else(|| format!("页码超出范围：{page_number}"))?;
        let page = doc
            .get_object_mut(page_id)
            .and_then(Object::as_dict_mut)
            .map_err(|err| format!("无法读取 PDF 页面：{err}"))?;
        page.set("Parent", Object::Reference(pages_id));
        if rotate != 0 {
            let current = page
                .get(b"Rotate")
                .ok()
                .and_then(|value| value.as_i64().ok())
                .unwrap_or(0);
            let next = ((current as i32 + rotate).rem_euclid(360)) as i64;
            page.set("Rotate", next);
        }
        kids.push(Object::Reference(page_id));
    }

    let pages_dict = dictionary! {
        "Type" => "Pages",
        "Count" => kids.len() as u32,
        "Kids" => kids,
    };
    doc.objects.insert(pages_id, Object::Dictionary(pages_dict));
    let catalog_id = doc.add_object(dictionary! {
        "Type" => "Catalog",
        "Pages" => pages_id,
    });
    doc.trailer.set("Root", catalog_id);
    doc.prune_objects();
    doc.compress();

    let stem = source
        .file_stem()
        .and_then(|value| value.to_str())
        .filter(|value| !value.is_empty())
        .unwrap_or("document");
    let root = source
        .parent()
        .filter(|path| !path.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let stamp = timestamp();
    let name = format!("{stamp}-PDF整理-{}", sanitize_label(stem));
    let output_dir = create_output_dir(root, data_dir, "pdf-organize", &name)?;
    let output = unique_target(
        &output_dir,
        Path::new(&sanitize_filename(&format!("{stem}-organized.pdf"))),
    );
    doc.save(&output)
        .map_err(|err| format!("无法保存整理后的 PDF：{err}"))?;

    Ok(PdfOrganizeResult {
        output: output.to_string_lossy().into_owned(),
        pages: selected.len() as u32,
        source_pages: total,
    })
}

fn run_images(inputs: &[String], data_dir: &Path) -> Result<PdfImagesResult, String> {
    let files = expand_image_inputs(inputs)?;
    if files.is_empty() {
        return Err("没有找到可转换的图片。".to_string());
    }
    let first = &files[0];
    let root = first
        .parent()
        .filter(|path| !path.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let stamp = timestamp();
    let name = format!("{stamp}-图片转PDF-{}", sanitize_label(&folder_label(root)));
    let output_dir = create_output_dir(root, data_dir, "pdf-images", &name)?;
    let output = unique_target(&output_dir, Path::new("图片合集.pdf"));

    let mut doc = Document::with_version("1.5");
    let pages_id = doc.new_object_id();
    let mut page_ids = Vec::new();
    let mut skipped = 0usize;
    let mut errors = Vec::new();

    for file in files {
        match add_image_page(&mut doc, &file, pages_id) {
            Ok(page_id) => page_ids.push(page_id),
            Err(err) => {
                skipped += 1;
                if errors.len() < 12 {
                    errors.push(format!("{}：{err}", file.display()));
                }
            }
        }
    }
    if page_ids.is_empty() {
        return Err("没有图片能放进 PDF本草。".to_string());
    }

    let pages_dict = dictionary! {
        "Type" => "Pages",
        "Count" => page_ids.len() as u32,
        "Kids" => page_ids.iter().copied().map(Object::Reference).collect::<Vec<_>>(),
    };
    doc.objects.insert(pages_id, Object::Dictionary(pages_dict));
    let catalog_id = doc.add_object(dictionary! {
        "Type" => "Catalog",
        "Pages" => pages_id,
    });
    doc.trailer.set("Root", catalog_id);
    doc.compress();
    doc.save(&output)
        .map_err(|err| format!("无法保存图片 PDF：{err}"))?;

    Ok(PdfImagesResult {
        output: output.to_string_lossy().into_owned(),
        pages: page_ids.len() as u32,
        skipped,
        errors,
    })
}

pub(crate) fn add_image_page(
    doc: &mut Document,
    file: &Path,
    pages_id: lopdf::ObjectId,
) -> Result<lopdf::ObjectId, String> {
    let (width, height) =
        image::image_dimensions(file).map_err(|err| format!("无法读取图片尺寸：{err}"))?;
    let image = xobject::image(file).map_err(|err| format!("无法嵌入图片：{err}"))?;
    let image_id = doc.add_object(image);
    let image_name = format!("X{}", image_id.0);
    let content = Content {
        operations: vec![
            Operation::new("q", vec![]),
            Operation::new(
                "cm",
                vec![
                    width.into(),
                    0.into(),
                    0.into(),
                    height.into(),
                    0.into(),
                    0.into(),
                ],
            ),
            Operation::new("Do", vec![Object::Name(image_name.as_bytes().to_vec())]),
            Operation::new("Q", vec![]),
        ],
    };
    let encoded = content
        .encode()
        .map_err(|err| format!("无法生成 PDF 内容：{err}"))?;
    let content_id = doc.add_object(Stream::new(dictionary! {}, encoded));
    let page_id = doc.add_object(dictionary! {
        "Type" => "Page",
        "Parent" => Object::Reference(pages_id),
        "Contents" => content_id,
        "MediaBox" => vec![0.into(), 0.into(), width.into(), height.into()],
    });
    doc.add_xobject(page_id, image_name.as_bytes(), image_id)
        .map_err(|err| format!("无法给 PDF 页面添加图片：{err}"))?;
    Ok(page_id)
}

fn expand_pdf_inputs(inputs: &[String]) -> Result<Vec<PathBuf>, String> {
    let mut files = Vec::new();
    let mut seen = BTreeSet::new();
    for input in inputs {
        let path = PathBuf::from(input);
        if path.is_dir() {
            for file in collect_files(&path)? {
                if extension(&file) == "pdf" {
                    push_unique(&mut files, &mut seen, file);
                }
            }
        } else if path.is_file() {
            if extension(&path) != "pdf" {
                return Err(format!("不是 PDF 文件：{input}"));
            }
            push_unique(&mut files, &mut seen, path);
        } else {
            return Err(format!("输入不存在：{input}"));
        }
    }
    files.truncate(MAX_PDF_INPUTS);
    if files.len() < 2 {
        return Err("至少选择两个 PDF 文件。".to_string());
    }
    Ok(files)
}

fn expand_image_inputs(inputs: &[String]) -> Result<Vec<PathBuf>, String> {
    let mut files = Vec::new();
    let mut seen = BTreeSet::new();
    for input in inputs {
        let path = PathBuf::from(input);
        if path.is_dir() {
            for file in collect_files(&path)? {
                if is_image(&file) {
                    push_unique(&mut files, &mut seen, file);
                }
            }
        } else if path.is_file() {
            if !is_image(&path) {
                return Err(format!("不是支持的图片：{input}"));
            }
            push_unique(&mut files, &mut seen, path);
        } else {
            return Err(format!("输入不存在：{input}"));
        }
    }
    files.truncate(MAX_IMAGE_INPUTS);
    Ok(files)
}

fn push_unique(files: &mut Vec<PathBuf>, seen: &mut BTreeSet<PathBuf>, path: PathBuf) {
    let key = fs::canonicalize(&path).unwrap_or(path.clone());
    if seen.insert(key) {
        files.push(path);
    }
}

fn parse_ranges(input: &str, total: u32) -> Result<Vec<(u32, u32)>, String> {
    let trimmed = input
        .trim()
        .trim_matches(|character: char| character == ',' || character == '，');
    if trimmed.is_empty() {
        return Ok((1..=total).map(|page| (page, page)).collect());
    }
    let mut ranges = Vec::new();
    for token in trimmed
        .split(|character: char| character == ',' || character == '，' || character.is_whitespace())
    {
        let token = token.trim();
        if token.is_empty() {
            continue;
        }
        let (start, end) = match token.split_once('-') {
            Some((start, end)) => (start.trim(), end.trim()),
            None => (token, token),
        };
        let start = start
            .parse::<u32>()
            .map_err(|_| format!("页码格式不对：{token}"))?;
        let end = end
            .parse::<u32>()
            .map_err(|_| format!("页码格式不对：{token}"))?;
        if start == 0 || end == 0 || start > end {
            return Err(format!("页码范围不对：{token}"));
        }
        if end > total {
            return Err(format!("页码超出范围：{token}（共 {total} 页）"));
        }
        ranges.push((start, end));
    }
    if ranges.is_empty() {
        return Err("请填写要拆分的页码，例如 1-3,5,8".to_string());
    }
    ranges.sort_unstable();
    ranges.dedup();
    Ok(ranges)
}

fn parse_page_list(input: &str, total: u32) -> Result<Vec<u32>, String> {
    let trimmed = input
        .trim()
        .trim_matches(|character: char| character == ',' || character == '，');
    if trimmed.is_empty() {
        return Ok((1..=total).collect());
    }
    let mut pages = Vec::new();
    let mut seen = BTreeSet::new();
    for token in trimmed
        .split(|character: char| character == ',' || character == '，' || character.is_whitespace())
    {
        let token = token.trim();
        if token.is_empty() {
            continue;
        }
        let (start, end) = match token.split_once('-') {
            Some((start, end)) => (start.trim(), end.trim()),
            None => (token, token),
        };
        let start = start
            .parse::<u32>()
            .map_err(|_| format!("页码格式不对：{token}"))?;
        let end = end
            .parse::<u32>()
            .map_err(|_| format!("页码格式不对：{token}"))?;
        if start == 0 || end == 0 || start > end {
            return Err(format!("页码范围不对：{token}"));
        }
        if end > total {
            return Err(format!("页码超出范围：{token}（共 {total} 页）"));
        }
        for page in start..=end {
            if !seen.insert(page) {
                return Err(format!("页码重复：{page}"));
            }
            pages.push(page);
        }
    }
    Ok(pages)
}

fn timestamp() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::{parse_page_list, parse_ranges, run_images, run_merge, run_organize, run_split};
    use std::fs;
    use std::path::{Path, PathBuf};
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(name: &str) -> PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!("popstall-pdf-{name}-{stamp}"));
        fs::create_dir_all(&path).unwrap();
        path
    }

    fn png(path: &Path, color: [u8; 4]) {
        image::RgbaImage::from_pixel(12, 10, image::Rgba(color))
            .save(path)
            .unwrap();
    }

    #[test]
    fn parses_page_ranges_and_defaults_to_all_pages() {
        assert_eq!(parse_ranges("1-2,4", 5).unwrap(), vec![(1, 2), (4, 4)]);
        assert_eq!(parse_ranges("", 3).unwrap(), vec![(1, 1), (2, 2), (3, 3)]);
        assert!(parse_ranges("0-2", 5).is_err());
        assert!(parse_ranges("4-9", 5).is_err());
    }

    #[test]
    fn parses_ordered_page_lists() {
        assert_eq!(parse_page_list("3,1,2", 3).unwrap(), vec![3, 1, 2]);
        assert_eq!(parse_page_list("2-4,1", 4).unwrap(), vec![2, 3, 4, 1]);
        assert_eq!(parse_page_list("", 3).unwrap(), vec![1, 2, 3]);
        assert!(parse_page_list("1,1", 3).is_err());
        assert!(parse_page_list("0,1", 3).is_err());
        assert!(parse_page_list("1,4", 3).is_err());
    }

    #[test]
    fn organizes_pages_and_rotates() {
        let root = temp_dir("organize");
        let data = temp_dir("data");
        for (name, tone) in [("a.png", 10), ("b.png", 80), ("c.png", 160)] {
            png(&root.join(name), [tone, tone, tone, 255]);
        }
        let images = run_images(&[root.to_string_lossy().into_owned()], &data).unwrap();
        let organized = run_organize(&images.output, "3,1", 90, &data).unwrap();
        assert_eq!(organized.source_pages, 3);
        assert_eq!(organized.pages, 2);

        let doc = lopdf::Document::load(&organized.output).unwrap();
        let pages = doc.get_pages();
        assert_eq!(pages.len(), 2);
        let first = pages.into_values().next().unwrap();
        let page = doc.get_object(first).unwrap().as_dict().unwrap();
        assert_eq!(page.get(b"Rotate").unwrap().as_i64().unwrap(), 90);
    }

    #[test]
    fn images_become_a_pdf() {
        let root = temp_dir("images");
        let data = temp_dir("data");
        png(&root.join("a.png"), [20, 30, 40, 255]);
        png(&root.join("b.png"), [50, 60, 70, 255]);
        let result = run_images(&[root.to_string_lossy().into_owned()], &data).unwrap();
        assert_eq!(result.pages, 2);
        let bytes = fs::read(&result.output).unwrap();
        assert!(bytes.starts_with(b"%PDF"));
        let doc = lopdf::Document::load(&result.output).unwrap();
        assert_eq!(doc.get_pages().len(), 2);
    }

    #[test]
    fn merges_and_splits_pdfs() {
        let root = temp_dir("merge");
        let data = temp_dir("data");
        png(&root.join("one.png"), [10, 10, 10, 255]);
        png(&root.join("two.png"), [200, 200, 200, 255]);
        let one = run_images(
            &[root.join("one.png").to_string_lossy().into_owned()],
            &data,
        )
        .unwrap();
        let two = run_images(
            &[root.join("two.png").to_string_lossy().into_owned()],
            &data,
        )
        .unwrap();
        let merged = run_merge(
            &[one.output.clone(), two.output.clone()],
            Some(root.join("merged.pdf").to_string_lossy().as_ref()),
            &data,
        )
        .unwrap();
        assert_eq!(merged.pages, 2);
        let split = run_split(&merged.output, "1,2", &data).unwrap();
        assert_eq!(split.pages, 2);
        assert_eq!(split.outputs.len(), 2);
        assert!(
            split
                .outputs
                .iter()
                .all(|item| Path::new(&item.output).exists())
        );
    }
}
