use crate::core::state::ACTIVE_MONITOR_IDX;
use crate::core::window_manager::{
    bring_popup_above_dock, clamp_popup_size, destroy_window_deferred,
    get_monitor_metrics_by_index, wake_webview_visibility,
};
use crate::win;
use std::sync::{Mutex, OnceLock};
use std::sync::atomic::Ordering;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder};

static LATEST_SNIP_MODE: OnceLock<Mutex<String>> = OnceLock::new();
static LATEST_VIDEO_PAYLOAD: OnceLock<Mutex<Option<serde_json::Value>>> = OnceLock::new();

fn snip_mode_store() -> &'static Mutex<String> {
    LATEST_SNIP_MODE.get_or_init(|| Mutex::new("snip".to_string()))
}

fn video_payload_store() -> &'static Mutex<Option<serde_json::Value>> {
    LATEST_VIDEO_PAYLOAD.get_or_init(|| Mutex::new(None))
}

fn launch_snip_overlay(app: AppHandle, mode: &str) -> Result<(), String> {
    if let Ok(mut guard) = snip_mode_store().lock() {
        *guard = mode.to_string();
    }
    let mon_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
    let m = get_monitor_metrics_by_index(&app, mon_idx);
    let data_url = win::screenshot::capture_monitor_png_data_url(m.x, m.y, m.w, m.h)?;
    win::screenshot::store_latest_capture(data_url);

    if let Some(win) = app.get_webview_window("snip") {
        let _ = win.set_position(PhysicalPosition::new(m.x, m.y));
        let _ = win.set_size(PhysicalSize::new(m.w as u32, m.h as u32));
        wake_webview_visibility(&app, &win);
        let _ = app.emit("snip:ready", mode);
        let _ = win.show();
        bring_popup_above_dock(&app, &win, true);
        return Ok(());
    }

    let app_c = app.clone();
    let mode_s = mode.to_string();
    std::thread::spawn(move || {
        let logical_w = (m.w as f64 / m.scale).max(320.0);
        let logical_h = (m.h as f64 / m.scale).max(200.0);
        if let Ok(win) = WebviewWindowBuilder::new(&app_c, "snip", WebviewUrl::App("snip.html".into()))
            .title("antiSky Snip")
            .inner_size(logical_w, logical_h)
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .visible(false)
            .build()
        {
            let app_ui = app_c.clone();
            let _ = app_c.run_on_main_thread(move || {
                let _ = win.set_position(PhysicalPosition::new(m.x, m.y));
                let _ = win.set_size(PhysicalSize::new(m.w as u32, m.h as u32));
                win::vibrancy::strip_native_caption_buttons(&win, false);
                let _ = app_ui.emit("snip:ready", mode_s);
                let _ = win.show();
                bring_popup_above_dock(&app_ui, &win, true);
            });
        }
    });
    Ok(())
}

#[tauri::command]
pub fn get_snip_mode() -> String {
    snip_mode_store()
        .lock()
        .map(|g| g.clone())
        .unwrap_or_else(|_| "snip".to_string())
}

#[tauri::command]
pub fn get_latest_video_payload() -> Option<serde_json::Value> {
    video_payload_store().lock().ok().and_then(|g| g.clone())
}

#[tauri::command]
pub fn start_screenshot_snip(app: AppHandle) -> Result<(), String> {
    launch_snip_overlay(app, "snip")
}

#[tauri::command]
pub fn start_color_picker(app: AppHandle) -> Result<(), String> {
    launch_snip_overlay(app, "picker")
}

#[tauri::command]
pub fn start_game_translate(app: AppHandle) -> Result<(), String> {
    launch_snip_overlay(app, "translate")
}

#[tauri::command]
pub fn get_latest_screenshot() -> String {
    win::screenshot::get_latest_capture()
}

#[tauri::command]
pub fn clear_latest_screenshot() {
    win::screenshot::clear_latest_capture();
}

#[tauri::command]
pub fn toggle_video_player(
    app: AppHandle,
    open: Option<bool>,
    payload: Option<serde_json::Value>,
) -> Result<(), String> {
    if let Some(ref p) = payload {
        if let Ok(mut guard) = video_payload_store().lock() {
            *guard = Some(p.clone());
        }
    }

    if let Some(win) = app.get_webview_window("videoplayer") {
        let should_open = match open {
            Some(v) => v,
            None => !win.is_visible().unwrap_or(false),
        };
        if !should_open {
            destroy_window_deferred(&app, "videoplayer");
            return Ok(());
        }
        wake_webview_visibility(&app, &win);
        if let Some(p) = payload {
            let _ = app.emit("videoplayer:load", p);
        }
        let _ = win.show();
        bring_popup_above_dock(&app, &win, true);
        return Ok(());
    }

    if matches!(open, Some(false)) {
        return Ok(());
    }

    let mon_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
    let m = get_monitor_metrics_by_index(&app, mon_idx);
    let vsize = clamp_popup_size(m, 390.0, 258.0);
    let vw = vsize.width;
    let vh = vsize.height;
    let x = m.x + (18.0 * m.scale).round() as i32;
    let y = (m.y + m.h - vh as i32 - (86.0 * m.scale).round() as i32).max(m.y + (8.0 * m.scale).round() as i32);
    let app_c = app.clone();
    std::thread::spawn(move || {
        if let Ok(win) = WebviewWindowBuilder::new(&app_c, "videoplayer", WebviewUrl::App("videoplayer.html".into()))
            .title("antiSky Pinned Video")
            .inner_size(390.0, 258.0)
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(true)
            .visible(false)
            .build()
        {
            let app_ui = app_c.clone();
            let _ = app_c.run_on_main_thread(move || {
                let _ = win.set_size(PhysicalSize::new(vw, vh));
                let _ = win.set_position(PhysicalPosition::new(x, y));
                win::vibrancy::strip_native_caption_buttons(&win, true);
                if let Some(p) = payload {
                    let _ = app_ui.emit("videoplayer:load", p);
                }
                let _ = win.show();
                bring_popup_above_dock(&app_ui, &win, true);
            });
        }
    });
    Ok(())
}

#[tauri::command]
pub fn toggle_tiktok_window(_app: AppHandle, open: Option<bool>) -> Result<(), String> {
    if matches!(open, Some(false)) {
        return Ok(());
    }
    // Launch TikTok in a lightweight native Edge/Chrome App Window (zero WebView2 deadlock,
    // zero extra RAM inside antiSky Dock, and keeps the user's existing TikTok login!)
    #[cfg(target_os = "windows")]
    std::thread::spawn(|| {
        use std::os::windows::process::CommandExt;
        use std::process::Command;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let candidates = [
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        ];
        for exe in candidates {
            if std::path::Path::new(exe).exists() {
                let launched = Command::new(exe)
                    .args([
                        "--app=https://www.tiktok.com",
                        "--window-size=430,740",
                    ])
                    .creation_flags(CREATE_NO_WINDOW)
                    .spawn()
                    .is_ok();
                if launched {
                    return;
                }
            }
        }
        let _ = crate::win::macros::run_macro("url", "https://www.tiktok.com");
    });
    Ok(())
}

#[tauri::command]
pub async fn copy_screenshot_rgba(width: u32, height: u32, rgba: Vec<u8>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        win::screenshot::copy_rgba_to_clipboard(width, height, &rgba)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn save_screenshot_png(png_bytes: Vec<u8>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || win::screenshot::save_screenshot_png(&png_bytes))
        .await
        .map_err(|e| e.to_string())?
}