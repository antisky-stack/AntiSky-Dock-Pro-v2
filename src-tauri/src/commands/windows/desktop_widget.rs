use crate::core::state::ACTIVE_MONITOR_IDX;
use crate::core::window_manager::{
    destroy_window_deferred, enforce_z_order, get_monitor_metrics_by_index,
    wake_webview_visibility,
};
use crate::win;
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder};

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
) -> DesktopRegionColor {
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

fn configure_and_show_desktop_widget(app: &AppHandle, win: &tauri::WebviewWindow) {
    let mon_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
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
            HWND_BOTTOM, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER,
            SW_HIDE, SW_SHOWNOACTIVATE, WS_EX_APPWINDOW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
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
            // ALWAYS enforce HWND_BOTTOM LAST so Desktop Widget NEVER covers any app window!
            let _ = SetWindowPos(
                hwnd,
                HWND_BOTTOM,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
        }
    }
}

#[tauri::command]
pub fn sync_desktop_widget(
    app: AppHandle,
    enabled: bool,
    _pos: String,
    _interactive: Option<bool>,
) -> Result<(), String> {
    static DESKTOP_WIDGET_CREATING: AtomicBool = AtomicBool::new(false);

    crate::core::state::DESKTOP_WIDGET_ON.store(enabled, Ordering::SeqCst);
    if !enabled {
        destroy_window_deferred(&app, "desktopwidget");
        return Ok(());
    }

    if let Some(win) = app.get_webview_window("desktopwidget") {
        configure_and_show_desktop_widget(&app, &win);
        return Ok(());
    }

    if DESKTOP_WIDGET_CREATING.swap(true, Ordering::SeqCst) {
        return Ok(());
    }
    let app_c = app.clone();
    std::thread::spawn(move || {
        let mon_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
        let m = get_monitor_metrics_by_index(&app_c, mon_idx);
        let built = WebviewWindowBuilder::new(
            &app_c,
            "desktopwidget",
            WebviewUrl::App("desktopwidget.html".into()),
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
                    configure_and_show_desktop_widget(&app_ui, &win);
                } else {
                    let _ = win.destroy();
                }
            });
        }
        DESKTOP_WIDGET_CREATING.store(false, Ordering::SeqCst);
    });
    Ok(())
}

/// Keeps `desktopwidget` visible when the user presses Win+D (Show Desktop),
/// placing it directly above `WorkerW` / `Progman` ONLY when the Desktop is active,
/// so it NEVER flashes or pops above normal app windows (like Chrome/Edge).
#[cfg(target_os = "windows")]
pub fn keep_desktop_widget_visible_on_desktop(app: &AppHandle) {
    use windows::core::w;
    use windows::Win32::Foundation::{BOOL, HWND, LPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, FindWindowExW, FindWindowW, GetClassNameW, GetForegroundWindow, GetWindow,
        IsIconic, IsWindowVisible, SetWindowPos, ShowWindow, GW_HWNDPREV, HWND_BOTTOM, HWND_TOP,
        SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SW_SHOWNOACTIVATE,
    };

    if !crate::core::state::DESKTOP_WIDGET_ON.load(Ordering::SeqCst)
        || crate::core::state::GAME_FULLSCREEN_ACTIVE.load(Ordering::SeqCst)
        || crate::core::state::is_dock_off()
    {
        return;
    }
    let Some(win) = app.get_webview_window("desktopwidget") else {
        return;
    };
    let Ok(raw) = win.hwnd() else {
        return;
    };
    let dw_hwnd = HWND(raw.0);

    unsafe {
        // Check whether the user is actually on the Desktop (Progman / WorkerW foreground).
        // When working inside a normal app (browser, IDE, etc.), NEVER raise desktopwidget
        // in Z-order â€” doing so causes 1-frame flashes over the active app!
        let fg = GetForegroundWindow();
        let mut on_desktop = false;
        if !fg.0.is_null() {
            let mut cls_buf = [0u16; 64];
            let len = GetClassNameW(fg, &mut cls_buf);
            if len > 0 {
                let cls = String::from_utf16_lossy(&cls_buf[..len as usize]);
                if cls == "Progman" || cls == "WorkerW" {
                    on_desktop = true;
                }
            }
        }

        if !on_desktop {
            // While inside a browser or normal app: restore if hidden/minimized,
            // and ALWAYS enforce HWND_BOTTOM so it never sits above any app window.
            if IsIconic(dw_hwnd).as_bool() || !IsWindowVisible(dw_hwnd).as_bool() {
                let _ = ShowWindow(dw_hwnd, SW_SHOWNOACTIVATE);
            }
            let _ = SetWindowPos(
                dw_hwnd,
                HWND_BOTTOM,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
            return;
        }

        if IsIconic(dw_hwnd).as_bool() || !IsWindowVisible(dw_hwnd).as_bool() {
            let _ = ShowWindow(dw_hwnd, SW_SHOWNOACTIVATE);
        }

        let mut desktop_host = HWND(std::ptr::null_mut());
        if let Ok(pm) = FindWindowW(w!("Progman"), None) {
            if !pm.0.is_null()
                && FindWindowExW(pm, None, w!("SHELLDLL_DefView"), None)
                    .map(|dv| !dv.0.is_null())
                    .unwrap_or(false)
            {
                desktop_host = pm;
            }
        }
        if desktop_host.0.is_null() {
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
                desktop_host = HWND(found as *mut _);
            }
        }
        if desktop_host.0.is_null() {
            return;
        }

        match GetWindow(desktop_host, GW_HWNDPREV) {
            Ok(prev) if !prev.0.is_null() => {
                if prev != dw_hwnd {
                    let _ = SetWindowPos(
                        dw_hwnd,
                        prev,
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                    );
                }
            }
            _ => {
                // Only safe to place at HWND_TOP because we verified `on_desktop == true`
                let _ = SetWindowPos(
                    dw_hwnd,
                    HWND_TOP,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                );
                enforce_z_order(app);
            }
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn keep_desktop_widget_visible_on_desktop(_app: &AppHandle) {}