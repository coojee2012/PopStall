//! Platform-native OCR behind one Rust interface.
//!
//! Each implementation is selected with `#[cfg(target_os = ...)]`, which is a
//! *compile-time* branch: a macOS bundle links Vision only, a Windows bundle
//! links Windows.Media.Ocr only, and an Android bundle calls ML Kit only.
//! No runtime OS detection, no WASM engine, no Python/Swift subprocess, and no
//! cross-platform dead code in the shipped binary.

use std::path::Path;

use tauri::AppHandle;

/// Shown in the tool UI so users know which engine produced the timestamps.
pub fn engine_name() -> &'static str {
    #[cfg(target_os = "macos")]
    {
        "Apple Vision"
    }
    #[cfg(target_os = "windows")]
    {
        "Windows OCR"
    }
    #[cfg(target_os = "android")]
    {
        "ML Kit"
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "android")))]
    {
        "无内置 OCR"
    }
}

/// Recognise all text in one image. The caller parses chat timestamps out of
/// the returned string, so the platform implementations stay trivial.
pub fn recognize_image(app: &AppHandle, path: &Path) -> Result<String, String> {
    // Only Android needs the AppHandle to reach the Kotlin plugin. Mark it as
    // used on every other target so the build does not emit a warning.
    #[cfg(not(target_os = "android"))]
    let _ = app;

    #[cfg(target_os = "macos")]
    {
        recognize_macos(path)
    }
    #[cfg(target_os = "windows")]
    {
        recognize_windows(path)
    }
    #[cfg(target_os = "android")]
    {
        recognize_android(app, path)
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "android")))]
    {
        let _ = (app, path);
        Err("当前系统没有内置 OCR，只能按文件名自然序排列。".to_string())
    }
}

// ── macOS: Apple Vision, linked through objc2 at build time ───────────────

#[cfg(target_os = "macos")]
fn recognize_macos(path: &Path) -> Result<String, String> {
    use objc2::AllocAnyThread;
    use objc2::rc::Retained;
    use objc2::runtime::AnyObject;
    use objc2_foundation::{NSArray, NSDictionary, NSString, NSURL};
    use objc2_vision::{
        VNImageOption, VNImageRequestHandler, VNRecognizeTextRequest, VNRequest,
        VNRequestTextRecognitionLevel,
    };

    let url = NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()));
    let request = VNRecognizeTextRequest::new();
    request.setRecognitionLevel(VNRequestTextRecognitionLevel::Accurate);
    // `from_slice` expects `&[&T]`; these strings are `Retained<NSString>`, so
    // use the retained-slice helper instead of borrowing temporaries.
    request.setRecognitionLanguages(&NSArray::from_retained_slice(&[
        NSString::from_str("zh-Hans"),
        NSString::from_str("zh-Hant"),
        NSString::from_str("en-US"),
    ]));
    request.setUsesLanguageCorrection(true);

    let options: Retained<NSDictionary<VNImageOption, AnyObject>> = NSDictionary::new();
    // `objc2` keyed bindings expose `init*` methods with `this: Allocated<Self>`
    // as associated functions, not as methods on `Allocated<T>`.
    let handler = unsafe {
        VNImageRequestHandler::initWithURL_options(VNImageRequestHandler::alloc(), &url, &options)
    };
    let request_ref: &VNRequest = request.as_ref();
    let requests: Retained<NSArray<VNRequest>> = NSArray::from_slice(&[request_ref]);
    handler
        .performRequests_error(&requests)
        .map_err(|err| format!("Vision OCR 失败：{err:?}"))?;

    let Some(observations) = request.results() else {
        return Ok(String::new());
    };
    let mut lines = Vec::new();
    for observation in observations.iter() {
        let candidates = observation.topCandidates(1);
        if let Some(candidate) = candidates.firstObject() {
            let value = candidate.string();
            // UTF8String is available on every macOS version; avoids relying
            // on NSString's Display impl.
            let text = unsafe { std::ffi::CStr::from_ptr(value.UTF8String()) }
                .to_string_lossy()
                .trim()
                .to_string();
            if !text.is_empty() {
                lines.push(text);
            }
        }
    }
    Ok(lines.join("\n"))
}

// ── Windows: Windows.Media.Ocr through windows-rs ─────────────────────────

#[cfg(target_os = "windows")]
fn recognize_windows(path: &Path) -> Result<String, String> {
    use std::io::Cursor;

    use windows::{
        Graphics::Imaging::BitmapDecoder,
        Media::Ocr::OcrEngine,
        Storage::Streams::{DataWriter, InMemoryRandomAccessStream},
    };

    // Windows OCR only accepts SoftwareBitmap; decode through a PNG stream.
    let image = image::open(path).map_err(|err| err.to_string())?;
    let mut buffer = Vec::new();
    image
        .write_to(&mut Cursor::new(&mut buffer), image::ImageFormat::Png)
        .map_err(|err| format!("PNG 编码失败：{err}"))?;

    let stream = InMemoryRandomAccessStream::new().map_err(|err| err.to_string())?;
    let writer = DataWriter::CreateDataWriter(&stream).map_err(|err| err.to_string())?;
    writer.WriteBytes(&buffer).map_err(|err| err.to_string())?;
    // windows-rs 0.62 replaced the blocking `get()` on WinRT async operations
    // with `join()`; `await` is the alternative but this function is synchronous.
    writer
        .StoreAsync()
        .and_then(|op| op.join())
        .map_err(|err| err.to_string())?;
    writer
        .FlushAsync()
        .and_then(|op| op.join())
        .map_err(|err| err.to_string())?;
    stream.Seek(0).map_err(|err| err.to_string())?;

    let png_id = BitmapDecoder::PngDecoderId().map_err(|err| err.to_string())?;
    let decoder = BitmapDecoder::CreateWithIdAsync(png_id, &stream)
        .and_then(|op| op.join())
        .map_err(|err| err.to_string())?;
    let bitmap = decoder
        .GetSoftwareBitmapAsync()
        .and_then(|op| op.join())
        .map_err(|err| err.to_string())?;
    let engine = OcrEngine::TryCreateFromUserProfileLanguages()
        .map_err(|err| format!("无法初始化 Windows OCR（可能缺少中文语言包）：{err}"))?;
    let result = engine
        .RecognizeAsync(&bitmap)
        .and_then(|op| op.join())
        .map_err(|err| err.to_string())?;
    Ok(result
        .Text()
        .map(|text| text.to_string())
        .unwrap_or_default())
}

// ── Android: ML Kit through the existing Tauri Android plugin ─────────────

#[cfg(target_os = "android")]
fn recognize_android(app: &AppHandle, path: &Path) -> Result<String, String> {
    use serde::{Deserialize, Serialize};
    use tauri::Manager;

    use crate::mobile::MobileHandle;

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct OcrRequest<'a> {
        path: &'a str,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct OcrResponse {
        text: String,
    }

    let value = path.to_string_lossy();
    let response: OcrResponse = app
        .state::<MobileHandle>()
        .0
        .run_mobile_plugin("recognizeImage", OcrRequest { path: &value })
        .map_err(|err| err.to_string())?;
    Ok(response.text)
}
