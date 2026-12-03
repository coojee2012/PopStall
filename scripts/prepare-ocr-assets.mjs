// Deprecated: OCR moved to platform-native engines in src-tauri/src/tools/ocr.rs.
//
// macOS  -> Apple Vision (linked at build time via objc2-vision)
// Windows -> Windows.Media.Ocr (windows-rs)
// Android -> ML Kit text-recognition-chinese (Gradle dependency injected by
//           scripts/android-post-init.py)
//
// No browser-side model, worker or language pack is needed any more. You can
// delete public/ocr/ and remove this file; it is kept only as a migration note.
console.log(
  "[ocr] no browser assets needed: recognition is handled by the platform-native engine in Rust.",
);
