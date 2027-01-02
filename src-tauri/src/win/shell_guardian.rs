//! Win32 Shell Guardian: event-driven hidden window (0% idle CPU) that survives:
//! 1. `explorer.exe` crash / restart (`TaskbarCreated`)
//! 2. Monitor plug/unplug & resolution/DPI changes (`WM_DISPLAYCHANGE`)
//! 3. System Sleep / Hibernate resume (`WM_POWERBROADCAST`)

use tauri::AppHandle;

#[cfg(target_os = "windows")]
pub fn spawn_shell_guardian(app: AppHandle) {
    use crate::core::logger::log_info;
    use crate::core::state::{
        get_replace_cfg, increment_self_heal_count, is_dock_off, reset_last_dock_geo,
        ACTIVE_MONITOR_IDX, AUDIO_VIZ_FORCE_RECONNECT,
    };
    use crate::core::window_manager::{
        enforce_z_order, get_monitor_metrics_by_index, list_monitors,
    };
    use crate::win;
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::sync::OnceLock;
    use tauri::{Emitter, Manager};
    use windows::core::w;
    use windows::Win32::Foundation::{HINSTANCE, HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, RegisterClassW,
        RegisterShellHookWindow, RegisterWindowMessageW, TranslateMessage, MSG, WINDOW_EX_STYLE,
        WM_DISPLAYCHANGE, WM_POWERBROADCAST, WM_SETTINGCHANGE, WNDCLASSW, WS_OVERLAPPED,
    };

    const PBT_APMRESUMESUSPEND: usize = 0x0007;
    const PBT_APMRESUMEAUTOMATIC: usize = 0x0012;
    const SPI_SETDESKWALLPAPER: usize = 0x0014;
    const HSHELL_WINDOWDESTROYED: usize = 2;
    const HSHELL_WINDOWACTIVATED: usize = 4;
    const HSHELL_RUDEAPPACTIVATED: usize = 0x8004;
    const HSHELL_FLASH: usize = 0x8006;

    static GUARDIAN_APP: OnceLock<AppHandle> = OnceLock::new();
    static MSG_TASKBAR_CREATED: AtomicU32 = AtomicU32::new(0);
    static MSG_SHELL_HOOK: AtomicU32 = AtomicU32::new(0);
    static LAST_RECOVERY_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

    if GUARDIAN_APP.set(app).is_err() {
        return;
    }

    fn trigger_recovery(reason: &'static str, rehide_taskbar: bool, reconnect_audio: bool) {
        let Some(app) = GUARDIAN_APP.get() else {
            return;
        };
        let now_ms = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        let prev = LAST_RECOVERY_MS.swap(now_ms, Ordering::SeqCst);
        if prev > 0 && now_ms.saturating_sub(prev) < 1200 {
            return;
        }
        let count = increment_self_heal_count();
        log_info("guardian", &format!("Shell Guardian recovery #{count}: {reason}"));

        if reconnect_audio {
            AUDIO_VIZ_FORCE_RECONNECT.store(true, Ordering::SeqCst);
        }
        // Multi-monitor hotplug guard: if the previously selected secondary monitor was unplugged,
        // automatically fall back to primary monitor 0 so Dock & Desktop Widget never stay off-screen.
        let mons = list_monitors(app);
        let cur_mon = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
        if !mons.is_empty() && cur_mon >= mons.len() {
            ACTIVE_MONITOR_IDX.store(0, Ordering::SeqCst);
            log_info(
                "guardian",
                &format!("Monitor #{cur_mon} unplugged (remaining: {}) -> fallback to Monitor #0", mons.len()),
            );
        }
        reset_last_dock_geo();
        let _ = app.emit("dock:reposition", ());
        let _ = app.emit("dock:resync-hit-regions", ());
        let _ = app.emit("desktopwidget:wake", ());

        if is_dock_off() {
            return;
        }
        let cfg = get_replace_cfg();
        if !cfg.enabled {
            return;
        }

        let app_c = app.clone();
        std::thread::spawn(move || {
            for delay_ms in [280u64, 850u64] {
                std::thread::sleep(std::time::Duration::from_millis(delay_ms));
                let cur = get_replace_cfg();
                if !cur.enabled || is_dock_off() {
                    break;
                }
                if rehide_taskbar {
                    win::taskbar::hide_windows_taskbar();
                } else {
                    win::taskbar::preserve_hidden_taskbar_now();
                }
                if let Some(dock) = app_c.get_webview_window("dock") {
                    if let Ok(raw) = dock.hwnd() {
                        let mon_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
                        let m = get_monitor_metrics_by_index(&app_c, mon_idx);
                        let phys_thick = (48.0 * m.scale).round() as i32;
                        let edge = win::appbar::AppBarEdge::from_str(&cur.edge);
                        win::appbar::set_appbar(raw.0 as isize, edge, m.x, m.y, m.w, m.h, phys_thick);
                    }
                }
                let _ = app_c.emit("dock:resync-hit-regions", ());
                let app_ui = app_c.clone();
                let _ = app_c.run_on_main_thread(move || {
                    enforce_z_order(&app_ui);
                });
            }
        });
    }

    unsafe extern "system" fn guardian_wndproc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        let tb_msg = MSG_TASKBAR_CREATED.load(Ordering::Relaxed);
        if tb_msg != 0 && msg == tb_msg {
            // Ignore `TaskbarCreated` broadcasts emitted by our own `systray.rs` when refreshing
            // tray icons — otherwise we falsely treat them as an Explorer crash and flash/reset WorkArea!
            if !win::systray::is_self_taskbar_broadcast_recent() {
                trigger_recovery("Explorer TaskbarCreated", true, false);
            }
            return LRESULT(0);
        }
        let sh_msg = MSG_SHELL_HOOK.load(Ordering::Relaxed);
        if sh_msg != 0 && msg == sh_msg {
            let target_hwnd = lparam.0;
            if target_hwnd != 0 {
                if let Some(app) = GUARDIAN_APP.get() {
                    if wparam.0 == HSHELL_FLASH {
                        let _ = app.emit("app:flash", target_hwnd);
                    } else if matches!(
                        wparam.0,
                        HSHELL_WINDOWACTIVATED | HSHELL_RUDEAPPACTIVATED | HSHELL_WINDOWDESTROYED
                    ) {
                        let _ = app.emit("app:flash-clear", target_hwnd);
                    }
                }
            }
            return LRESULT(0);
        }
        match msg {
            WM_DISPLAYCHANGE => {
                trigger_recovery("WM_DISPLAYCHANGE", false, false);
                LRESULT(0)
            }
            WM_POWERBROADCAST
                if wparam.0 == PBT_APMRESUMEAUTOMATIC || wparam.0 == PBT_APMRESUMESUSPEND =>
            {
                trigger_recovery("WM_POWERBROADCAST resume", true, true);
                LRESULT(1)
            }
            WM_SETTINGCHANGE if wparam.0 == SPI_SETDESKWALLPAPER => {
                if let Some(app) = GUARDIAN_APP.get() {
                    let _ = app.emit("system:wallpaper-changed", ());
                }
                LRESULT(0)
            }
            _ => DefWindowProcW(hwnd, msg, wparam, lparam),
        }
    }

    std::thread::Builder::new()
        .name("win32-shell-guardian".into())
        .spawn(move || unsafe {
            let tb_msg = RegisterWindowMessageW(w!("TaskbarCreated"));
            MSG_TASKBAR_CREATED.store(tb_msg, Ordering::SeqCst);
            let sh_msg = RegisterWindowMessageW(w!("SHELLHOOK"));
            MSG_SHELL_HOOK.store(sh_msg, Ordering::SeqCst);

            let hinst: HINSTANCE = GetModuleHandleW(None).map(Into::into).unwrap_or_default();
            let class_name = w!("antiSkyShellGuardianWnd");
            let wc = WNDCLASSW {
                lpfnWndProc: Some(guardian_wndproc),
                hInstance: hinst,
                lpszClassName: class_name,
                ..Default::default()
            };
            let _ = RegisterClassW(&wc);

            // Top-level hidden window (NOT HWND_MESSAGE) so it receives broadcast TaskbarCreated & WM_DISPLAYCHANGE
            let Ok(hwnd) = CreateWindowExW(
                WINDOW_EX_STYLE(0),
                class_name,
                w!("antiSkyGuardian"),
                WS_OVERLAPPED,
                0,
                0,
                0,
                0,
                None,
                None,
                hinst,
                None,
            ) else {
                return;
            };
            if hwnd.0.is_null() {
                return;
            }
            let _ = RegisterShellHookWindow(hwnd);

            let mut msg = MSG::default();
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        })
        .ok();
}

#[cfg(not(target_os = "windows"))]
pub fn spawn_shell_guardian(_app: AppHandle) {}
