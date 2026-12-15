use crate::error::{Error, Result};
use crate::office;
use quick_xml::events::Event;
use quick_xml::Reader;
use serde::Serialize;
use std::io::Read;
use std::path::Path;

/// More than any local model can read, kept low so a huge file cannot fill the interface's memory.
const MAX_FILE_BYTES: u64 = 50 * 1024 * 1024;
const MAX_TEXT_CHARS: usize = 100_000;

#[derive(Serialize, Debug)]
pub struct Document {
    pub name: String,
    pub text: String,
    pub truncated: bool,
    /// Read by text recognition from pictures of pages, where mistakes look like facts.
    pub scanned: bool,
    /// PDF pages that had no typed text and could not be read from their pictures.
    #[serde(rename = "unreadPages")]
    pub unread_pages: usize,
}

fn docx_text(bytes: &[u8]) -> Result<String> {
    let unreadable = |_| Error::msg("This Word file could not be read.");
    let mut archive = zip::ZipArchive::new(std::io::Cursor::new(bytes)).map_err(|_| Error::msg("This Word file could not be read."))?;
    let entry = archive.by_name("word/document.xml").map_err(|_| Error::msg("This Word file could not be read."))?;
    // A small zip can unpack to something enormous, so the read is capped.
    let mut xml = String::new();
    entry.take(64 * 1024 * 1024).read_to_string(&mut xml).map_err(unreadable)?;

    let mut reader = Reader::from_str(&xml);
    let mut text = String::new();
    let mut in_text = false;
    loop {
        match reader.read_event().map_err(|_| Error::msg("This Word file could not be read."))? {
            Event::Start(tag) if tag.name().as_ref() == b"w:t" => in_text = true,
            Event::End(tag) => match tag.name().as_ref() {
                b"w:t" => in_text = false,
                b"w:p" => text.push('\n'),
                _ => {}
            },
            Event::Empty(tag) => match tag.name().as_ref() {
                b"w:tab" => text.push('\t'),
                b"w:br" => text.push('\n'),
                _ => {}
            },
            Event::Text(content) if in_text => {
                text.push_str(&content.decode().map_err(|_| Error::msg("This Word file could not be read."))?);
            }
            // An entity such as &amp; arrives on its own, between two pieces of text.
            Event::GeneralRef(entity) if in_text => {
                let name = entity.decode().map_err(|_| Error::msg("This Word file could not be read."))?;
                let reference = format!("&{name};");
                text.push_str(&quick_xml::escape::unescape(&reference).map_err(|_| Error::msg("This Word file could not be read."))?);
            }
            Event::Eof => break,
            _ => {}
        }
    }
    Ok(text)
}

/// A page with less typed text than this may be a picture with only a stamp or page number on it.
const FEW_LETTERS: usize = 100;
/// Beside typed text, recognition wins only when it finds clearly more.
const CLEARLY_MORE: usize = 40;
/// Pages read from their pictures. Each takes about a third of a second, so the wait stays short.
const MAX_SCANNED_PAGES: usize = 40;

/// The text of a PDF, and what had to be done to get it.
struct Pdf {
    text: String,
    /// Some of it was read from pictures of pages.
    scanned: bool,
    cut: bool,
    /// Pages without typed text that could not be read from their pictures either.
    unread: usize,
}

/// The typed text of each page. The library's own page by page reading stops silently at the first
/// page it cannot parse, so the pages are walked here.
/// The typed pages up to the first that takes the text past `limit`, and how many pages the file has: a file
/// of thousands of pages is not read to the end only to be cut.
fn typed_pages(bytes: &[u8], limit: usize) -> Result<(Vec<String>, usize)> {
    // The PDF library panics on some malformed files. That must not take the app down.
    let owned = bytes.to_vec();
    std::panic::catch_unwind(move || {
        let mut document = pdf_extract::Document::load_mem(&owned).ok()?;
        if document.is_encrypted() {
            document.decrypt("").ok()?;
        }
        let total = document.get_pages().len();
        let mut pages = Vec::new();
        let mut chars = 0;
        for number in 1..=total as u32 {
            let mut text = String::new();
            let mut output = pdf_extract::PlainTextOutput::new(&mut text);
            pdf_extract::output_doc_page(&document, &mut output, number).ok()?;
            chars += text.chars().count() + 1;
            pages.push(text);
            if chars > limit {
                break;
            }
        }
        Some((pages, total))
    })
    .ok()
    .flatten()
    .ok_or_else(|| Error::msg("This PDF could not be read."))
}

fn letters(text: &str) -> usize {
    text.chars().filter(|c| !c.is_whitespace()).count()
}

/// Typed pages as they are, and pages that are pictures as `recognise` reads them.
fn merge_pages(typed: Vec<String>, mut recognise: impl FnMut(usize) -> Option<String>, limit: usize) -> Pdf {
    let total = typed.len();
    let mut pdf = Pdf { text: String::new(), scanned: false, cut: false, unread: 0 };
    let (mut chars, mut tried, mut done) = (0, 0, 0);
    for (at, mut page) in typed.into_iter().enumerate() {
        let had = letters(&page);
        if had < FEW_LETTERS {
            let found = if tried < MAX_SCANNED_PAGES {
                tried += 1;
                recognise(at + 1)
            } else {
                None
            };
            match found {
                Some(words) if letters(&words) > if had == 0 { 0 } else { had + CLEARLY_MORE } => {
                    page = words;
                    pdf.scanned = true;
                }
                None if had == 0 => pdf.unread += 1,
                _ => {}
            }
        }
        chars += page.chars().count() + 1;
        pdf.text.push_str(&page);
        pdf.text.push('\n');
        done = at + 1;
        if chars > limit {
            break;
        }
    }
    pdf.cut = done < total;
    pdf
}

/// Reads a page from its picture. The file is opened for this only once a page needs it.
#[cfg(target_os = "macos")]
fn recogniser(bytes: &[u8]) -> impl FnMut(usize) -> Option<String> + '_ {
    let mut scanner = None;
    move |number| scanner.get_or_insert_with(|| crate::scan::Scanner::open(bytes)).as_ref()?.page(number)
}

#[cfg(not(target_os = "macos"))]
fn recogniser(_bytes: &[u8]) -> impl FnMut(usize) -> Option<String> + '_ {
    |_| None
}

fn pdf_text(bytes: &[u8]) -> Result<Pdf> {
    let (typed, total) = typed_pages(bytes, MAX_TEXT_CHARS)?;
    let read = typed.len();
    let mut pdf = merge_pages(typed, recogniser(bytes), MAX_TEXT_CHARS);
    // Pages that were never extracted are cut as well.
    pdf.cut |= read < total;
    if letters(&pdf.text) == 0 {
        return Err(Error::msg(if cfg!(target_os = "macos") {
            "No words could be read on the pages of this PDF."
        } else {
            "This PDF has no text to read. It may be a scan, which this system cannot read yet."
        }));
    }
    Ok(pdf)
}

pub fn read_document(path: &Path) -> Result<Document> {
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("document").to_string();
    // Checked before reading, so a huge file is never loaded at all.
    if std::fs::metadata(path)?.len() > MAX_FILE_BYTES {
        return Err(Error::msg("This file is too large to read."));
    }
    read_bytes(name, &std::fs::read(path)?)
}

/// The same reader for a picked file and a dropped one, which arrives as contents without a path.
pub fn read_bytes(name: String, bytes: &[u8]) -> Result<Document> {
    if bytes.len() as u64 > MAX_FILE_BYTES {
        return Err(Error::msg("This file is too large to read."));
    }
    let extension = Path::new(&name).extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
    let (mut scanned, mut cut, mut unread_pages) = (false, false, 0);
    let text = match extension.as_str() {
        "pdf" => {
            let pdf = pdf_text(bytes)?;
            (scanned, cut, unread_pages) = (pdf.scanned, pdf.cut, pdf.unread);
            pdf.text
        }
        "docx" => docx_text(bytes)?,
        "xlsx" => office::xlsx_text(bytes, MAX_TEXT_CHARS)?,
        "pptx" => office::pptx_text(bytes, MAX_TEXT_CHARS)?,
        "txt" | "md" | "markdown" | "csv" | "tsv" | "html" | "htm" | "json" | "xml" => {
            String::from_utf8_lossy(bytes).into_owned()
        }
        _ => return Err(Error::msg("This kind of file cannot be read yet. Try PDF, Word, Excel, PowerPoint (.docx, .xlsx, .pptx) or a text file.")),
    };
    let truncated = cut || text.chars().count() > MAX_TEXT_CHARS;
    let text = if truncated { text.chars().take(MAX_TEXT_CHARS).collect() } else { text };
    Ok(Document { name, text, truncated, scanned, unread_pages })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn docx(xml: &str) -> Vec<u8> {
        let mut bytes = vec![];
        {
            let mut archive = zip::ZipWriter::new(std::io::Cursor::new(&mut bytes));
            archive.start_file("word/document.xml", zip::write::SimpleFileOptions::default()).unwrap();
            archive.write_all(xml.as_bytes()).unwrap();
            archive.finish().unwrap();
        }
        bytes
    }

    #[test]
    fn reads_dropped_contents_by_the_name_alone() {
        let document = read_bytes("Förderung.TXT".into(), b"Our notes.").unwrap();
        assert_eq!((document.name.as_str(), document.text.as_str()), ("Förderung.TXT", "Our notes."));
        assert!(read_bytes("a.exe".into(), b"x").is_err());
        assert!(read_bytes("no-extension".into(), b"x").is_err());
        let huge = vec![0u8; MAX_FILE_BYTES as usize + 1];
        assert!(read_bytes("big.txt".into(), &huge).unwrap_err().to_string().contains("too large"));
    }

    #[test]
    fn reads_word_text_with_paragraphs_and_entities() {
        let xml = r#"<w:document><w:body><w:p><w:r><w:t>Fish &amp; water</w:t></w:r></w:p><w:p><w:r><w:t>Second</w:t></w:r></w:p></w:body></w:document>"#;
        assert_eq!(docx_text(&docx(xml)).unwrap(), "Fish & water\nSecond\n");
    }

    #[test]
    fn says_so_when_a_file_is_not_really_word() {
        assert!(docx_text(b"not a zip").is_err());
    }

    #[test]
    fn survives_a_broken_pdf() {
        assert!(pdf_text(b"%PDF-1.4 nonsense").is_err());
    }

    #[test]
    fn reads_only_the_picture_pages_of_a_mixed_pdf_from_their_pictures() {
        let typed = vec!["x".repeat(200), String::new(), "Page 3".into(), "A short title".into()];
        let mut asked = vec![];
        let pdf = merge_pages(
            typed,
            |number| {
                asked.push(number);
                Some(match number {
                    2 => "Signed".into(),
                    3 => "The figures of the annex. ".repeat(4),
                    _ => "A short title".into(),
                })
            },
            10_000,
        );
        assert_eq!(asked, [2, 3, 4]);
        assert!(pdf.scanned && !pdf.cut && pdf.unread == 0);
        assert!(pdf.text.contains("Signed\nThe figures") && pdf.text.ends_with("A short title\n"), "{}", pdf.text);
        assert!(!pdf.text.contains("Page 3"));
    }

    #[test]
    fn counts_the_picture_pages_it_could_not_read() {
        let pdf = merge_pages(vec!["Typed".into(), String::new()], |_| None, 10_000);
        assert_eq!((pdf.unread, pdf.scanned), (1, false));
        let many = merge_pages(vec![String::new(); MAX_SCANNED_PAGES + 2], |_| Some("words".into()), 10_000);
        assert_eq!((many.unread, many.cut), (2, false));
        assert!(merge_pages(vec!["x".repeat(200); 3], |_| None, 100).cut);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn reads_a_typed_page_and_a_scanned_one_together() {
        let document = read_bytes("mixed.pdf".into(), include_bytes!("../fixtures/mixed.pdf")).unwrap();
        for expected in ["application cover letter", "14 tanks", "148,000"] {
            assert!(document.text.contains(expected), "{expected} in {}", document.text);
        }
        assert!(document.scanned && !document.truncated && document.unread_pages == 0);
    }

    #[test]
    fn reads_a_text_file_and_refuses_an_unknown_kind() {
        let dir = tempfile::tempdir().unwrap();
        let text = dir.path().join("notes.txt");
        std::fs::write(&text, "Our notes.").unwrap();
        let document = read_document(&text).unwrap();
        assert_eq!((document.name.as_str(), document.text.as_str(), document.truncated), ("notes.txt", "Our notes.", false));
        let other = dir.path().join("a.exe");
        std::fs::write(&other, "x").unwrap();
        assert!(read_document(&other).is_err());
    }

    #[test]
    fn marks_a_very_long_text_as_cut() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("long.txt");
        std::fs::write(&path, "x".repeat(MAX_TEXT_CHARS + 5)).unwrap();
        let document = read_document(&path).unwrap();
        assert!(document.truncated);
        assert_eq!(document.text.len(), MAX_TEXT_CHARS);
    }
}
