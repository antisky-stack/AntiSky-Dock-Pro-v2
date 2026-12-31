use crate::core::state::ACTIVE_MONITOR_IDX;
use crate::core::window_manager::{
    bring_popup_above_dock, clamp_popup_size, compute_anchored_popup_pos,
    get_monitor_metrics_by_index, wake_webview_visibility, PopupAlign,
};
use crate::win;
use crate::win::windows_tracker::DockAppEntry;
use serde::{Deserialize, Serialize};
use std::sync::atomic::Ordering;
use tauri::{AppHandle, Emitter, Manager};

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderAppPayload {
    pub id: Option<String>,
    pub name: String,
    pub path: String,
    pub icon_data_url: Option<String>,
    pub hwnd: Option<isize>,
    pub running: Option<bool>,
    pub active: Option<bool>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderPopupPayload {
    pub id: String,
    pub name: String,
    pub color: Option<String>,
    pub mode: Option<String>,
    pub show_names: Option<bool>,
    pub apps: Vec<FolderAppPayload>,
}

#[tauri::command]
pub fn show_app_context_popup(
    app: AppHandle,
    entry: DockAppEntry,
    anchor_x: f64,
    anchor_y: f64,
    pos: String,
) -> Result<(), String> {
    let Some(ctx) = app.get_webview_window("contextmenu") else {
        return Ok(());
    };

    // Estimate height cleanly based on window list & action items (including Run as Admin row)
    let win_rows = entry.windows.len().min(6) as u32;
    let base_h: u32 = 172 + if win_rows > 0 { win_rows * 32 + 44 } else { 0 };
    let mon_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
    let m = get_monitor_metrics_by_index(&app, mon_idx);
    let size = clamp_popup_size(m, 256.0, base_h.min(396) as f64);

    let _ = ctx.set_size(size);
    if let Some(target_pos) =
        compute_anchored_popup_pos(&app, size, anchor_x, anchor_y, &pos, PopupAlign::Center)
    {
        let _ = ctx.set_position(target_pos);
    }

    let _ = app.emit("ctxmenu:data", &entry);
    wake_webview_visibility(&app, &ctx);
    win::vibrancy::strip_native_caption_buttons(&ctx, false);
    let _ = ctx.show();
    bring_popup_above_dock(&app, &ctx, true);
    spawn_ctxmenu_outside_click_watcher(&app);
    let _ = app.emit("popup:visibility", serde_json::json!({ "label": "contextmenu", "open": true }));
    Ok(())
}

#[tauri::command]
pub fn show_folder_popup(
    app: AppHandle,
    folder: FolderPopupPayload,
    anchor_x: f64,
    anchor_y: f64,
    pos: String,
) -> Result<(), String> {
    let Some(ctx) = app.get_webview_window("contextmenu") else {
        return Ok(());
    };

    let is_view = folder.mode.as_deref() == Some("view");
    let mon_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
    let m = get_monitor_metrics_by_index(&app, mon_idx);
    let (logical_w, logical_h) = if is_view {
        let n = folder.apps.len();
        // Compact 1 -> 2 -> 4 (2x2) -> 6 (3x2) -> 9 (3x3) -> 12 (4x3) layout
        let cols: u32 = if n <= 1 {
            1
        } else if n <= 4 {
            2
        } else if n <= 9 {
            3
        } else {
            4
        };
        let rows: u32 = (((n.max(1) as u32) + cols - 1) / cols).clamp(1, 4);
        let base_w: f64 = match cols {
            1 => 172.0,
            2 => 218.0,
            3 => 288.0,
            _ => 366.0,
        };
        let base_h: u32 = 54 + rows * 74;
        (base_w, base_h.min(392) as f64)
    } else {
        let app_rows = folder.apps.len().clamp(1, 7) as u32;
        let base_h: u32 = 146 + app_rows * 36;
        (268.0, base_h.min(410) as f64)
    };
    let size = clamp_popup_size(m, logical_w, logical_h);

    let _ = ctx.set_size(size);
    if let Some(target_pos) =
        compute_anchored_popup_pos(&app, size, anchor_x, anchor_y, &pos, PopupAlign::Center)
    {
        let _ = ctx.set_position(target_pos);
    }

    let _ = app.emit("ctxmenu:folder", &folder);
    wake_webview_visibility(&app, &ctx);
    win::vibrancy::strip_native_caption_buttons(&ctx, false);
    let _ = ctx.show();
    bring_popup_above_dock(&app, &ctx, true);
    spawn_ctxmenu_outside_click_watcher(&app);
    let _ = app.emit("popup:visibility", serde_json::json!({ "label": "contextmenu", "open": true }));
    Ok(())
}

#[tauri::command]
pub fn show_volume_popup(
    app: AppHandle,
    volume: u8,
    muted: bool,
    brightness: u8,
    anchor_x: f64,
    anchor_y: f64,
    pos: String,
) -> Result<(), String> {
    let Some(ctx) = app.get_webview_window("contextmenu") else {
        return Ok(());
    };

    let devices = win::audio::list_audio_output_devices();
    let dev_rows = devices.len().clamp(1, 5) as f64;
    let mon_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
    let m = get_monitor_metrics_by_index(&app, mon_idx);
    let size = clamp_popup_size(m, 348.0, (128.0 + dev_rows * 44.0).min(340.0));

    let _ = ctx.set_size(size);
    win::vibrancy::apply_rounded_rgn_win10(&ctx, size.width, size.height, (8.0 * m.scale).round() as i32);
    if let Some(target_pos) =
        compute_anchored_popup_pos(&app, size, anchor_x, anchor_y, &pos, PopupAlign::Center)
    {
        let _ = ctx.set_position(target_pos);
    }

    let _ = app.emit(
        "ctxmenu:volume",
        serde_json::json!({
            "volume": volume,
            "muted": muted,
            "brightness": brightness,
            "devices": devices,
        }),
    );
    wake_webview_visibility(&app, &ctx);
    win::vibrancy::strip_native_caption_buttons(&ctx, false);
    let _ = ctx.show();
    bring_popup_above_dock(&app, &ctx, true);
    spawn_ctxmenu_outside_click_watcher(&app);
    let _ = app.emit("popup:visibility", serde_json::json!({ "label": "contextmenu", "open": true }));
    Ok(())
}

#[tauri::command]
pub fn show_systray_popup(
    app: AppHandle,
    anchor_x: f64,
    anchor_y: f64,
    pos: String,
) -> Result<(), String> {
    let Some(ctx) = app.get_webview_window("contextmenu") else {
        return Ok(());
    };
    let icons = win::systray::list_tray_icons();
    let rows = ((icons.len().max(4) + 3) / 4).clamp(1, 4) as u32;
    let base_h: u32 = 96 + rows * 48;
    let mon_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
    let m = get_monitor_metrics_by_index(&app, mon_idx);
    let size = clamp_popup_size(m, 276.0, base_h.min(310) as f64);

    let _ = ctx.set_size(size);
    if let Some(target_pos) =
        compute_anchored_popup_pos(&app, size, anchor_x, anchor_y, &pos, PopupAlign::Center)
    {
        let _ = ctx.set_position(target_pos);
    }

    let _ = app.emit("ctxmenu:systray", &icons);
    wake_webview_visibility(&app, &ctx);
    win::vibrancy::strip_native_caption_buttons(&ctx, false);
    let _ = ctx.show();
    bring_popup_above_dock(&app, &ctx, true);
    spawn_ctxmenu_outside_click_watcher(&app);
    let _ = app.emit("popup:visibility", serde_json::json!({ "label": "contextmenu", "open": true }));
    Ok(())
}

#[tauri::command]
pub async fn invoke_systray_icon(
    hwnd: isize,
    uid: u32,
    callback_msg: u32,
    version: u32,
    button: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        // Let hide_window("contextmenu") + enforce_z_order finish before activating the target app/menu
        std::thread::sleep(std::time::Duration::from_millis(35));
        win::systray::invoke_tray_icon(hwnd, uid, callback_msg, version, &button)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn refresh_systray_icons(app: AppHandle) -> Result<(), String> {
    win::systray::refresh_tray_icons();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(280));
        let icons = win::systray::list_tray_icons();
        let _ = app.emit("ctxmenu:systray-update", &icons);
    });
    Ok(())
}

#[tauri::command]
pub fn show_start_menu_popup(
    app: AppHandle,
    anchor_x: f64,
    anchor_y: f64,
    pos: String,
) -> Result<(), String> {
    let Some(ctx) = app.get_webview_window("contextmenu") else {
        return Ok(());
    };
    let mon_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
    let m = get_monitor_metrics_by_index(&app, mon_idx);
    let size = clamp_popup_size(m, 428.0, 486.0);

    let _ = ctx.set_size(size);
    if let Some(target_pos) =
        compute_anchored_popup_pos(&app, size, anchor_x, anchor_y, &pos, PopupAlign::Center)
    {
        let _ = ctx.set_position(target_pos);
    }

    let _ = app.emit("ctxmenu:start", ());
    wake_webview_visibility(&app, &ctx);
    win::vibrancy::strip_native_caption_buttons(&ctx, false);
    let _ = ctx.show();
    bring_popup_above_dock(&app, &ctx, true);
    spawn_ctxmenu_outside_click_watcher(&app);
    let _ = app.emit("popup:visibility", serde_json::json!({ "label": "contextmenu", "open": true }));
    Ok(())
}

#[tauri::command]
pub fn show_notifications_popup(
    app: AppHandle,
    anchor_x: f64,
    anchor_y: f64,
    pos: String,
) -> Result<(), String> {
    let Some(ctx) = app.get_webview_window("contextmenu") else {
        return Ok(());
    };
    let items = win::notifications::list_windows_notifications(30);
    let mon_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
    let m = get_monitor_metrics_by_index(&app, mon_idx);
    let size = clamp_popup_size(m, 356.0, 340.0);

    let _ = ctx.set_size(size);
    win::vibrancy::apply_rounded_rgn_win10(&ctx, size.width, size.height, (8.0 * m.scale).round() as i32);
    if let Some(target_pos) =
        compute_anchored_popup_pos(&app, size, anchor_x, anchor_y, &pos, PopupAlign::Center)
    {
        let _ = ctx.set_position(target_pos);
    }

    let _ = app.emit("ctxmenu:notifications", serde_json::json!({ "items": items }));
    wake_webview_visibility(&app, &ctx);
    win::vibrancy::strip_native_caption_buttons(&ctx, false);
    let _ = ctx.show();
    bring_popup_above_dock(&app, &ctx, true);
    let _ = app.emit("popup:visibility", serde_json::json!({ "label": "contextmenu", "open": true }));
    Ok(())
}

#[tauri::command]
pub fn show_quick_settings_popup(
    app: AppHandle,
    online: bool,
    layout: String,
    volume: u8,
    muted: bool,
    brightness: u8,
    eco_mode: bool,
    dynamic_island: bool,
    anchor_x: f64,
    anchor_y: f64,
    pos: String,
) -> Result<(), String> {
    let Some(ctx) = app.get_webview_window("contextmenu") else {
        return Ok(());
    };
    let toggles = win::status::get_quick_toggles();
    let mon_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
    let m = get_monitor_metrics_by_index(&app, mon_idx);
    let size = clamp_popup_size(m, 356.0, 282.0);

    let _ = ctx.set_size(size);
    win::vibrancy::apply_rounded_rgn_win10(&ctx, size.width, size.height, (8.0 * m.scale).round() as i32);
    if let Some(target_pos) =
        compute_anchored_popup_pos(&app, size, anchor_x, anchor_y, &pos, PopupAlign::Center)
    {
        let _ = ctx.set_position(target_pos);
    }

    let _ = app.emit(
        "ctxmenu:quick",
        serde_json::json!({
            "online": online,
            "layout": layout,
            "volume": volume,
            "muted": muted,
            "brightness": brightness,
            "ecoMode": eco_mode,
            "dynamicIsland": dynamic_island,
            "toggles": toggles,
        }),
    );
    wake_webview_visibility(&app, &ctx);
    win::vibrancy::strip_native_caption_buttons(&ctx, false);
    let _ = ctx.show();
    bring_popup_above_dock(&app, &ctx, true);
    spawn_ctxmenu_outside_click_watcher(&app);
    let _ = app.emit("popup:visibility", serde_json::json!({ "label": "contextmenu", "open": true }));
    Ok(())
}

#[cfg(target_os = "windows")]
pub(super) fn spawn_ctxmenu_outside_click_watcher(app: &AppHandle) {
    use std::sync::atomic::AtomicBool;
    static WATCHER_RUNNING: AtomicBool = AtomicBool::new(false);
    if WATCHER_RUNNING.swap(true, Ordering::SeqCst) {
        return;
    }
    let app_c = app.clone();
    std::thread::spawn(move || {
        use windows::Win32::Foundation::{HWND, POINT, RECT};
        use windows::Win32::UI::Input::KeyboardAndMouse::{
            GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON,
        };
        use windows::Win32::UI::WindowsAndMessaging::{GetCursorPos, GetWindowRect};

        // Wait for the opening click to release
        std::thread::sleep(std::time::Duration::from_millis(240));
        let mut prev_down = true;
        loop {
            std::thread::sleep(std::time::Duration::from_millis(40));
            let Some(ctx) = app_c.get_webview_window("contextmenu") else {
                break;
            };
            if !ctx.is_visible().unwrap_or(false) {
                break;
            }
            let down = unsafe {
                ((GetAsyncKeyState(VK_LBUTTON.0 as i32) as u16 & 0x8000) != 0)
                    || ((GetAsyncKeyState(VK_RBUTTON.0 as i32) as u16 & 0x8000) != 0)
            };
            if down && !prev_down {
                if let Ok(raw) = ctx.hwnd() {
                    let mut pt = POINT::default();
                    let mut rect = RECT::default();
                    let ok = unsafe {
                        GetCursorPos(&mut pt).is_ok()
                            && GetWindowRect(HWND(raw.0), &mut rect).is_ok()
                    };
                    if ok {
                        let inside = pt.x >= rect.left
                            && pt.x <= rect.right
                            && pt.y >= rect.top
                            && pt.y <= rect.bottom;
                        if !inside {
                            let _ = app_c.emit("ctxmenu:outside-click", ());
                        }
                    }
                }
            }
            prev_down = down;
        }
        WATCHER_RUNNING.store(false, Ordering::SeqCst);
    });
}

#[cfg(not(target_os = "windows"))]
pub(super) fn spawn_ctxmenu_outside_click_watcher(_app: &AppHandle) {}

#[tauri::command]
pub fn show_weather_popup(
    app: AppHandle,
    weather: serde_json::Value,
    anchor_x: f64,
    anchor_y: f64,
    pos: String,
) -> Result<(), String> {
    let Some(ctx) = app.get_webview_window("contextmenu") else {
        return Ok(());
    };
    let mon_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
    let m = get_monitor_metrics_by_index(&app, mon_idx);
    let size = clamp_popup_size(m, 322.0, 202.0);

    let _ = ctx.set_size(size);
    win::vibrancy::apply_rounded_rgn_win10(&ctx, size.width, size.height, (8.0 * m.scale).round() as i32);
    if let Some(target_pos) =
        compute_anchored_popup_pos(&app, size, anchor_x, anchor_y, &pos, PopupAlign::Center)
    {
        let _ = ctx.set_position(target_pos);
    }

    let _ = app.emit("ctxmenu:weather", &weather);
    wake_webview_visibility(&app, &ctx);
    win::vibrancy::strip_native_caption_buttons(&ctx, false);
    let _ = ctx.show();
    bring_popup_above_dock(&app, &ctx, true);
    spawn_ctxmenu_outside_click_watcher(&app);
    let _ = app.emit("popup:visibility", serde_json::json!({ "label": "contextmenu", "open": true }));
    Ok(())
}

#[tauri::command]
pub fn show_agy_quota_popup(
    app: AppHandle,
    quota: serde_json::Value,
    anchor_x: f64,
    anchor_y: f64,
    pos: String,
) -> Result<(), String> {
    let Some(ctx) = app.get_webview_window("contextmenu") else {
        return Ok(());
    };
    let mon_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
    let m = get_monitor_metrics_by_index(&app, mon_idx);
    let size = clamp_popup_size(m, 382.0, 396.0);

    let _ = ctx.set_size(size);
    win::vibrancy::apply_rounded_rgn_win10(&ctx, size.width, size.height, (12.0 * m.scale).round() as i32);
    if let Some(target_pos) =
        compute_anchored_popup_pos(&app, size, anchor_x, anchor_y, &pos, PopupAlign::Center)
    {
        let _ = ctx.set_position(target_pos);
    }

    let _ = app.emit("ctxmenu:agy-quota", &quota);
    wake_webview_visibility(&app, &ctx);
    win::vibrancy::strip_native_caption_buttons(&ctx, false);
    let _ = ctx.show();
    bring_popup_above_dock(&app, &ctx, true);
    spawn_ctxmenu_outside_click_watcher(&app);
    let _ = app.emit("popup:visibility", serde_json::json!({ "label": "contextmenu", "open": true }));
    Ok(())
}

#[tauri::command]
pub fn show_media_popup(
    app: AppHandle,
    media: serde_json::Value,
    anchor_x: f64,
    anchor_y: f64,
    pos: String,
) -> Result<(), String> {
    let Some(ctx) = app.get_webview_window("contextmenu") else {
        return Ok(());
    };
    let mon_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
    let m = get_monitor_metrics_by_index(&app, mon_idx);
    let size = clamp_popup_size(m, 348.0, 384.0);

    let _ = ctx.set_size(size);
    win::vibrancy::apply_rounded_rgn_win10(&ctx, size.width, size.height, (8.0 * m.scale).round() as i32);
    if let Some(target_pos) =
        compute_anchored_popup_pos(&app, size, anchor_x, anchor_y, &pos, PopupAlign::Center)
    {
        let _ = ctx.set_position(target_pos);
    }

    let _ = app.emit("ctxmenu:media", &media);
    wake_webview_visibility(&app, &ctx);
    win::vibrancy::strip_native_caption_buttons(&ctx, false);
    let _ = ctx.show();
    bring_popup_above_dock(&app, &ctx, true);
    spawn_ctxmenu_outside_click_watcher(&app);
    let _ = app.emit("popup:visibility", serde_json::json!({ "label": "contextmenu", "open": true }));
    Ok(())
}