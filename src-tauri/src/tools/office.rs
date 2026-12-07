use std::fs;
use std::io::{Cursor, Read};
use std::path::Path;

use quick_xml::Reader;
use quick_xml::events::Event;
use zip::ZipArchive;

use super::zipio::ZipPart;

const CORE_PATH: &str = "docProps/core.xml";
const APP_PATH: &str = "docProps/app.xml";
const CUSTOM_PATH: &str = "docProps/custom.xml";
const DOCUMENT_PATH: &str = "word/document.xml";

pub(crate) fn read_docx(path: &Path) -> Result<Vec<ZipPart>, String> {
    let bytes = fs::read(path).map_err(|err| format!("无法读取 Word 文档：{err}"))?;
    let mut archive =
        ZipArchive::new(Cursor::new(bytes)).map_err(|err| format!("无法打开 Word 文档：{err}"))?;
    let mut parts = Vec::with_capacity(archive.len());
    for index in 0..archive.len() {
        let mut entry = archive
            .by_index(index)
            .map_err(|err| format!("无法读取 Word 文档内容：{err}"))?;
        if entry.is_dir() {
            continue;
        }
        let name = entry
            .name()
            .map_err(|err| format!("无法读取 Word 文档文件名：{err}"))?
            .into_owned();
        let mut data = Vec::new();
        entry
            .read_to_end(&mut data)
            .map_err(|err| format!("无法读取 Word 文档内容：{err}"))?;
        parts.push(ZipPart { name, data });
    }
    Ok(parts)
}

pub(crate) fn docx_text(parts: &[ZipPart]) -> Result<String, String> {
    let document = parts
        .iter()
        .find(|part| part.name == DOCUMENT_PATH)
        .ok_or_else(|| "Word 文档里没有正文内容。".to_string())?;
    let mut reader = Reader::from_reader(document.data.as_slice());
    reader.config_mut().trim_text(false);
    let mut text = String::new();
    let mut in_text = false;
    let mut paragraph_open = false;

    loop {
        match reader.read_event() {
            Ok(Event::Start(event)) => {
                let qname = event.name();
                let name = local_name(qname.as_ref());
                match name {
                    "t" => in_text = true,
                    "p" => {
                        if paragraph_open && !text.ends_with('\n') {
                            text.push('\n');
                        }
                        paragraph_open = true;
                    }
                    "tab" => text.push('\t'),
                    "br" | "cr" => text.push('\n'),
                    _ => {}
                }
            }
            Ok(Event::Empty(event)) => {
                let qname = event.name();
                let name = local_name(qname.as_ref());
                match name {
                    "tab" => text.push('\t'),
                    "br" | "cr" => text.push('\n'),
                    _ => {}
                }
            }
            Ok(Event::Text(event)) => {
                if in_text {
                    let decoded = quick_xml::escape::unescape(event.as_ref())
                        .map_err(|err| format!("无法解析 Word 文档文字：{err}"))?;
                    text.push_str(&decoded);
                }
            }
            Ok(Event::End(event)) => {
                let qname = event.name();
                let name = local_name(qname.as_ref());
                match name {
                    "t" => in_text = false,
                    "p" => {
                        if !text.ends_with('\n') {
                            text.push('\n');
                        }
                        paragraph_open = false;
                    }
                    _ => {}
                }
            }
            Ok(Event::Eof) => break,
            Ok(_) => {}
            Err(err) => return Err(format!("无法解析 Word 文档文字：{err}")),
        }
    }

    let text = trim_blank_lines(&text);
    if text.is_empty() {
        return Err("Word 文档里没有可提取的文字。".to_string());
    }
    Ok(text)
}

pub(crate) fn clean_docx_metadata(parts: &mut [ZipPart]) -> usize {
    let mut cleaned = 0;
    for part in parts.iter_mut() {
        match part.name.as_str() {
            CORE_PATH => {
                part.data = core_clean_xml().into_bytes();
                cleaned += 1;
            }
            APP_PATH => {
                part.data = app_clean_xml().into_bytes();
                cleaned += 1;
            }
            CUSTOM_PATH => {
                part.data = custom_clean_xml().into_bytes();
                cleaned += 1;
            }
            _ => {}
        }
    }
    cleaned
}

fn local_name(name: &str) -> &str {
    name.rsplit(':').next().unwrap_or(name)
}

fn trim_blank_lines(text: &str) -> String {
    let mut output = String::new();
    let mut blank = 0usize;
    for line in text.lines() {
        let line = line.trim_end();
        if line.is_empty() {
            blank += 1;
            if blank > 1 {
                continue;
            }
        } else {
            blank = 0;
        }
        if !output.is_empty() {
            output.push('\n');
        }
        output.push_str(line);
    }
    output.trim().to_string()
}

fn core_clean_xml() -> String {
    concat!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>",
        "<cp:coreProperties ",
        "xmlns:cp=\"http://schemas.openxmlformats.org/package/2006/metadata/core-properties\" ",
        "xmlns:dc=\"http://purl.org/dc/elements/1.1/\" ",
        "xmlns:dcterms=\"http://purl.org/dc/terms/\" ",
        "xmlns:dcmitype=\"http://purl.org/dc/dcmitype/\" ",
        "xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\"></cp:coreProperties>"
    )
    .to_string()
}

fn app_clean_xml() -> String {
    concat!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>",
        "<Properties ",
        "xmlns=\"http://schemas.openxmlformats.org/officeDocument/2006/extended-properties\" ",
        "xmlns:vt=\"http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes\">",
        "<Application>PopStall</Application></Properties>"
    )
    .to_string()
}

fn custom_clean_xml() -> String {
    concat!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>",
        "<Properties ",
        "xmlns=\"http://schemas.openxmlformats.org/officeDocument/2006/custom-properties\" ",
        "xmlns:vt=\"http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes\"></Properties>"
    )
    .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn part(name: &str, data: &str) -> ZipPart {
        ZipPart {
            name: name.to_string(),
            data: data.as_bytes().to_vec(),
        }
    }

    #[test]
    fn extracts_paragraph_text_from_docx_xml() {
        let parts = vec![part(
            DOCUMENT_PATH,
            r#"<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>你好</w:t></w:r><w:r><w:t xml:space="preserve">，世界</w:t></w:r></w:p><w:p><w:r><w:t>第二段</w:t></w:r></w:p></w:body></w:document>"#,
        )];
        let text = docx_text(&parts).expect("docx text");
        assert_eq!(text, "你好，世界\n第二段");
    }

    #[test]
    fn cleans_core_app_and_custom_metadata() {
        let mut parts = vec![
            part(
                CORE_PATH,
                "<cp:coreProperties><dc:creator>Alice</dc:creator></cp:coreProperties>",
            ),
            part(APP_PATH, "<Properties><Company>Acme</Company></Properties>"),
            part(
                CUSTOM_PATH,
                "<Properties><property name=\"owner\">Alice</property></Properties>",
            ),
        ];
        assert_eq!(clean_docx_metadata(&mut parts), 3);
        let joined = parts
            .iter()
            .map(|part| String::from_utf8_lossy(&part.data).into_owned())
            .collect::<String>();
        assert!(!joined.contains("Alice"));
        assert!(!joined.contains("Acme"));
        assert!(joined.contains("PopStall"));
    }
}
