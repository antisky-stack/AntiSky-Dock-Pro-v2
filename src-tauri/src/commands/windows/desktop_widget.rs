use crate::core::state::ACTIVE_MONITOR_IDX;
use crate::core::window_manager::{
    bring_popup_above_dock, destroy_window_deferred, enforce_z_order,
    get_monitor_metrics_by_index, list_monitors, set_settings_native_dialog_open,
    trim_hidden_window_memory, try_acquire_settings_native_dialog, wake_webview_visibility,
};
use crate::win;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WallpaperMediaItem {
    pub path: String,
    pub name: String,
    pub kind: String, // "image" | "video"
    pub url: String,
    pub cache_key: String,
}

static ALLOWED_WALLPAPER_DIRS: OnceLock<Mutex<Vec<PathBuf>>> = OnceLock::new();

#[cfg(target_os = "windows")]
static CACHED_DW_HWNDS: [std::sync::atomic::AtomicIsize; 6] = [
    std::sync::atomic::AtomicIsize::new(0),
    std::sync::atomic::AtomicIsize::new(0),
    std::sync::atomic::AtomicIsize::new(0),
    std::sync::atomic::AtomicIsize::new(0),
    std::sync::atomic::AtomicIsize::new(0),
    std::sync::atomic::AtomicIsize::new(0),
];

/// Lock-free instant Win+D re-anchor called directly from `win_event_hook` (<1ms latency)
/// when `Progman`/`WorkerW` becomes foreground, eliminating the 35–65ms bare-wallpaper flash.
#[cfg(target_os = "windows")]
pub fn raise_desktop_widgets_on_desktop_fg(desktop_fg_hwnd: isize) {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetWindow, GetWindowLongW, GetWindowRect, IsIconic, IsWindow,
        IsWindowVisible, SetWindowPos, ShowWindow, GWL_EXSTYLE, GW_HWNDPREV, HWND_NOTOPMOST,
        HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SW_RESTORE, SW_SHOWNOACTIVATE,
        WS_EX_TOOLWINDOW, WS_EX_TOPMOST,
    };

    if !crate::core::state::DESKTOP_WIDGET_ON.load(Ordering::Relaxed)
        || crate::core::state::GAME_FULLSCREEN_ACTIVE.load(Ordering::Relaxed)
        || crate::core::state::is_dock_off()
    {
        return;
    }

    let mut dw_hwnds: [HWND; 6] = [HWND::default(); 6];
    let mut dw_len = 0usize;
    for slot in &CACHED_DW_HWNDS {
        let raw = slot.load(Ordering::Relaxed);
        if raw != 0 {
            let h = HWND(raw as *mut _);
            if unsafe { IsWindow(h).as_bool() } {
                dw_hwnds[dw_len] = h;
                dw_len += 1;
            }
        }
    }
    if dw_len == 0 {
        return;
    }
    let slice = &dw_hwnds[..dw_len];

    unsafe {
        // Walk UP from the foreground Desktop host (`Progman`/`WorkerW`):
        // - If all widgets are already above it before any visible normal app -> 0 work.
        // - If a visible normal app sits above it (e.g. half-screen Chrome + user clicked Desktop),
        //   seat widgets strictly BELOW that app (never cover Chrome!).
        // - If ZERO visible normal apps sit above it (true Win+D Show Desktop!), break out of
        //   win32k's Show-Desktop band immediately via HWND_TOPMOST -> HWND_NOTOPMOST (<1ms!).
        let mut cursor = HWND(desktop_fg_hwnd as *mut _);
        let mut matched = 0usize;
        let mut first_visible_app: Option<HWND> = None;
        for _ in 0..128 {
            let Ok(prev) = GetWindow(cursor, GW_HWNDPREV) else {
                break;
            };
            if prev.0.is_null() {
                break;
            }
            cursor = prev;
            if slice.contains(&prev) {
                matched += 1;
                continue;
            }
            if !IsWindowVisible(prev).as_bool() || IsIconic(prev).as_bool() {
                continue;
            }
            let ex = GetWindowLongW(prev, GWL_EXSTYLE) as u32;
            if (ex & (WS_EX_TOPMOST.0 | WS_EX_TOOLWINDOW.0)) != 0 {
                continue;
            }
            let mut cloaked: u32 = 0;
            let _ = DwmGetWindowAttribute(
                prev,
                DWMWA_CLOAKED,
                &mut cloaked as *mut u32 as *mut _,
                std::mem::size_of::<u32>() as u32,
            );
            if cloaked != 0 {
                continue;
            }
            let mut rc = RECT::default();
            if GetWindowRect(prev, &mut rc).is_err()
                || (rc.right - rc.left) <= 2
                || (rc.bottom - rc.top) <= 2
            {
                continue;
            }
            let mut cls_buf = [0u16; 64];
            let len = GetClassNameW(prev, &mut cls_buf);
            if len > 0 {
                let cls = String::from_utf16_lossy(&cls_buf[..len as usize]);
                if matches!(
                    cls.as_str(),
                    "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd"
                ) {
                    continue;
                }
            }
            first_visible_app = Some(prev);
            break;
        }
        if matched == slice.len() {
            return;
        }

        for &dw in slice {
            if IsIconic(dw).as_bool() {
                let _ = ShowWindow(dw, SW_RESTORE);
                let _ = ShowWindow(dw, SW_SHOWNOACTIVATE);
            } else if !IsWindowVisible(dw).as_bool() {
                let _ = ShowWindow(dw, SW_SHOWNOACTIVATE);
            }
            if let Some(anchor_app) = first_visible_app {
                let _ = SetWindowPos(
                    dw,
                    anchor_app,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                );
            } else {
                let _ = SetWindowPos(
                    dw,
                    HWND_TOPMOST,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                );
                let _ = SetWindowPos(
                    dw,
                    HWND_NOTOPMOST,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                );
            }
        }
    }
}

fn allowed_wallpaper_dirs() -> &'static Mutex<Vec<PathBuf>> {
    ALLOWED_WALLPAPER_DIRS.get_or_init(|| Mutex::new(Vec::new()))
}

fn register_allowed_wallpaper_dir(dir: &Path) {
    if let Ok(canon) = std::fs::canonicalize(dir) {
        if let Ok(mut list) = allowed_wallpaper_dirs().lock() {
            if !list.iter().any(|p| p == &canon) {
                if list.len() >= 16 {
                    list.remove(0);
                }
                list.push(canon);
            }
        }
    }
}

/// Resolves a full file path requested via `antiskymedia://localhost/wp/<encoded>`
/// ONLY if it lives inside a wallpaper folder explicitly registered by the user.
pub fn resolve_allowed_wallpaper_file(raw_full_path: &str) -> Option<PathBuf> {
    let candidate = std::fs::canonicalize(Path::new(raw_full_path)).ok()?;
    if !candidate.is_file() {
        return None;
    }
    let list = allowed_wallpaper_dirs().lock().ok()?;
    if list.iter().any(|dir| candidate.starts_with(dir)) {
        Some(candidate)
    } else {
        None
    }
}

fn percent_encode_path(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 2);
    for b in input.as_bytes() {
        let c = *b as char;
        if c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '~') {
            out.push(c);
        } else {
            out.push_str(&format!("%{:02X}", b));
        }
    }
    out
}

#[tauri::command]
pub async fn pick_wallpaper_folder(app: AppHandle) -> Option<String> {
    #[cfg(target_os = "windows")]
    {
        use windows::core::w;
        use windows::Win32::Foundation::HWND;
        use windows::Win32::System::Com::{
            CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_INPROC_SERVER,
            COINIT_APARTMENTTHREADED,
        };
        use windows::Win32::UI::Shell::{
            FileOpenDialog, IFileOpenDialog, FOS_FORCEFILESYSTEM, FOS_PICKFOLDERS,
            SIGDN_FILESYSPATH,
        };
        use windows::Win32::UI::WindowsAndMessaging::{
            SetWindowPos, HWND_NOTOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
        };

        // Prevent duplicate Explorer dialogs if the user double-clicks the button.
        if !try_acquire_settings_native_dialog() {
            return None;
        }

        struct SettingsDialogGuard {
            app: AppHandle,
            was_settings_visible: bool,
        }
        impl Drop for SettingsDialogGuard {
            fn drop(&mut self) {
                set_settings_native_dialog_open(false);
                let app_ui = self.app.clone();
                let restore_visible = self.was_settings_visible;
                let _ = self.app.run_on_main_thread(move || {
                    if let Some(w) = app_ui.get_webview_window("settings") {
                        let _ = w.set_always_on_top(true);
                        if restore_visible && w.is_visible().unwrap_or(false) {
                            bring_popup_above_dock(&app_ui, &w, true);
                        }
                    }
                    enforce_z_order(&app_ui);
                });
            }
        }

        // Capture Settings HWND and temporarily drop it out of HWND_TOPMOST so the native
        // Explorer folder picker NEVER opens behind the topmost Settings window.
        let mut settings_hwnd_raw: isize = 0;
        let mut was_settings_visible = false;
        if let Some(w) = app.get_webview_window("settings") {
            if w.is_visible().unwrap_or(false) {
                was_settings_visible = true;
                let _ = w.set_always_on_top(false);
                if let Ok(raw) = w.hwnd() {
                    settings_hwnd_raw = raw.0 as isize;
                    unsafe {
                        let _ = SetWindowPos(
                            HWND(raw.0),
                            HWND_NOTOPMOST,
                            0,
                            0,
                            0,
                            0,
                            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                        );
                    }
                }
            }
        }

        let _guard = SettingsDialogGuard {
            app: app.clone(),
            was_settings_visible,
        };

        tauri::async_runtime::spawn_blocking(move || unsafe {
            let com_ok = CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok();
            let result = (|| -> Option<String> {
                let dialog: IFileOpenDialog =
                    CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER).ok()?;
                let opts = dialog.GetOptions().unwrap_or_default();
                let _ = dialog.SetOptions(opts | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM);
                let _ = dialog.SetTitle(w!("Chọn thư mục Ảnh + Video"));
                let owner = if settings_hwnd_raw != 0 {
                    HWND(settings_hwnd_raw as *mut _)
                } else {
                    HWND::default()
                };
                if dialog.Show(owner).is_err() {
                    return None;
                }
                let item = dialog.GetResult().ok()?;
                let pw = item.GetDisplayName(SIGDN_FILESYSPATH).ok()?;
                let s = pw.to_string().ok();
                CoTaskMemFree(Some(pw.0 as *const _));
                if let Some(ref p) = s {
                    register_allowed_wallpaper_dir(Path::new(p));
                }
                s
            })();
            if com_ok {
                CoUninitialize();
            }
            result
        })
        .await
        .ok()
        .flatten()
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
        None
    }
}

#[tauri::command]
pub fn list_wallpaper_folder_media(folder_path: String) -> Vec<WallpaperMediaItem> {
    let trimmed = folder_path.trim();
    if trimmed.is_empty() {
        return Vec::new();
    }
    let dir = Path::new(trimmed);
    if !dir.is_dir() {
        return Vec::new();
    }
    register_allowed_wallpaper_dir(dir);

    let mut items: Vec<WallpaperMediaItem> = Vec::new();
    let Ok(entries) = std::fs::read_dir(dir) else {
        return items;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(ext) = path.extension().and_then(|s| s.to_str()).map(|s| s.to_ascii_lowercase()) else {
            continue;
        };
        let kind = match ext.as_str() {
            "jpg" | "jpeg" | "png" | "webp" | "bmp" | "gif" => "image",
            "mp4" | "webm" | "mov" | "m4v" => "video",
            _ => continue,
        };
        let name = path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("media")
            .to_string();
        let full_str = path.to_string_lossy().to_string();
        let meta = std::fs::metadata(&path).ok();
        let size = meta.as_ref().map(|m| m.len()).unwrap_or(0);
        let mtime = meta
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let url = format!("http://antiskymedia.localhost/wp/{}", percent_encode_path(&full_str));
        let cache_key = format!("file:{}|{}|{}", name.to_ascii_lowercase(), size, mtime);
        items.push(WallpaperMediaItem {
            path: full_str,
            name,
            kind: kind.to_string(),
            url,
            cache_key,
        });
    }
    items.sort_by(|a, b| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()));
    items
}

#[derive(Clone, Serialize)]
pub struct DesktopRegionColor {
    pub r: u8,
    pub g: u8,
    pub b: u8,
    pub lum: u8,
}

#[tauri::command]
pub fn get_desktop_region_color(
    app: AppHandle,
    rx: Option<f64>,
    ry: Option<f64>,
    rw: Option<f64>,
    rh: Option<f64>,
    monitor_index: Option<usize>,
) -> DesktopRegionColor {
    let mon_idx = monitor_index.unwrap_or_else(|| ACTIVE_MONITOR_IDX.load(Ordering::SeqCst));
    let m = get_monitor_metrics_by_index(&app, mon_idx);
    let fx = rx.unwrap_or(0.2).clamp(0.0, 0.95);
    let fy = ry.unwrap_or(0.15).clamp(0.0, 0.95);
    let fw = rw.unwrap_or(0.6).clamp(0.05, 1.0 - fx);
    let fh = rh.unwrap_or(0.6).clamp(0.05, 1.0 - fy);
    let sx = m.x + (m.w as f64 * fx) as i32;
    let sy = m.y + (m.h as f64 * fy) as i32;
    let sw = ((m.w as f64 * fw) as i32).max(16);
    let sh = ((m.h as f64 * fh) as i32).max(16);
    let (r, g, b, lum) = win::screenshot::sample_region_color(sx, sy, sw, sh);
    DesktopRegionColor { r, g, b, lum }
}

#[tauri::command]
pub fn get_desktop_luminance(
    app: AppHandle,
    rx: Option<f64>,
    ry: Option<f64>,
    rw: Option<f64>,
    rh: Option<f64>,
) -> u8 {
    let mon_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
    let m = get_monitor_metrics_by_index(&app, mon_idx);
    let fx = rx.unwrap_or(0.2).clamp(0.0, 0.95);
    let fy = ry.unwrap_or(0.15).clamp(0.0, 0.95);
    let fw = rw.unwrap_or(0.6).clamp(0.05, 1.0 - fx);
    let fh = rh.unwrap_or(0.6).clamp(0.05, 1.0 - fy);
    let sx = m.x + (m.w as f64 * fx) as i32;
    let sy = m.y + (m.h as f64 * fy) as i32;
    let sw = ((m.w as f64 * fw) as i32).max(16);
    let sh = ((m.h as f64 * fh) as i32).max(16);
    win::screenshot::sample_region_luminance(sx, sy, sw, sh)
}

#[cfg(target_os = "windows")]
unsafe fn find_desktop_host_hwnd() -> Option<windows::Win32::Foundation::HWND> {
    use windows::core::w;
    use windows::Win32::Foundation::{BOOL, HWND, LPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{EnumWindows, FindWindowExW, FindWindowW};

    if let Ok(pm) = FindWindowW(w!("Progman"), None) {
        if !pm.0.is_null()
            && FindWindowExW(pm, None, w!("SHELLDLL_DefView"), None)
                .map(|dv| !dv.0.is_null())
                .unwrap_or(false)
        {
            return Some(pm);
        }
    }
    let mut found: isize = 0;
    unsafe extern "system" fn enum_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
        if let Ok(dv) = FindWindowExW(hwnd, None, w!("SHELLDLL_DefView"), None) {
            if !dv.0.is_null() {
                *(lparam.0 as *mut isize) = hwnd.0 as isize;
                return BOOL(0);
            }
        }
        BOOL(1)
    }
    let _ = EnumWindows(Some(enum_cb), LPARAM(&mut found as *mut isize as isize));
    if found != 0 {
        Some(HWND(found as *mut _))
    } else {
        None
    }
}

#[cfg(target_os = "windows")]
unsafe fn anchor_desktop_widgets_above_host(
    app: &AppHandle,
    dw_hwnds: &[windows::Win32::Foundation::HWND],
) {
    use tauri::Emitter;
    use windows::Win32::Foundation::RECT;
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetWindow, GetWindowLongW, GetWindowRect, IsIconic, IsWindowVisible,
        SetWindowPos, GWL_EXSTYLE, GW_HWNDPREV, HWND_BOTTOM, HWND_NOTOPMOST, HWND_TOPMOST,
        SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST,
    };

    let is_visible_normal = |h: windows::Win32::Foundation::HWND| -> bool {
        if h.0.is_null() || !IsWindowVisible(h).as_bool() || IsIconic(h).as_bool() {
            return false;
        }
        let ex = GetWindowLongW(h, GWL_EXSTYLE) as u32;
        if (ex & (WS_EX_TOPMOST.0 | WS_EX_TOOLWINDOW.0)) != 0 {
            return false;
        }
        let mut cloaked: u32 = 0;
        let _ = DwmGetWindowAttribute(
            h,
            DWMWA_CLOAKED,
            &mut cloaked as *mut u32 as *mut _,
            std::mem::size_of::<u32>() as u32,
        );
        if cloaked != 0 {
            return false;
        }
        let mut rc = RECT::default();
        if GetWindowRect(h, &mut rc).is_err() || (rc.right - rc.left) <= 2 || (rc.bottom - rc.top) <= 2 {
            return false;
        }
        let mut cls_buf = [0u16; 64];
        let len = GetClassNameW(h, &mut cls_buf);
        if len > 0 {
            let cls = String::from_utf16_lossy(&cls_buf[..len as usize]);
            if matches!(
                cls.as_str(),
                "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd"
            ) {
                return false;
            }
        }
        true
    };

    let Some(desktop_host) = find_desktop_host_hwnd() else {
        for &dw_hwnd in dw_hwnds {
            let _ = SetWindowPos(
                dw_hwnd,
                HWND_BOTTOM,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
        }
        return;
    };

    // Fast path: walk UP from `desktop_host` skipping invisible/minimized/cloaked/tool/0x0 helper
    // windows (such as hidden Explorer/COM helpers created when Chrome/apps open a File Open dialog).
    // If all desktop widgets are already seated strictly below every real visible normal app window
    // and above `desktop_host`, do ZERO SetWindowPos calls (prevents 1-frame flash!).
    let mut cursor = desktop_host;
    let mut matched = 0usize;
    let mut first_visible_app: Option<windows::Win32::Foundation::HWND> = None;
    for _ in 0..256 {
        let Ok(prev) = GetWindow(cursor, GW_HWNDPREV) else {
            break;
        };
        if prev.0.is_null() {
            break;
        }
        cursor = prev;
        if dw_hwnds.contains(&prev) {
            matched += 1;
            continue;
        }
        if is_visible_normal(prev) {
            first_visible_app = Some(prev);
            break;
        }
    }
    if matched == dw_hwnds.len() {
        return;
    }

    // Place each desktop widget directly below the lowest real visible normal app window
    // (= strictly above `desktop_host` and strictly below ALL visible normal apps).
    // When `first_visible_app` is None (e.g. right after Win+D raises `WorkerW`/`Progman` into
    // Windows' Show-Desktop band, or when all apps are minimized), plain `HWND_TOP` on a
    // `WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW` window is silently kept below `WorkerW` by win32k!
    // Doing `HWND_TOPMOST` -> `HWND_NOTOPMOST` (with `SWP_NOACTIVATE`, NO cross-process owner)
    // breaks cleanly out of the buried Show-Desktop band directly above `desktop_host` without
    // ever attaching input queues to `explorer.exe`.
    let mut raised_on_desktop = false;
    for &dw_hwnd in dw_hwnds {
        if let Some(anchor_app) = first_visible_app {
            let _ = SetWindowPos(
                dw_hwnd,
                anchor_app,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
        } else {
            let _ = SetWindowPos(
                dw_hwnd,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
            let _ = SetWindowPos(
                dw_hwnd,
                HWND_NOTOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
            raised_on_desktop = true;
        }
    }
    if raised_on_desktop {
        enforce_z_order(app);
        let _ = app.emit("desktopwidget:wake", ());
    }
}

fn configure_and_show_desktop_widget_on_monitor(
    app: &AppHandle,
    win: &tauri::WebviewWindow,
    mon_idx: usize,
) {
    let m = get_monitor_metrics_by_index(app, mon_idx);
    // Full-monitor transparent wallpaper canvas (behind all windows, 100% click-through)
    let _ = win.set_size(PhysicalSize::new(m.w as u32, m.h as u32));
    let _ = win.set_position(PhysicalPosition::new(m.x, m.y));
    let _ = win.set_ignore_cursor_events(true);
    win::vibrancy::strip_native_caption_buttons(win, false);
    wake_webview_visibility(app, win);

    #[cfg(target_os = "windows")]
    if let Ok(raw) = win.hwnd() {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{
            GetWindowLongW, IsWindowVisible, SetWindowLongW, SetWindowPos, ShowWindow, GWL_EXSTYLE,
            SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, SW_HIDE,
            SW_SHOWNOACTIVATE, WS_EX_APPWINDOW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
            WS_EX_TRANSPARENT,
        };
        let hwnd = HWND(raw.0);
        unsafe {
            let ex = GetWindowLongW(hwnd, GWL_EXSTYLE);
            // CRITICAL: MUST clear WS_EX_APPWINDOW when setting WS_EX_TOOLWINDOW, otherwise
            // Windows 10/11 still lists "antiSky Desktop Widget" in Alt+Tab!
            let want = (ex | (WS_EX_NOACTIVATE.0 | WS_EX_TOOLWINDOW.0 | WS_EX_TRANSPARENT.0) as i32)
                & !(WS_EX_APPWINDOW.0 as i32);
            if want != ex {
                let was_vis = IsWindowVisible(hwnd).as_bool();
                if was_vis {
                    // Hide briefly so Explorer/DWM immediately removes it from Alt+Tab cache
                    let _ = ShowWindow(hwnd, SW_HIDE);
                }
                let _ = SetWindowLongW(hwnd, GWL_EXSTYLE, want);
                let _ = SetWindowPos(
                    hwnd,
                    None,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
                );
            }
            if !IsWindowVisible(hwnd).as_bool() {
                let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            }
            if mon_idx < CACHED_DW_HWNDS.len() {
                CACHED_DW_HWNDS[mon_idx].store(hwnd.0 as isize, Ordering::Relaxed);
            }
            // Anchor directly above `Progman`/`WorkerW` (NEVER HWND_BOTTOM which buries it behind wallpaper!)
            anchor_desktop_widgets_above_host(app, &[hwnd]);
        }
    }
}

fn all_desktop_widget_labels() -> Vec<String> {
    let mut out = vec!["desktopwidget".to_string()];
    for i in 1..=5 {
        out.push(format!("desktopwidget-{i}"));
    }
    out
}

pub fn hide_all_desktop_widgets(app: &AppHandle) {
    #[cfg(target_os = "windows")]
    for slot in &CACHED_DW_HWNDS {
        slot.store(0, Ordering::Relaxed);
    }
    for lbl in all_desktop_widget_labels() {
        if let Some(w) = app.get_webview_window(&lbl) {
            win::vibrancy::hide_overlay_now(&w);
            trim_hidden_window_memory(app, &w);
        }
    }
}

fn spawn_single_desktop_widget(app: &AppHandle, label: String, mon_idx: usize) {
    if let Some(win) = app.get_webview_window(&label) {
        configure_and_show_desktop_widget_on_monitor(app, &win, mon_idx);
        return;
    }
    let app_c = app.clone();
    std::thread::spawn(move || {
        let m = get_monitor_metrics_by_index(&app_c, mon_idx);
        let url_str = format!("desktopwidget.html?mon={mon_idx}");
        let built = WebviewWindowBuilder::new(&app_c, &label, WebviewUrl::App(url_str.into()))
            .title("antiSky Desktop Widget")
            .inner_size((m.w as f64 / m.scale).max(320.0), (m.h as f64 / m.scale).max(200.0))
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .always_on_top(false)
            .skip_taskbar(true)
            .resizable(false)
            .focused(false)
            .visible(false)
            .build();

        if let Ok(win) = built {
            let app_ui = app_c.clone();
            let _ = app_c.run_on_main_thread(move || {
                if crate::core::state::DESKTOP_WIDGET_ON.load(Ordering::SeqCst) {
                    configure_and_show_desktop_widget_on_monitor(&app_ui, &win, mon_idx);
                } else {
                    let _ = win.destroy();
                }
            });
        }
    });
}

#[tauri::command]
pub fn sync_desktop_widget(
    app: AppHandle,
    enabled: bool,
    _pos: String,
    _interactive: Option<bool>,
    all_monitors: Option<bool>,
) -> Result<(), String> {
    static DESKTOP_WIDGET_CREATING: AtomicBool = AtomicBool::new(false);

    crate::core::state::DESKTOP_WIDGET_ON.store(enabled, Ordering::SeqCst);
    if enabled && crate::core::state::GAME_FULLSCREEN_ACTIVE.load(Ordering::SeqCst) {
        return Ok(());
    }
    if !enabled {
        // Hide synchronously via Win32 SW_HIDE first, then force-destroy on main thread
        // as long as DESKTOP_WIDGET_ON stays false (never skips destroy due to stale is_visible).
        hide_all_desktop_widgets(&app);
        let app_c = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(60));
            let app_ui = app_c.clone();
            let _ = app_c.run_on_main_thread(move || {
                if !crate::core::state::DESKTOP_WIDGET_ON.load(Ordering::SeqCst) {
                    for lbl in all_desktop_widget_labels() {
                        if let Some(w) = app_ui.get_webview_window(&lbl) {
                            let _ = w.destroy();
                        }
                    }
                }
            });
        });
        return Ok(());
    }

    let multi = all_monitors.unwrap_or(false);
    let mons = list_monitors(&app);
    let primary_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);

    if !multi || mons.len() <= 1 {
        // Destroy any extra secondary monitor widgets when single-monitor mode is selected
        for i in 1..=5 {
            let lbl = format!("desktopwidget-{i}");
            if app.get_webview_window(&lbl).is_some() {
                destroy_window_deferred(&app, &lbl);
            }
        }
        if let Some(win) = app.get_webview_window("desktopwidget") {
            configure_and_show_desktop_widget_on_monitor(&app, &win, primary_idx);
            return Ok(());
        }
        if DESKTOP_WIDGET_CREATING.swap(true, Ordering::SeqCst) {
            return Ok(());
        }
        let app_c = app.clone();
        std::thread::spawn(move || {
            let m = get_monitor_metrics_by_index(&app_c, primary_idx);
            let url_str = format!("desktopwidget.html?mon={primary_idx}");
            let built = WebviewWindowBuilder::new(
                &app_c,
                "desktopwidget",
                WebviewUrl::App(url_str.into()),
            )
            .title("antiSky Desktop Widget")
            .inner_size((m.w as f64 / m.scale).max(320.0), (m.h as f64 / m.scale).max(200.0))
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .always_on_top(false)
            .skip_taskbar(true)
            .resizable(false)
            .focused(false)
            .visible(false)
            .build();

            if let Ok(win) = built {
                let app_ui = app_c.clone();
                let _ = app_c.run_on_main_thread(move || {
                    if crate::core::state::DESKTOP_WIDGET_ON.load(Ordering::SeqCst) {
                        configure_and_show_desktop_widget_on_monitor(&app_ui, &win, primary_idx);
                    } else {
                        let _ = win.destroy();
                    }
                });
            }
            DESKTOP_WIDGET_CREATING.store(false, Ordering::SeqCst);
        });
        return Ok(());
    }

    // Multi-monitor mode: spawn/position one widget per monitor (up to 6 monitors)
    let count = mons.len().min(6);
    for idx in 0..count {
        let lbl = if idx == 0 {
            "desktopwidget".to_string()
        } else {
            format!("desktopwidget-{idx}")
        };
        spawn_single_desktop_widget(&app, lbl, idx);
    }
    for idx in count..6 {
        let lbl = format!("desktopwidget-{idx}");
        if app.get_webview_window(&lbl).is_some() {
            destroy_window_deferred(&app, &lbl);
        }
    }
    Ok(())
}

/// Keeps `desktopwidget` anchored directly above `WorkerW` / `Progman` (and strictly below
/// every normal app window) at all times:
/// - Never pushes it to `HWND_BOTTOM` (which hides it behind the Windows wallpaper when clicking windowed apps!)
/// - Never calls `SetWindowPos` if it is already seated right above `desktop_host` (zero Win+D flash!)
#[cfg(target_os = "windows")]
pub fn keep_desktop_widget_visible_on_desktop(app: &AppHandle) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        IsIconic, IsWindowVisible, ShowWindow, SW_RESTORE, SW_SHOWNOACTIVATE,
    };

    if !crate::core::state::DESKTOP_WIDGET_ON.load(Ordering::SeqCst)
        || crate::core::state::GAME_FULLSCREEN_ACTIVE.load(Ordering::SeqCst)
        || crate::core::state::is_dock_off()
    {
        return;
    }
    let mut dw_hwnds: Vec<HWND> = Vec::new();
    for (idx, lbl) in all_desktop_widget_labels().into_iter().enumerate() {
        let mut raw_val: isize = 0;
        if let Some(win) = app.get_webview_window(&lbl) {
            if let Ok(raw) = win.hwnd() {
                raw_val = raw.0 as isize;
                dw_hwnds.push(HWND(raw.0));
            }
        }
        if idx < CACHED_DW_HWNDS.len() {
            CACHED_DW_HWNDS[idx].store(raw_val, Ordering::Relaxed);
        }
    }
    if dw_hwnds.is_empty() {
        return;
    }

    unsafe {
        for &dw_hwnd in &dw_hwnds {
            if IsIconic(dw_hwnd).as_bool() {
                let _ = ShowWindow(dw_hwnd, SW_RESTORE);
                let _ = ShowWindow(dw_hwnd, SW_SHOWNOACTIVATE);
            } else if !IsWindowVisible(dw_hwnd).as_bool() {
                let _ = ShowWindow(dw_hwnd, SW_SHOWNOACTIVATE);
            }
        }
        anchor_desktop_widgets_above_host(app, &dw_hwnds);
    }
}

#[cfg(not(target_os = "windows"))]
pub fn keep_desktop_widget_visible_on_desktop(_app: &AppHandle) {}

// ======================== Disposable 0 MB Idle RAM AI Depth Worker ========================

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiDepthJob {
    pub key: String,
    pub data_url: String,
    pub mode: String,
    pub low_end: bool,
    pub for_live_widget: bool,
}

static AI_QUEUE: OnceLock<Mutex<std::collections::VecDeque<AiDepthJob>>> = OnceLock::new();
static AI_WORKER_READY: AtomicBool = AtomicBool::new(false);
static AI_WORKER_SPAWNING: AtomicBool = AtomicBool::new(false);
static AI_REAPER_STARTED: AtomicBool = AtomicBool::new(false);
static AI_LAST_ACTIVITY_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

fn ai_now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn ai_queue() -> &'static Mutex<std::collections::VecDeque<AiDepthJob>> {
    AI_QUEUE.get_or_init(|| Mutex::new(std::collections::VecDeque::new()))
}

fn ensure_ai_reaper(app: &AppHandle) {
    if AI_REAPER_STARTED.swap(true, Ordering::SeqCst) {
        return;
    }
    let app_c = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_secs(2));
        if app_c.get_webview_window("ai-worker").is_none() {
            AI_WORKER_READY.store(false, Ordering::SeqCst);
            continue;
        }
        let idle_ms = ai_now_ms().saturating_sub(AI_LAST_ACTIVITY_MS.load(Ordering::SeqCst));
        let queue_empty = ai_queue().lock().map(|q| q.is_empty()).unwrap_or(true);
        // Destroy disposable AI worker 35 seconds after finishing all jobs -> 0 MB idle AI RAM
        // without thrashing WebView2/WASM spawn-destroy cycles on 15-30s slideshows!
        if queue_empty && idle_ms >= 35_000 {
            AI_WORKER_READY.store(false, Ordering::SeqCst);
            let app_ui = app_c.clone();
            let _ = app_c.run_on_main_thread(move || {
                if let Some(w) = app_ui.get_webview_window("ai-worker") {
                    let _ = w.destroy();
                }
            });
        }
    });
}

fn dispatch_next_ai_job(app: &AppHandle) {
    if !AI_WORKER_READY.load(Ordering::SeqCst) {
        return;
    }
    let next = ai_queue().lock().ok().and_then(|mut q| q.pop_front());
    if let Some(job) = next {
        AI_LAST_ACTIVITY_MS.store(ai_now_ms(), Ordering::SeqCst);
        let _ = tauri::Emitter::emit_to(app, "ai-worker", "ai-worker:job", job);
    }
}

#[tauri::command]
pub fn request_ai_depth_job(app: AppHandle, job: AiDepthJob) {
    ensure_ai_reaper(&app);
    AI_LAST_ACTIVITY_MS.store(ai_now_ms(), Ordering::SeqCst);
    if let Ok(mut q) = ai_queue().lock() {
        if !q.iter().any(|x| x.key == job.key) {
            q.push_back(job);
        }
    }
    if AI_WORKER_READY.load(Ordering::SeqCst) && app.get_webview_window("ai-worker").is_some() {
        dispatch_next_ai_job(&app);
        return;
    }
    if AI_WORKER_SPAWNING.swap(true, Ordering::SeqCst) {
        return;
    }
    let app_c = app.clone();
    std::thread::spawn(move || {
        let _ = WebviewWindowBuilder::new(
            &app_c,
            "ai-worker",
            WebviewUrl::App("ai-worker.html".into()),
        )
        .title("antiSky AI Depth Worker")
        .inner_size(64.0, 64.0)
        .decorations(false)
        .skip_taskbar(true)
        .focused(false)
        .visible(false)
        .build();
        AI_WORKER_SPAWNING.store(false, Ordering::SeqCst);
    });
}

#[tauri::command]
pub fn ai_worker_ready(app: AppHandle) {
    AI_WORKER_READY.store(true, Ordering::SeqCst);
    AI_LAST_ACTIVITY_MS.store(ai_now_ms(), Ordering::SeqCst);
    dispatch_next_ai_job(&app);
}

#[tauri::command]
pub fn ai_worker_job_done(app: AppHandle, key: String, ok: bool, method: String) {
    AI_LAST_ACTIVITY_MS.store(ai_now_ms(), Ordering::SeqCst);
    let _ = tauri::Emitter::emit(
        &app,
        "depth:mask-ready",
        serde_json::json!({ "key": key, "ok": ok, "method": method }),
    );
    dispatch_next_ai_job(&app);
}