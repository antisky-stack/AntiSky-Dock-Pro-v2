#[cfg(target_os = "windows")]
pub fn get_clipboard_sequence() -> u32 {
    use windows::Win32::System::DataExchange::GetClipboardSequenceNumber;
    unsafe { GetClipboardSequenceNumber() }
}

#[cfg(target_os = "windows")]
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
