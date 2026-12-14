//! Scanned PDFs, read with the Mac's own text recognition. Each page is drawn to a picture here and
//! read here; no page leaves the computer.

use crate::error::{Error, Result};
use objc2::rc::autoreleasepool;
use objc2::runtime::AnyObject;
use objc2::{sel, AllocAnyThread, ClassType};
use objc2_core_foundation::{CFData, CFRetained, CGPoint, CGRect, CGSize};
use objc2_core_graphics::{
    CGBitmapContextCreate, CGBitmapContextCreateImage, CGColorSpace, CGContext, CGDataProvider,
    CGImage, CGImageAlphaInfo, CGPDFBox, CGPDFDocument, CGPDFPage,
};
use objc2_foundation::{NSArray, NSDictionary, NSObjectProtocol};
use objc2_vision::{
    VNImageRequestHandler, VNRecognizeTextRequest, VNRequest, VNRequestTextRecognitionLevel,
};

/// A page takes about a third of a second, so this keeps the wait to seconds, not minutes.
const MAX_PAGES: usize = 40;
/// Small print is still read well at this, and a page stays a few megabytes.
const DOTS_PER_INCH: f64 = 200.0;
/// A poster-sized page is drawn smaller rather than filling memory.
const MAX_SIDE_PIXELS: f64 = 4000.0;

pub struct Scan {
    pub text: String,
    /// Pages were left unread, because there were too many or there was too much text.
    pub cut: bool,
}

fn draw(page: &CGPDFPage) -> Option<CFRetained<CGImage>> {
    let bounds = CGPDFPage::box_rect(Some(page), CGPDFBox::CropBox);
    let turned = CGPDFPage::rotation_angle(Some(page)).rem_euclid(180) == 90;
    let (width, height) = if turned {
        (bounds.size.height, bounds.size.width)
    } else {
        (bounds.size.width, bounds.size.height)
    };
    if !(width >= 1.0 && height >= 1.0) {
        return None;
    }
    let scale = (DOTS_PER_INCH / 72.0).min(MAX_SIDE_PIXELS / width.max(height));
    let (pixels_wide, pixels_high) = ((width * scale) as usize, (height * scale) as usize);
    let gray = CGColorSpace::new_device_gray()?;
    // SAFETY: no buffer is passed, so Core Graphics owns the memory the context draws into.
    let context = unsafe {
        CGBitmapContextCreate(
            std::ptr::null_mut(),
            pixels_wide.max(1),
            pixels_high.max(1),
            8,
            0,
            Some(&gray),
            CGImageAlphaInfo::None.0,
        )
    }?;
    // White paper: a scan with a transparent background would otherwise be black on black.
    CGContext::set_gray_fill_color(Some(&context), 1.0, 1.0);
    CGContext::fill_rect(
        Some(&context),
        CGRect::new(CGPoint::new(0.0, 0.0), CGSize::new(pixels_wide as f64, pixels_high as f64)),
    );
    CGContext::scale_ctm(Some(&context), scale, scale);
    // Sets the page upright and at the origin. It never enlarges, hence the scaling above.
    let upright = CGPDFPage::drawing_transform(
        Some(page),
        CGPDFBox::CropBox,
        CGRect::new(CGPoint::new(0.0, 0.0), CGSize::new(width, height)),
        0,
        true,
    );
    CGContext::concat_ctm(Some(&context), upright);
    CGContext::draw_pdf_page(Some(&context), Some(page));
    CGBitmapContextCreateImage(Some(&context))
}

fn recognise(image: &CGImage) -> Option<String> {
    let request = VNRecognizeTextRequest::new();
    request.setRecognitionLevel(VNRequestTextRecognitionLevel::Accurate);
    request.setUsesLanguageCorrection(true);
    // macOS 13 and later; older versions read with their default languages.
    if request.respondsToSelector(sel!(setAutomaticallyDetectsLanguage:)) {
        request.setAutomaticallyDetectsLanguage(true);
    }
    let options = NSDictionary::<_, AnyObject>::new();
    // SAFETY: the options are empty, so no value of the wrong kind can be in them.
    let handler = unsafe {
        VNImageRequestHandler::initWithCGImage_options(VNImageRequestHandler::alloc(), image, &options)
    };
    let requests = NSArray::from_slice(&[<VNRecognizeTextRequest as ClassType>::as_super(&request)
        as &VNRequest]);
    handler.performRequests_error(&requests).ok()?;
    let lines = request.results()?;
    let mut text = String::new();
    for line in lines.iter() {
        if let Some(best) = line.topCandidates(1).iter().next() {
            text.push_str(&best.string().to_string());
            text.push('\n');
        }
    }
    Some(text)
}

pub fn read_pdf(bytes: &[u8], limit: usize) -> Result<Scan> {
    const UNREADABLE: &str = "This scanned PDF could not be read.";
    let data = CFData::from_bytes(bytes);
    let provider = CGDataProvider::with_cf_data(Some(&data)).ok_or_else(|| Error::msg(UNREADABLE))?;
    let document = CGPDFDocument::with_provider(Some(&provider)).ok_or_else(|| Error::msg(UNREADABLE))?;
    let pages = CGPDFDocument::number_of_pages(Some(&document));
    let mut text = String::new();
    let mut read = 0;
    for number in 1..=pages.min(MAX_PAGES) {
        // Each page's pictures are freed before the next is drawn.
        let page_text = autoreleasepool(|_| {
            let page = CGPDFDocument::page(Some(&document), number)?;
            recognise(&*draw(&page)?)
        })
        .ok_or_else(|| Error::msg(UNREADABLE))?;
        text.push_str(&page_text);
        text.push('\n');
        read = number;
        if text.chars().count() > limit {
            break;
        }
    }
    if text.trim().is_empty() {
        return Err(Error::msg("No words could be read on the pages of this PDF."));
    }
    Ok(Scan { text, cut: read < pages })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A picture of made-up text, with no text layer, as a scanner would save it.
    const SCAN: &[u8] = include_bytes!("../fixtures/scan.pdf");

    #[test]
    fn reads_the_words_and_figures_of_a_scanned_page() {
        let scan = read_pdf(SCAN, 10_000).unwrap();
        for expected in ["Fictional Water Trust", "14 tanks", "148,000", "Förderfähige"] {
            assert!(scan.text.contains(expected), "{expected} in {}", scan.text);
        }
        assert!(!scan.cut);
    }

    #[test]
    fn says_so_when_it_is_not_a_pdf() {
        assert!(read_pdf(b"not a pdf", 10).is_err());
    }
}
