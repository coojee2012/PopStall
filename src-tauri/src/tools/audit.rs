//! Local share audit: scan a folder for private metadata / risk markers,
//! write a cleaned copy plus a BLAKE3 manifest, and verify a folder against
//! that manifest. Everything stays on the device.

use std::fs::{self, File};
use std::io::{BufReader, Read};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use super::fsutil::{
    collect_files, digest_file, extension, folder_label, is_image, relative_path, safe_relative,
    sanitize_label,
};

const MAX_SCAN_FILES: usize = 300;
const MAX_XMP_SCAN_BYTES: u64 = 2 * 1024 * 1024;
const LARGE_FILE_BYTES: u64 = 20 * 1024 * 1024;
const MANIFEST_VERSION: u32 = 1;
const MANIFEST_NAME: &str = "manifest.json";

const SENSITIVE_MARKERS: &[&str] = &[
    "身份证",
    "idcard",
    "id-card",
    "passport",
    "护照",
    "银行卡",
    "bankcard",
    "bank-card",
    "手机号",
    "phonenumber",
    "phone-number",
    "私密",
    "private",
    "secret",
    "password",
    "密码",
    "token",
    ".env",
];

const XMP_IPTC_MARKERS: &[&[u8]] = &[
    b"<x:xmpmeta",
    b"http://ns.adobe.com/xap/1.0/",
    b"Photoshop 3.0",
    b"8BIM",
];

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditIssue {
    pub kind: String,
    pub severity: String,
    pub path: String,
    pub detail: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditFileReport {
    pub relative_path: String,
    pub bytes: u64,
    pub issues: Vec<AuditIssue>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditScan {
    pub root: String,
    pub label: String,
    pub file_count: usize,
    pub total_bytes: u64,
    pub warning_count: usize,
    pub error_count: usize,
    pub files: Vec<AuditFileReport>,
    pub truncated: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditCleanResult {
    pub output: String,
    pub manifest: String,
    pub file_count: usize,
    pub sanitized_count: usize,
    pub total_bytes: u64,
    pub digest: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditVerifyIssue {
    pub path: String,
    pub status: String,
    pub expected: Option<String>,
    pub actual: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditVerifyResult {
    pub manifest: String,
    pub root: String,
    pub expected_count: usize,
    pub verified_count: usize,
    pub missing_count: usize,
    pub changed_count: usize,
    pub extra_count: usize,
    pub digest: String,
    pub issues: Vec<AuditVerifyIssue>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AuditManifest {
    version: u32,
    label: String,
    created_at: u64,
    files: Vec<AuditManifestFile>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AuditManifestFile {
    path: String,
    size: u64,
    digest: String,
}

#[tauri::command]
pub async fn tool_audit_scan(input: String) -> Result<AuditScan, String> {
    tokio::task::spawn_blocking(move || run_scan(&input))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn tool_audit_clean(app: AppHandle, input: String) -> Result<AuditCleanResult, String> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    tokio::task::spawn_blocking(move || run_clean(&input, &data_dir))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn tool_audit_verify(
    folder: String,
    manifest: String,
) -> Result<AuditVerifyResult, String> {
    tokio::task::spawn_blocking(move || run_verify(&folder, &manifest))
        .await
        .map_err(|err| err.to_string())?
}

pub(crate) fn run_scan(input: &str) -> Result<AuditScan, String> {
    let root = PathBuf::from(input);
    if !root.exists() {
        return Err(format!("输入不存在：{input}"));
    }
    if !root.is_dir() {
        return Err("无法读取文件夹：输入不是文件夹".to_string());
    }
    let all_files = collect_files(&root)?;
    let truncated = all_files.len() > MAX_SCAN_FILES;
    let mut files = Vec::new();
    let mut total_bytes = 0u64;
    let mut warning_count = 0usize;
    let mut error_count = 0usize;

    for path in all_files.into_iter().take(MAX_SCAN_FILES) {
        let report = inspect_file(&root, &path);
        total_bytes = total_bytes.saturating_add(report.bytes);
        for issue in &report.issues {
            if issue.severity == "warning" {
                warning_count += 1;
            }
            if issue.kind == "readError" {
                error_count += 1;
            }
        }
        files.push(report);
    }

    Ok(AuditScan {
        root: root.to_string_lossy().into_owned(),
        label: folder_label(&root),
        file_count: files.len(),
        total_bytes,
        warning_count,
        error_count,
        files,
        truncated,
    })
}

fn inspect_file(root: &Path, path: &Path) -> AuditFileReport {
    let relative_path = relative_path(root, path);
    let mut issues = Vec::new();
    let bytes = match fs::metadata(path) {
        Ok(metadata) => metadata.len(),
        Err(err) => {
            issues.push(issue(
                "readError",
                "warning",
                &relative_path,
                err.to_string(),
            ));
            0
        }
    };
    let name = path
        .file_name()
        .map(|value| value.to_string_lossy().into_owned())
        .unwrap_or_default();

    if bytes > LARGE_FILE_BYTES {
        issues.push(issue(
            "largeFile",
            "warning",
            &relative_path,
            format!("文件超过 {} MiB", LARGE_FILE_BYTES / 1024 / 1024),
        ));
    }
    if sensitive_name(&name) {
        issues.push(issue(
            "sensitiveName",
            "warning",
            &relative_path,
            "文件名看起来含私人信息",
        ));
    }
    if is_image(path) {
        inspect_image_metadata(path, &relative_path, &mut issues);
    }

    AuditFileReport {
        relative_path,
        bytes,
        issues,
    }
}

fn inspect_image_metadata(path: &Path, relative_path: &str, issues: &mut Vec<AuditIssue>) {
    if let Ok(file) = File::open(path) {
        let mut reader = BufReader::new(file);
        if let Ok(exif) = exif::Reader::new()
            .continue_on_error(true)
            .read_from_container(&mut reader)
        {
            if exif.fields().next().is_some() {
                issues.push(issue("exif", "info", relative_path, "照片含 EXIF 元数据"));
            }
            let has_gps = exif
                .get_field(exif::Tag::GPSLatitude, exif::In::PRIMARY)
                .is_some()
                || exif
                    .get_field(exif::Tag::GPSLongitude, exif::In::PRIMARY)
                    .is_some()
                || exif
                    .get_field(exif::Tag::GPSLatitudeRef, exif::In::PRIMARY)
                    .is_some()
                || exif
                    .get_field(exif::Tag::GPSLongitudeRef, exif::In::PRIMARY)
                    .is_some();
            if has_gps {
                issues.push(issue(
                    "gps",
                    "warning",
                    relative_path,
                    "照片含 GPS 定位信息",
                ));
            }
        }
    }

    match has_xmp_iptc(path) {
        Ok(true) => issues.push(issue(
            "xmpIptc",
            "info",
            relative_path,
            "照片含 XMP/IPTC 元数据",
        )),
        Ok(false) => {}
        Err(err) => issues.push(issue(
            "readError",
            "warning",
            relative_path,
            format!("无法读取图片元数据：{err}"),
        )),
    }
}

fn has_xmp_iptc(path: &Path) -> std::io::Result<bool> {
    let file = File::open(path)?;
    let mut buffer = Vec::new();
    file.take(MAX_XMP_SCAN_BYTES).read_to_end(&mut buffer)?;
    Ok(XMP_IPTC_MARKERS
        .iter()
        .any(|marker| buffer.windows(marker.len()).any(|window| window == *marker)))
}

fn run_clean(input: &str, data_dir: &Path) -> Result<AuditCleanResult, String> {
    let root = PathBuf::from(input);
    if !root.exists() {
        return Err(format!("输入不存在：{input}"));
    }
    if !root.is_dir() {
        return Err("无法读取文件夹：输入不是文件夹".to_string());
    }
    let label = folder_label(&root);
    let created_at = u64::try_from(
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(|err| err.to_string())?
            .as_millis(),
    )
    .map_err(|err| err.to_string())?;
    let output = data_dir
        .join("audits")
        .join(format!("{created_at}-{}", sanitize_label(&label)));
    fs::create_dir_all(&output).map_err(|err| format!("无法创建输出目录：{err}"))?;

    let files = collect_files(&root)?;
    let mut manifest_files = Vec::with_capacity(files.len());
    let mut sanitized_count = 0usize;
    let mut total_bytes = 0u64;

    for path in files {
        let relative = relative_path(&root, &path);
        let target = output.join(&relative);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|err| format!("无法创建输出目录：{err}"))?;
        }

        if is_image(&path) {
            match reencode_image(&path, &target) {
                Ok(()) => sanitized_count += 1,
                Err(_) => {
                    fs::copy(&path, &target).map_err(|err| format!("无法写入输出文件：{err}"))?;
                }
            }
        } else {
            fs::copy(&path, &target).map_err(|err| format!("无法写入输出文件：{err}"))?;
        }

        let (size, digest) =
            digest_file(&target).map_err(|err| format!("无法写入输出文件：{err}"))?;
        total_bytes = total_bytes.saturating_add(size);
        manifest_files.push(AuditManifestFile {
            path: relative,
            size,
            digest,
        });
    }

    manifest_files.sort_by(|left, right| left.path.cmp(&right.path));
    let manifest = AuditManifest {
        version: MANIFEST_VERSION,
        label,
        created_at,
        files: manifest_files,
    };
    let bytes =
        serde_json::to_vec_pretty(&manifest).map_err(|err| format!("清单校验失败：{err}"))?;
    let manifest_path = output.join(MANIFEST_NAME);
    fs::write(&manifest_path, &bytes).map_err(|err| format!("无法写入输出文件：{err}"))?;
    let digest = blake3::hash(&bytes).to_hex().to_string();

    Ok(AuditCleanResult {
        output: output.to_string_lossy().into_owned(),
        manifest: manifest_path.to_string_lossy().into_owned(),
        file_count: manifest.files.len(),
        sanitized_count,
        total_bytes,
        digest,
    })
}
fn run_verify(folder: &str, manifest: &str) -> Result<AuditVerifyResult, String> {
    let root =
        fs::canonicalize(PathBuf::from(folder)).map_err(|err| format!("无法读取文件夹：{err}"))?;
    if !root.is_dir() {
        return Err("无法读取文件夹：输入不是文件夹".to_string());
    }
    let manifest_path =
        fs::canonicalize(PathBuf::from(manifest)).map_err(|err| format!("清单校验失败：{err}"))?;
    let manifest_bytes = fs::read(&manifest_path).map_err(|err| format!("清单校验失败：{err}"))?;
    let manifest: AuditManifest =
        serde_json::from_slice(&manifest_bytes).map_err(|err| format!("清单校验失败：{err}"))?;
    if manifest.version != MANIFEST_VERSION {
        return Err("清单校验失败：不支持的清单版本".to_string());
    }
    let manifest_digest = blake3::hash(&manifest_bytes).to_hex().to_string();

    let mut issues = Vec::new();
    let mut verified_count = 0usize;
    let mut missing_count = 0usize;
    let mut changed_count = 0usize;
    let mut expected_paths = std::collections::HashSet::new();

    for file in &manifest.files {
        let Some(relative) = safe_relative(&file.path) else {
            return Err(format!("清单里的路径不安全：{}", file.path));
        };
        expected_paths.insert(file.path.clone());
        let path = root.join(&relative);
        let actual = digest_file(&path);
        match actual {
            Ok((size, digest)) => {
                if size == file.size && digest == file.digest {
                    verified_count += 1;
                } else {
                    changed_count += 1;
                    issues.push(AuditVerifyIssue {
                        path: file.path.clone(),
                        status: "changed".to_string(),
                        expected: Some(file.digest.clone()),
                        actual: Some(digest),
                    });
                }
            }
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
                missing_count += 1;
                issues.push(AuditVerifyIssue {
                    path: file.path.clone(),
                    status: "missing".to_string(),
                    expected: Some(file.digest.clone()),
                    actual: None,
                });
            }
            Err(_) => {
                changed_count += 1;
                issues.push(AuditVerifyIssue {
                    path: file.path.clone(),
                    status: "changed".to_string(),
                    expected: Some(file.digest.clone()),
                    actual: None,
                });
            }
        }
    }

    let mut extra_count = 0usize;
    visit_extra_files(&root, &manifest_path, &mut |relative, path| {
        if expected_paths.contains(&relative) {
            return;
        }
        extra_count += 1;
        let actual = digest_file(path).ok().map(|(_, digest)| digest);
        issues.push(AuditVerifyIssue {
            path: relative,
            status: "extra".to_string(),
            expected: None,
            actual,
        });
    })?;

    Ok(AuditVerifyResult {
        manifest: manifest_path.to_string_lossy().into_owned(),
        root: root.to_string_lossy().into_owned(),
        expected_count: manifest.files.len(),
        verified_count,
        missing_count,
        changed_count,
        extra_count,
        digest: manifest_digest,
        issues,
    })
}

fn visit_extra_files(
    root: &Path,
    manifest_path: &Path,
    visit: &mut impl FnMut(String, &Path),
) -> Result<(), String> {
    let files = collect_files(root)?;
    for path in files {
        if path == manifest_path {
            continue;
        }
        let relative = relative_path(root, &path);
        visit(relative, &path);
    }
    Ok(())
}

fn reencode_image(source: &Path, target: &Path) -> Result<(), String> {
    let image = image::ImageReader::open(source)
        .map_err(|err| err.to_string())?
        .decode()
        .map_err(|err| err.to_string())?;
    let extension = extension(source);
    let file = File::create(target).map_err(|err| err.to_string())?;
    match extension.as_str() {
        "jpg" | "jpeg" => {
            let encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(file, 92);
            image::DynamicImage::ImageRgb8(image.to_rgb8())
                .write_with_encoder(encoder)
                .map_err(|err| err.to_string())
        }
        "png" => {
            let encoder = image::codecs::png::PngEncoder::new(file);
            image
                .write_with_encoder(encoder)
                .map_err(|err| err.to_string())
        }
        "webp" => {
            let encoder = image::codecs::webp::WebPEncoder::new_lossless(file);
            image::DynamicImage::ImageRgba8(image.to_rgba8())
                .write_with_encoder(encoder)
                .map_err(|err| err.to_string())
        }
        _ => Err("不支持的图片格式".to_string()),
    }
}

fn sensitive_name(name: &str) -> bool {
    let lower = name.to_lowercase();
    SENSITIVE_MARKERS
        .iter()
        .any(|marker| lower.contains(marker))
}

fn issue(kind: &str, severity: &str, path: &str, detail: impl Into<String>) -> AuditIssue {
    AuditIssue {
        kind: kind.to_string(),
        severity: severity.to_string(),
        path: path.to_string(),
        detail: detail.into(),
    }
}

#[cfg(test)]
mod tests {
    use super::{run_clean, run_scan, run_verify, sensitive_name};
    use std::fs;
    use std::path::Path;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn sensitive_names_are_detected() {
        assert!(sensitive_name("IMG_身份证正面.jpg"));
        assert!(sensitive_name("phone-number.txt"));
        assert!(sensitive_name("server.env"));
        assert!(!sensitive_name("photo.jpg"));
        assert!(!sensitive_name("notes.txt"));
    }

    #[test]
    fn clean_and_verify_round_trip() {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let base =
            std::env::temp_dir().join(format!("popstall-audit-{}-{stamp}", std::process::id()));
        let input = base.join("input");
        let data = base.join("data");
        fs::create_dir_all(&input).unwrap();
        fs::write(input.join("notes.txt"), b"hello").unwrap();
        image::RgbaImage::new(2, 2)
            .save(input.join("photo.png"))
            .unwrap();

        let scan = run_scan(input.to_str().unwrap()).unwrap();
        assert_eq!(scan.file_count, 2);
        assert_eq!(scan.warning_count, 0);

        let clean = run_clean(input.to_str().unwrap(), &data).unwrap();
        assert_eq!(clean.file_count, 2);
        assert_eq!(clean.sanitized_count, 1);
        assert!(!clean.digest.is_empty());

        let verified = run_verify(&clean.output, &clean.manifest).unwrap();
        assert_eq!(verified.expected_count, 2);
        assert_eq!(verified.verified_count, 2);
        assert_eq!(verified.missing_count, 0);
        assert_eq!(verified.changed_count, 0);
        assert_eq!(verified.extra_count, 0);

        fs::write(Path::new(&clean.output).join("notes.txt"), b"changed").unwrap();
        let changed = run_verify(&clean.output, &clean.manifest).unwrap();
        assert_eq!(changed.changed_count, 1);
        assert_eq!(changed.verified_count, 1);

        fs::write(Path::new(&clean.output).join("extra.txt"), b"extra").unwrap();
        let extra = run_verify(&clean.output, &clean.manifest).unwrap();
        assert_eq!(extra.extra_count, 1);

        let _ = fs::remove_dir_all(base);
    }
}
