//! Native offline Windows 10/11 OCR powered by WinRT `Windows.Media.Ocr.OcrEngine`.
//! Zero external binaries, zero API keys, ~40-120ms latency.

#[cfg(target_os = "windows")]
pub fn ocr_png_base64(png_base64: &str) -> Result<String, String> {
    use base64::Engine as _;
    use windows::core::HSTRING;
    use windows::Globalization::Language;
    use windows::Graphics::Imaging::BitmapDecoder;
    use windows::Media::Ocr::OcrEngine;
    use windows::Storage::Streams::{DataWriter, InMemoryRandomAccessStream};

    let clean = png_base64
        .trim()
        .strip_prefix("data:image/png;base64,")
        .or_else(|| png_base64.trim().strip_prefix("data:image/jpeg;base64,"))
        .unwrap_or(png_base64.trim());
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(clean)
        .map_err(|e| format!("Invalid base64 image: {e}"))?;
    if bytes.is_empty() {
        return Ok(String::new());
    }

    let stream = InMemoryRandomAccessStream::new().map_err(|e| format!("Stream init failed: {e}"))?;
    let writer = DataWriter::CreateDataWriter(&stream).map_err(|e| format!("DataWriter failed: {e}"))?;
    writer
        .WriteBytes(&bytes)
        .map_err(|e| format!("WriteBytes failed: {e}"))?;
    writer
        .StoreAsync()
        .map_err(|e| format!("StoreAsync failed: {e}"))?
        .get()
        .map_err(|e| format!("StoreAsync wait failed: {e}"))?;
    writer
        .FlushAsync()
        .map_err(|e| format!("FlushAsync failed: {e}"))?
        .get()
        .map_err(|e| format!("FlushAsync wait failed: {e}"))?;
    let _ = writer.DetachStream();
    stream.Seek(0).map_err(|e| format!("Stream seek failed: {e}"))?;

    let decoder = BitmapDecoder::CreateAsync(&stream)
        .map_err(|e| format!("BitmapDecoder create failed: {e}"))?
        .get()
        .map_err(|e| format!("BitmapDecoder wait failed: {e}"))?;
    let bitmap = decoder
        .GetSoftwareBitmapAsync()
        .map_err(|e| format!("GetSoftwareBitmap failed: {e}"))?
        .get()
        .map_err(|e| format!("GetSoftwareBitmap wait failed: {e}"))?;

    let engine = OcrEngine::TryCreateFromUserProfileLanguages().or_else(|_| {
        let en = Language::CreateLanguage(&HSTRING::from("en-US"))?;
        OcrEngine::TryCreateFromLanguage(&en)
    });
    let engine = engine.map_err(|e| format!("Windows OCR engine unavailable: {e}"))?;

    let result = engine
        .RecognizeAsync(&bitmap)
        .map_err(|e| format!("RecognizeAsync failed: {e}"))?
        .get()
        .map_err(|e| format!("RecognizeAsync wait failed: {e}"))?;

    let lines = result.Lines().map_err(|e| format!("OCR Lines failed: {e}"))?;
    let count = lines.Size().unwrap_or(0);
    let mut out: Vec<String> = Vec::with_capacity(count as usize);
    for i in 0..count {
        if let Ok(line) = lines.GetAt(i) {
            if let Ok(txt) = line.Text() {
                let s = txt.to_string().trim().to_string();
                if !s.is_empty() {
                    out.push(s);
                }
            }
        }
    }
    Ok(out.join("\n"))
}

#[cfg(not(target_os = "windows"))]
pub fn ocr_png_base64(_png_base64: &str) -> Result<String, String> {
    Ok(String::new())
}
