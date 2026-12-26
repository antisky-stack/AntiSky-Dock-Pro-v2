//! Dynamic Wallpaper Accent Color extractor (inspired by Seelen-UI).
//! Reads the active Windows wallpaper (PNG pixel sampling when available, plus Windows DWM
//! colorization fallback for JPG/Slideshow/Spotlight) and normalizes it to a vibrant accent hex.

#[cfg(target_os = "windows")]
fn rgb_to_vibrant_hex(r: u8, g: u8, b: u8) -> String {
    let rf = r as f64 / 255.0;
    let gf = g as f64 / 255.0;
    let bf = b as f64 / 255.0;
    let max = rf.max(gf).max(bf);
    let min = rf.min(gf).min(bf);
    let d = max - min;

    let mut h = if d < 1e-6 {
        0.0
    } else if (max - rf).abs() < 1e-6 {
        ((gf - bf) / d + if gf < bf { 6.0 } else { 0.0 }) / 6.0
    } else if (max - gf).abs() < 1e-6 {
        ((bf - rf) / d + 2.0) / 6.0
    } else {
        ((rf - gf) / d + 4.0) / 6.0
    };
    if h < 0.0 {
        h += 1.0;
    }

    let l_raw = (max + min) / 2.0;
    let s_raw = if d < 1e-6 {
        0.0
    } else {
        d / (1.0 - (2.0 * l_raw - 1.0).abs()).max(1e-6)
    };

    // Boost saturation & keep lightness in a legible vibrant band (62%..74%)
    let s = s_raw.clamp(0.48, 0.85);
    let l = l_raw.clamp(0.58, 0.72);

    let q = if l < 0.5 { l * (1.0 + s) } else { l + s - l * s };
    let p = 2.0 * l - q;
    let hue2rgb = |mut t: f64| -> f64 {
        if t < 0.0 {
            t += 1.0;
        }
        if t > 1.0 {
            t -= 1.0;
        }
        if t < 1.0 / 6.0 {
            return p + (q - p) * 6.0 * t;
        }
        if t < 0.5 {
            return q;
        }
        if t < 2.0 / 3.0 {
            return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
        }
        p
    };

    let nr = (hue2rgb(h + 1.0 / 3.0) * 255.0).round().clamp(0.0, 255.0) as u8;
    let ng = (hue2rgb(h) * 255.0).round().clamp(0.0, 255.0) as u8;
    let nb = (hue2rgb(h - 1.0 / 3.0) * 255.0).round().clamp(0.0, 255.0) as u8;
    format!("#{nr:02x}{ng:02x}{nb:02x}")
}

#[cfg(target_os = "windows")]
fn sample_png_wallpaper(path: &str) -> Option<(u8, u8, u8)> {
    let file = std::fs::File::open(path).ok()?;
    let decoder = png::Decoder::new(file);
    let mut reader = decoder.read_info().ok()?;
    let info = reader.info();
    // Guard against huge uncompressed buffers (> 40MB)
    if (info.width as u64) * (info.height as u64) > 10_000_000 {
        return None;
    }
    let mut buf = vec![0u8; reader.output_buffer_size()];
    let frame = reader.next_frame(&mut buf).ok()?;
    let bytes = &buf[..frame.buffer_size()];
    let stride = match frame.color_type {
        png::ColorType::Rgb => 3,
        png::ColorType::Rgba => 4,
        _ => return None,
    };

    let pixel_count = bytes.len() / stride;
    if pixel_count == 0 {
        return None;
    }
    let step = (pixel_count / 900).max(1);
    let mut sum_r = 0.0f64;
    let mut sum_g = 0.0f64;
    let mut sum_b = 0.0f64;
    let mut sum_w = 0.0f64;

    let mut idx = 0usize;
    while idx < pixel_count {
        let off = idx * stride;
        let r = bytes[off] as f64;
        let g = bytes[off + 1] as f64;
        let b = bytes[off + 2] as f64;
        let max = r.max(g).max(b);
        let min = r.min(g).min(b);
        let sat = if max > 1.0 { (max - min) / max } else { 0.0 };
        let luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255.0;
        // Favor saturated, non-black, non-white accent pixels
        if sat > 0.2 && luma > 0.12 && luma < 0.90 {
            let w = sat * sat + 0.1;
            sum_r += r * w;
            sum_g += g * w;
            sum_b += b * w;
            sum_w += w;
        }
        idx += step;
    }

    if sum_w < 1.0 {
        return None;
    }
    Some((
        (sum_r / sum_w).round().clamp(0.0, 255.0) as u8,
        (sum_g / sum_w).round().clamp(0.0, 255.0) as u8,
        (sum_b / sum_w).round().clamp(0.0, 255.0) as u8,
    ))
}

#[cfg(target_os = "windows")]
pub fn get_wallpaper_accent_hex() -> Option<String> {
    use windows::Win32::Foundation::BOOL;
    use windows::Win32::Graphics::Dwm::DwmGetColorizationColor;
    use windows::Win32::UI::WindowsAndMessaging::{
        SystemParametersInfoW, SPI_GETDESKWALLPAPER, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS,
    };

    // 1. Try sampling the current wallpaper directly if it's a PNG
    let mut path_buf = [0u16; 520];
    let ok = unsafe {
        SystemParametersInfoW(
            SPI_GETDESKWALLPAPER,
            path_buf.len() as u32,
            Some(path_buf.as_mut_ptr() as *mut _),
            SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
        )
        .is_ok()
    };
    if ok {
        let end = path_buf.iter().position(|&c| c == 0).unwrap_or(path_buf.len());
        let wp = String::from_utf16_lossy(&path_buf[..end]);
        if wp.to_ascii_lowercase().ends_with(".png") {
            if let Some((r, g, b)) = sample_png_wallpaper(&wp) {
                return Some(rgb_to_vibrant_hex(r, g, b));
            }
        }
    }

    // 2. Fallback to Windows DWM Colorization Color (tracks JPG/Slideshow/Accent automatically!)
    let mut color: u32 = 0;
    let mut opaque = BOOL(0);
    unsafe {
        if DwmGetColorizationColor(&mut color, &mut opaque).is_ok() && color != 0 {
            let r = ((color >> 16) & 0xFF) as u8;
            let g = ((color >> 8) & 0xFF) as u8;
            let b = (color & 0xFF) as u8;
            return Some(rgb_to_vibrant_hex(r, g, b));
        }
    }
    None
}

#[cfg(not(target_os = "windows"))]
pub fn get_wallpaper_accent_hex() -> Option<String> {
    None
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WallpaperImagePayload {
    pub key: String,
    pub data_url: String,
}

#[cfg(target_os = "windows")]
enum ResolvedWallpaper {
    File(String),
    SolidColor(u8, u8, u8),
}

/// Resolves the active monitor's wallpaper via COM `IDesktopWallpaper` (smooth-style),
/// supporting per-monitor wallpapers on multi-monitor setups and Solid Color desktop backgrounds.
#[cfg(target_os = "windows")]
fn resolve_active_wallpaper() -> Option<ResolvedWallpaper> {
    use std::sync::atomic::Ordering;
    use windows::core::PCWSTR;
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL,
        COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::UI::Shell::{DesktopWallpaper, IDesktopWallpaper};
    use windows::Win32::UI::WindowsAndMessaging::{
        SystemParametersInfoW, SPI_GETDESKWALLPAPER, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS,
    };

    let active_mon = crate::core::state::ACTIVE_MONITOR_IDX.load(Ordering::Relaxed);
    unsafe {
        let com_init = CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok();
        let mut solid_rgb: Option<(u8, u8, u8)> = None;
        if let Ok(dw) = CoCreateInstance::<_, IDesktopWallpaper>(&DesktopWallpaper, None, CLSCTX_ALL)
        {
            if let Ok(count) = dw.GetMonitorDevicePathCount() {
                let target_idx = if (active_mon as u32) < count {
                    active_mon as u32
                } else {
                    0
                };
                if count > 0 {
                    if let Ok(mon_id) = dw.GetMonitorDevicePathAt(target_idx) {
                        if let Ok(wp_ptr) = dw.GetWallpaper(PCWSTR(mon_id.0)) {
                            let p = wp_ptr.to_string().unwrap_or_default();
                            CoTaskMemFree(Some(wp_ptr.0 as _));
                            CoTaskMemFree(Some(mon_id.0 as _));
                            if !p.is_empty() && std::path::Path::new(&p).is_file() {
                                if com_init {
                                    CoUninitialize();
                                }
                                return Some(ResolvedWallpaper::File(p));
                            }
                        } else {
                            CoTaskMemFree(Some(mon_id.0 as _));
                        }
                    }
                }
            }
            if let Ok(c) = dw.GetBackgroundColor() {
                solid_rgb = Some((c.0 as u8, (c.0 >> 8) as u8, (c.0 >> 16) as u8));
            }
        }
        if com_init {
            CoUninitialize();
        }

        // Fallback 1: SPI_GETDESKWALLPAPER
        let mut path_buf = [0u16; 520];
        if SystemParametersInfoW(
            SPI_GETDESKWALLPAPER,
            path_buf.len() as u32,
            Some(path_buf.as_mut_ptr() as *mut _),
            SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
        )
        .is_ok()
        {
            let end = path_buf.iter().position(|&c| c == 0).unwrap_or(path_buf.len());
            let wp = String::from_utf16_lossy(&path_buf[..end]).trim().to_string();
            if !wp.is_empty() && std::path::Path::new(&wp).is_file() {
                return Some(ResolvedWallpaper::File(wp));
            }
        }

        // Fallback 2: TranscodedWallpaper (Windows Spotlight / live wallpaper snapshot)
        if let Ok(appdata) = std::env::var("APPDATA") {
            let p = std::path::Path::new(&appdata)
                .join(r"Microsoft\Windows\Themes\TranscodedWallpaper");
            if p.is_file() {
                return Some(ResolvedWallpaper::File(p.to_string_lossy().into_owned()));
            }
        }

        // Fallback 3: Desktop Solid Color
        if let Some((r, g, b)) = solid_rgb {
            return Some(ResolvedWallpaper::SolidColor(r, g, b));
        }
    }
    None
}

#[cfg(target_os = "windows")]
pub fn get_current_wallpaper_data_url() -> Option<WallpaperImagePayload> {
    use base64::Engine;
    use std::time::UNIX_EPOCH;

    let wp = match resolve_active_wallpaper()? {
        ResolvedWallpaper::SolidColor(r, g, b) => {
            let hex = format!("#{r:02x}{g:02x}{b:02x}");
            let svg = format!(
                "<svg xmlns='http://www.w3.org/2000/svg' width='16' height='16'><rect width='16' height='16' fill='{hex}'/></svg>"
            );
            let b64 = base64::engine::general_purpose::STANDARD.encode(svg.as_bytes());
            return Some(WallpaperImagePayload {
                key: format!("solid:{hex}"),
                data_url: format!("data:image/svg+xml;base64,{b64}"),
            });
        }
        ResolvedWallpaper::File(p) => p,
    };

    let meta = std::fs::metadata(&wp).ok()?;
    let len = meta.len();
    // Guard against unexpectedly massive raw files (> 16 MB)
    if len == 0 || len > 16 * 1024 * 1024 {
        return None;
    }
    let mtime = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);

    let bytes = std::fs::read(&wp).ok()?;
    let lower = wp.to_ascii_lowercase();
    let mime = if lower.ends_with(".png") {
        "image/png"
    } else if lower.ends_with(".webp") {
        "image/webp"
    } else if lower.ends_with(".bmp") {
        "image/bmp"
    } else {
        "image/jpeg"
    };

    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Some(WallpaperImagePayload {
        key: format!("{wp}|{mtime}|{len}"),
        data_url: format!("data:{mime};base64,{b64}"),
    })
}

#[cfg(not(target_os = "windows"))]
pub fn get_current_wallpaper_data_url() -> Option<WallpaperImagePayload> {
    None
}
