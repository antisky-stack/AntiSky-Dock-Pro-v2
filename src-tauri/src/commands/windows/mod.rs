pub mod desktop_widget;
pub mod media_tools;
pub mod popups;
pub mod preview;

pub use desktop_widget::*;
pub use media_tools::*;
pub use popups::*;
pub use preview::*;

use crate::core::state::ACTIVE_MONITOR_IDX;
use crate::core::window_manager::{
    bring_popup_above_dock, clamp_popup_size, compute_anchored_popup_pos,
    destroy_window_deferred, enforce_z_order, get_monitor_metrics_by_index,
    position_and_show_settings, position_dynamic_island, trim_hidden_window_memory,
    wake_webview_visibility, PopupAlign,
};
use crate::win;
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder};

pub(super) static CALENDAR_ACTIVE: AtomicBool = AtomicBool::new(false);
static SETTINGS_PENDING_SHOW: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Serialize)]
struct NotificationPayload {
    title: String,
    body: String,
}

#[tauri::command]
pub fn set_dynamic_island(
    app: AppHandle,
    enabled: bool,
    expanded: Option<bool>,
    visible: Option<bool>,
) -> Result<(), String> {
    position_dynamic_island(&app, enabled, expanded.unwrap_or(false), visible.unwrap_or(enabled))
}

#[tauri::command]
pub fn show_settings_ready(app: AppHandle) -> Result<(), String> {
    if SETTINGS_PENDING_SHOW.swap(false, Ordering::SeqCst) {
        let _ = position_and_show_settings(&app, Some(true));
        let _ = app.emit("popup:visibility", serde_json::json!({ "label": "settings", "open": true }));
    }
    Ok(())
}

static SETTINGS_HIDE_GEN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// Keeps `settings` warm for instant `<16ms` reopen, then auto-destroys after 5 minutes
/// of remaining hidden so its ~40–60 MB WebView2 renderer RAM is reclaimed cleanly.
fn schedule_settings_idle_destroy(app: &AppHandle) {
    let gen = SETTINGS_HIDE_GEN.fetch_add(1, Ordering::SeqCst) + 1;
    let app_c = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(300));
        if SETTINGS_HIDE_GEN.load(Ordering::SeqCst) != gen {
            return;
        }
        if let Some(w) = app_c.get_webview_window("settings") {
            if !w.is_visible().unwrap_or(false) {
                destroy_window_deferred(&app_c, "settings");
            }
        }
    });
}

#[tauri::command]
pub fn toggle_settings_window(app: AppHandle, open: Option<bool>) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("settings") {
        let should_open = match open {
            Some(v) => v,
            None => !win.is_visible().unwrap_or(false),
        };
        if !should_open {
            SETTINGS_PENDING_SHOW.store(false, Ordering::SeqCst);
            win::vibrancy::hide_overlay_now(&win);
            trim_hidden_window_memory(&app, &win);
            schedule_settings_idle_destroy(&app);
            enforce_z_order(&app);
            let _ = app.emit("popup:visibility", serde_json::json!({ "label": "settings", "open": false }));
            return Ok(());
        }
        SETTINGS_HIDE_GEN.fetch_add(1, Ordering::SeqCst);
        SETTINGS_PENDING_SHOW.store(false, Ordering::SeqCst);
        position_and_show_settings(&app, Some(true))?;
        let _ = app.emit("settings:request", ());
        let _ = app.emit("popup:visibility", serde_json::json!({ "label": "settings", "open": true }));
        return Ok(());
    }

    if matches!(open, Some(false)) {
        SETTINGS_PENDING_SHOW.store(false, Ordering::SeqCst);
        let _ = app.emit("popup:visibility", serde_json::json!({ "label": "settings", "open": false }));
        return Ok(());
    }

    SETTINGS_HIDE_GEN.fetch_add(1, Ordering::SeqCst);

    // Lazy-create settings hidden and wait for JS `show_settings_ready` (or 1500ms fallback)
    // so the user never sees a blank white/3-button frame while WebView2 initializes.
    SETTINGS_PENDING_SHOW.store(true, Ordering::SeqCst);
    let app_c = app.clone();
    std::thread::spawn(move || {
        if let Ok(_win) = WebviewWindowBuilder::new(&app_c, "settings", WebviewUrl::App("settings.html".into()))
            .title("Cài đặt dock")
            .inner_size(1240.0, 820.0)
            .center()
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .always_on_top(false)
            .skip_taskbar(true)
            .resizable(false)
            .visible(false)
            .build()
        {
            let app_ui = app_c.clone();
            let _ = app_c.run_on_main_thread(move || {
                win::vibrancy::strip_native_caption_buttons(&_win, false);
                win::vibrancy::apply_dwm_theme(&_win, false);
                let _ = &app_ui;
            });
            std::thread::sleep(std::time::Duration::from_millis(1500));
            if SETTINGS_PENDING_SHOW.swap(false, Ordering::SeqCst) {
                let _ = position_and_show_settings(&app_c, Some(true));
                let _ = app_c.emit("popup:visibility", serde_json::json!({ "label": "settings", "open": true }));
            }
        } else {
            SETTINGS_PENDING_SHOW.store(false, Ordering::SeqCst);
        }
    });
    Ok(())
}

/// Guarantees OS foreground activation + WebView2 `MoveFocus` whenever the user clicks a text input
/// inside a frameless Tauri popup window (`settings`, `launcher`, `calendar`).
#[tauri::command]
pub fn focus_window_input(app: AppHandle, label: String) -> Result<(), String> {
    if let Some(win) = app.get_webview_window(&label) {
        if label == "settings" {
            let _ = win.set_focus();
            crate::core::window_manager::focus_webview_controller(&app, &win);
        } else {
            bring_popup_above_dock(&app, &win, true);
        }
    }
    Ok(())
}

fn spawn_launcher_window_lazy(app: &AppHandle, show_after: bool) {
    static LAUNCHER_CREATING: AtomicBool = AtomicBool::new(false);
    if app.get_webview_window("launcher").is_some() || LAUNCHER_CREATING.swap(true, Ordering::SeqCst) {
        return;
    }
    let app_c = app.clone();
    std::thread::spawn(move || {
        let built = WebviewWindowBuilder::new(&app_c, "launcher", WebviewUrl::App("launcher.html".into()))
            .title("antiSky Quick Launcher")
            .inner_size(600.0, 420.0)
            .center()
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .visible(false)
            .build();
        if let Ok(w) = built {
            let app_ui = app_c.clone();
            let _ = app_c.run_on_main_thread(move || {
                win::vibrancy::strip_native_caption_buttons(&w, false);
                win::vibrancy::apply_dwm_theme(&w, false);
                win::vibrancy::apply_acrylic_backdrop(&w, true, false);
                if show_after {
                    let _ = toggle_launcher_window(app_ui, Some(true));
                }
            });
        }
        LAUNCHER_CREATING.store(false, Ordering::SeqCst);
    });
}

#[tauri::command]
pub fn toggle_launcher_window(app: AppHandle, open: Option<bool>) -> Result<(), String> {
    let Some(win) = app.get_webview_window("launcher") else {
        if matches!(open, Some(false)) {
            let _ = app.emit("popup:visibility", serde_json::json!({ "label": "launcher", "open": false }));
        } else {
            spawn_launcher_window_lazy(&app, true);
        }
        return Ok(());
    };
    let should_open = match open {
        Some(v) => v,
        None => !win.is_visible().unwrap_or(false),
    };
    if should_open {
        let mon_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
        let m = get_monitor_metrics_by_index(&app, mon_idx);
        let ln_size = clamp_popup_size(m, 600.0, 420.0);
        let lw = ln_size.width;
        let lh = ln_size.height;
        let pad = (8.0 * m.scale).round() as i32;
        let lx = m.x + ((m.w - lw as i32) / 2).max(pad);
        let ly = (m.y + (m.h - lh as i32) / 3).clamp(m.y + pad, (m.y + m.h - lh as i32 - pad).max(m.y + pad));
        let _ = win.set_size(ln_size);
        let _ = win.set_position(PhysicalPosition::new(lx, ly));
        win::vibrancy::strip_native_caption_buttons(&win, false);
        win::vibrancy::apply_rounded_rgn_win10(&win, lw, lh, (8.0 * m.scale).round() as i32);
        let _ = win.with_webview(|wv| unsafe {
            let _ = wv.controller().SetIsVisible(true);
        });
        let _ = win.show();
        bring_popup_above_dock(&app, &win, true);
        let _ = win.eval("window.focus();const el=document.getElementById('ln-q');if(el){el.focus();}");
        let _ = app.emit("launcher:opened", ());
        // Wait for Alt key release (when triggered via Alt+Space) then perform one clean focus pass,
        // AND watch VK_ESCAPE while launcher is visible so Esc ALWAYS closes it 100% reliably
        let app_delayed = app.clone();
        std::thread::spawn(move || {
            #[cfg(target_os = "windows")]
            {
                use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_MENU};
                for _ in 0..24 {
                    let alt_down =
                        unsafe { (GetAsyncKeyState(VK_MENU.0 as i32) as u16 & 0x8000) != 0 };
                    if !alt_down {
                        break;
                    }
                    std::thread::sleep(std::time::Duration::from_millis(15));
                }
            }
            // Let Chromium finish processing WM_SYSKEYUP(VK_MENU) before focusing the input
            std::thread::sleep(std::time::Duration::from_millis(45));
            let app_ui = app_delayed.clone();
            let _ = app_delayed.run_on_main_thread(move || {
                if let Some(w) = app_ui.get_webview_window("launcher") {
                    if w.is_visible().unwrap_or(false) {
                        bring_popup_above_dock(&app_ui, &w, true);
                        let _ = app_ui.emit("launcher:focus", ());
                        let _ = w.eval("window.focus();const el=document.getElementById('ln-q');if(el){el.focus();el.setSelectionRange(el.value.length,el.value.length);}");
                    }
                }
            });
            std::thread::sleep(std::time::Duration::from_millis(90));
            let app_ui2 = app_delayed.clone();
            let _ = app_delayed.run_on_main_thread(move || {
                if let Some(w) = app_ui2.get_webview_window("launcher") {
                    if w.is_visible().unwrap_or(false) {
                        bring_popup_above_dock(&app_ui2, &w, true);
                        let _ = w.eval("window.focus();const el=document.getElementById('ln-q');if(el){el.focus();el.setSelectionRange(el.value.length,el.value.length);}");
                    }
                }
            });
            #[cfg(target_os = "windows")]
            {
                use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_ESCAPE};
                // Clear any stale Esc press
                unsafe {
                    let _ = GetAsyncKeyState(VK_ESCAPE.0 as i32);
                }
                loop {
                    std::thread::sleep(std::time::Duration::from_millis(45));
                    let visible = app_delayed
                        .get_webview_window("launcher")
                        .and_then(|w| w.is_visible().ok())
                        .unwrap_or(false);
                    if !visible {
                        break;
                    }
                    let esc_down = unsafe { (GetAsyncKeyState(VK_ESCAPE.0 as i32) as u16 & 0x8000) != 0 };
                    if esc_down {
                        let app_close = app_delayed.clone();
                        let _ = app_delayed.run_on_main_thread(move || {
                            let _ = toggle_launcher_window(app_close, Some(false));
                        });
                        break;
                    }
                }
            }
        });
    } else {
        let _ = win.hide();
        enforce_z_order(&app);
    }
    let _ = app.emit("popup:visibility", serde_json::json!({ "label": "launcher", "open": should_open }));
    Ok(())
}

#[tauri::command]
pub fn toggle_calendar_window(
    app: AppHandle,
    anchor_x: f64,
    anchor_y: Option<f64>,
    pos: String,
    open: Option<bool>,
) -> Result<(), String> {
    let Some(ctx) = app.get_webview_window("contextmenu") else {
        return Ok(());
    };
    let cal_visible = CALENDAR_ACTIVE.load(Ordering::SeqCst) && ctx.is_visible().unwrap_or(false);
    let should_open = match open {
        Some(v) => v,
        None => !cal_visible,
    };

    if !should_open {
        CALENDAR_ACTIVE.store(false, Ordering::SeqCst);
        let _ = ctx.hide();
        trim_hidden_window_memory(&app, &ctx);
        enforce_z_order(&app);
        let _ = app.emit("popup:visibility", serde_json::json!({ "label": "calendar", "open": false }));
        return Ok(());
    }

    CALENDAR_ACTIVE.store(true, Ordering::SeqCst);
    let mon_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
    let m = get_monitor_metrics_by_index(&app, mon_idx);
    let cal_size = clamp_popup_size(m, 560.0, 410.0);
    let _ = ctx.set_size(cal_size);
    win::vibrancy::apply_rounded_rgn_win10(&ctx, cal_size.width, cal_size.height, (8.0 * m.scale).round() as i32);
    if let Some(target_pos) =
        compute_anchored_popup_pos(&app, cal_size, anchor_x, anchor_y.unwrap_or(0.0), &pos, PopupAlign::Center)
    {
        let _ = ctx.set_position(target_pos);
    }
    let _ = app.emit("ctxmenu:calendar", ());
    wake_webview_visibility(&app, &ctx);
    win::vibrancy::strip_native_caption_buttons(&ctx, false);
    let _ = ctx.show();
    bring_popup_above_dock(&app, &ctx, true);
    spawn_ctxmenu_outside_click_watcher(&app);
    let _ = app.emit("popup:visibility", serde_json::json!({ "label": "calendar", "open": true }));
    Ok(())
}

#[tauri::command]
pub fn push_notification(
    app: AppHandle,
    title: String,
    body: String,
    _pos: String,
) -> Result<(), String> {
    let _ = app.emit("notifications:push", NotificationPayload { title, body });
    Ok(())
}

#[tauri::command]
pub fn hide_window(app: AppHandle, label: String) -> Result<(), String> {
    if label == "contextmenu" || label == "calendar" {
        CALENDAR_ACTIVE.store(false, Ordering::SeqCst);
    }
    let target_label = if label == "calendar" { "contextmenu" } else { label.as_str() };
    if let Some(w) = app.get_webview_window(target_label) {
        // Keep settings warm once created; destroy only infrequent full-screen/video overlays
        if matches!(target_label, "snip" | "videoplayer") {
            destroy_window_deferred(&app, target_label);
            let _ = app.emit("desktopwidget:wake", ());
        } else {
            let _ = w.hide();
            trim_hidden_window_memory(&app, &w);
            if target_label == "settings" {
                schedule_settings_idle_destroy(&app);
                let _ = app.emit("desktopwidget:wake", ());
            }
        }
        enforce_z_order(&app);
    }
    let _ = app.emit("popup:visibility", serde_json::json!({ "label": label, "open": false }));
    Ok(())
}

#[tauri::command]
pub fn apply_blur_effect(app: AppHandle, enabled: bool, theme: String) -> Result<(), String> {
    let is_light = theme == "light" || theme == "frost";
    for lbl in [
        "dock",
        "contextmenu",
        "preview",
        "settings",
        "launcher",
        "island",
    ] {
        if let Some(w) = app.get_webview_window(lbl) {
            win::vibrancy::apply_dwm_theme(&w, is_light);
            // Apply real Win10/11 Acrylic backdrop to popup windows (never to full-width dock or solid-dark settings)
            if matches!(lbl, "contextmenu" | "preview" | "launcher") {
                win::vibrancy::apply_acrylic_backdrop(&w, enabled, is_light);
            } else if lbl == "dock" {
                // Never apply full-HWND Acrylic to dock because Win11 DWM ignores SetWindowRgn for Acrylic
                win::vibrancy::apply_acrylic_backdrop_dock(&w, false, is_light);
            }
        }
    }
    Ok(())
}