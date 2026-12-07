//! Similar image finder: group visually similar photos with a 64-bit dHash,
//! then move selected near-duplicates into the in-app trash folder.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, Manager};

use super::fsutil::{collect_files, folder_label, is_image, move_paths_to_trash, relative_path};

const MAX_IMAGES: usize = 600;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SimilarFile {
    pub path: String,
    pub bytes: u64,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SimilarGroup {
    pub key: String,
    pub wasted_bytes: u64,
    pub files: Vec<SimilarFile>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SimilarScan {
    pub root: String,
    pub label: String,
    pub scanned: usize,
    pub skipped: usize,
    pub group_count: usize,
    pub similar_count: usize,
    pub wasted_bytes: u64,
    pub groups: Vec<SimilarGroup>,
    pub truncated: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SimilarRemoveResult {
    pub moved: usize,
    pub trash: String,
    pub files: Vec<String>,
    pub errors: Vec<String>,
}

struct HashedFile {
    relative: String,
    bytes: u64,
    width: u32,
    height: u32,
    hash: u64,
}

#[tauri::command]
pub async fn tool_similar_scan(input: String, threshold: u32) -> Result<SimilarScan, String> {
    if !(1..=16).contains(&threshold) {
        return Err("相似度阈值需要在 1 到 16 之间".to_string());
    }
    tokio::task::spawn_blocking(move || run_scan(&input, threshold))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn tool_similar_remove(
    app: AppHandle,
    input: String,
    paths: Vec<String>,
) -> Result<SimilarRemoveResult, String> {
    if paths.is_empty() {
        return Err("没有选择要移走的相似图片".to_string());
    }
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_remove(&input, &paths, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

fn run_scan(input: &str, threshold: u32) -> Result<SimilarScan, String> {
    let root = PathBuf::from(input);
    if !root.exists() {
        return Err(format!("输入不存在：{input}"));
    }
    if !root.is_dir() {
        return Err("无法读取文件夹：输入不是文件夹".to_string());
    }

    let all_images = collect_files(&root)?
        .into_iter()
        .filter(|path| is_image(path))
        .collect::<Vec<_>>();
    let truncated = all_images.len() > MAX_IMAGES;
    let mut hashed = Vec::new();
    let mut skipped = 0usize;
    for path in all_images.into_iter().take(MAX_IMAGES) {
        match hash_image(&root, &path) {
            Ok(file) => hashed.push(file),
            Err(_) => skipped += 1,
        }
    }

    let mut parents = (0..hashed.len()).collect::<Vec<_>>();
    for left in 0..hashed.len() {
        for right in (left + 1)..hashed.len() {
            if !aspect_close(&hashed[left], &hashed[right]) {
                continue;
            }
            if (hashed[left].hash ^ hashed[right].hash).count_ones() <= threshold {
                union(&mut parents, left, right);
            }
        }
    }

    let mut buckets: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
    for index in 0..hashed.len() {
        let root = find(&mut parents, index);
        buckets.entry(root).or_default().push(index);
    }

    let mut groups = Vec::new();
    let mut similar_count = 0usize;
    let mut wasted_bytes = 0u64;
    for indexes in buckets.into_values() {
        if indexes.len() < 2 {
            continue;
        }
        let mut members = indexes
            .into_iter()
            .map(|index| &hashed[index])
            .collect::<Vec<_>>();
        members.sort_by(|left, right| {
            let left_pixels = u64::from(left.width) * u64::from(left.height);
            let right_pixels = u64::from(right.width) * u64::from(right.height);
            right_pixels
                .cmp(&left_pixels)
                .then_with(|| right.bytes.cmp(&left.bytes))
                .then_with(|| left.relative.cmp(&right.relative))
        });
        let group_wasted = members.iter().skip(1).map(|file| file.bytes).sum::<u64>();
        similar_count += members.len() - 1;
        wasted_bytes = wasted_bytes.saturating_add(group_wasted);
        groups.push(SimilarGroup {
            key: format!("{:016x}", members[0].hash),
            wasted_bytes: group_wasted,
            files: members
                .into_iter()
                .map(|file| SimilarFile {
                    path: file.relative.clone(),
                    bytes: file.bytes,
                    width: file.width,
                    height: file.height,
                })
                .collect(),
        });
    }
    groups.sort_by(|left, right| {
        right
            .wasted_bytes
            .cmp(&left.wasted_bytes)
            .then_with(|| left.key.cmp(&right.key))
    });

    Ok(SimilarScan {
        root: root.to_string_lossy().into_owned(),
        label: folder_label(&root),
        scanned: hashed.len(),
        skipped,
        group_count: groups.len(),
        similar_count,
        wasted_bytes,
        groups,
        truncated,
    })
}

fn run_remove(
    input: &str,
    paths: &[String],
    data_dir: &Path,
) -> Result<SimilarRemoveResult, String> {
    let moved = move_paths_to_trash(&PathBuf::from(input), paths, data_dir, "similar-trash")?;
    Ok(SimilarRemoveResult {
        moved: moved.moved.len(),
        trash: moved.trash,
        files: moved.moved,
        errors: moved.errors,
    })
}

fn hash_image(root: &Path, path: &Path) -> Result<HashedFile, String> {
    let image = image::ImageReader::open(path)
        .map_err(|err| err.to_string())?
        .decode()
        .map_err(|err| err.to_string())?;
    let width = image.width();
    let height = image.height();
    if width < 9 || height < 8 {
        return Err("图片太小".to_string());
    }
    let gray = image
        .resize_exact(9, 8, image::imageops::FilterType::Triangle)
        .to_luma8();
    let mut hash = 0u64;
    let mut bit = 0u32;
    for y in 0..8 {
        for x in 0..8 {
            let left = gray.get_pixel(x, y)[0];
            let right = gray.get_pixel(x + 1, y)[0];
            if left > right {
                hash |= 1u64 << bit;
            }
            bit += 1;
        }
    }
    let bytes = fs::metadata(path)
        .map(|metadata| metadata.len())
        .unwrap_or(0);
    Ok(HashedFile {
        relative: relative_path(root, path),
        bytes,
        width,
        height,
        hash,
    })
}

fn aspect_close(left: &HashedFile, right: &HashedFile) -> bool {
    let left_ratio = f64::from(left.width) / f64::from(left.height.max(1));
    let right_ratio = f64::from(right.width) / f64::from(right.height.max(1));
    let largest = left_ratio.max(right_ratio).max(1.0);
    (left_ratio - right_ratio).abs() / largest <= 0.12
}

fn find(parents: &mut [usize], index: usize) -> usize {
    if parents[index] != index {
        parents[index] = find(parents, parents[index]);
    }
    parents[index]
}

fn union(parents: &mut [usize], left: usize, right: usize) {
    let left_root = find(parents, left);
    let right_root = find(parents, right);
    if left_root != right_root {
        parents[right_root] = left_root;
    }
}

#[cfg(test)]
mod tests {
    use super::{run_remove, run_scan};
    use std::fs;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(name: &str) -> PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!("popstall-similar-{name}-{stamp}"));
        fs::create_dir_all(&path).unwrap();
        path
    }

    fn gradient(path: &PathBuf, reverse: bool) {
        let image = image::RgbaImage::from_fn(64, 64, |x, _| {
            let value = if reverse {
                255 - (x * 4).min(255) as u8
            } else {
                (x * 4).min(255) as u8
            };
            image::Rgba([value, value, value, 255])
        });
        image.save(path).unwrap();
    }

    #[test]
    fn groups_visually_similar_images_and_moves_selected_copy() {
        let root = temp_dir("root");
        let data = temp_dir("data");
        gradient(&root.join("a.png"), false);
        gradient(&root.join("b.png"), false);
        gradient(&root.join("c.png"), true);

        let scan = run_scan(root.to_str().unwrap(), 4).unwrap();
        assert_eq!(scan.scanned, 3);
        assert_eq!(scan.group_count, 1);
        assert_eq!(scan.similar_count, 1);
        assert_eq!(scan.groups[0].files.len(), 2);
        assert_eq!(scan.groups[0].files[0].path, "a.png");

        let moved = run_remove(root.to_str().unwrap(), &["b.png".to_string()], &data).unwrap();
        assert_eq!(moved.moved, 1);
        assert!(root.join("a.png").exists());
        assert!(!root.join("b.png").exists());
        assert!(PathBuf::from(moved.trash).join("b.png").exists());
    }
}
