use crate::bridge;
use crate::core::{logger, updater};
use crate::storage;
use crate::storage::pinned::{load_pinned_apps, save_pinned_apps, PinnedApp};
use crate::win;
use crate::win::hotkey::HotkeyBinding;
use tauri::{AppHandle, Emitter};

#[tauri::command]
pub fn sync_global_hotkeys(bindings: Vec<HotkeyBinding>) {
    win::hotkey::update_dynamic_hotkeys(bindings);
}

#[tauri::command]
pub async fn load_app_state() -> Option<serde_json::Value> {
    tauri::async_runtime::spawn_blocking(storage::config::load_app_state)
        .await
        .ok()
        .flatten()
}

#[tauri::command]
pub async fn save_app_state(state: serde_json::Value) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || storage::config::save_app_state(&state))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn browser_command(payload: serde_json::Value) {
    bridge::browser_ws::send_browser_command(payload);
}

#[tauri::command]
pub async fn execute_macro(macro_type: String, value: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || win::macros::run_macro(&macro_type, &value))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(target_os = "windows")]
fn find_desktop_listview_hwnd() -> Option<windows::Win32::Foundation::HWND> {
    use windows::core::w;
    use windows::Win32::Foundation::{BOOL, HWND, LPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{EnumWindows, FindWindowExW, FindWindowW};

    unsafe {
        let progman = FindWindowW(w!("Progman"), None).ok();
        if let Some(pm) = progman {
            if let Ok(def_view) = FindWindowExW(pm, None, w!("SHELLDLL_DefView"), None) {
                if !def_view.0.is_null() {
                    if let Ok(lv) = FindWindowExW(def_view, None, w!("SysListView32"), None) {
                        if !lv.0.is_null() {
                            return Some(lv);
                        }
                    }
                }
            }
        }
        // Fallback when WorkerW owns SHELLDLL_DefView (e.g. Wallpaper Engine / Win11 desktop)
        let mut found: isize = 0;
        unsafe extern "system" fn enum_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
            if let Ok(def_view) = FindWindowExW(hwnd, None, w!("SHELLDLL_DefView"), None) {
                if !def_view.0.is_null() {
                    if let Ok(lv) = FindWindowExW(def_view, None, w!("SysListView32"), None) {
                        if !lv.0.is_null() {
                            *(lparam.0 as *mut isize) = lv.0 as isize;
                            return BOOL(0);
                        }
                    }
                }
            }
            BOOL(1)
        }
        let _ = EnumWindows(Some(enum_cb), LPARAM(&mut found as *mut isize as isize));
        if found != 0 {
            Some(HWND(found as *mut std::ffi::c_void))
        } else {
            None
        }
    }
}

#[tauri::command]
pub fn set_hide_shortcut_arrow(hide: bool) {
    win::windows_tracker::set_hide_shortcut_arrow(hide);
}

#[tauri::command]
pub fn are_desktop_icons_visible() -> bool {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::UI::WindowsAndMessaging::IsWindowVisible;
        if let Some(lv) = find_desktop_listview_hwnd() {
            return unsafe { IsWindowVisible(lv).as_bool() };
        }
    }
    true
}

#[tauri::command]
pub fn toggle_desktop_icons(show: Option<bool>) -> bool {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::UI::WindowsAndMessaging::{IsWindowVisible, ShowWindow, SW_HIDE, SW_SHOW};
        if let Some(lv) = find_desktop_listview_hwnd() {
            unsafe {
                let cur = IsWindowVisible(lv).as_bool();
                let next = show.unwrap_or(!cur);
                let _ = ShowWindow(lv, if next { SW_SHOW } else { SW_HIDE });
                return next;
            }
        }
    }
    show.unwrap_or(true)
}

#[tauri::command]
pub fn is_running_as_admin() -> bool {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::Foundation::{CloseHandle, HANDLE};
        use windows::Win32::Security::{
            GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY,
        };
        use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

        unsafe {
            let mut token = HANDLE::default();
            if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token).is_err() {
                return false;
            }
            let mut elevation = TOKEN_ELEVATION::default();
            let mut ret_len = 0u32;
            let ok = GetTokenInformation(
                token,
                TokenElevation,
                Some(&mut elevation as *mut _ as *mut _),
                std::mem::size_of::<TOKEN_ELEVATION>() as u32,
                &mut ret_len,
            )
            .is_ok();
            let _ = CloseHandle(token);
            ok && elevation.TokenIsElevated != 0
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}

#[tauri::command]
pub fn quit_dock_app(app: AppHandle) {
    use tauri::Manager;
    // Immediately hide visible UI windows via direct Win32 SW_HIDE so the user gets instant feedback
    for lbl in ["settings", "dock", "island", "contextmenu", "preview", "launcher", "snip", "videoplayer"] {
        if let Some(w) = app.get_webview_window(lbl) {
            crate::win::vibrancy::hide_overlay_now(&w);
        }
    }
    crate::commands::windows::hide_all_desktop_widgets(&app);
    let _ = app.emit("dock:flush-state", ());

    let app_c = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(100));
        crate::core::state::release_instance_mutex();
        crate::win::appbar::remove_appbar();
        if crate::win::taskbar::is_taskbar_hidden() {
            crate::win::taskbar::restore_windows_taskbar();
        }
        app_c.exit(0);
        std::thread::sleep(std::time::Duration::from_millis(450));
        std::process::exit(0);
    });
}

#[tauri::command]
pub async fn restart_as_admin(app: AppHandle) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;
        use tauri::Manager;
        use windows::core::PCWSTR;
        use windows::Win32::UI::Shell::ShellExecuteW;
        use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

        if let Some(st) = app.get_webview_window("settings") {
            let _ = st.hide();
        }
        if let Some(dock) = app.get_webview_window("dock") {
            let _ = dock.set_always_on_top(false);
        }

        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let exe_str = exe.to_string_lossy();
        let clean_exe = exe_str.strip_prefix(r"\\?\").unwrap_or(&exe_str).to_string();
        let work_dir = std::path::Path::new(&clean_exe)
            .parent()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default();

        let launch_res = tauri::async_runtime::spawn_blocking(move || -> isize {
            let verb: Vec<u16> = OsStr::new("runas").encode_wide().chain(Some(0)).collect();
            let file: Vec<u16> = OsStr::new(&clean_exe).encode_wide().chain(Some(0)).collect();
            let params: Vec<u16> = OsStr::new("--restart-admin").encode_wide().chain(Some(0)).collect();
            let dir: Vec<u16> = OsStr::new(&work_dir).encode_wide().chain(Some(0)).collect();
            let dir_ptr = if work_dir.is_empty() {
                PCWSTR::null()
            } else {
                PCWSTR(dir.as_ptr())
            };
            let res = unsafe {
                ShellExecuteW(
                    None,
                    PCWSTR(verb.as_ptr()),
                    PCWSTR(file.as_ptr()),
                    PCWSTR(params.as_ptr()),
                    dir_ptr,
                    SW_SHOWNORMAL,
                )
            };
            res.0 as isize
        })
        .await
        .map_err(|e| e.to_string())?;

        if launch_res <= 32 {
            if let Some(dock) = app.get_webview_window("dock") {
                let _ = dock.set_always_on_top(true);
            }
            return Err("Người dùng đã hủy hoặc không thể nâng quyền Admin (UAC)".into());
        }

        // Release single-instance mutex BEFORE exiting so the elevated process acquires it immediately!
        crate::core::state::release_instance_mutex();
        crate::win::appbar::remove_appbar();
        if crate::win::taskbar::is_taskbar_hidden() {
            crate::win::taskbar::restore_windows_taskbar();
        }
        std::thread::spawn(|| {
            std::thread::sleep(std::time::Duration::from_millis(1500));
            std::process::exit(0);
        });
        app.exit(0);
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
        Err("Only supported on Windows".into())
    }
}

#[tauri::command]
pub async fn get_autostart() -> bool {
    tauri::async_runtime::spawn_blocking(win::autostart::is_autostart_enabled)
        .await
        .unwrap_or(false)
}

#[tauri::command]
pub async fn set_autostart(enabled: bool) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || win::autostart::set_autostart(enabled))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_system_status() -> win::status::SystemStatus {
    tauri::async_runtime::spawn_blocking(win::status::get_system_status)
        .await
        .unwrap_or(win::status::SystemStatus {
            online: true,
            layout: "VIE".into(),
        })
}

#[tauri::command]
pub async fn open_start_menu() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(win::status::open_start_menu)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn switch_input_language() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(win::status::switch_input_language)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn open_wifi_settings() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(win::status::open_wifi_settings)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn open_task_manager() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(win::status::open_task_manager)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn open_notification_center() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(win::status::open_notification_center)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn list_windows_notifications() -> Vec<win::notifications::WinNotificationItem> {
    tauri::async_runtime::spawn_blocking(|| win::notifications::list_windows_notifications(30))
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn dismiss_windows_notification(primary_id: String, tag: String, group: String) -> bool {
    tauri::async_runtime::spawn_blocking(move || {
        win::notifications::dismiss_windows_notification(&primary_id, &tag, &group)
    })
    .await
    .unwrap_or(false)
}

#[tauri::command]
pub async fn clear_all_windows_notifications(primary_ids: Vec<String>) -> usize {
    tauri::async_runtime::spawn_blocking(move || {
        win::notifications::clear_all_windows_notifications(&primary_ids)
    })
    .await
    .unwrap_or(0)
}

#[tauri::command]
pub async fn get_quick_toggles() -> win::status::QuickTogglesState {
    tauri::async_runtime::spawn_blocking(win::status::get_quick_toggles)
        .await
        .unwrap_or(win::status::QuickTogglesState {
            wifi: true,
            bluetooth: true,
            airplane: false,
            battery_saver: false,
            night_light: false,
            hotspot: false,
        })
}

#[tauri::command]
pub async fn open_quick_setting_uri(key: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || win::status::open_quick_setting_uri(&key))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn open_recycle_bin() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(win::status::open_recycle_bin)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn list_systray_icons_inline() -> Vec<win::systray::TrayIconEntry> {
    tauri::async_runtime::spawn_blocking(win::systray::list_tray_icons)
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn open_tray_overflow(
    app: AppHandle,
    anchor_x: Option<f64>,
    anchor_y: Option<f64>,
    pos: Option<String>,
) -> Result<(), String> {
    use crate::core::state::{get_current_edge, ACTIVE_MONITOR_IDX};
    use crate::core::window_manager::get_monitor_metrics_by_index;
    use std::sync::atomic::Ordering;
    use tauri::Manager;

    let edge = pos.unwrap_or_else(get_current_edge);
    let mon_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
    let m = get_monitor_metrics_by_index(&app, mon_idx);
    let mon_rect = Some((m.x, m.y, m.w, m.h));

    let (dock_rect, anchor) = if let Some(dock) = app.get_webview_window("dock") {
        let dp = dock.outer_position().ok();
        let ds = dock.outer_size().ok();
        if let (Some(p), Some(s)) = (dp, ds) {
            let ax = p.x + (anchor_x.unwrap_or(0.0) * m.scale).round() as i32;
            let ay = p.y + (anchor_y.unwrap_or(0.0) * m.scale).round() as i32;
            (Some((p.x, p.y, s.width as i32, s.height as i32)), Some((ax, ay)))
        } else {
            (None, None)
        }
    } else {
        (None, None)
    };

    tauri::async_runtime::spawn_blocking(move || {
        win::status::open_tray_overflow_at(anchor, &edge, dock_rect, mon_rect)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn set_clipboard_text(text: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || win::clipboard::write_clipboard_text(&text))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn copy_files_to_clipboard(paths: Vec<String>) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || win::clipboard::write_clipboard_files(&paths))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn inspect_shelf_files(paths: Vec<String>) -> Vec<win::clipboard::ShelfFileInfo> {
    tauri::async_runtime::spawn_blocking(move || win::clipboard::inspect_shelf_files(&paths))
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn reveal_in_explorer(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || win::clipboard::reveal_in_explorer(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn start_file_drag(app: AppHandle, paths: Vec<String>) -> Result<bool, String> {
    use std::sync::atomic::Ordering;
    use std::sync::mpsc;

    crate::core::state::ISLAND_DRAG_OUT_ACTIVE.store(true, Ordering::SeqCst);
    let (tx, rx) = mpsc::channel::<Result<bool, String>>();
    let dispatch_res = app.run_on_main_thread(move || {
        let res = win::clipboard::start_native_file_drag_on_ui_thread(&paths);
        crate::core::state::ISLAND_DRAG_OUT_ACTIVE.store(false, Ordering::SeqCst);
        let _ = tx.send(res);
    });
    if let Err(e) = dispatch_res {
        crate::core::state::ISLAND_DRAG_OUT_ACTIVE.store(false, Ordering::SeqCst);
        return Err(e.to_string());
    }

    let out = tauri::async_runtime::spawn_blocking(move || {
        rx.recv().unwrap_or_else(|e| Err(e.to_string()))
    })
    .await
    .map_err(|e| e.to_string())?;
    crate::core::state::ISLAND_DRAG_OUT_ACTIVE.store(false, Ordering::SeqCst);
    out
}

#[tauri::command]
pub async fn export_backup() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let state = storage::config::load_app_state().unwrap_or(serde_json::json!({}));
        let pinned = load_pinned_apps();
        let bundle = serde_json::json!({
            "version": 2,
            "state": state,
            "pinnedApps": pinned,
        });
        serde_json::to_string_pretty(&bundle).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn import_backup(app: AppHandle, json_str: String) -> Result<(), String> {
    let parsed: serde_json::Value = serde_json::from_str(&json_str).map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        if let Some(st) = parsed.get("state") {
            storage::config::save_app_state(st)?;
        }
        if let Some(pinned_val) = parsed.get("pinnedApps") {
            if let Ok(list) = serde_json::from_value::<Vec<PinnedApp>>(pinned_val.clone()) {
                save_pinned_apps(&list)?;
            }
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())??;
    let _ = app.emit("backup:restored", ());
    Ok(())
}

#[tauri::command]
pub async fn open_logs_folder() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(logger::open_logs_directory)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_recent_logs() -> String {
    tauri::async_runtime::spawn_blocking(|| logger::read_recent_logs(60))
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn check_github_update(repo: Option<String>) -> Result<updater::UpdateCheckResult, String> {
    tauri::async_runtime::spawn_blocking(move || updater::check_github_update(repo.as_deref()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn install_github_update(
    app: AppHandle,
    download_url: String,
    asset_name: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        updater::install_github_update(&app, &download_url, &asset_name)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn list_wifi_networks() -> Vec<win::wifi::WifiNetworkInfo> {
    tauri::async_runtime::spawn_blocking(win::wifi::list_wifi_networks)
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn connect_wifi_network(ssid: String, password: Option<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        win::wifi::connect_wifi_network(&ssid, password.as_deref())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn disconnect_wifi() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(win::wifi::disconnect_wifi)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_current_wallpaper_data_url() -> Option<win::wallpaper::WallpaperImagePayload> {
    tauri::async_runtime::spawn_blocking(win::wallpaper::get_current_wallpaper_data_url)
        .await
        .ok()
        .flatten()
}

fn depth_mask_cache_path(key: &str) -> std::path::PathBuf {
    // Simple deterministic FNV-1a 64-bit hash so any wallpaper path/mtime maps to a safe filename
    let mut h: u64 = 0xcbf29ce484222325;
    for b in key.as_bytes() {
        h ^= *b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    storage::config::media_dir().join(format!("depth_mask_{h:016x}.png"))
}

#[tauri::command]
pub async fn load_depth_mask_cache(key: String) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        use base64::Engine;
        let path = depth_mask_cache_path(&key);
        let bytes = std::fs::read(path).ok()?;
        if bytes.len() < 64 {
            return None;
        }
        let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
        Some(format!("data:image/png;base64,{b64}"))
    })
    .await
    .ok()
    .flatten()
}

#[tauri::command]
pub async fn save_depth_mask_cache(key: String, data_url: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        use base64::Engine;
        let b64 = data_url
            .split_once(",")
            .map(|(_, r)| r)
            .unwrap_or(data_url.as_str());
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(b64)
            .map_err(|e| e.to_string())?;
        let dir = storage::config::media_dir();
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let path = depth_mask_cache_path(&key);
        let tmp = path.with_extension("png.tmp");
        std::fs::write(&tmp, bytes).map_err(|e| e.to_string())?;
        std::fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticsReport {
    pub app_version: String,
    pub os_label: String,
    pub is_win11: bool,
    pub running_as_admin: bool,
    pub replace_taskbar_enabled: bool,
    pub appbar_registered: bool,
    pub workarea_reserved: bool,
    pub taskbar_hidden: bool,
    pub audio_viz_on: bool,
    pub audio_viz_device: String,
    pub dynamic_island_on: bool,
    pub desktop_widget_on: bool,
    pub self_heal_count: u64,
    pub process_ram_mb: u64,
    pub power_summary: String,
    pub monitor_summary: String,
    pub workarea_summary: String,
    pub active_windows: Vec<String>,
}

#[cfg(target_os = "windows")]
fn current_process_ram_mb() -> u64 {
    #[repr(C)]
    struct ProcessMemoryCounters {
        cb: u32,
        page_fault_count: u32,
        peak_working_set_size: usize,
        working_set_size: usize,
        quota_peak_paged_pool_usage: usize,
        quota_paged_pool_usage: usize,
        quota_peak_non_paged_pool_usage: usize,
        quota_non_paged_pool_usage: usize,
        pagefile_usage: usize,
        peak_pagefile_usage: usize,
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcess() -> *mut core::ffi::c_void;
        fn K32GetProcessMemoryInfo(
            process: *mut core::ffi::c_void,
            ppsmem_counters: *mut ProcessMemoryCounters,
            cb: u32,
        ) -> i32;
    }
    unsafe {
        let mut pmc: ProcessMemoryCounters = std::mem::zeroed();
        pmc.cb = std::mem::size_of::<ProcessMemoryCounters>() as u32;
        if K32GetProcessMemoryInfo(GetCurrentProcess(), &mut pmc, pmc.cb) != 0 {
            return (pmc.working_set_size as u64) / (1024 * 1024);
        }
    }
    0
}

#[cfg(not(target_os = "windows"))]
fn current_process_ram_mb() -> u64 {
    0
}

#[cfg(target_os = "windows")]
fn system_power_summary() -> String {
    #[repr(C)]
    struct SystemPowerStatus {
        ac_line_status: u8,
        battery_flag: u8,
        battery_life_percent: u8,
        system_status_flag: u8,
        battery_life_time: u32,
        battery_full_life_time: u32,
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetSystemPowerStatus(lp: *mut SystemPowerStatus) -> i32;
    }
    unsafe {
        let mut st: SystemPowerStatus = std::mem::zeroed();
        if GetSystemPowerStatus(&mut st) != 0 {
            let ac = st.ac_line_status == 1;
            let pct = st.battery_life_percent;
            if (st.battery_flag & 128) != 0 || pct == 255 {
                return "Nguồn điện trực tiếp (Desktop AC)".into();
            }
            return if ac {
                format!("Đang cắm sạc ({pct}%)")
            } else {
                format!("Đang dùng pin ({pct}%)")
            };
        }
    }
    "Không xác định".into()
}

#[cfg(not(target_os = "windows"))]
fn system_power_summary() -> String {
    "N/A".into()
}

#[tauri::command]
pub fn reclaim_idle_memory(app: AppHandle) -> u32 {
    use tauri::Manager;
    let mut reclaimed = 0u32;
    for lbl in ["launcher", "preview", "snip", "videoplayer"] {
        if let Some(w) = app.get_webview_window(lbl) {
            if !w.is_visible().unwrap_or(false) {
                crate::core::window_manager::destroy_window_deferred(&app, lbl);
                reclaimed += 1;
            }
        }
    }
    reclaimed
}

#[tauri::command]
pub fn get_diagnostics_report(app: AppHandle) -> DiagnosticsReport {
    use std::sync::atomic::Ordering;
    use tauri::Manager;
    let mon_idx = crate::core::state::ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
    let m = crate::core::window_manager::get_monitor_metrics_by_index(&app, mon_idx);
    let (wx, wy, ww, wh) = crate::core::window_manager::get_monitor_work_area(m);
    let cfg = crate::core::state::get_replace_cfg();
    let edge = win::appbar::AppBarEdge::from_str(&cfg.edge);
    let phys_thick = (48.0 * m.scale).round() as i32;
    let is_win11 = {
        #[cfg(target_os = "windows")]
        {
            win::vibrancy::is_windows_11()
        }
        #[cfg(not(target_os = "windows"))]
        {
            false
        }
    };
    let mut active_windows: Vec<String> = app
        .webview_windows()
        .into_iter()
        .map(|(lbl, w)| {
            let vis = if w.is_visible().unwrap_or(false) { "vis" } else { "hid" };
            format!("{lbl}({vis})")
        })
        .collect();
    active_windows.sort();

    DiagnosticsReport {
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        os_label: if is_win11 { "Windows 11".into() } else { "Windows 10".into() },
        is_win11,
        running_as_admin: is_running_as_admin(),
        replace_taskbar_enabled: cfg.enabled,
        appbar_registered: win::appbar::is_registered(),
        workarea_reserved: win::appbar::is_workarea_reserved(edge, m.x, m.y, m.w, m.h, phys_thick),
        taskbar_hidden: win::taskbar::is_os_taskbar_actually_hidden(),
        audio_viz_on: crate::core::state::AUDIO_VIZ_ON.load(Ordering::Relaxed),
        audio_viz_device: crate::core::state::get_audio_viz_device_name(),
        dynamic_island_on: crate::core::state::DYNAMIC_ISLAND_ON.load(Ordering::Relaxed),
        desktop_widget_on: crate::core::state::DESKTOP_WIDGET_ON.load(Ordering::Relaxed),
        self_heal_count: crate::core::state::get_self_heal_count(),
        process_ram_mb: current_process_ram_mb(),
        power_summary: system_power_summary(),
        monitor_summary: format!("{}x{} @ {:.0}% (Màn #{})", m.w, m.h, m.scale * 100.0, mon_idx + 1),
        workarea_summary: format!("x={wx}, y={wy}, w={ww}, h={wh} (bottom gap={}px)", (m.y + m.h) - (wy + wh)),
        active_windows,
    }
}

#[tauri::command]
pub async fn list_steam_games() -> Vec<win::steam::SteamGameEntry> {
    tauri::async_runtime::spawn_blocking(win::steam::list_steam_games)
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn get_screen_time_today() -> win::screentime::ScreenTimeReport {
    tauri::async_runtime::spawn_blocking(win::screentime::get_screen_time_today)
        .await
        .unwrap_or(win::screentime::ScreenTimeReport {
            total_seconds: 0,
            apps: Vec::new(),
        })
}

#[tauri::command]
pub async fn get_dev_tools_status() -> win::screentime::DevStatusReport {
    tauri::async_runtime::spawn_blocking(win::screentime::get_dev_tools_status)
        .await
        .unwrap_or(win::screentime::DevStatusReport {
            tools: Vec::new(),
            github_user: None,
        })
}

#[tauri::command]
pub async fn ocr_image_base64(png_base64: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || win::ocr::ocr_png_base64(&png_base64))
        .await
        .map_err(|e| format!("OCR join error: {e}"))?
}

#[tauri::command]
pub async fn get_bluetooth_batteries() -> Vec<win::bt_battery::BluetoothBatteryItem> {
    tauri::async_runtime::spawn_blocking(win::bt_battery::list_bluetooth_batteries)
        .await
        .unwrap_or_default()
}

/// Smart Show Desktop / Restore Last App toggle for clicking empty Dock space:
/// - If any normal visible app/browser is open: minimizes them cleanly (without Win+D flashing Desktop Widget!)
///   and remembers them with the foreground app on top.
/// - If already on Desktop: restores the exact previously minimized app(s) and focuses the last active one!
/// - When `dock_monitor_only` is true, only minimizes/restores windows on the Dock's monitor (leaving other monitors untouched).
#[tauri::command]
pub fn toggle_show_desktop_smart(app: AppHandle, dock_monitor_only: Option<bool>) -> String {
    #[cfg(target_os = "windows")]
    {
        use std::sync::{Mutex, OnceLock};
        use tauri::Emitter;
        use windows::core::w;
        use windows::Win32::Foundation::{BOOL, HWND, LPARAM, POINT, RECT};
        use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
        use windows::Win32::Graphics::Gdi::{
            MonitorFromPoint, MonitorFromWindow, HMONITOR, MONITOR_DEFAULTTONEAREST,
        };
        use windows::Win32::UI::WindowsAndMessaging::{
            EnumWindows, FindWindowExW, GetClassNameW, GetForegroundWindow, GetWindowLongW,
            GetWindowRect, GetWindowThreadProcessId, IsIconic, IsWindow, IsWindowVisible,
            SetForegroundWindow, ShowWindow, ShowWindowAsync, GWL_EXSTYLE, SW_MINIMIZE, SW_RESTORE,
            WS_EX_TOOLWINDOW,
        };

        static SAVED_HWNDS: OnceLock<Mutex<Vec<isize>>> = OnceLock::new();
        let store = SAVED_HWNDS.get_or_init(|| Mutex::new(Vec::new()));

        let target_monitor: Option<HMONITOR> = if dock_monitor_only.unwrap_or(false) {
            let mon_idx = crate::core::state::ACTIVE_MONITOR_IDX
                .load(std::sync::atomic::Ordering::SeqCst);
            let m = crate::core::window_manager::get_monitor_metrics_by_index(&app, mon_idx);
            let hmon = unsafe {
                MonitorFromPoint(
                    POINT {
                        x: m.x + m.w / 2,
                        y: m.y + m.h / 2,
                    },
                    MONITOR_DEFAULTTONEAREST,
                )
            };
            if hmon.0.is_null() { None } else { Some(hmon) }
        } else {
            None
        };

        struct Ctx {
            self_pid: u32,
            fg_hwnd: isize,
            target_monitor: Option<HMONITOR>,
            list: Vec<isize>,
        }

        unsafe extern "system" fn enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
            let ctx = &mut *(lparam.0 as *mut Ctx);
            if !IsWindowVisible(hwnd).as_bool() || IsIconic(hwnd).as_bool() {
                return BOOL(1);
            }
            let mut pid: u32 = 0;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if pid == 0 || pid == ctx.self_pid {
                return BOOL(1);
            }
            let ex = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
            if (ex & WS_EX_TOOLWINDOW.0) != 0 {
                return BOOL(1);
            }
            let mut cloaked: u32 = 0;
            let _ = DwmGetWindowAttribute(
                hwnd,
                DWMWA_CLOAKED,
                &mut cloaked as *mut u32 as *mut _,
                std::mem::size_of::<u32>() as u32,
            );
            if cloaked != 0 {
                return BOOL(1);
            }
            let mut cls_buf = [0u16; 128];
            let len = GetClassNameW(hwnd, &mut cls_buf);
            if len > 0 {
                let cls = String::from_utf16_lossy(&cls_buf[..len as usize]);
                // Stop once we reach the Desktop host (`SHELLDLL_DefView`) so windows buried
                // behind Desktop after `Win + D` are not treated as active apps on screen!
                if (cls == "WorkerW" || cls == "Progman")
                    && FindWindowExW(hwnd, None, w!("SHELLDLL_DefView"), None)
                        .map(|dv| !dv.0.is_null())
                        .unwrap_or(false)
                {
                    return BOOL(0);
                }
                if matches!(
                    cls.as_str(),
                    "Progman"
                        | "WorkerW"
                        | "Shell_TrayWnd"
                        | "Shell_SecondaryTrayWnd"
                        | "NotifyIconOverflowWindow"
                        | "Windows.UI.Core.CoreWindow"
                ) {
                    return BOOL(1);
                }
            }
            let mut rc = RECT::default();
            if GetWindowRect(hwnd, &mut rc).is_ok()
                && (rc.right - rc.left) > 120
                && (rc.bottom - rc.top) > 80
            {
                if let Some(target_hmon) = ctx.target_monitor {
                    let win_hmon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
                    if win_hmon != target_hmon {
                        return BOOL(1);
                    }
                }
                ctx.list.push(hwnd.0 as isize);
            }
            BOOL(1)
        }

        let fg = unsafe { GetForegroundWindow().0 as isize };
        let mut ctx = Ctx {
            self_pid: std::process::id(),
            fg_hwnd: fg,
            target_monitor,
            list: Vec::new(),
        };
        unsafe {
            let _ = EnumWindows(Some(enum_proc), LPARAM(&mut ctx as *mut Ctx as isize));
        }

        if !ctx.list.is_empty() {
            // Put foreground window last so restoring restores it last (on top!)
            if let Some(pos) = ctx.list.iter().position(|&h| h == ctx.fg_hwnd) {
                let h = ctx.list.remove(pos);
                ctx.list.push(h);
            }
            for &h in &ctx.list {
                unsafe {
                    let _ = ShowWindowAsync(HWND(h as *mut core::ffi::c_void), SW_MINIMIZE);
                }
            }
            if let Ok(mut guard) = store.lock() {
                *guard = ctx.list;
            }
            let _ = app.emit("desktopwidget:wake", ());
            return "desktop".to_string();
        }

        // Already on Desktop -> restore the last minimized app(s)!
        let to_restore = store
            .lock()
            .ok()
            .map(|mut g| std::mem::take(&mut *g))
            .unwrap_or_default();
        if !to_restore.is_empty() {
            let mut last_valid: Option<HWND> = None;
            for h in to_restore {
                let hwnd = HWND(h as *mut core::ffi::c_void);
                unsafe {
                    if IsWindow(hwnd).as_bool() {
                        if IsIconic(hwnd).as_bool() {
                            let _ = ShowWindow(hwnd, SW_RESTORE);
                        }
                        last_valid = Some(hwnd);
                    }
                }
            }
            if let Some(top_hwnd) = last_valid {
                unsafe {
                    let _ = SetForegroundWindow(top_hwnd);
                }
            }
            return "restored".to_string();
        }

        "noop".to_string()
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, dock_monitor_only);
        "noop".to_string()
    }
}

/// Cycles through normal running windows (like Alt+Tab) when scrolling the mouse wheel on empty Dock space.
/// `direction > 0` moves to next window; `direction < 0` moves to previous window.
#[tauri::command]
pub fn cycle_open_windows(direction: i32) -> bool {
    #[cfg(target_os = "windows")]
    {
        use std::sync::{Mutex, OnceLock};
        use windows::Win32::Foundation::{BOOL, HWND, LPARAM, RECT};
        use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
        use windows::Win32::UI::WindowsAndMessaging::{
            EnumWindows, GetClassNameW, GetForegroundWindow, GetWindowLongW, GetWindowRect,
            GetWindowThreadProcessId, IsIconic, IsWindowVisible, SetForegroundWindow, ShowWindow,
            GWL_EXSTYLE, SW_RESTORE, WS_EX_TOOLWINDOW,
        };

        static CYCLE_RING: OnceLock<Mutex<(Vec<isize>, usize, std::time::Instant)>> = OnceLock::new();
        let ring_lock = CYCLE_RING
            .get_or_init(|| Mutex::new((Vec::new(), 0, std::time::Instant::now() - std::time::Duration::from_secs(60))));

        struct Ctx {
            self_pid: u32,
            list: Vec<isize>,
        }

        unsafe extern "system" fn enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
            let ctx = &mut *(lparam.0 as *mut Ctx);
            if !IsWindowVisible(hwnd).as_bool() {
                return BOOL(1);
            }
            let mut pid: u32 = 0;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if pid == 0 || pid == ctx.self_pid {
                return BOOL(1);
            }
            let ex = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
            if (ex & WS_EX_TOOLWINDOW.0) != 0 {
                return BOOL(1);
            }
            let mut cloaked: u32 = 0;
            let _ = DwmGetWindowAttribute(
                hwnd,
                DWMWA_CLOAKED,
                &mut cloaked as *mut u32 as *mut _,
                std::mem::size_of::<u32>() as u32,
            );
            if cloaked != 0 {
                return BOOL(1);
            }
            let mut cls_buf = [0u16; 128];
            let len = GetClassNameW(hwnd, &mut cls_buf);
            if len > 0 {
                let cls = String::from_utf16_lossy(&cls_buf[..len as usize]);
                if matches!(
                    cls.as_str(),
                    "Progman"
                        | "WorkerW"
                        | "Shell_TrayWnd"
                        | "Shell_SecondaryTrayWnd"
                        | "NotifyIconOverflowWindow"
                        | "Windows.UI.Core.CoreWindow"
                ) {
                    return BOOL(1);
                }
            }
            let mut rc = RECT::default();
            if GetWindowRect(hwnd, &mut rc).is_ok()
                && ((rc.right - rc.left) > 120 || IsIconic(hwnd).as_bool())
            {
                ctx.list.push(hwnd.0 as isize);
            }
            BOOL(1)
        }

        let mut ctx = Ctx {
            self_pid: std::process::id(),
            list: Vec::new(),
        };
        unsafe {
            let _ = EnumWindows(Some(enum_proc), LPARAM(&mut ctx as *mut Ctx as isize));
        }
        if ctx.list.is_empty() {
            return false;
        }

        let step: isize = if direction >= 0 { 1 } else { -1 };
        let fg = unsafe { GetForegroundWindow().0 as isize };
        let target_hwnd = if let Ok(mut guard) = ring_lock.lock() {
            let stale = guard.2.elapsed().as_millis() > 2200 || guard.0.len() != ctx.list.len();
            if stale {
                // Build a deterministic sorted ring and locate current foreground window
                let mut sorted = ctx.list.clone();
                sorted.sort_unstable();
                let cur_idx = sorted.iter().position(|&h| h == fg).unwrap_or(0);
                let n = sorted.len() as isize;
                let next_idx = ((cur_idx as isize + step).rem_euclid(n)) as usize;
                let chosen = sorted[next_idx];
                *guard = (sorted, next_idx, std::time::Instant::now());
                chosen
            } else {
                let n = guard.0.len() as isize;
                let next_idx = ((guard.1 as isize + step).rem_euclid(n)) as usize;
                guard.1 = next_idx;
                guard.2 = std::time::Instant::now();
                guard.0[next_idx]
            }
        } else {
            ctx.list[0]
        };

        let hwnd = HWND(target_hwnd as *mut core::ffi::c_void);
        unsafe {
            if IsIconic(hwnd).as_bool() {
                let _ = ShowWindow(hwnd, SW_RESTORE);
            }
            let _ = SetForegroundWindow(hwnd);
        }
        true
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = direction;
        false
    }
}

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AgyQuotaBucket {
    pub id: String,
    pub group: String,
    pub description: String,
    pub remaining_pct: u8,
    pub reset_time: String,
}

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AntigravityQuotaPayload {
    pub available: bool,
    pub cli_found: bool,
    pub error: Option<String>,
    pub five_hour_pct: Option<u8>,
    pub five_hour_reset: Option<String>,
    pub weekly_pct: Option<u8>,
    pub weekly_reset: Option<String>,
    pub buckets: Vec<AgyQuotaBucket>,
    pub fetched_at: u64,
}

#[cfg(target_os = "windows")]
fn find_agy_cli_candidates() -> Vec<String> {
    let mut out = vec!["agy".to_string()];
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        out.push(format!(r"{}\agy\bin\agy.exe", local));
        out.push(format!(r"{}\Programs\Antigravity\agy.exe", local));
        out.push(format!(r"{}\Antigravity\agy.exe", local));
        out.push(format!(r"{}\antigravity-cli\agy.exe", local));
        out.push(format!(r"{}\Google\Antigravity\agy.exe", local));
    }
    if let Ok(profile) = std::env::var("USERPROFILE") {
        out.push(format!(r"{}\.local\bin\agy.exe", profile));
        out.push(format!(r"{}\.antigravity\bin\agy.exe", profile));
        out.push(format!(r"{}\.gemini\antigravity-cli\agy.exe", profile));
        out.push(format!(r"{}\.agy\bin\agy.exe", profile));
    }
    if let Ok(appdata) = std::env::var("APPDATA") {
        out.push(format!(r"{}\npm\agy.cmd", appdata));
    }
    out
}

fn parse_agy_usage_json(raw: &str, now_ms: u64) -> Option<AntigravityQuotaPayload> {
    let trimmed = raw.trim();
    let start = trimmed.find('{')?;
    let v: serde_json::Value = serde_json::from_str(&trimmed[start..]).ok()?;
    let groups = v
        .pointer("/command/data/groups")
        .or_else(|| v.pointer("/data/groups"))
        .or_else(|| v.get("groups"))
        .and_then(|g| g.as_array())?;

    let mut buckets = Vec::new();
    let mut five_hour_pct: Option<u8> = None;
    let mut five_hour_reset: Option<String> = None;
    let mut weekly_pct: Option<u8> = None;
    let mut weekly_reset: Option<String> = None;

    for g in groups {
        let g_name = g
            .get("name")
            .or_else(|| g.get("id"))
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string();
        let g_desc = g
            .get("description")
            .and_then(|x| x.as_str())
            .unwrap_or(&g_name)
            .to_string();
        let g_lower = format!("{} {}", g_name, g_desc).to_lowercase();

        if let Some(arr) = g.get("buckets").and_then(|b| b.as_array()) {
            for b in arr {
                let b_id = b
                    .get("id")
                    .or_else(|| b.get("model"))
                    .and_then(|x| x.as_str())
                    .unwrap_or("model")
                    .to_string();
                let b_name = b
                    .get("name")
                    .and_then(|x| x.as_str())
                    .unwrap_or("")
                    .to_string();
                let b_win = b
                    .get("window")
                    .and_then(|x| x.as_str())
                    .unwrap_or("")
                    .to_string();
                let combined = format!("{} {} {} {}", b_win, b_id, b_name, g_lower).to_lowercase();
                let is_5h = b_win.eq_ignore_ascii_case("5h")
                    || combined.contains("5-hour")
                    || combined.contains("5h")
                    || combined.contains("five hour");
                let is_weekly = b_win.eq_ignore_ascii_case("weekly") || combined.contains("week");

                let frac = b
                    .get("remaining_fraction")
                    .or_else(|| b.get("remainingFraction"))
                    .and_then(|x| x.as_f64())
                    .unwrap_or(1.0)
                    .clamp(0.0, 1.0);
                let pct = (frac * 100.0).round() as u8;
                let reset_raw = b
                    .get("reset_time")
                    .or_else(|| b.get("resetTime"))
                    .and_then(|x| x.as_str())
                    .unwrap_or("")
                    .to_string();
                let reset_clean = if reset_raw.starts_with("1970-01-01") {
                    String::new()
                } else {
                    reset_raw
                };

                if is_5h {
                    if five_hour_pct.map_or(true, |cur| pct < cur) {
                        five_hour_pct = Some(pct);
                        if !reset_clean.is_empty() {
                            five_hour_reset = Some(reset_clean.clone());
                        }
                    } else if five_hour_reset.is_none() && !reset_clean.is_empty() {
                        five_hour_reset = Some(reset_clean.clone());
                    }
                } else if is_weekly {
                    if weekly_pct.map_or(true, |cur| pct < cur) {
                        weekly_pct = Some(pct);
                        if !reset_clean.is_empty() {
                            weekly_reset = Some(reset_clean.clone());
                        }
                    } else if weekly_reset.is_none() && !reset_clean.is_empty() {
                        weekly_reset = Some(reset_clean.clone());
                    }
                }

                let win_tag = if !b_win.is_empty() {
                    b_win.clone()
                } else if is_5h {
                    "5h".to_string()
                } else if is_weekly {
                    "weekly".to_string()
                } else {
                    String::new()
                };
                let display_id = if !g_name.is_empty() {
                    g_name.clone()
                } else {
                    b_id.clone()
                };

                buckets.push(AgyQuotaBucket {
                    id: display_id,
                    group: win_tag,
                    description: g_desc.clone(),
                    remaining_pct: pct,
                    reset_time: reset_clean,
                });
            }
        }
    }

    Some(AntigravityQuotaPayload {
        available: true,
        cli_found: true,
        error: None,
        five_hour_pct,
        five_hour_reset,
        weekly_pct,
        weekly_reset,
        buckets,
        fetched_at: now_ms,
    })
}

/// Fetches live 5-hour & weekly Antigravity quota via the official `agy usage --json` CLI command.
#[tauri::command]
pub async fn get_antigravity_quota() -> AntigravityQuotaPayload {
    tauri::async_runtime::spawn_blocking(|| {
        let now_ms = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);

        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;

            let candidates = find_agy_cli_candidates();
            for c in &candidates {
                if c == "agy" || std::path::Path::new(c).exists() {
                    let probe = std::process::Command::new(c)
                        .args(["usage", "--json"])
                        .creation_flags(CREATE_NO_WINDOW)
                        .output();
                    match probe {
                        Ok(out) => {
                            let stdout = String::from_utf8_lossy(&out.stdout);
                            if let Some(parsed) = parse_agy_usage_json(&stdout, now_ms) {
                                return parsed;
                            }
                            let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
                            let msg = if !stderr.is_empty() {
                                stderr.chars().take(180).collect::<String>()
                            } else {
                                "Chưa đăng nhập agy CLI (chạy `agy login` trong Terminal)".to_string()
                            };
                            return AntigravityQuotaPayload {
                                available: false,
                                cli_found: true,
                                error: Some(msg),
                                five_hour_pct: None,
                                five_hour_reset: None,
                                weekly_pct: None,
                                weekly_reset: None,
                                buckets: Vec::new(),
                                fetched_at: now_ms,
                            };
                        }
                        Err(_) => continue,
                    }
                }
            }

            AntigravityQuotaPayload {
                available: false,
                cli_found: false,
                error: Some("Chưa phát hiện `agy` CLI trên máy. Có thể nhập thủ công bên dưới hoặc cài Antigravity CLI để tự động đồng bộ.".to_string()),
                five_hour_pct: None,
                five_hour_reset: None,
                weekly_pct: None,
                weekly_reset: None,
                buckets: Vec::new(),
                fetched_at: now_ms,
            }
        }

        #[cfg(not(target_os = "windows"))]
        {
            AntigravityQuotaPayload {
                available: false,
                cli_found: false,
                error: Some("Unsupported platform".to_string()),
                five_hour_pct: None,
                five_hour_reset: None,
                weekly_pct: None,
                weekly_reset: None,
                buckets: Vec::new(),
                fetched_at: now_ms,
            }
        }
    })
    .await
    .unwrap_or(AntigravityQuotaPayload {
        available: false,
        cli_found: false,
        error: Some("Lỗi kiểm tra hạn mức".to_string()),
        five_hour_pct: None,
        five_hour_reset: None,
        weekly_pct: None,
        weekly_reset: None,
        buckets: Vec::new(),
        fetched_at: 0,
    })
}
