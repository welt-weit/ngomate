//! Excel and PowerPoint files as text: sheets and slides kept apart, rows kept as rows.

use crate::error::{Error, Result};
use calamine::{DataRef, Reader as _, StyleRange, Xlsx};
use quick_xml::events::Event;
use quick_xml::Reader;
use std::collections::HashMap;
use std::io::{Cursor, Read, Seek};

/// What an office file may unpack to. A small zip can unpack to something enormous.
const MAX_UNPACKED_BYTES: u64 = 256 * 1024 * 1024;
/// Empty cells kept in front of a value, so one stray cell far to the right is not mostly separators.
const MAX_EMPTY_CELLS: u32 = 100;

type Archive<'a> = zip::ZipArchive<Cursor<&'a [u8]>>;

fn open<'a>(bytes: &'a [u8], unreadable: &str) -> Result<Archive<'a>> {
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| Error::msg(unreadable))?;
    check_unpacked_size(&mut archive, MAX_UNPACKED_BYTES, unreadable)?;
    Ok(archive)
}

/// Counted by unpacking, since the size a file declares for itself can be false.
fn check_unpacked_size<R: Read + Seek>(archive: &mut zip::ZipArchive<R>, limit: u64, unreadable: &str) -> Result<()> {
    let mut left = limit;
    for at in 0..archive.len() {
        let entry = archive.by_index(at).map_err(|_| Error::msg(unreadable))?;
        let size = std::io::copy(&mut entry.take(left + 1), &mut std::io::sink()).map_err(|_| Error::msg(unreadable))?;
        left = left.checked_sub(size).ok_or_else(|| Error::msg("This file unpacks to more than can be read."))?;
    }
    Ok(())
}

/// Stops gathering once there is more than can be read, so a huge sheet is not built in full.
struct Text {
    out: String,
    chars: usize,
    limit: usize,
}

impl Text {
    fn push(&mut self, piece: &str) {
        if !self.full() {
            self.chars += piece.chars().count();
            self.out.push_str(piece);
        }
    }

    fn full(&self) -> bool {
        self.chars > self.limit
    }
}

fn cell_text(value: &DataRef) -> String {
    match value {
        DataRef::Empty => String::new(),
        DataRef::String(text) => text.clone(),
        DataRef::SharedString(text) => (*text).to_string(),
        DataRef::Int(number) => number.to_string(),
        DataRef::Float(number) => number.to_string(),
        DataRef::Bool(value) => value.to_string(),
        // Written as a date, never as Excel's day number.
        DataRef::DateTime(date) if date.is_datetime() => {
            let (year, month, day, hour, minute, _, _) = date.to_ymd_hms_milli();
            if hour == 0 && minute == 0 {
                format!("{year:04}-{month:02}-{day:02}")
            } else {
                format!("{year:04}-{month:02}-{day:02} {hour:02}:{minute:02}")
            }
        }
        DataRef::DateTime(duration) => duration.as_f64().to_string(),
        DataRef::DateTimeIso(text) | DataRef::DurationIso(text) => text.clone(),
        DataRef::Error(error) => error.to_string(),
    }
}

/// Whether a number format shows the value as a percentage. A % in quotes or after a backslash is
/// only a character to print.
fn is_percent(format: &str) -> bool {
    let (mut quoted, mut escaped) = (false, false);
    format.chars().any(|c| {
        if escaped {
            escaped = false;
        } else if c == '\\' {
            escaped = true;
        } else if c == '"' {
            quoted = !quoted;
        } else {
            return c == '%' && !quoted;
        }
        false
    })
}

const CURRENCY_SIGNS: &str = "$€£¥₹₦₵₱₩₫₴₺₽฿₪";

fn names_a_currency(word: &str) -> bool {
    word.chars().any(|c| CURRENCY_SIGNS.contains(c))
        || (word.len() == 3 && word.chars().all(|c| c.is_ascii_uppercase()))
        || matches!(word, "kr" | "zł" | "Kč" | "Fr." | "KSh")
}

/// The currency a number format shows, and whether it stands in front of the number.
fn currency(format: &str) -> Option<(String, bool)> {
    let mut chars = format.chars();
    let mut after_digits = false;
    // Only the first part, for positive numbers: the others repeat it.
    while let Some(c) = chars.next() {
        let word = match c {
            ';' => break,
            '0' | '#' | '?' => {
                after_digits = true;
                continue;
            }
            // Space the width of, or filled with, the next character: nothing is printed.
            '_' | '*' => {
                chars.next();
                continue;
            }
            '"' => chars.by_ref().take_while(|c| *c != '"').collect::<String>(),
            '\\' => chars.next().map(String::from).unwrap_or_default(),
            '[' => {
                // [$€-407] is Excel's mark for a currency. [Red] and [$-409] are not one.
                let inside: String = chars.by_ref().take_while(|c| *c != ']').collect();
                match inside.strip_prefix('$').and_then(|rest| rest.split('-').next()) {
                    Some(sign) if !sign.is_empty() => return Some((sign.to_string(), !after_digits)),
                    _ => continue,
                }
            }
            c => c.to_string(),
        };
        if names_a_currency(word.trim()) {
            return Some((word.trim().to_string(), !after_digits));
        }
    }
    None
}

/// The number as the sheet shows it where that changes what it means: a percentage, or an amount
/// with its currency. A figure in an answer can then be found in the sheet.
fn shown(value: &DataRef, styles: Option<&StyleRange>, position: (u32, u32)) -> String {
    let number = match value {
        DataRef::Float(number) => *number,
        DataRef::Int(number) => *number as f64,
        _ => return cell_text(value),
    };
    let Some(format) = styles.and_then(|styles| styles.get(position)).and_then(|style| style.number_format.as_ref())
    else {
        return cell_text(value);
    };
    if is_percent(&format.format_code) {
        // Rounded, so 0.07 does not read as 7.000000000000001%.
        let percent = (number * 100.0 * 1e8).round() / 1e8;
        return format!("{percent}%");
    }
    // A built-in accounting format with no text of its own means the currency of whoever opens the
    // file, which is not known here: a wrong sign would be worse than none.
    if matches!(format.format_id, Some(42 | 44)) && format.format_code.starts_with("_($*") {
        return cell_text(value);
    }
    let Some((sign, before)) = currency(&format.format_code) else { return cell_text(value) };
    let amount = cell_text(value);
    if !before {
        return format!("{amount} {sign}");
    }
    let gap = if sign.ends_with(char::is_alphabetic) { " " } else { "" };
    match amount.strip_prefix('-') {
        Some(amount) => format!("-{sign}{gap}{amount}"),
        None => format!("{sign}{gap}{amount}"),
    }
}

/// Formulas are not computed: a cell reads as the value the file stored for it.
pub fn xlsx_text(bytes: &[u8], limit: usize) -> Result<String> {
    const UNREADABLE: &str = "This Excel file could not be read.";
    open(bytes, UNREADABLE)?;
    let mut workbook: Xlsx<_> = Xlsx::new(Cursor::new(bytes)).map_err(|_| Error::msg(UNREADABLE))?;
    let mut text = Text { out: String::new(), chars: 0, limit };
    let mut values = false;
    for name in workbook.sheet_names() {
        if text.full() {
            break;
        }
        let styles = workbook.worksheet_style(&name).ok();
        // Cell by cell: one stray cell far down a sheet must not allocate everything before it.
        let Ok(mut cells) = workbook.worksheet_cells_reader(&name) else { continue };
        text.push(&format!("## Sheet: {name}\n"));
        let mut row: Option<u32> = None;
        let mut column: u32 = 0;
        while let Some(cell) = cells.next_cell().map_err(|_| Error::msg(UNREADABLE))? {
            let (at_row, at_column) = cell.get_position();
            let value = shown(cell.get_value(), styles.as_ref(), (at_row, at_column));
            if value.is_empty() {
                continue;
            }
            if row != Some(at_row) {
                if row.is_some() {
                    text.push("\n");
                }
                (row, column) = (Some(at_row), 0);
            }
            // Empty cells, in front of a row too, keep each value in its column.
            for _ in column..at_column.min(column.saturating_add(MAX_EMPTY_CELLS)) {
                text.push(" | ");
            }
            column = at_column;
            values = true;
            text.push(&value.replace('\n', " "));
            if text.full() {
                break;
            }
        }
        text.push("\n\n");
    }
    if !values {
        return Err(Error::msg("This spreadsheet has no values to read."));
    }
    Ok(text.out)
}

fn entry_text(archive: &mut Archive, name: &str) -> Option<String> {
    let mut xml = String::new();
    archive.by_name(name).ok()?.take(64 * 1024 * 1024).read_to_string(&mut xml).ok()?;
    Some(xml)
}

fn attribute(tag: &quick_xml::events::BytesStart, name: &[u8]) -> Option<String> {
    tag.attributes()
        .flatten()
        .find(|attribute| attribute.key.as_ref() == name)
        .map(|attribute| String::from_utf8_lossy(&attribute.value).into_owned())
}

/// The slides in the order they are shown. Their file names need not follow it.
fn slide_names(archive: &mut Archive) -> Option<Vec<String>> {
    let relations = entry_text(archive, "ppt/_rels/presentation.xml.rels")?;
    let mut targets = HashMap::new();
    let mut reader = Reader::from_str(&relations);
    loop {
        match reader.read_event().ok()? {
            Event::Empty(tag) | Event::Start(tag) if tag.name().as_ref() == b"Relationship" => {
                let target = attribute(&tag, b"Target")?;
                let path = match target.strip_prefix('/') {
                    Some(absolute) => absolute.to_string(),
                    None => format!("ppt/{target}"),
                };
                targets.insert(attribute(&tag, b"Id")?, path);
            }
            Event::Eof => break,
            _ => {}
        }
    }
    let presentation = entry_text(archive, "ppt/presentation.xml")?;
    let mut names = vec![];
    let mut reader = Reader::from_str(&presentation);
    loop {
        match reader.read_event().ok()? {
            Event::Empty(tag) | Event::Start(tag) if tag.name().as_ref() == b"p:sldId" => {
                names.push(targets.get(&attribute(&tag, b"r:id")?)?.clone());
            }
            Event::Eof => break,
            _ => {}
        }
    }
    Some(names)
}

/// The words of one slide: a paragraph to a line, a table row to a line.
fn slide_text(xml: &str, text: &mut Text) -> Option<()> {
    let mut reader = Reader::from_str(xml);
    let (mut in_text, mut in_cell, mut first_cell) = (false, false, true);
    let mut line = String::new();
    loop {
        match reader.read_event().ok()? {
            Event::Start(tag) => match tag.name().as_ref() {
                b"a:t" => in_text = true,
                b"a:tr" => first_cell = true,
                b"a:br" => line.push(' '),
                b"a:tc" => {
                    if !first_cell {
                        line.push_str(" | ");
                    }
                    (in_cell, first_cell) = (true, false);
                }
                _ => {}
            },
            Event::End(tag) => match tag.name().as_ref() {
                b"a:t" => in_text = false,
                b"a:tc" => in_cell = false,
                b"a:p" | b"a:tr" => {
                    // Inside a cell the row goes on.
                    if in_cell {
                        if !line.ends_with(' ') {
                            line.push(' ');
                        }
                    } else if !line.trim().is_empty() {
                        text.push(line.trim_end());
                        text.push("\n");
                        line.clear();
                    }
                }
                _ => {}
            },
            Event::Empty(tag) if tag.name().as_ref() == b"a:br" => line.push(' '),
            Event::Empty(tag) if tag.name().as_ref() == b"a:tc" => {
                if !first_cell {
                    line.push_str(" | ");
                }
                first_cell = false;
            }
            Event::Text(content) if in_text => line.push_str(&content.decode().ok()?),
            Event::GeneralRef(entity) if in_text => {
                let reference = format!("&{};", entity.decode().ok()?);
                line.push_str(&quick_xml::escape::unescape(&reference).ok()?);
            }
            Event::Eof => break,
            _ => {}
        }
        if text.full() {
            break;
        }
    }
    Some(())
}

/// Slide text only; speaker notes and pictures are left out.
pub fn pptx_text(bytes: &[u8], limit: usize) -> Result<String> {
    const UNREADABLE: &str = "This PowerPoint file could not be read.";
    let mut archive = open(bytes, UNREADABLE)?;
    let names = slide_names(&mut archive).ok_or_else(|| Error::msg(UNREADABLE))?;
    let mut text = Text { out: String::new(), chars: 0, limit };
    let mut words = false;
    for (at, name) in names.iter().enumerate() {
        if text.full() {
            break;
        }
        // A slide listed in the deck but missing from it is left out; the others are still read.
        let Some(xml) = entry_text(&mut archive, name) else { continue };
        text.push(&format!("## Slide {}\n", at + 1));
        let before = text.chars;
        slide_text(&xml, &mut text).ok_or_else(|| Error::msg(UNREADABLE))?;
        words |= text.chars > before;
        text.push("\n");
    }
    if !words {
        return Err(Error::msg("This presentation has no text to read. It may be pictures only."));
    }
    Ok(text.out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn zipped(files: &[(&str, &str)]) -> Vec<u8> {
        let mut bytes = vec![];
        {
            let mut archive = zip::ZipWriter::new(Cursor::new(&mut bytes));
            for (name, content) in files {
                archive.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
                archive.write_all(content.as_bytes()).unwrap();
            }
            archive.finish().unwrap();
        }
        bytes
    }

    const MAIN: &str = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
    const RELS: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

    /// A workbook with two sheets: a header, a date, a gap, and one cell very far down.
    fn workbook() -> Vec<u8> {
        let workbook = format!(
            r#"<workbook xmlns="{MAIN}" xmlns:r="{RELS}"><sheets><sheet name="Budget" sheetId="1" r:id="rId1"/><sheet name="Far" sheetId="2" r:id="rId2"/></sheets></workbook>"#
        );
        let relations = format!(
            r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{RELS}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="{RELS}/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="{RELS}/styles" Target="styles.xml"/></Relationships>"#
        );
        let styles = format!(r##"<styleSheet xmlns="{MAIN}"><numFmts><numFmt numFmtId="164" formatCode="[$€-407]#,##0.00"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="9"/><xf numFmtId="164"/><xf numFmtId="44"/></cellXfs></styleSheet>"##);
        let text = |at: &str, value: &str| format!(r#"<c r="{at}" t="inlineStr"><is><t>{value}</t></is></c>"#);
        let budget = format!(
            r#"<worksheet xmlns="{MAIN}"><sheetData><row r="1">{}{}{}</row><row r="2">{}<c r="C2"><v>14</v></c><c r="D2" s="2"><v>0.07</v></c><c r="E2" s="3"><v>-1200.5</v></c><c r="F2" s="4"><v>80</v></c></row><row r="3"><c r="A3" s="1"><v>46447</v></c></row><row r="4"><c r="C4"><v>9</v></c></row></sheetData></worksheet>"#,
            text("A1", "Item"),
            text("B1", "Note"),
            text("C1", "Tanks"),
            text("A2", "Water &amp; schools"),
        );
        let far = format!(
            r#"<worksheet xmlns="{MAIN}"><sheetData><row r="1048576">{}</row></sheetData></worksheet>"#,
            text("XFD1048576", "stray"),
        );
        let root = format!(
            r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{RELS}/officeDocument" Target="xl/workbook.xml"/></Relationships>"#
        );
        zipped(&[
            ("_rels/.rels", &root),
            ("xl/workbook.xml", &workbook),
            ("xl/_rels/workbook.xml.rels", &relations),
            ("xl/styles.xml", &styles),
            ("xl/worksheets/sheet1.xml", &budget),
            ("xl/worksheets/sheet2.xml", &far),
        ])
    }

    #[test]
    fn reads_sheets_as_rows_with_dates_and_columns_kept() {
        let text = xlsx_text(&workbook(), 10_000).unwrap();
        assert!(text.starts_with("## Sheet: Budget\nItem | Note | Tanks\nWater & schools |  | 14 | 7% | -€1200.5 | 80\n2027-03-01\n |  | 9\n"), "{text}");
        let far = text.split("## Sheet: Far\n").nth(1).unwrap();
        assert!(far.trim_end().ends_with("| stray") && far.len() < 400, "{far}");
    }

    #[test]
    fn says_so_when_a_spreadsheet_is_empty() {
        let root = format!(r#"<Relationships><Relationship Id="rId1" Type="{RELS}/officeDocument" Target="xl/workbook.xml"/></Relationships>"#);
        let bytes = zipped(&[
            ("_rels/.rels", &root),
            ("xl/workbook.xml", &format!(r#"<workbook xmlns="{MAIN}" xmlns:r="{RELS}"><sheets><sheet name="Empty" sheetId="1" r:id="rId1"/></sheets></workbook>"#)),
            ("xl/_rels/workbook.xml.rels", &format!(r#"<Relationships><Relationship Id="rId1" Type="{RELS}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>"#)),
            ("xl/worksheets/sheet1.xml", &format!(r#"<worksheet xmlns="{MAIN}"><sheetData/></worksheet>"#)),
        ]);
        let error = xlsx_text(&bytes, 100).unwrap_err().to_string();
        assert!(error.contains("no values"), "{error}");
    }

    #[test]
    fn knows_a_percentage_format_from_a_printed_sign() {
        assert!(is_percent("0%") && is_percent("0.00%;[Red]-0.00%"));
        assert!(!is_percent("0\\%") && !is_percent("0\" %\"") && !is_percent("#,##0"));
    }

    #[test]
    fn reads_the_currency_a_format_shows() {
        let shown = |format| currency(format).map(|(sign, before)| if before { format!("{sign}n") } else { format!("n{sign}") });
        for (format, expected) in [
            ("[$€-407] #,##0.00", "€n"),
            ("#,##0.00 [$€-1];[Red]-#,##0.00 [$€-1]", "n€"),
            ("#,##0 \"€\"", "n€"),
            ("\"$\"#,##0.00", "$n"),
            ("\\£#,##0", "£n"),
            ("_($* #,##0_);_($* (#,##0)", "$n"),
            ("[$CHF] #,##0", "CHFn"),
            ("\"KES\" #,##0", "KESn"),
            ("#,##0 [$zł-415]", "nzł"),
        ] {
            assert_eq!(shown(format).as_deref(), Some(expected), "{format}");
        }
        for format in ["General", "#,##0.00", "[$-409]d-mmm-yy", "#,##0 \"tanks\"", "_(* #,##0_)", "[Red]0.0"] {
            assert_eq!(shown(format), None, "{format}");
        }
    }

    #[test]
    fn stops_gathering_a_sheet_once_there_is_more_than_can_be_read() {
        let text = xlsx_text(&workbook(), 20).unwrap();
        assert!(text.chars().count() > 20 && text.chars().count() < 60, "{text}");
    }

    fn presentation() -> Vec<u8> {
        let slide = |body: &str| format!(r#"<p:sld xmlns:a="a" xmlns:p="p">{body}</p:sld>"#);
        let second = slide("<a:p><a:r><a:t>Second &amp; last</a:t></a:r></a:p>");
        let first = slide(
            "<a:p><a:r><a:t>Water</a:t></a:r><a:br/><a:r><a:t>for all</a:t></a:r></a:p><a:tbl><a:tr><a:tc><a:p><a:r><a:t>Year</a:t></a:r></a:p></a:tc><a:tc><a:p><a:r><a:t>Tanks</a:t></a:r></a:p></a:tc></a:tr></a:tbl>",
        );
        zipped(&[
            (
                "ppt/presentation.xml",
                r#"<p:presentation xmlns:p="p" xmlns:r="r"><p:sldIdLst><p:sldId id="256" r:id="rId7"/><p:sldId id="257" r:id="rId2"/></p:sldIdLst></p:presentation>"#,
            ),
            (
                "ppt/_rels/presentation.xml.rels",
                r#"<Relationships><Relationship Id="rId2" Target="slides/slide1.xml"/><Relationship Id="rId7" Target="slides/slide2.xml"/></Relationships>"#,
            ),
            ("ppt/slides/slide1.xml", &second),
            ("ppt/slides/slide2.xml", &first),
        ])
    }

    #[test]
    fn reads_slides_in_the_order_shown_with_table_rows_on_a_line() {
        let text = pptx_text(&presentation(), 10_000).unwrap();
        assert_eq!(text, "## Slide 1\nWater for all\nYear  | Tanks\n\n## Slide 2\nSecond & last\n\n");
    }

    #[test]
    fn leaves_out_a_slide_the_deck_lists_but_does_not_hold() {
        let slide = r#"<p:sld xmlns:a="a" xmlns:p="p"><a:p><a:r><a:t>Only slide</a:t></a:r></a:p></p:sld>"#;
        let deck = zipped(&[
            (
                "ppt/presentation.xml",
                r#"<p:presentation xmlns:p="p" xmlns:r="r"><p:sldIdLst><p:sldId id="256" r:id="rId1"/><p:sldId id="257" r:id="rId2"/></p:sldIdLst></p:presentation>"#,
            ),
            (
                "ppt/_rels/presentation.xml.rels",
                r#"<Relationships><Relationship Id="rId1" Target="slides/slide1.xml"/><Relationship Id="rId2" Target="slides/slide2.xml"/></Relationships>"#,
            ),
            ("ppt/slides/slide1.xml", slide),
        ]);
        let text = pptx_text(&deck, 10_000).unwrap();
        assert!(text.contains("Only slide"), "{text}");
    }

    #[test]
    fn says_so_when_a_file_is_not_what_it_claims() {
        assert!(xlsx_text(b"not a zip", 10).is_err());
        assert!(pptx_text(&zipped(&[("a.txt", "x")]), 10).is_err());
    }

    #[test]
    fn refuses_a_file_that_unpacks_to_too_much() {
        let mut archive = zip::ZipArchive::new(Cursor::new(workbook())).unwrap();
        assert!(check_unpacked_size(&mut archive, MAX_UNPACKED_BYTES, "?").is_ok());
        let error = check_unpacked_size(&mut archive, 100, "?").unwrap_err().to_string();
        assert!(error.contains("unpacks to more"), "{error}");
    }
}
