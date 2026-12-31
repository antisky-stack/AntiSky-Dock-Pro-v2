use crate::core::state::ACTIVE_MONITOR_IDX;
use crate::core::window_manager::{
    bring_popup_above_dock, clamp_popup_size, compute_anchored_popup_pos,
    enforce_z_order, get_monitor_metrics_by_index,
    trim_hidden_window_memory, wake_webview_visibility, PopupAlign,
};
use crate::win;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder};
use serde::{Deserialize, Serialize};

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MultiWindowPreviewItem {
    pub hwnd: isize,
    pub title: String,
    pub active: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PreviewPayload {
    mode: String,
    tab_id: Option<i64>,
    hwnd: Option<isize>,
    title: String,
    url: String,
    color: String,
    preview_data_url: Option<String>,
    windows: Option<Vec<MultiWindowPreviewItem>>,
}


pub fn prewarm_preview_window_lazy(app: &AppHandle) {
    spawn_preview_window_lazy(app);
}

fn spawn_preview_window_lazy(app: &AppHandle) {
    static PREVIEW_CREATING: AtomicBool = AtomicBool::new(false);
    if app.get_webview_window("preview").is_some() || PREVIEW_CREATING.swap(true, Ordering::SeqCst) {
        return;
    }
    let app_c = app.clone();
    std::thread::spawn(move || {
        let built = WebviewWindowBuilder::new(&app_c, "preview", WebviewUrl::App("preview.html".into()))
            .title("antiSky Tab Preview")
            .inner_size(290.0, 190.0)
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .focused(false)
            .visible(false)
            .build();
        if let Ok(w) = built {
            let _ = app_c.run_on_main_thread(move || {
                win::vibrancy::strip_native_caption_buttons(&w, false);
                win::vibrancy::configure_overlay_window(&w, true);
                win::vibrancy::apply_dwm_theme(&w, false);
                win::vibrancy::apply_acrylic_backdrop(&w, true, false);
            });
        }
        PREVIEW_CREATING.store(false, Ordering::SeqCst);
    });
}


#[tauri::command]
pub fn show_tab_preview(
    app: AppHandle,
    tab_id: Option<i64>,
    title: String,
    url: String,
    color: String,
    preview_data_url: Option<String>,
    anchor_x: f64,
    anchor_y: Option<f64>,
    pos: String,
) -> Result<(), String> {
    let Some(pv) = app.get_webview_window("preview") else {
        spawn_preview_window_lazy(&app);
        return Ok(());
    };

    win::dwm_preview::unregister_thumbnail();
    let _ = app.emit(
        "preview:data",
        PreviewPayload {
            mode: "tab".into(),
            tab_id,
            hwnd: None,
            title,
            url,
            color,
            preview_data_url,
            windows: None,
        },
    );

    let mon_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
    let m = get_monitor_metrics_by_index(&app, mon_idx);
    let pv_size = clamp_popup_size(m, 290.0, 190.0);
    let _ = pv.set_size(pv_size);
    win::vibrancy::apply_rounded_rgn_win10(&pv, pv_size.width, pv_size.height, (8.0 * m.scale).round() as i32);
    if let Some(target_pos) =
        compute_anchored_popup_pos(&app, pv_size, anchor_x, anchor_y.unwrap_or(0.0), &pos, PopupAlign::Center)
    {
        let _ = pv.set_position(target_pos);
    }
    wake_webview_visibility(&app, &pv);
    win::vibrancy::strip_native_caption_buttons(&pv, false);
    let _ = pv.show();
    bring_popup_above_dock(&app, &pv, false);
    spawn_preview_auto_hide_watcher(&app);
    Ok(())
}

fn position_preview_atomic(
    pv: &tauri::WebviewWindow,
    pos: Option<PhysicalPosition<i32>>,
    size: PhysicalSize<u32>,
    radius_px: i32,
) {
    #[cfg(target_os = "windows")]
    if let Ok(raw) = pv.hwnd() {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{
            SetWindowPos, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE,
        };
        let (x, y, flags) = match pos {
            Some(p) => (p.x, p.y, SWP_NOACTIVATE),
            None => (0, 0, SWP_NOMOVE | SWP_NOACTIVATE),
        };
        unsafe {
            let _ = SetWindowPos(
                HWND(raw.0),
                HWND_TOPMOST,
                x,
                y,
                size.width as i32,
                size.height as i32,
                flags,
            );
        }
        win::vibrancy::apply_rounded_rgn_win10(pv, size.width, size.height, radius_px);
        return;
    }
    let _ = pv.set_size(size);
    if let Some(p) = pos {
        let _ = pv.set_position(p);
    }
}

#[tauri::command]
pub fn show_window_preview(
    app: AppHandle,
    hwnd: isize,
    title: String,
    anchor_x: f64,
    anchor_y: Option<f64>,
    pos: String,
) -> Result<(), String> {
    let Some(pv) = app.get_webview_window("preview") else {
        spawn_preview_window_lazy(&app);
        return Ok(());
    };
    let already_visible = pv.is_visible().unwrap_or(false);

    let _ = app.emit(
        "preview:data",
        PreviewPayload {
            mode: "window".into(),
            tab_id: None,
            hwnd: Some(hwnd),
            title: title.clone(),
            url: title,
            color: "#3ddbb0".into(),
            preview_data_url: None,
            windows: None,
        },
    );

    let mon_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
    let m = get_monitor_metrics_by_index(&app, mon_idx);
    let pv_size = clamp_popup_size(m, 290.0, 196.0);
    let pv_w = pv_size.width;
    let pv_h = pv_size.height;
    let target_pos =
        compute_anchored_popup_pos(&app, pv_size, anchor_x, anchor_y.unwrap_or(0.0), &pos, PopupAlign::Center);
    position_preview_atomic(&pv, target_pos, pv_size, (8.0 * m.scale).round() as i32);

    if let Ok(dst_raw) = pv.hwnd() {
        let pad = (10.0 * m.scale).round() as i32;
        let top = (36.0 * m.scale).round() as i32;
        let _ = win::dwm_preview::attach_thumbnail(
            dst_raw.0 as isize,
            hwnd,
            pad,
            top,
            (pv_w as i32 - pad).max(pad + 1),
            (pv_h as i32 - pad).max(top + 1),
        );
    }
    if !already_visible {
        wake_webview_visibility(&app, &pv);
        win::vibrancy::strip_native_caption_buttons(&pv, false);
        let _ = pv.show();
        bring_popup_above_dock(&app, &pv, false);
    }
    spawn_preview_auto_hide_watcher(&app);
    Ok(())
}

#[tauri::command]
pub fn show_multi_window_preview(
    app: AppHandle,
    windows: Vec<MultiWindowPreviewItem>,
    anchor_x: f64,
    anchor_y: Option<f64>,
    pos: String,
) -> Result<(), String> {
    let Some(pv) = app.get_webview_window("preview") else {
        spawn_preview_window_lazy(&app);
        return Ok(());
    };
    let items: Vec<MultiWindowPreviewItem> = windows.into_iter().take(4).collect();
    if items.is_empty() {
        return Ok(());
    }
    let already_visible = pv.is_visible().unwrap_or(false);

    let _ = app.emit(
        "preview:data",
        PreviewPayload {
            mode: "multi-window".into(),
            tab_id: None,
            hwnd: None,
            title: String::new(),
            url: String::new(),
            color: "#4fc0ff".into(),
            preview_data_url: None,
            windows: Some(items.clone()),
        },
    );

    let mon_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
    let m = get_monitor_metrics_by_index(&app, mon_idx);
    let card_w = 232.0;
    let gap = 8.0;
    let outer = 16.0;
    let count = items.len() as f64;
    let logical_w = count * card_w + (count - 1.0) * gap + outer;
    let logical_h = 204.0;
    let pv_size = clamp_popup_size(m, logical_w, logical_h);
    let pv_h = pv_size.height;
    let actual_logical_w = pv_size.width as f64 / m.scale;
    let eff_card_w = ((actual_logical_w - outer - (count - 1.0) * gap) / count).max(80.0);
    let target_pos =
        compute_anchored_popup_pos(&app, pv_size, anchor_x, anchor_y.unwrap_or(0.0), &pos, PopupAlign::Center);
    position_preview_atomic(&pv, target_pos, pv_size, (8.0 * m.scale).round() as i32);

    if let Ok(dst_raw) = pv.hwnd() {
        let mut slots = Vec::with_capacity(items.len());
        let top = (40.0 * m.scale).round() as i32;
        let bottom = (pv_h as i32 - (14.0 * m.scale).round() as i32).max(top + 1);
        for (idx, it) in items.iter().enumerate() {
            let x0 = ((8.0 + idx as f64 * (eff_card_w + gap) + 6.0) * m.scale).round() as i32;
            let x1 = ((8.0 + idx as f64 * (eff_card_w + gap) + eff_card_w - 6.0) * m.scale).round() as i32;
            slots.push((it.hwnd, x0, top, x1.max(x0 + 1), bottom));
        }
        let _ = win::dwm_preview::attach_thumbnails(dst_raw.0 as isize, &slots);
    }
    if !already_visible {
        wake_webview_visibility(&app, &pv);
        win::vibrancy::strip_native_caption_buttons(&pv, false);
        let _ = pv.show();
        bring_popup_above_dock(&app, &pv, false);
    }
    spawn_preview_auto_hide_watcher(&app);
    Ok(())
}

#[cfg(target_os = "windows")]
fn spawn_preview_auto_hide_watcher(app: &AppHandle) {
    use std::sync::atomic::AtomicBool;
    static PREVIEW_WATCHER_RUNNING: AtomicBool = AtomicBool::new(false);
    if PREVIEW_WATCHER_RUNNING.swap(true, Ordering::SeqCst) {
        return;
    }
    let app_c = app.clone();
    std::thread::spawn(move || {
        use windows::Win32::Foundation::{HWND, POINT, RECT};
        use windows::Win32::UI::Input::KeyboardAndMouse::{
            GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON,
        };
        use windows::Win32::UI::WindowsAndMessaging::{GetCursorPos, GetWindowRect};

        let mut outside_ticks: u32 = 0;
        loop {
            std::thread::sleep(std::time::Duration::from_millis(120));
            let Some(pv) = app_c.get_webview_window("preview") else {
                break;
            };
            if !pv.is_visible().unwrap_or(false) {
                break;
            }
            let mut pt = POINT::default();
            if unsafe { GetCursorPos(&mut pt) }.is_err() {
                continue;
            }
            let in_rect = |w: &tauri::WebviewWindow, pad: i32| -> bool {
                if let Ok(raw) = w.hwnd() {
                    let mut rc = RECT::default();
                    if unsafe { GetWindowRect(HWND(raw.0), &mut rc) }.is_ok() {
                        return pt.x >= rc.left - pad
                            && pt.x <= rc.right + pad
                            && pt.y >= rc.top - pad
                            && pt.y <= rc.bottom + pad;
                    }
                }
                false
            };
            let inside_pv = in_rect(&pv, 12);
            let inside_dock = app_c
                .get_webview_window("dock")
                .map(|d| in_rect(&d, 12))
                .unwrap_or(false);

            let clicked = unsafe {
                ((GetAsyncKeyState(VK_LBUTTON.0 as i32) as u16 & 0x8000) != 0)
                    || ((GetAsyncKeyState(VK_RBUTTON.0 as i32) as u16 & 0x8000) != 0)
            };

            if inside_pv || inside_dock {
                outside_ticks = 0;
            } else {
                outside_ticks += 1;
                if clicked || outside_ticks >= 4 {
                    win::dwm_preview::unregister_thumbnail();
                    let _ = pv.hide();
                    trim_hidden_window_memory(&app_c, &pv);
                    enforce_z_order(&app_c);
                    let _ = app_c.emit(
                        "popup:visibility",
                        serde_json::json!({ "label": "preview", "open": false }),
                    );
                    break;
                }
            }
        }
        PREVIEW_WATCHER_RUNNING.store(false, Ordering::SeqCst);
    });
}

#[cfg(not(target_os = "windows"))]
fn spawn_preview_auto_hide_watcher(_app: &AppHandle) {}

#[tauri::command]
pub fn hide_tab_preview(app: AppHandle) -> Result<(), String> {
    win::dwm_preview::unregister_thumbnail();
    if let Some(pv) = app.get_webview_window("preview") {
        let _ = pv.hide();
        trim_hidden_window_memory(&app, &pv);
        enforce_z_order(&app);
    }
    let _ = app.emit(
        "popup:visibility",
        serde_json::json!({ "label": "preview", "open": false }),
    );
    Ok(())
}