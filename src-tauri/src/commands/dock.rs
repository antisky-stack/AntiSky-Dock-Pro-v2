use crate::core::state::{
    get_current_edge, get_replace_cfg, is_dock_off, reset_last_dock_geo, set_replace_cfg,
    spawn_watchdog_once, ReplaceTaskbarConfig, ACTIVE_MONITOR_IDX, ADAPTIVE_GLASS_ON,
    AUDIO_VIZ_ON, DOCK_IS_ECO, DOCK_IS_LOCKED, FULLSCREEN_AUTO_HIDE, GAME_FULLSCREEN_ACTIVE,
    HIDE_TASKBAR_ONLY, PINNED_BAR_ON, WIDGET_CLIPBOARD_ON, WIDGET_CLOCK_ON, WIDGET_MEDIA_ON,
    WIDGET_SYSINFO_ON, WIDGET_VOLUME_ON,
};
use crate::core::window_manager::{self, get_monitor_metrics_by_index, MonitorInfo};
use crate::win;
use crate::win::appbar::AppBarEdge;
use serde::Serialize;
use std::sync::atomic::Ordering;
use tauri::{AppHandle, Emitter, Manager};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DockRuntimeState {
    pub maximized: bool,
    pub fullscreen: bool,
    pub locked: bool,
    pub replace_taskbar_active: bool,
    pub appbar_reserved: bool,
    pub desktop_widget_active: bool,
    pub is_admin: bool,
}

#[tauri::command]
pub fn get_dock_runtime_state(app: AppHandle) -> DockRuntimeState {
    let locked = DOCK_IS_LOCKED.load(Ordering::SeqCst);
    let fullscreen = GAME_FULLSCREEN_ACTIVE.load(Ordering::SeqCst);
    let mon_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
    let m = get_monitor_metrics_by_index(&app, mon_idx);
    let maximized = if is_dock_off() || locked {
        false
    } else if let Some(dock) = app.get_webview_window("dock") {
        let dock_hwnd = dock.hwnd().map(|h| h.0 as isize).unwrap_or(0);
        win::fullscreen::is_any_window_maximized_on_monitor(m.x, m.y, m.w, m.h, dock_hwnd)
    } else {
        false
    };
    let cfg = get_replace_cfg();
    let appbar_reserved = if cfg.enabled {
        let bar_logical = if cfg.thickness <= 64.0 {
            cfg.thickness.clamp(40.0, 64.0)
        } else {
            48.0
        };
        let phys_thick = (bar_logical * m.scale).round() as i32;
        win::appbar::is_workarea_reserved(
            AppBarEdge::from_str(&cfg.edge),
            m.x,
            m.y,
            m.w,
            m.h,
            phys_thick,
        )
    } else {
        false
    };
    DockRuntimeState {
        maximized,
        fullscreen,
        locked,
        replace_taskbar_active: cfg.enabled,
        appbar_reserved,
        desktop_widget_active: crate::core::state::DESKTOP_WIDGET_ON.load(Ordering::SeqCst),
        is_admin: crate::commands::system::is_running_as_admin(),
    }
}

#[tauri::command]
pub fn list_monitors(app: AppHandle) -> Vec<MonitorInfo> {
    window_manager::list_monitors(&app)
}

#[tauri::command]
pub fn sync_dock_geometry(
    app: AppHandle,
    height: f64,
    pos: String,
    mini: bool,
    width: Option<f64>,
    monitor_index: Option<usize>,
    width_mode: Option<String>,
    pinned_bar: Option<bool>,
) -> Result<(), String> {
    window_manager::sync_dock_geometry(
        &app,
        height,
        &pos,
        mini,
        width,
        monitor_index,
        width_mode.as_deref(),
        pinned_bar,
    )
}

#[tauri::command]
pub fn set_dock_off(
    app: AppHandle,
    off: bool,
    pos: String,
    monitor_index: Option<usize>,
) -> Result<(), String> {
    window_manager::set_dock_off(&app, off, &pos, monitor_index)
}

#[tauri::command]
pub fn set_dock_eco_mode(eco: bool) -> Result<(), String> {
    DOCK_IS_ECO.store(eco, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
pub fn restore_dock(app: AppHandle) -> Result<(), String> {
    let edge = get_current_edge();
    let _ = window_manager::set_dock_off(&app, false, &edge, None);
    reset_last_dock_geo();
    let _ = app.emit("dock:restore", ());
    Ok(())
}

#[tauri::command]
pub fn set_hide_taskbar_only(app: AppHandle, hidden: bool) -> Result<(), String> {
    HIDE_TASKBAR_ONLY.store(hidden, Ordering::SeqCst);
    if hidden {
        spawn_watchdog_once();
        win::taskbar::hide_windows_taskbar();
    } else {
        let cfg = get_replace_cfg();
        if !cfg.enabled {
            win::taskbar::restore_windows_taskbar();
        }
    }
    reset_last_dock_geo();
    let _ = app.emit("dock:reposition", ());
    Ok(())
}

#[tauri::command]
pub fn set_replace_taskbar(
    app: AppHandle,
    enabled: bool,
    pos: String,
    height: f64,
    monitor_index: Option<usize>,
) -> Result<(), String> {
    let mon_idx = monitor_index.unwrap_or_else(|| ACTIVE_MONITOR_IDX.load(Ordering::SeqCst));
    ACTIVE_MONITOR_IDX.store(mon_idx, Ordering::SeqCst);

    set_replace_cfg(ReplaceTaskbarConfig {
        enabled,
        edge: pos.clone(),
        thickness: height,
    });

    if enabled {
        spawn_watchdog_once();
        win::taskbar::hide_windows_taskbar();
        if let Some(dock) = app.get_webview_window("dock") {
            let m = get_monitor_metrics_by_index(&app, mon_idx);
            // Pro 2 maximized bar is exactly 48px tall: reserve 48px in Windows AppBar so
            // maximized Chrome/Edge/VS Code stop cleanly right above the Dock on both Win10 & Win11!
            let bar_logical = if height <= 64.0 { height.clamp(40.0, 64.0) } else { 48.0 };
            let phys_thick = (bar_logical * m.scale).round() as i32;
            if let Ok(raw_hwnd) = dock.hwnd() {
                let raw_isize = raw_hwnd.0 as isize;
                let edge_enum = AppBarEdge::from_str(&pos);
                win::appbar::set_appbar(raw_isize, edge_enum, m.x, m.y, m.w, m.h, phys_thick);
                // Re-verify AppBar after Win11's async ABM_SETSTATE (~160-500ms) settles;
                // set_appbar checks actual GetMonitorInfoW rcWork and re-registers if Explorer reset it.
                let app_c = app.clone();
                std::thread::spawn(move || {
                    for delay_ms in [240u64, 520u64, 1200u64] {
                        std::thread::sleep(std::time::Duration::from_millis(delay_ms));
                        if !get_replace_cfg().enabled {
                            break;
                        }
                        win::taskbar::preserve_hidden_taskbar_now();
                        win::appbar::set_appbar(raw_isize, edge_enum, m.x, m.y, m.w, m.h, phys_thick);
                        if !is_dock_off() && !win::fullscreen::is_alt_tab_switcher_active() {
                            let is_max = win::fullscreen::is_any_window_maximized_on_monitor(
                                m.x, m.y, m.w, m.h, raw_isize,
                            );
                            let _ = app_c.emit("dock:maximized-state", is_max);
                        }
                        let app_ui = app_c.clone();
                        let _ = app_c.run_on_main_thread(move || {
                            crate::core::window_manager::enforce_z_order(&app_ui);
                        });
                    }
                });
            }
        }
    } else {
        win::appbar::remove_appbar();
        if !HIDE_TASKBAR_ONLY.load(Ordering::SeqCst) {
            win::taskbar::restore_windows_taskbar();
        }
    }

    reset_last_dock_geo();
    let _ = app.emit("dock:reposition", ());
    Ok(())
}

#[tauri::command]
pub fn set_fullscreen_auto_hide(enabled: bool) -> Result<(), String> {
    FULLSCREEN_AUTO_HIDE.store(enabled, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
pub fn set_dock_hit_regions(
    app: AppHandle,
    rects: Vec<win::vibrancy::HitRect>,
    viewport_w: Option<f64>,
) -> Result<(), String> {
    let span = if rects.is_empty() {
        None
    } else {
        let min_x = rects.iter().map(|r| r.x).min().unwrap_or(0);
        let max_x = rects.iter().map(|r| r.x + r.w).max().unwrap_or(0);
        (max_x > min_x).then_some((min_x, max_x))
    };
    crate::core::state::set_bar_span_x(span);
    if let Some(dock) = app.get_webview_window("dock") {
        win::vibrancy::set_window_hit_regions_with_viewport(&dock, &rects, viewport_w);
    }
    Ok(())
}

#[tauri::command]
pub fn set_adaptive_glass(enabled: bool) -> Result<(), String> {
    ADAPTIVE_GLASS_ON.store(enabled, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
pub fn set_audio_visualizer(enabled: bool) -> Result<(), String> {
    AUDIO_VIZ_ON.store(enabled, Ordering::SeqCst);
    Ok(())
}

/// Syncs active widget visibility flags so background workers achieve 0% CPU when corresponding widgets are hidden.
#[tauri::command]
pub fn set_active_widgets(
    app: AppHandle,
    sysinfo: bool,
    media: bool,
    volume: bool,
    clipboard: bool,
    clock: bool,
) -> Result<(), String> {
    let prev_sys = WIDGET_SYSINFO_ON.swap(sysinfo, Ordering::Relaxed);
    WIDGET_MEDIA_ON.store(media, Ordering::Relaxed);
    WIDGET_VOLUME_ON.store(volume, Ordering::Relaxed);
    WIDGET_CLIPBOARD_ON.store(clipboard, Ordering::Relaxed);
    WIDGET_CLOCK_ON.store(clock, Ordering::Relaxed);
    if sysinfo && !prev_sys {
        let app_c = app.clone();
        std::thread::spawn(move || {
            let mut mon = win::sysinfo::SysMonitor::new();
            std::thread::sleep(std::time::Duration::from_millis(220));
            let stats = mon.sample();
            let _ = app_c.emit("sysinfo:sync", &stats);
        });
    }
    Ok(())
}

#[tauri::command]
pub async fn get_wallpaper_accent() -> Option<String> {
    tauri::async_runtime::spawn_blocking(win::wallpaper::get_wallpaper_accent_hex)
        .await
        .ok()
        .flatten()
}

#[tauri::command]
pub fn restore_system_taskbar(app: AppHandle) -> Result<(), String> {
    let mut cfg = get_replace_cfg();
    cfg.enabled = false;
    set_replace_cfg(cfg);
    HIDE_TASKBAR_ONLY.store(false, Ordering::SeqCst);
    PINNED_BAR_ON.store(false, Ordering::SeqCst);
    win::appbar::remove_appbar();
    win::taskbar::restore_windows_taskbar();
    let _ = app.emit("taskbar:restored", ());
    Ok(())
}
