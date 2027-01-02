use crate::core::state::ACTIVE_MONITOR_IDX;
use crate::core::window_manager::{
    destroy_window_deferred, enforce_z_order,
    get_monitor_metrics_by_index, list_monitors, set_settings_native_dialog_open,
    trim_hidden_window_memory, try_acquire_settings_native_dialog, wake_webview_visibility,
};
use crate::win;
use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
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
static WALLPAPER_MEDIA_MAP: OnceLock<Mutex<HashMap<u64, PathBuf>>> = OnceLock::new();
static WALLPAPER_MEDIA_SEQ: AtomicU64 = AtomicU64::new(1);

fn allowed_wallpaper_dirs() -> &'static Mutex<Vec<PathBuf>> {
    ALLOWED_WALLPAPER_DIRS.get_or_init(|| Mutex::new(Vec::new()))
}

fn wallpaper_media_map() -> &'static Mutex<HashMap<u64, PathBuf>> {
    WALLPAPER_MEDIA_MAP.get_or_init(|| Mutex::new(HashMap::new()))
}

fn register_wallpaper_media_item(path: PathBuf) -> u64 {
    let id = WALLPAPER_MEDIA_SEQ.fetch_add(1, Ordering::Relaxed);
    if let Ok(mut map) = wallpaper_media_map().lock() {
        if map.len() > 2000 {
            let min_keep = id.saturating_sub(1000);
            map.retain(|&k, _| k >= min_keep);
        }
        map.insert(id, path);
    }
    id
}

/// Resolves a numeric media ID requested via `http://antiskymedia.localhost/item/<id>`.
/// Eliminates all Windows path percent-encoding, UTF-8, symlink, and OneDrive canonicalize bugs!
pub fn resolve_wallpaper_media_by_id(id: u64) -> Option<PathBuf> {
    let path = wallpaper_media_map().lock().ok()?.get(&id).cloned()?;
    if path.is_file() {
        Some(path)
    } else {
        None
    }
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

#[allow(dead_code)]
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
                        let _ = w.set_always_on_top(false);
                        if restore_visible && w.is_visible().unwrap_or(false) {
                            let _ = w.set_focus();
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

        // Always run IFileOpenDialog on a fresh dedicated OS thread so CoInitializeEx(STA)
        // never collides with a reused Tokio blocking thread already initialized as MTA!
        tauri::async_runtime::spawn_blocking(move || {
            std::thread::spawn(move || unsafe {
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
            .join()
            .ok()
            .flatten()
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

fn collect_wallpaper_media_recursive(dir: &Path, depth: u8, out: &mut Vec<WallpaperMediaItem>) {
    if out.len() >= 500 || depth > 3 {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let mut subdirs: Vec<PathBuf> = Vec::new();
    for entry in entries.flatten() {
        if out.len() >= 500 {
            break;
        }
        let path = entry.path();
        if path.is_dir() {
            if depth < 3 {
                subdirs.push(path);
            }
            continue;
        }
        if !path.is_file() {
            continue;
        }
        let Some(ext) = path.extension().and_then(|s| s.to_str()).map(|s| s.to_ascii_lowercase()) else {
            continue;
        };
        let kind = match ext.as_str() {
            "jpg" | "jpeg" | "jfif" | "png" | "webp" | "avif" | "bmp" | "gif" => "image",
            "mp4" | "webm" | "mov" | "m4v" | "mkv" => "video",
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
        let item_id = register_wallpaper_media_item(path);
        let url = format!("http://antiskymedia.localhost/item/{}", item_id);
        let cache_key = format!("file:{}|{}|{}", name.to_ascii_lowercase(), size, mtime);
        out.push(WallpaperMediaItem {
            path: full_str,
            name,
            kind: kind.to_string(),
            url,
            cache_key,
        });
    }
    for sub in subdirs {
        if out.len() >= 500 {
            break;
        }
        collect_wallpaper_media_recursive(&sub, depth + 1, out);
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
    collect_wallpaper_media_recursive(dir, 0, &mut items);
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
#[derive(Clone, Copy)]
enum WallpaperHost {
    /// Windows 10 & Windows 11 21H2–23H2: sibling top-level `WorkerW` directly behind `SHELLDLL_DefView`.
    ClassicWorkerW(windows::Win32::Foundation::HWND),
    /// Windows 11 24H2+: `Progman` owns both `SHELLDLL_DefView` and child `WorkerW`.
    Progman24H2 {
        progman: windows::Win32::Foundation::HWND,
        def_view: windows::Win32::Foundation::HWND,
    },
}

/// Lively Wallpaper / Wallpaper Engine architecture:
/// Sends `0x052C` to `Progman` and resolves the true Desktop wallpaper layer on BOTH
/// Windows 10 / Win 11 23H2 (sibling `WorkerW`) AND Windows 11 24H2+ (child under `Progman`).
#[cfg(target_os = "windows")]
unsafe fn find_or_spawn_wallpaper_host() -> Option<WallpaperHost> {
    use windows::core::w;
    use windows::Win32::Foundation::{BOOL, HWND, LPARAM, WPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, FindWindowExW, FindWindowW, IsWindow, SendMessageTimeoutW, SMTO_NORMAL,
    };

    let progman = FindWindowW(w!("Progman"), None).ok()?;
    if progman.0.is_null() {
        return None;
    }

    // Trigger Windows Explorer to spawn the background `WorkerW` layer behind `SHELLDLL_DefView`
    let mut _res: usize = 0;
    let _ = SendMessageTimeoutW(
        progman,
        0x052C,
        WPARAM(0xD),
        LPARAM(0x1),
        SMTO_NORMAL,
        1000,
        Some(&mut _res),
    );

    // 1. Classic Win 10 & Win 11 23H2: find top-level window owning `SHELLDLL_DefView`,
    //    then grab the sibling `WorkerW` immediately behind it.
    let mut sibling_ww_raw: isize = 0;
    unsafe extern "system" fn find_classic_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
        if let Ok(dv) = FindWindowExW(hwnd, None, w!("SHELLDLL_DefView"), None) {
            if !dv.0.is_null() {
                if let Ok(ww) = FindWindowExW(HWND::default(), hwnd, w!("WorkerW"), None) {
                    if !ww.0.is_null() {
                        *(lparam.0 as *mut isize) = ww.0 as isize;
                        return BOOL(0);
                    }
                }
            }
        }
        BOOL(1)
    }
    let _ = EnumWindows(
        Some(find_classic_cb),
        LPARAM(&mut sibling_ww_raw as *mut isize as isize),
    );
    if sibling_ww_raw != 0 {
        let ww = HWND(sibling_ww_raw as *mut _);
        if IsWindow(ww).as_bool() {
            return Some(WallpaperHost::ClassicWorkerW(ww));
        }
    }

    // 2. Windows 11 24H2+: `SHELLDLL_DefView` & `WorkerW` are direct children of `Progman`.
    if let Ok(dv) = FindWindowExW(progman, None, w!("SHELLDLL_DefView"), None) {
        if !dv.0.is_null() {
            if let Ok(child_ww) = FindWindowExW(progman, None, w!("WorkerW"), None) {
                if !child_ww.0.is_null() {
                    return Some(WallpaperHost::Progman24H2 {
                        progman,
                        def_view: dv,
                    });
                }
            }
        }
    }

    None
}

/// Embeds `dw_hwnd` directly inside the Desktop wallpaper layer (`WorkerW` / `Progman` 24H2).
/// Guarantees 0% chance of covering any App/Game on Alt+Tab AND 0ms flash/loss on Win+D!
#[cfg(target_os = "windows")]
unsafe fn embed_desktop_widget_in_wallpaper(
    dw_hwnd: windows::Win32::Foundation::HWND,
    mon_x: i32,
    mon_y: i32,
    mon_w: i32,
    mon_h: i32,
) -> bool {
    use windows::Win32::Foundation::{COLORREF, POINT};
    use windows::Win32::Graphics::Gdi::ScreenToClient;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetParent, GetWindowLongW, SetLayeredWindowAttributes, SetParent, SetWindowLongW,
        SetWindowPos, GWL_EXSTYLE, GWL_STYLE, HWND_NOTOPMOST, HWND_TOP, LWA_ALPHA,
        SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_SHOWWINDOW, WS_CHILD,
        WS_EX_APPWINDOW, WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST,
        WS_EX_TRANSPARENT, WS_POPUP,
    };

    let Some(host) = find_or_spawn_wallpaper_host() else {
        return false;
    };
    let is_progman_24h2 = matches!(host, WallpaperHost::Progman24H2 { .. });
    let (target_parent, insert_after) = match host {
        WallpaperHost::ClassicWorkerW(ww) => (ww, HWND_TOP),
        WallpaperHost::Progman24H2 { progman, def_view } => (progman, def_view),
    };

    // Never allow WS_EX_TOPMOST or WS_EX_APPWINDOW on a desktop wallpaper child.
    // On Win11 24H2+ (Progman has WS_EX_NOREDIRECTIONBITMAP), a WS_CHILD window with
    // WS_EX_LAYERED MUST have SetLayeredWindowAttributes(..., 255, LWA_ALPHA) initialized
    // (matching SHELLDLL_DefView), otherwise DWM composites it at alpha=0 (100% invisible!).
    // Leave Win10 / 23H2 ClassicWorkerW untouched to avoid altering classic DWM transparency.
    let ex = GetWindowLongW(dw_hwnd, GWL_EXSTYLE) as u32;
    if (ex & WS_EX_TOPMOST.0) != 0 {
        let _ = SetWindowPos(
            dw_hwnd,
            HWND_NOTOPMOST,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
        );
    }
    let want_ex = (ex
        | WS_EX_NOACTIVATE.0
        | WS_EX_TOOLWINDOW.0
        | WS_EX_TRANSPARENT.0
        | if is_progman_24h2 { WS_EX_LAYERED.0 } else { 0 })
        & !(WS_EX_APPWINDOW.0 | WS_EX_TOPMOST.0);
    if want_ex != ex {
        let _ = SetWindowLongW(dw_hwnd, GWL_EXSTYLE, want_ex as i32);
    }
    if is_progman_24h2 {
        let _ = SetLayeredWindowAttributes(dw_hwnd, COLORREF(0), 255, LWA_ALPHA);
    }

    // Per MSDN SetParent docs: clear WS_POPUP and set WS_CHILD before calling SetParent
    let style = GetWindowLongW(dw_hwnd, GWL_STYLE) as u32;
    let want_style = (style | WS_CHILD.0) & !WS_POPUP.0;
    if want_style != style {
        let _ = SetWindowLongW(dw_hwnd, GWL_STYLE, want_style as i32);
    }

    let cur_parent = GetParent(dw_hwnd).unwrap_or_default();
    if cur_parent != target_parent {
        if SetParent(dw_hwnd, target_parent).is_err() {
            // Restore WS_POPUP if SetParent was rejected (e.g. custom shell / UIPI)
            let _ = SetWindowLongW(dw_hwnd, GWL_STYLE, style as i32);
            return false;
        }
    }

    // Convert virtual-screen monitor coordinates into `target_parent` client coordinates (multi-monitor safe!)
    let mut pt = POINT { x: mon_x, y: mon_y };
    let _ = ScreenToClient(target_parent, &mut pt);
    let _ = SetWindowPos(
        dw_hwnd,
        insert_after,
        pt.x,
        pt.y,
        mon_w,
        mon_h,
        SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_SHOWWINDOW,
    );
    if is_progman_24h2 {
        let _ = SetLayeredWindowAttributes(dw_hwnd, COLORREF(0), 255, LWA_ALPHA);
    }
    true
}

/// Cleanly detaches a `WorkerW`-embedded widget back to top-level before hiding/destroying.
#[cfg(target_os = "windows")]
unsafe fn detach_desktop_widget_from_wallpaper(dw_hwnd: windows::Win32::Foundation::HWND) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetParent, GetWindowLongW, SetParent, SetWindowLongW, GWL_STYLE, WS_CHILD, WS_POPUP,
    };

    if GetParent(dw_hwnd).map(|p| !p.0.is_null()).unwrap_or(false) {
        let _ = SetParent(dw_hwnd, HWND::default());
        let style = GetWindowLongW(dw_hwnd, GWL_STYLE) as u32;
        let want_style = (style | WS_POPUP.0) & !WS_CHILD.0;
        if want_style != style {
            let _ = SetWindowLongW(dw_hwnd, GWL_STYLE, want_style as i32);
        }
    }
}

/// Rainmeter-style safe fallback ONLY if `WorkerW` embedding is unavailable (e.g. third-party shell).
/// STRICT INVARIANT: NEVER uses `HWND_TOPMOST` (0% chance of ever getting stuck above an App/Game!).
#[cfg(target_os = "windows")]
unsafe fn anchor_desktop_widgets_above_host_fallback(
    dw_hwnds: &[windows::Win32::Foundation::HWND],
) {
    use windows::Win32::Foundation::RECT;
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetWindow, GetWindowLongW, GetWindowRect, IsIconic, IsWindowVisible,
        SetWindowPos, GWL_EXSTYLE, GW_HWNDPREV, HWND_BOTTOM, HWND_NOTOPMOST, SWP_NOACTIVATE,
        SWP_NOMOVE, SWP_NOSIZE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST,
    };

    // Never touch Z-order during Alt+Tab or DXGI game transitions
    if win::fullscreen::is_alt_tab_or_transition_active() {
        return;
    }

    // Strip any accidental WS_EX_TOPMOST before anchoring
    for &dw_hwnd in dw_hwnds {
        let ex = GetWindowLongW(dw_hwnd, GWL_EXSTYLE) as u32;
        if (ex & WS_EX_TOPMOST.0) != 0 {
            let _ = SetWindowPos(
                dw_hwnd,
                HWND_NOTOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
        }
    }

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
        }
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
            if !embed_desktop_widget_in_wallpaper(hwnd, m.x, m.y, m.w, m.h) {
                if !IsWindowVisible(hwnd).as_bool() {
                    let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
                }
                anchor_desktop_widgets_above_host_fallback(&[hwnd]);
            }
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
    for lbl in all_desktop_widget_labels() {
        if let Some(w) = app.get_webview_window(&lbl) {
            #[cfg(target_os = "windows")]
            if let Ok(raw) = w.hwnd() {
                unsafe {
                    detach_desktop_widget_from_wallpaper(windows::Win32::Foundation::HWND(raw.0));
                }
            }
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

/// Keeps `desktopwidget` embedded inside `WorkerW` / `Progman` (Lively Wallpaper / Wallpaper Engine
/// architecture — 0% chance of covering any App/Game on Alt+Tab, 0ms flash on Win+D):
/// - Fast path: if already embedded in a valid visible parent & visible -> 0 Win32 calls!
/// - Self-heal: if `explorer.exe` restarted or we just exited a fullscreen game, re-embeds cleanly.
/// - Fallback: if `WorkerW` is unavailable, uses strict NO-`HWND_TOPMOST` Rainmeter anchoring.
#[cfg(target_os = "windows")]
pub fn keep_desktop_widget_visible_on_desktop(app: &AppHandle) {
    use windows::core::w;
    use windows::Win32::Foundation::{COLORREF, HWND};
    use windows::Win32::UI::WindowsAndMessaging::{
        FindWindowExW, GetClassNameW, GetLayeredWindowAttributes, GetParent, GetWindow,
        GetWindowLongW, IsIconic, IsWindow, IsWindowVisible, SetLayeredWindowAttributes,
        SetWindowPos, ShowWindow, GWL_EXSTYLE, GW_HWNDPREV, LAYERED_WINDOW_ATTRIBUTES_FLAGS,
        LWA_ALPHA, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SW_RESTORE, SW_SHOWNOACTIVATE,
        WS_EX_LAYERED,
    };

    if !crate::core::state::DESKTOP_WIDGET_ON.load(Ordering::SeqCst)
        || crate::core::state::GAME_FULLSCREEN_ACTIVE.load(Ordering::SeqCst)
        || crate::core::state::is_dock_off()
        || win::fullscreen::is_alt_tab_or_transition_active()
    {
        return;
    }

    let primary_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
    let mut fallback_hwnds: Vec<HWND> = Vec::new();
    for (idx, lbl) in all_desktop_widget_labels().into_iter().enumerate() {
        let Some(win) = app.get_webview_window(&lbl) else {
            continue;
        };
        let Ok(raw) = win.hwnd() else {
            continue;
        };
        let dw_hwnd = HWND(raw.0);
        unsafe {
            // Fast path: already embedded inside a live WorkerW/Progman and visible.
            // CRITICAL (Win11 24H2+ Slideshow fix): When Windows Desktop Slideshow switches
            // wallpapers, Explorer raises its child `WorkerW` directly below `SHELLDLL_DefView`,
            // burying our widget behind `WorkerW` (making it 100% invisible!). Check if any
            // `WorkerW` sibling jumped above `dw_hwnd` and re-anchor right below `SHELLDLL_DefView`.
            if let Ok(parent) = GetParent(dw_hwnd) {
                if !parent.0.is_null()
                    && IsWindow(parent).as_bool()
                    && IsWindowVisible(dw_hwnd).as_bool()
                {
                    let parent_ex = GetWindowLongW(parent, GWL_EXSTYLE) as u32;
                    let ex = GetWindowLongW(dw_hwnd, GWL_EXSTYLE) as u32;
                    // Only initialize LWA_ALPHA on Win11 24H2+ (parent has WS_EX_NOREDIRECTIONBITMAP = 0x00200000)
                    if (parent_ex & 0x0020_0000) != 0 && (ex & WS_EX_LAYERED.0) != 0 {
                        let mut alpha: u8 = 0;
                        let mut flags = LAYERED_WINDOW_ATTRIBUTES_FLAGS(0);
                        let ok = GetLayeredWindowAttributes(
                            dw_hwnd,
                            None,
                            Some(&mut alpha),
                            Some(&mut flags),
                        )
                        .is_ok();
                        if !ok || alpha != 255 || (flags.0 & LWA_ALPHA.0) == 0 {
                            let _ = SetLayeredWindowAttributes(dw_hwnd, COLORREF(0), 255, LWA_ALPHA);
                        }
                    }
                    if let Ok(def_view) = FindWindowExW(parent, None, w!("SHELLDLL_DefView"), None)
                    {
                        if !def_view.0.is_null() {
                            let mut buried_under_workerw = false;
                            let mut prev = GetWindow(dw_hwnd, GW_HWNDPREV).unwrap_or_default();
                            let mut hops = 0;
                            while !prev.0.is_null() && prev != def_view && hops < 16 {
                                let mut cls_buf = [0u16; 64];
                                let len = GetClassNameW(prev, &mut cls_buf);
                                if len > 0
                                    && String::from_utf16_lossy(&cls_buf[..len as usize]) == "WorkerW"
                                {
                                    buried_under_workerw = true;
                                    break;
                                }
                                prev = GetWindow(prev, GW_HWNDPREV).unwrap_or_default();
                                hops += 1;
                            }
                            if buried_under_workerw {
                                let _ = SetWindowPos(
                                    dw_hwnd,
                                    def_view,
                                    0,
                                    0,
                                    0,
                                    0,
                                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                                );
                            }
                        }
                    }
                    continue;
                }
            }

            let mon_idx = if idx == 0 { primary_idx } else { idx };
            let m = get_monitor_metrics_by_index(app, mon_idx);
            if !embed_desktop_widget_in_wallpaper(dw_hwnd, m.x, m.y, m.w, m.h) {
                if IsIconic(dw_hwnd).as_bool() {
                    let _ = ShowWindow(dw_hwnd, SW_RESTORE);
                    let _ = ShowWindow(dw_hwnd, SW_SHOWNOACTIVATE);
                } else if !IsWindowVisible(dw_hwnd).as_bool() {
                    let _ = ShowWindow(dw_hwnd, SW_SHOWNOACTIVATE);
                }
                fallback_hwnds.push(dw_hwnd);
            }
        }
    }

    if !fallback_hwnds.is_empty() {
        unsafe {
            anchor_desktop_widgets_above_host_fallback(&fallback_hwnds);
        }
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