#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardEventPayload {
    pub kind: String, // "text" | "color" | "files" | "image"
    pub text: String,
    pub color: Option<String>,
    pub files: Option<Vec<String>>,
    pub image_data_url: Option<String>,
}

fn detect_hex_color(s: &str) -> Option<String> {
    let t = s.trim();
    if !t.starts_with('#') {
        return None;
    }
    let hex = &t[1..];
    if (hex.len() == 3 || hex.len() == 6 || hex.len() == 8)
        && hex.bytes().all(|b| b.is_ascii_hexdigit())
    {
        Some(t.to_string())
    } else {
        None
    }
}

/// Returns true if the current clipboard payload is marked private/sensitive by a password manager
/// (Bitwarden, 1Password, KeePass, Chrome Password Manager, Windows Cloud Clipboard).
/// MUST be called while the clipboard is open (`OpenClipboard` succeeded).
#[cfg(target_os = "windows")]
unsafe fn is_clipboard_sensitive_open() -> bool {
    use windows::core::w;
    use windows::Win32::Foundation::HGLOBAL;
    use windows::Win32::System::DataExchange::{
        GetClipboardData, IsClipboardFormatAvailable, RegisterClipboardFormatW,
    };
    use windows::Win32::System::Memory::{GlobalLock, GlobalUnlock};

    let fmt_exclude = RegisterClipboardFormatW(w!("ExcludeClipboardContentFromMonitorProcessing"));
    if fmt_exclude != 0 && IsClipboardFormatAvailable(fmt_exclude).is_ok() {
        return true;
    }
    let fmt_ignore = RegisterClipboardFormatW(w!("Clipboard Viewer Ignore"));
    if fmt_ignore != 0 && IsClipboardFormatAvailable(fmt_ignore).is_ok() {
        return true;
    }
    let fmt_can_hist = RegisterClipboardFormatW(w!("CanIncludeInClipboardHistory"));
    if fmt_can_hist != 0 && IsClipboardFormatAvailable(fmt_can_hist).is_ok() {
        if let Ok(h) = GetClipboardData(fmt_can_hist) {
            if !h.0.is_null() {
                let ptr = GlobalLock(HGLOBAL(h.0)) as *const u32;
                if !ptr.is_null() {
                    let allow = *ptr;
                    let _ = GlobalUnlock(HGLOBAL(h.0));
                    if allow == 0 {
                        return true;
                    }
                }
            }
        }
    }
    false
}

/// Reads a compact PNG thumbnail (max 128×96) from `CF_DIB` while the clipboard is open.
#[cfg(target_os = "windows")]
unsafe fn read_dib_thumbnail_open() -> Option<(String, u32, u32)> {
    use base64::Engine;
    use windows::Win32::Foundation::HGLOBAL;
    use windows::Win32::Graphics::Gdi::{BITMAPINFOHEADER, BI_RGB};
    use windows::Win32::System::DataExchange::{GetClipboardData, IsClipboardFormatAvailable};
    use windows::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};

    const CF_DIB: u32 = 8;
    if IsClipboardFormatAvailable(CF_DIB).is_err() {
        return None;
    }
    let handle = GetClipboardData(CF_DIB).ok()?;
    if handle.0.is_null() {
        return None;
    }
    let total_bytes = GlobalSize(HGLOBAL(handle.0));
    if total_bytes < std::mem::size_of::<BITMAPINFOHEADER>() {
        return None;
    }
    let raw = GlobalLock(HGLOBAL(handle.0)) as *const u8;
    if raw.is_null() {
        return None;
    }

    let result = (|| -> Option<(String, u32, u32)> {
        let hdr = &*(raw as *const BITMAPINFOHEADER);
        let src_w = hdr.biWidth;
        let src_h_raw = hdr.biHeight;
        let src_h = src_h_raw.abs();
        let bpp = hdr.biBitCount;
        if src_w <= 0 || src_h <= 0 || src_w > 8192 || src_h > 8192 {
            return None;
        }
        if hdr.biCompression != BI_RGB.0 || (bpp != 24 && bpp != 32) {
            return None;
        }
        let header_size = hdr.biSize as usize;
        if header_size < std::mem::size_of::<BITMAPINFOHEADER>() || header_size >= total_bytes {
            return None;
        }
        let bytes_per_px = (bpp / 8) as usize;
        let stride = (((src_w as usize) * bytes_per_px) + 3) & !3;
        let needed = header_size + stride.checked_mul(src_h as usize)?;
        if needed > total_bytes {
            return None;
        }
        let pixels_ptr = raw.add(header_size);
        let top_down = src_h_raw < 0;

        let scale = (128.0 / src_w as f64).min(96.0 / src_h as f64).min(1.0);
        let dst_w = ((src_w as f64 * scale).round() as usize).max(1);
        let dst_h = ((src_h as f64 * scale).round() as usize).max(1);
        let mut rgba = vec![0u8; dst_w * dst_h * 4];

        for dy in 0..dst_h {
            let sy = (dy * (src_h as usize)) / dst_h;
            let row_idx = if top_down { sy } else { (src_h as usize) - 1 - sy };
            let row_ptr = pixels_ptr.add(row_idx * stride);
            for dx in 0..dst_w {
                let sx = (dx * (src_w as usize)) / dst_w;
                let sp = row_ptr.add(sx * bytes_per_px);
                let dp = (dy * dst_w + dx) * 4;
                rgba[dp] = *sp.add(2);     // R
                rgba[dp + 1] = *sp.add(1); // G
                rgba[dp + 2] = *sp;        // B
                rgba[dp + 3] = 255;
            }
        }

        let mut png_bytes = Vec::new();
        {
            let mut enc = png::Encoder::new(&mut png_bytes, dst_w as u32, dst_h as u32);
            enc.set_color(png::ColorType::Rgba);
            enc.set_depth(png::BitDepth::Eight);
            enc.write_header().ok()?.write_image_data(&rgba).ok()?;
        }
        let b64 = base64::engine::general_purpose::STANDARD.encode(&png_bytes);
        Some((format!("data:image/png;base64,{b64}"), src_w as u32, src_h as u32))
    })();

    let _ = GlobalUnlock(HGLOBAL(handle.0));
    result
}

/// Reads rich clipboard content (Files, Hex Color, Text, or Image thumbnail) while skipping
/// any password-manager sensitive payload.
#[cfg(target_os = "windows")]
pub fn read_clipboard_rich() -> Option<ClipboardEventPayload> {
    use windows::Win32::Foundation::HGLOBAL;
    use windows::Win32::System::DataExchange::{
        CloseClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard,
    };
    use windows::Win32::System::Memory::{GlobalLock, GlobalUnlock};
    use windows::Win32::UI::Shell::{DragQueryFileW, HDROP};

    const CF_UNICODETEXT: u32 = 13;
    const CF_HDROP: u32 = 15;

    unsafe {
        if OpenClipboard(None).is_err() {
            return None;
        }

        let result = (|| -> Option<ClipboardEventPayload> {
            // Privacy guard: NEVER record password manager secrets!
            if is_clipboard_sensitive_open() {
                return None;
            }

            // 1. Copied files (CF_HDROP)
            if IsClipboardFormatAvailable(CF_HDROP).is_ok() {
                if let Ok(h) = GetClipboardData(CF_HDROP) {
                    if !h.0.is_null() {
                        let hdrop = HDROP(h.0);
                        let count = DragQueryFileW(hdrop, u32::MAX, None).min(12);
                        if count > 0 {
                            let mut paths = Vec::with_capacity(count as usize);
                            for i in 0..count {
                                let len = DragQueryFileW(hdrop, i, None);
                                if len > 0 && len < 1024 {
                                    let mut buf = vec![0u16; (len + 1) as usize];
                                    let written = DragQueryFileW(hdrop, i, Some(&mut buf));
                                    if written > 0 {
                                        paths.push(String::from_utf16_lossy(&buf[..written as usize]));
                                    }
                                }
                            }
                            if !paths.is_empty() {
                                let first_name = std::path::Path::new(&paths[0])
                                    .file_name()
                                    .and_then(|s| s.to_str())
                                    .unwrap_or(&paths[0]);
                                let label = if paths.len() == 1 {
                                    first_name.to_string()
                                } else {
                                    format!("{first_name} (+{} tệp)", paths.len() - 1)
                                };
                                return Some(ClipboardEventPayload {
                                    kind: "files".into(),
                                    text: label,
                                    color: None,
                                    files: Some(paths),
                                    image_data_url: None,
                                });
                            }
                        }
                    }
                }
            }

            // 2. Text / Hex Color (CF_UNICODETEXT)
            if IsClipboardFormatAvailable(CF_UNICODETEXT).is_ok() {
                if let Ok(handle) = GetClipboardData(CF_UNICODETEXT) {
                    if !handle.0.is_null() {
                        let ptr = GlobalLock(HGLOBAL(handle.0)) as *const u16;
                        if !ptr.is_null() {
                            let mut len = 0usize;
                            while *ptr.add(len) != 0 && len < 4096 {
                                len += 1;
                            }
                            let slice = std::slice::from_raw_parts(ptr, len);
                            let text = String::from_utf16_lossy(slice).trim().to_string();
                            let _ = GlobalUnlock(HGLOBAL(handle.0));
                            if !text.is_empty() {
                                if let Some(hex) = detect_hex_color(&text) {
                                    return Some(ClipboardEventPayload {
                                        kind: "color".into(),
                                        text: hex.clone(),
                                        color: Some(hex),
                                        files: None,
                                        image_data_url: None,
                                    });
                                }
                                return Some(ClipboardEventPayload {
                                    kind: "text".into(),
                                    text,
                                    color: None,
                                    files: None,
                                    image_data_url: None,
                                });
                            }
                        }
                    }
                }
            }

            // 3. Image thumbnail (CF_DIB)
            if let Some((data_url, w, h)) = read_dib_thumbnail_open() {
                return Some(ClipboardEventPayload {
                    kind: "image".into(),
                    text: format!("Ảnh chụp ({w}×{h})"),
                    color: None,
                    files: None,
                    image_data_url: Some(data_url),
                });
            }

            None
        })();

        let _ = CloseClipboard();
        result
    }
}

/// Spawns a zero-idle-CPU Win32 `AddClipboardFormatListener` message window (`WM_CLIPBOARDUPDATE`).
#[cfg(target_os = "windows")]
pub fn spawn_clipboard_listener(app: tauri::AppHandle) {
    use std::sync::atomic::Ordering;
    use std::sync::OnceLock;
    use tauri::Emitter;
    use windows::core::w;
    use windows::Win32::Foundation::{HINSTANCE, HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::System::DataExchange::{
        AddClipboardFormatListener, RemoveClipboardFormatListener,
    };
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, RegisterClassW,
        TranslateMessage, HWND_MESSAGE, MSG, WINDOW_EX_STYLE, WINDOW_STYLE, WNDCLASSW,
    };

    const WM_CLIPBOARDUPDATE: u32 = 0x031D;
    static CLIP_APP: OnceLock<tauri::AppHandle> = OnceLock::new();
    if CLIP_APP.set(app).is_err() {
        return;
    }

    unsafe extern "system" fn clip_wndproc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if msg == WM_CLIPBOARDUPDATE {
            if !crate::core::state::DOCK_IS_LOCKED.load(Ordering::Relaxed)
                && !crate::core::state::is_dock_off()
            {
                if let Some(app) = CLIP_APP.get() {
                    if let Some(payload) = read_clipboard_rich() {
                        let _ = app.emit("clipboard:new", &payload);
                    }
                }
            }
            return LRESULT(0);
        }
        DefWindowProcW(hwnd, msg, wparam, lparam)
    }

    std::thread::Builder::new()
        .name("win32-clipboard-listener".into())
        .spawn(move || unsafe {
            let hinst: HINSTANCE = GetModuleHandleW(None).map(Into::into).unwrap_or_default();
            let cls = w!("antiSkyClipboardListenerWnd");
            let wc = WNDCLASSW {
                lpfnWndProc: Some(clip_wndproc),
                hInstance: hinst,
                lpszClassName: cls,
                ..Default::default()
            };
            let _ = RegisterClassW(&wc);
            let Ok(hwnd) = CreateWindowExW(
                WINDOW_EX_STYLE(0),
                cls,
                w!("antiSkyClipListener"),
                WINDOW_STYLE(0),
                0,
                0,
                0,
                0,
                HWND_MESSAGE,
                None,
                hinst,
                None,
            ) else {
                return;
            };
            if hwnd.0.is_null() {
                return;
            }
            if AddClipboardFormatListener(hwnd).is_err() {
                return;
            }
            let mut msg = MSG::default();
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
            let _ = RemoveClipboardFormatListener(hwnd);
        })
        .ok();
}

#[cfg(not(target_os = "windows"))]
pub fn spawn_clipboard_listener(_app: tauri::AppHandle) {}

#[cfg(target_os = "windows")]
#[allow(dead_code)]
pub fn get_clipboard_sequence() -> u32 {
    use windows::Win32::System::DataExchange::GetClipboardSequenceNumber;
    unsafe { GetClipboardSequenceNumber() }
}

#[cfg(target_os = "windows")]
#[allow(dead_code)]
pub fn read_clipboard_text() -> Option<String> {
    use windows::Win32::Foundation::HGLOBAL;
    use windows::Win32::System::DataExchange::{
        CloseClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard,
    };
    use windows::Win32::System::Memory::{GlobalLock, GlobalUnlock};

    const CF_UNICODETEXT: u32 = 13;

    unsafe {
        if IsClipboardFormatAvailable(CF_UNICODETEXT).is_err() {
            return None;
        }
        if OpenClipboard(None).is_err() {
            return None;
        }

        let result = (|| -> Option<String> {
            let handle = GetClipboardData(CF_UNICODETEXT).ok()?;
            if handle.0.is_null() {
                return None;
            }
            let ptr = GlobalLock(HGLOBAL(handle.0)) as *const u16;
            if ptr.is_null() {
                return None;
            }
            let mut len = 0usize;
            while *ptr.add(len) != 0 && len < 4096 {
                len += 1;
            }
            let slice = std::slice::from_raw_parts(ptr, len);
            let text = String::from_utf16_lossy(slice).trim().to_string();
            let _ = GlobalUnlock(HGLOBAL(handle.0));
            if text.is_empty() {
                None
            } else {
                Some(text)
            }
        })();

        let _ = CloseClipboard();
        result
    }
}

#[cfg(target_os = "windows")]
pub fn write_clipboard_text(text: &str) -> Result<(), String> {
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
    };
    use windows::Win32::System::Memory::{
        GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE,
    };

    const CF_UNICODETEXT: u32 = 13;
    let wide: Vec<u16> = text.encode_utf16().chain(Some(0)).collect();
    let byte_len = wide.len() * std::mem::size_of::<u16>();

    unsafe {
        OpenClipboard(None).map_err(|e| e.to_string())?;
        let _ = EmptyClipboard();

        let hmem = GlobalAlloc(GMEM_MOVEABLE, byte_len).map_err(|e| {
            let _ = CloseClipboard();
            e.to_string()
        })?;
        let ptr = GlobalLock(hmem) as *mut u16;
        if !ptr.is_null() {
            std::ptr::copy_nonoverlapping(wide.as_ptr(), ptr, wide.len());
            let _ = GlobalUnlock(hmem);
            let _ = SetClipboardData(CF_UNICODETEXT, HANDLE(hmem.0));
        }
        let _ = CloseClipboard();
    }
    Ok(())
}

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ShelfFileInfo {
    pub path: String,
    pub name: String,
    pub ext: String,
    pub size_bytes: u64,
    pub size_label: String,
    pub is_dir: bool,
    pub kind: String,
    pub icon_data_url: Option<String>,
    pub exists: bool,
}

fn format_file_size(bytes: u64) -> String {
    if bytes >= 1024 * 1024 * 1024 {
        format!("{:.1} GB", bytes as f64 / (1024.0 * 1024.0 * 1024.0))
    } else if bytes >= 1024 * 1024 {
        format!("{:.1} MB", bytes as f64 / (1024.0 * 1024.0))
    } else if bytes >= 1024 {
        format!("{:.0} KB", bytes as f64 / 1024.0)
    } else {
        format!("{} B", bytes)
    }
}

pub fn inspect_shelf_files(paths: &[String]) -> Vec<ShelfFileInfo> {
    use base64::Engine as _;
    use std::path::Path;

    let mut out = Vec::with_capacity(paths.len());
    for raw in paths {
        let p = Path::new(raw);
        let exists = p.exists();
        let name = p
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| raw.clone());
        let meta = std::fs::metadata(p).ok();
        let is_dir = meta.as_ref().map(|m| m.is_dir()).unwrap_or(false);
        let size_bytes = if is_dir {
            0
        } else {
            meta.as_ref().map(|m| m.len()).unwrap_or(0)
        };
        let ext = if is_dir {
            "DIR".to_string()
        } else {
            p.extension()
                .map(|e| e.to_string_lossy().to_ascii_uppercase())
                .unwrap_or_default()
        };
        let kind = if is_dir {
            "folder"
        } else {
            match ext.as_str() {
                "PNG" | "JPG" | "JPEG" | "WEBP" | "GIF" | "BMP" | "ICO" | "SVG" => "image",
                "MP4" | "WEBM" | "MKV" | "MOV" | "AVI" => "video",
                "MP3" | "WAV" | "FLAC" | "OGG" | "M4A" => "audio",
                "ZIP" | "RAR" | "7Z" | "TAR" | "GZ" => "archive",
                "PDF" | "DOC" | "DOCX" | "XLS" | "XLSX" | "PPT" | "PPTX" | "TXT" | "MD" => "doc",
                _ => "file",
            }
        }
        .to_string();

        let size_label = if !exists {
            "Không tồn tại".to_string()
        } else if is_dir {
            "Thư mục".to_string()
        } else {
            format_file_size(size_bytes)
        };

        // For reasonably sized images (<= 1.5 MB), return an instant real thumbnail data URL;
        // otherwise extract the native Windows Shell file/folder icon.
        let mut icon_data_url: Option<String> = None;
        if exists && kind == "image" && size_bytes > 0 && size_bytes <= 1_500_000 {
            if let Ok(bytes) = std::fs::read(p) {
                let mime = match ext.as_str() {
                    "PNG" => "image/png",
                    "JPG" | "JPEG" => "image/jpeg",
                    "WEBP" => "image/webp",
                    "GIF" => "image/gif",
                    "BMP" => "image/bmp",
                    "SVG" => "image/svg+xml",
                    _ => "image/png",
                };
                let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
                icon_data_url = Some(format!("data:{};base64,{}", mime, b64));
            }
        }
        #[cfg(target_os = "windows")]
        if icon_data_url.is_none() && exists {
            icon_data_url = crate::win::windows_tracker::extract_icon_data_url(raw);
        }

        out.push(ShelfFileInfo {
            path: raw.clone(),
            name,
            ext,
            size_bytes,
            size_label,
            is_dir,
            kind,
            icon_data_url,
            exists,
        });
    }
    out
}

/// Copies one or more OS files/folders to the Windows Clipboard as real `CF_HDROP` objects
/// so Ctrl+V pastes the actual files into Explorer, Zalo, Telegram, Discord, Chrome, Word, etc.
#[cfg(target_os = "windows")]
pub fn write_clipboard_files(paths: &[String]) -> Result<usize, String> {
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
    };
    use windows::Win32::System::Memory::{
        GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE, GMEM_ZEROINIT,
    };
    use windows::Win32::UI::Shell::DROPFILES;

    const CF_HDROP: u32 = 15;
    let valid: Vec<&String> = paths
        .iter()
        .filter(|p| !p.trim().is_empty() && std::path::Path::new(p).exists())
        .collect();
    if valid.is_empty() {
        return Err("Không tìm thấy file hợp lệ để copy".into());
    }

    let mut wide_list: Vec<u16> = Vec::new();
    for p in &valid {
        wide_list.extend(p.encode_utf16());
        wide_list.push(0);
    }
    wide_list.push(0); // double-null terminator

    let header_size = std::mem::size_of::<DROPFILES>();
    let total_bytes = header_size + wide_list.len() * std::mem::size_of::<u16>();

    unsafe {
        OpenClipboard(None).map_err(|e| e.to_string())?;
        let _ = EmptyClipboard();

        let hmem = GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, total_bytes).map_err(|e| {
            let _ = CloseClipboard();
            e.to_string()
        })?;
        let ptr = GlobalLock(hmem) as *mut u8;
        if ptr.is_null() {
            let _ = CloseClipboard();
            return Err("GlobalLock failed".into());
        }

        let df = DROPFILES {
            pFiles: header_size as u32,
            pt: Default::default(),
            fNC: false.into(),
            fWide: true.into(),
        };
        std::ptr::write(ptr as *mut DROPFILES, df);
        std::ptr::copy_nonoverlapping(
            wide_list.as_ptr() as *const u8,
            ptr.add(header_size),
            wide_list.len() * std::mem::size_of::<u16>(),
        );
        let _ = GlobalUnlock(hmem);
        if SetClipboardData(CF_HDROP, HANDLE(hmem.0)).is_err() {
            let _ = CloseClipboard();
            return Err("SetClipboardData(CF_HDROP) failed".into());
        }
        let _ = CloseClipboard();
    }
    Ok(valid.len())
}

/// Starts a native Windows Shell OLE Drag-and-Drop (`SHDoDragDrop`) for one or more files/folders.
/// Must be called on an STA UI thread (e.g. `app.run_on_main_thread`).
#[cfg(target_os = "windows")]
pub fn start_native_file_drag_on_ui_thread(paths: &[String]) -> Result<bool, String> {
    use windows::core::HSTRING;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::IDataObject;
    use windows::Win32::System::Ole::{DROPEFFECT_COPY, DROPEFFECT_LINK, DROPEFFECT_NONE};
    use windows::Win32::UI::Shell::Common::ITEMIDLIST;
    use windows::Win32::UI::Shell::{
        BHID_DataObject, ILCreateFromPathW, ILFree, SHCreateShellItemArrayFromIDLists, SHDoDragDrop,
    };

    let valid: Vec<&String> = paths
        .iter()
        .filter(|p| !p.trim().is_empty() && std::path::Path::new(p).exists())
        .collect();
    if valid.is_empty() {
        return Err("Không tìm thấy file hợp lệ để kéo thả".into());
    }

    unsafe {
        let mut pidls: Vec<*mut ITEMIDLIST> = Vec::with_capacity(valid.len());
        for p in valid {
            let wide = HSTRING::from(p.as_str());
            let pidl = ILCreateFromPathW(&wide);
            if !pidl.is_null() {
                pidls.push(pidl);
            }
        }
        if pidls.is_empty() {
            return Err("Không tạo được Shell PIDL cho file".into());
        }

        let const_pidls: Vec<*const ITEMIDLIST> = pidls.iter().map(|&p| p as *const ITEMIDLIST).collect();
        let arr_res = SHCreateShellItemArrayFromIDLists(&const_pidls);
        let result = match arr_res {
            Ok(shell_arr) => match shell_arr.BindToHandler::<_, IDataObject>(None, &BHID_DataObject) {
                Ok(data_obj) => match SHDoDragDrop(
                    HWND::default(),
                    &data_obj,
                    None,
                    DROPEFFECT_COPY | DROPEFFECT_LINK,
                ) {
                    Ok(effect) => Ok(effect != DROPEFFECT_NONE),
                    Err(e) => Err(format!("SHDoDragDrop failed: {}", e)),
                },
                Err(e) => Err(format!("BindToHandler(BHID_DataObject) failed: {}", e)),
            },
            Err(e) => Err(format!("SHCreateShellItemArrayFromIDLists failed: {}", e)),
        };

        for pidl in pidls {
            ILFree(Some(pidl as *const ITEMIDLIST));
        }
        result
    }
}

#[cfg(target_os = "windows")]
pub fn reveal_in_explorer(path: &str) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;
    if path.trim().is_empty() {
        return Err("Đường dẫn trống".into());
    }
    let clean = path.replace('/', "\\");
    std::process::Command::new("explorer.exe")
        .raw_arg(format!("/select,\"{}\"", clean))
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(not(target_os = "windows"))]
pub fn get_clipboard_sequence() -> u32 {
    0
}

#[cfg(not(target_os = "windows"))]
pub fn read_clipboard_text() -> Option<String> {
    None
}

#[cfg(not(target_os = "windows"))]
pub fn write_clipboard_text(_text: &str) -> Result<(), String> {
    Ok(())
}

#[cfg(not(target_os = "windows"))]
pub fn write_clipboard_files(_paths: &[String]) -> Result<usize, String> {
    Ok(0)
}

#[cfg(not(target_os = "windows"))]
pub fn start_native_file_drag_on_ui_thread(_paths: &[String]) -> Result<bool, String> {
    Ok(false)
}

#[cfg(not(target_os = "windows"))]
pub fn reveal_in_explorer(_path: &str) -> Result<(), String> {
    Ok(())
}
