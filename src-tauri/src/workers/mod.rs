use crate::core::logger::{log_error, log_info};
use crate::core::state::{
    get_last_full_dock_geo, is_dock_off, is_eco_mode, reset_last_dock_geo, ACTIVE_MONITOR_IDX,
    DOCK_IS_LOCKED, DYNAMIC_ISLAND_ON, FULLSCREEN_AUTO_HIDE, GAME_FULLSCREEN_ACTIVE,
    INTELLIHIDE_ON, ISLAND_DRAG_OUT_ACTIVE, ISLAND_WANT_VISIBLE, WIDGET_CLIPBOARD_ON,
    WIDGET_CLOCK_ON, WIDGET_MEDIA_ON,
    WIDGET_SYSINFO_ON, WIDGET_VOLUME_ON,
};
use crate::core::window_manager::{
    enforce_z_order, get_monitor_metrics_by_index, trim_hidden_window_memory,
    wake_webview_visibility,
};
use crate::storage::pinned::load_pinned_apps;
use crate::win;
use crate::win::windows_tracker::DockAppEntry;
use std::collections::{HashMap, HashSet};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::atomic::Ordering;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

/// Preserves stable first-seen order for unpinned running apps so switching active windows
/// NEVER reshuffles or jumps the active app to the front of the Dock.
static RUNNING_APP_ORDER: OnceLock<Mutex<Vec<String>>> = OnceLock::new();

fn running_app_order() -> &'static Mutex<Vec<String>> {
    RUNNING_APP_ORDER.get_or_init(|| Mutex::new(Vec::new()))
}

/// Allows user drag-reorder on the Dock to update the stable order of unpinned running apps as well.
pub fn set_running_app_order(ids: &[String]) {
    if let Ok(mut order) = running_app_order().lock() {
        let mut next: Vec<String> = Vec::with_capacity(ids.len() + order.len());
        for id in ids {
            let lower = id.to_ascii_lowercase();
            if !next.contains(&lower) {
                next.push(lower);
            }
        }
        for existing in order.iter() {
            if !next.contains(existing) {
                next.push(existing.clone());
            }
        }
        *order = next;
    }
}

pub fn merge_running_and_pinned() -> Vec<DockAppEntry> {
    let running = win::windows_tracker::scan_running_windows();
    let pinned = load_pinned_apps();

    let mut run_by_id: HashMap<String, DockAppEntry> = running
        .into_iter()
        .map(|a| (a.id.clone(), a))
        .collect();

    let mut result: Vec<DockAppEntry> = Vec::new();
    let mut consumed_running = HashSet::<String>::new();

    // 1. Pinned apps ALWAYS stay in their exact pinned order (running or not).
    //    Resolve `.lnk` targets AND normalize names so pinned shortcuts (e.g. Microsoft Edge.lnk,
    //    Discord.lnk) ALWAYS merge cleanly with their running `.exe` instead of duplicating!
    for p in &pinned {
        let key = p.id.to_ascii_lowercase();
        let resolved_target = win::windows_tracker::resolve_shortcut_target_path(&p.path);
        let target_exe_name = resolved_target
            .as_deref()
            .or(Some(p.path.as_str()))
            .and_then(|s| std::path::Path::new(s).file_name().and_then(|f| f.to_str()))
            .map(|s| s.to_ascii_lowercase())
            .filter(|s| s.ends_with(".exe") && s != "update.exe" && s != "launcher.exe");
        let p_name_norm = p.name.trim().to_ascii_lowercase();

        let matched_key = if run_by_id.contains_key(&key) {
            Some(key.clone())
        } else {
            run_by_id
                .iter()
                .find(|(rk, r)| {
                    if consumed_running.contains(*rk) {
                        return false;
                    }
                    if r.path.eq_ignore_ascii_case(&p.path) {
                        return true;
                    }
                    if let Some(ref tgt) = resolved_target {
                        if r.path.eq_ignore_ascii_case(tgt) {
                            return true;
                        }
                    }
                    if let Some(ref want_exe) = target_exe_name {
                        let r_exe = std::path::Path::new(&r.path)
                            .file_name()
                            .and_then(|f| f.to_str())
                            .map(|s| s.to_ascii_lowercase());
                        if r_exe.as_deref() == Some(want_exe.as_str()) {
                            return true;
                        }
                    }
                    let r_name_norm = r.name.trim().to_ascii_lowercase();
                    if !p_name_norm.is_empty() && !r_name_norm.is_empty() {
                        if r_name_norm == p_name_norm
                            || p_name_norm.ends_with(&format!(" {r_name_norm}"))
                            || r_name_norm.ends_with(&format!(" {p_name_norm}"))
                        {
                            return true;
                        }
                    }
                    false
                })
                .map(|(rk, _)| rk.clone())
        };

        if let Some(rk) = matched_key {
            if let Some(mut app) = run_by_id.remove(&rk) {
                consumed_running.insert(rk);
                app.pinned = true;
                result.push(app);
                continue;
            }
        }

        let icon_data_url = win::windows_tracker::extract_icon_data_url(&p.path);
        result.push(DockAppEntry {
            id: key,
            name: p.name.clone(),
            path: p.path.clone(),
            icon_data_url,
            running: false,
            active: false,
            pinned: true,
            hwnd: None,
            window_count: 0,
            title: p.name.clone(),
            badge_count: 0,
            windows: Vec::new(),
        });
    }

    // 2. Unpinned running apps follow in stable first-seen order (never Z-order!).
    let mut remaining_ids: Vec<String> = run_by_id.keys().cloned().collect();
    // Deterministic tie-breaker for brand-new apps discovered in the same scan
    remaining_ids.sort();

    let ordered_unpinned_ids: Vec<String> = if let Ok(mut order) = running_app_order().lock() {
        // Drop apps that are no longer running (or became pinned)
        order.retain(|id| run_by_id.contains_key(id));
        // Append newly launched unpinned apps to the end
        for id in remaining_ids {
            if !order.contains(&id) {
                order.push(id);
            }
        }
        order.clone()
    } else {
        remaining_ids
    };

    for id in ordered_unpinned_ids {
        if let Some(mut app) = run_by_id.remove(&id) {
            app.pinned = false;
            result.push(app);
        }
    }

    result
}

#[cfg(target_os = "windows")]
fn is_workstation_locked() -> bool {
    #[link(name = "user32")]
    extern "system" {
        fn OpenInputDesktop(
            dw_flags: u32,
            f_inherit: i32,
            dw_desired_access: u32,
        ) -> *mut core::ffi::c_void;
        fn CloseDesktop(h_desktop: *mut core::ffi::c_void) -> i32;
    }
    const DESKTOP_READOBJECTS: u32 = 0x0001;
    unsafe {
        let h = OpenInputDesktop(0, 0, DESKTOP_READOBJECTS);
        if h.is_null() {
            return true;
        }
        CloseDesktop(h);
        false
    }
}

#[cfg(not(target_os = "windows"))]
fn is_workstation_locked() -> bool {
    false
}

/// Runs a periodic worker safely: catches any panic so a Win32/COM glitch never kills antiSky Dock.
fn spawn_safe_loop<F>(name: &'static str, mut tick: F)
where
    F: FnMut() -> Duration + Send + 'static,
{
    std::thread::Builder::new()
        .name(format!("worker-{name}"))
        .spawn(move || loop {
            let sleep_dur = match catch_unwind(AssertUnwindSafe(&mut tick)) {
                Ok(d) => d,
                Err(payload) => {
                    let msg = if let Some(s) = payload.downcast_ref::<&str>() {
                        (*s).to_string()
                    } else if let Some(s) = payload.downcast_ref::<String>() {
                        s.clone()
                    } else {
                        "unknown panic".to_string()
                    };
                    log_error(name, &format!("Worker panicked and recovered: {msg}"));
                    Duration::from_secs(3)
                }
            };
            std::thread::sleep(sleep_dur);
        })
        .ok();
}

#[cfg(target_os = "windows")]
fn get_external_foreground_hwnd() -> Option<isize> {
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};
    unsafe {
        let fg = GetForegroundWindow();
        if fg.0.is_null() {
            return None;
        }
        let mut pid: u32 = 0;
        GetWindowThreadProcessId(fg, Some(&mut pid));
        if pid == 0 || pid == std::process::id() {
            return None;
        }
        let hwnd_raw = fg.0 as isize;
        crate::core::state::set_last_external_fg_hwnd(hwnd_raw);
        Some(hwnd_raw)
    }
}

#[cfg(not(target_os = "windows"))]
fn get_external_foreground_hwnd() -> Option<isize> {
    None
}

pub fn spawn_all_workers(app: AppHandle) {
    log_info("workers", "Starting all protected background workers");

    // Start OS-level Win32 SetWinEventHook (event-driven window tracking, ~0% idle CPU!)
    win::win_event_hook::start_win_event_hook_once();

    // 1. Event-driven Apps & Instant Maximized-State watcher (wakes in <16ms on SetWinEventHook!)
    static LAST_MAXIMIZED_STATE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    static FS_EXIT_GRACE_UNTIL_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    fn now_epoch_ms() -> u64 {
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0)
    }
    {
        let app = app.clone();
        let mut last_sig = String::new();
        let mut last_evt_seq: u64 = 0;
        let mut last_fg_seq: u64 = 0;
        spawn_safe_loop("apps", move || {
            if is_dock_off() {
                last_evt_seq = win::win_event_hook::wait_for_window_event(
                    last_evt_seq,
                    Duration::from_millis(4000),
                );
                return Duration::from_millis(50);
            }

            // Instant maximized-state & fullscreen guard on every WinEvent
            // (skip while Alt key / Alt+Tab switcher is active or entering/inside a fullscreen game!)
            let alt_tab_open = win::fullscreen::is_alt_tab_or_transition_active();
            let live_fs = if let Some(dock) = app.get_webview_window("dock") {
                let mon_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
                let m = get_monitor_metrics_by_index(&app, mon_idx);
                let dock_hwnd = dock.hwnd().map(|h| h.0 as isize).unwrap_or(0);
                !alt_tab_open
                    && FULLSCREEN_AUTO_HIDE.load(Ordering::SeqCst)
                    && win::fullscreen::is_fullscreen_active_on_monitor(
                        m.x, m.y, m.w, m.h, dock_hwnd,
                    )
            } else {
                false
            };
            if live_fs {
                // Close the 500ms race window immediately when returning from Desktop into a fullscreen game
                GAME_FULLSCREEN_ACTIVE.store(true, Ordering::SeqCst);
            }
            let in_fs_game = GAME_FULLSCREEN_ACTIVE.load(Ordering::SeqCst) || live_fs;
            if !alt_tab_open && !in_fs_game {
                if let Some(dock) = app.get_webview_window("dock") {
                    let mon_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
                    let m = get_monitor_metrics_by_index(&app, mon_idx);
                    let dock_hwnd = dock.hwnd().map(|h| h.0 as isize).unwrap_or(0);
                    let maximized = win::fullscreen::is_any_window_maximized_on_monitor(
                        m.x, m.y, m.w, m.h, dock_hwnd,
                    );
                    if LAST_MAXIMIZED_STATE.swap(maximized, Ordering::SeqCst) != maximized {
                        let _ = app.emit("dock:maximized-state", maximized);
                    }
                }
            }

            let apps = merge_running_and_pinned();
            let sig: String = apps
                .iter()
                .map(|a| {
                    format!(
                        "{}|{}|{}|{}|{};",
                        a.id, a.running as u8, a.active as u8, a.window_count, a.badge_count
                    )
                })
                .collect();
            if sig != last_sig {
                last_sig = sig;
                let _ = app.emit("apps:sync", &apps);
            }

            let fg_seq = win::win_event_hook::current_foreground_seq();
            if fg_seq != last_fg_seq {
                last_fg_seq = fg_seq;
                if get_external_foreground_hwnd().is_some() {
                    let _ = app.emit("window:switched", ());
                }
                if !alt_tab_open
                    && !is_dock_off()
                    && !in_fs_game
                    && now_epoch_ms() >= FS_EXIT_GRACE_UNTIL_MS.load(Ordering::Relaxed)
                {
                    let cfg = crate::core::state::get_replace_cfg();
                    if cfg.enabled {
                        win::taskbar::preserve_hidden_taskbar_now();
                        if let Some(dock) = app.get_webview_window("dock") {
                            if let Ok(raw) = dock.hwnd() {
                                let mon_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
                                let m = get_monitor_metrics_by_index(&app, mon_idx);
                                let bar_logical = if cfg.thickness <= 64.0 {
                                    cfg.thickness.clamp(40.0, 64.0)
                                } else {
                                    48.0
                                };
                                let phys_thick = (bar_logical * m.scale).round() as i32;
                                let edge_enum = win::appbar::AppBarEdge::from_str(&cfg.edge);
                                if !win::appbar::is_registered()
                                    || !win::appbar::is_workarea_reserved(
                                        edge_enum, m.x, m.y, m.w, m.h, phys_thick,
                                    )
                                {
                                    crate::core::state::increment_self_heal_count();
                                    win::appbar::set_appbar(
                                        raw.0 as isize,
                                        edge_enum,
                                        m.x,
                                        m.y,
                                        m.w,
                                        m.h,
                                        phys_thick,
                                    );
                                }
                            }
                        }
                    }
                    let app_ui = app.clone();
                    let _ = app.run_on_main_thread(move || {
                        enforce_z_order(&app_ui);
                    });
                }
            }
            if !alt_tab_open && !in_fs_game {
                crate::commands::windows::keep_desktop_widget_visible_on_desktop(&app);
            }

            let max_wait = if is_eco_mode() && !DYNAMIC_ISLAND_ON.load(Ordering::SeqCst) {
                Duration::from_secs(18)
            } else {
                Duration::from_secs(12)
            };
            let next_seq = win::win_event_hook::wait_for_window_event(last_evt_seq, max_wait);
            if next_seq != last_evt_seq {
                last_evt_seq = next_seq;
                // Short 65ms debounce to coalesce bursts of Win32 window events
                Duration::from_millis(65)
            } else {
                Duration::from_millis(10)
            }
        });
    }

    // 2. Media & Audio watcher (Zero-CPU sleep when both widgets & Dynamic Island are disabled!)
    {
        let app = app.clone();
        let mut last_media_sig = String::new();
        let mut last_audio_sig = String::new();
        spawn_safe_loop("media-audio", move || {
            let island_on = DYNAMIC_ISLAND_ON.load(Ordering::Relaxed);
            let want_media = WIDGET_MEDIA_ON.load(Ordering::Relaxed) || island_on;
            let want_vol = WIDGET_VOLUME_ON.load(Ordering::Relaxed);

            if (is_dock_off() && !island_on)
                || DOCK_IS_LOCKED.load(Ordering::Relaxed)
                || GAME_FULLSCREEN_ACTIVE.load(Ordering::Relaxed)
                || (!want_media && !want_vol)
            {
                return Duration::from_millis(4500);
            }

            if want_media {
                let m = win::media::get_media_state();
                let msig = format!(
                    "{}|{}|{}|{}|{}|{}|{}",
                    m.has_session as u8,
                    m.title,
                    m.artist,
                    m.playing as u8,
                    m.position,
                    m.duration,
                    m.cover_data_url.as_ref().map(|s| s.len()).unwrap_or(0)
                );
                if msig != last_media_sig {
                    last_media_sig = msig;
                    let _ = app.emit("media:sync", &m);
                }
            }

            if want_vol && !is_dock_off() {
                let a = win::audio::get_audio_state();
                let asig = format!("{}|{}", a.volume, a.muted as u8);
                if asig != last_audio_sig {
                    last_audio_sig = asig;
                    let _ = app.emit("audio:sync", &a);
                }
            }

            if is_eco_mode() && !island_on {
                Duration::from_millis(6000)
            } else {
                Duration::from_millis(2000)
            }
        });
    }

    // 3. Sysinfo & System Status watcher (Zero-CPU sleep when SysInfo & Clock widgets are disabled!)
    {
        let app = app.clone();
        let mut mon = win::sysinfo::SysMonitor::new();
        spawn_safe_loop("sysinfo", move || {
            let want_sys = WIDGET_SYSINFO_ON.load(Ordering::Relaxed) && !is_eco_mode() && !is_dock_off();
            let want_clk = WIDGET_CLOCK_ON.load(Ordering::Relaxed) && !is_dock_off();

            if DOCK_IS_LOCKED.load(Ordering::Relaxed)
                || GAME_FULLSCREEN_ACTIVE.load(Ordering::Relaxed)
                || is_dock_off()
                || (!want_sys && !want_clk)
            {
                return Duration::from_millis(6000);
            }

            if want_sys {
                let stats = mon.sample();
                let _ = app.emit("sysinfo:sync", &stats);
            }
            if want_clk {
                let st = win::status::get_system_status();
                let _ = app.emit("status:sync", &st);
            }

            if is_eco_mode() {
                Duration::from_millis(8000)
            } else {
                Duration::from_millis(2500)
            }
        });
    }

    // 4. Clipboard watcher (Zero-CPU sleep when Clipboard widget is disabled or screen is locked!)
    {
        let app = app.clone();
        let mut last_seq = win::clipboard::get_clipboard_sequence();
        spawn_safe_loop("clipboard", move || {
            if !WIDGET_CLIPBOARD_ON.load(Ordering::Relaxed)
                || DOCK_IS_LOCKED.load(Ordering::Relaxed)
                || GAME_FULLSCREEN_ACTIVE.load(Ordering::Relaxed)
                || is_dock_off()
            {
                return Duration::from_millis(3500);
            }
            let seq = win::clipboard::get_clipboard_sequence();
            if seq != last_seq {
                last_seq = seq;
                if let Some(text) = win::clipboard::read_clipboard_text() {
                    let _ = app.emit("clipboard:new", text);
                }
            }
            Duration::from_millis(800)
        });
    }

    // 5. Fullscreen, Intellihide Overlap, Adaptive Glass, Display/DPI Change & Taskbar Eliminator Guard
    {
        let app = app.clone();
        let mut hidden_for_fs = false;
        let mut fs_exit_streak: u8 = 0;
        let mut last_overlapped = false;
        let mut last_maximized = false;
        let mut last_mon_sig: (i32, i32, i32, i32, i32) = (0, 0, 0, 0, 0);
        spawn_safe_loop("fullscreen", move || {
            // Built-in Taskbar Eliminator Guard: if user enabled hide taskbar in antiSky Dock,
            // keep Shell_TrayWnd hidden even if Windows Explorer tries to pop it back up!
            if win::taskbar::is_taskbar_hidden() {
                win::taskbar::preserve_hidden_taskbar_now();
            }

            let locked = is_workstation_locked();
            let prev_locked = DOCK_IS_LOCKED.swap(locked, Ordering::SeqCst);
            if locked != prev_locked {
                let _ = app.emit("dock:lock-state", locked);
            }
            if locked {
                return Duration::from_millis(1200);
            }

            let mon_idx = ACTIVE_MONITOR_IDX.load(Ordering::SeqCst);
            let m = get_monitor_metrics_by_index(&app, mon_idx);
            let mon_sig = (m.x, m.y, m.w, m.h, (m.scale * 100.0).round() as i32);
            if last_mon_sig.2 != 0 && mon_sig != last_mon_sig {
                last_mon_sig = mon_sig;
                if !hidden_for_fs {
                    reset_last_dock_geo();
                    let _ = app.emit("dock:reposition", ());
                }
            } else {
                last_mon_sig = mon_sig;
            }

            if !is_dock_off() && INTELLIHIDE_ON.load(Ordering::SeqCst) {
                if let Some(dock) = app.get_webview_window("dock") {
                    let dock_hwnd = dock.hwnd().map(|h| h.0 as isize).unwrap_or(0);
                    // Always test against the EXPANDED (full) Dock rect so collapsing to Mini
                    // never causes a expand <-> collapse oscillation loop!
                    let (dx, dy, dw, dh) = get_last_full_dock_geo();
                    let pad = if last_overlapped { 6 } else { 0 };
                    let overlapped = if dw > 20 && dh > 20 {
                        win::fullscreen::is_any_window_overlapping_rect(
                            dx - pad,
                            dy - pad,
                            dx + dw as i32 + pad,
                            dy + dh as i32 + pad,
                            dock_hwnd,
                        )
                    } else {
                        false
                    };
                    if overlapped != last_overlapped {
                        last_overlapped = overlapped;
                        let _ = app.emit("dock:overlap-state", overlapped);
                    }
                }
            } else if last_overlapped {
                last_overlapped = false;
                let _ = app.emit("dock:overlap-state", false);
            }

            if is_dock_off() {
                if LAST_MAXIMIZED_STATE.swap(false, Ordering::SeqCst) || last_maximized {
                    last_maximized = false;
                    let _ = app.emit("dock:maximized-state", false);
                }
            } else if !hidden_for_fs && !win::fullscreen::is_alt_tab_switcher_active() {
                if let Some(dock) = app.get_webview_window("dock") {
                    let dock_hwnd = dock.hwnd().map(|h| h.0 as isize).unwrap_or(0);
                    let maximized = win::fullscreen::is_any_window_maximized_on_monitor(
                        m.x, m.y, m.w, m.h, dock_hwnd,
                    );
                    if LAST_MAXIMIZED_STATE.swap(maximized, Ordering::SeqCst) != maximized {
                        last_maximized = maximized;
                        let _ = app.emit("dock:maximized-state", maximized);
                        if maximized && !GAME_FULLSCREEN_ACTIVE.load(Ordering::SeqCst) {
                            let app_ui = app.clone();
                            let _ = app.run_on_main_thread(move || {
                                enforce_z_order(&app_ui);
                            });
                        }
                    }
                }
            }

            if !FULLSCREEN_AUTO_HIDE.load(Ordering::SeqCst) || is_dock_off() {
                if hidden_for_fs {
                    hidden_for_fs = false;
                    GAME_FULLSCREEN_ACTIVE.store(false, Ordering::SeqCst);
                    let app_ui = app.clone();
                    let _ = app.run_on_main_thread(move || {
                        if let Some(dock) = app_ui.get_webview_window("dock") {
                            win::vibrancy::show_overlay_no_alttab(&dock, false);
                            enforce_z_order(&app_ui);
                        }
                    });
                    let _ = app.emit("dock:fullscreen-state", false);
                }
                return Duration::from_millis(500);
            }

            let Some(dock) = app.get_webview_window("dock") else {
                return Duration::from_millis(500);
            };
            let dock_hwnd = dock.hwnd().map(|h| h.0 as isize).unwrap_or(0);

            // Freeze fullscreen hide/show transitions while Alt+Tab switcher is active or
            // foreground is transiently NULL during DXGI mode switch — prevents Dock flashing/jitter!
            if win::fullscreen::is_alt_tab_or_transition_active() {
                fs_exit_streak = 0;
                return Duration::from_millis(200);
            }

            let fs = win::fullscreen::is_fullscreen_active_on_monitor(m.x, m.y, m.w, m.h, dock_hwnd);
            if !fs && !hidden_for_fs {
                // Self-heal: if the `apps` worker briefly set GAME_FULLSCREEN_ACTIVE during a <500ms
                // focus glance at a fullscreen game, clear it cleanly so it can never get stuck true!
                if GAME_FULLSCREEN_ACTIVE.load(Ordering::SeqCst) {
                    GAME_FULLSCREEN_ACTIVE.store(false, Ordering::SeqCst);
                }
                crate::commands::windows::keep_desktop_widget_visible_on_desktop(&app);
            }
            if fs && !hidden_for_fs {
                fs_exit_streak = 0;
                hidden_for_fs = true;
                GAME_FULLSCREEN_ACTIVE.store(true, Ordering::SeqCst);
                // Keep the invisible AppBar helper registered (just like Windows' own Taskbar):
                // fullscreen games naturally cover 100% of the monitor, and avoiding ABM_REMOVE/ABM_NEW
                // prevents WM_SETTINGCHANGE / SPI_SETWORKAREA storms that kick games out to Desktop on Alt+Tab!
                win::vibrancy::hide_overlay_now(&dock);
                trim_hidden_window_memory(&app, &dock);
                // Hide ALL overlay windows via direct Win32 SW_HIDE so ZERO overlay sits over fullscreen/borderless games
                for lbl in ["contextmenu", "preview", "island", "snip", "videoplayer"] {
                    if let Some(w) = app.get_webview_window(lbl) {
                        win::vibrancy::hide_overlay_now(&w);
                        trim_hidden_window_memory(&app, &w);
                    }
                }
                crate::commands::windows::hide_all_desktop_widgets(&app);
                let _ = app.emit("dock:fullscreen-state", true);
            } else if fs && hidden_for_fs {
                fs_exit_streak = 0;
                // Guard: if any event tried to re-show Island while still inside fullscreen game, re-hide immediately
                if let Some(isl) = app.get_webview_window("island") {
                    win::vibrancy::hide_overlay_now(&isl);
                }
            } else if !fs && hidden_for_fs {
                // Require 2 consecutive stable non-fullscreen checks (~220ms apart, with Alt released)
                // before restoring Dock so quick Alt+Tab bounces or DXGI focus glitches NEVER flash/jitter the Dock!
                fs_exit_streak = fs_exit_streak.saturating_add(1);
                if fs_exit_streak < 2 {
                    return Duration::from_millis(220);
                }
                fs_exit_streak = 0;
                hidden_for_fs = false;
                // Hold a 550ms grace window so the `apps` worker does not race set_appbar/enforce_z_order
                FS_EXIT_GRACE_UNTIL_MS.store(now_epoch_ms().saturating_add(550), Ordering::SeqCst);
                GAME_FULLSCREEN_ACTIVE.store(false, Ordering::SeqCst);
                let last_geo = crate::core::state::get_last_dock_geo();
                let geo_in_bounds = last_geo.2 > 20
                    && last_geo.3 > 20
                    && last_geo.0 >= m.x - 16
                    && last_geo.0 + last_geo.2 as i32 <= m.x + m.w + 16
                    && last_geo.1 >= m.y - 16
                    && last_geo.1 + last_geo.3 as i32 <= m.y + m.h + 16;
                let show_island = DYNAMIC_ISLAND_ON.load(Ordering::SeqCst)
                    && ISLAND_WANT_VISIBLE.load(Ordering::SeqCst);
                let app_ui = app.clone();
                let _ = app.run_on_main_thread(move || {
                    if let Some(dock_w) = app_ui.get_webview_window("dock") {
                        wake_webview_visibility(&app_ui, &dock_w);
                        win::vibrancy::show_overlay_no_alttab(&dock_w, false);
                    }
                    if show_island {
                        if let Some(isl) = app_ui.get_webview_window("island") {
                            wake_webview_visibility(&app_ui, &isl);
                            win::vibrancy::show_overlay_no_alttab(&isl, true);
                        }
                    }
                    enforce_z_order(&app_ui);
                });
                let _ = app.emit("dock:fullscreen-state", false);
                // Only self-heal AppBar ONCE if Windows actually dropped rcWork (e.g. stretched-res game)
                let rep_cfg = crate::core::state::get_replace_cfg();
                if rep_cfg.enabled && !is_dock_off() {
                    win::taskbar::preserve_hidden_taskbar_now();
                    if let Some(dock_w) = app.get_webview_window("dock") {
                        if let Ok(raw) = dock_w.hwnd() {
                            let bar_logical = if rep_cfg.thickness <= 64.0 {
                                rep_cfg.thickness.clamp(40.0, 64.0)
                            } else {
                                48.0
                            };
                            let phys_thick = (bar_logical * m.scale).round() as i32;
                            let edge_enum = win::appbar::AppBarEdge::from_str(&rep_cfg.edge);
                            if !win::appbar::is_registered()
                                || !win::appbar::is_workarea_reserved(
                                    edge_enum, m.x, m.y, m.w, m.h, phys_thick,
                                )
                            {
                                win::appbar::set_appbar(
                                    raw.0 as isize,
                                    edge_enum,
                                    m.x,
                                    m.y,
                                    m.w,
                                    m.h,
                                    phys_thick,
                                );
                            }
                        }
                    }
                }
                // Immediately refresh media state on game exit so Dock & Island show the latest track without delay
                let fresh_media = win::media::get_media_state();
                let _ = app.emit("media:sync", &fresh_media);
                // Only trigger a frontend reposition if the monitor resolution actually shifted out of bounds
                if !geo_in_bounds {
                    reset_last_dock_geo();
                    let _ = app.emit("dock:reposition", ());
                }
            }

            Duration::from_millis(500)
        });
    }

    // 7. Idle Auto-Reclaim RAM & Garbage Cleanup (every 60s: destroy secondary WebView2 windows hidden >= 3 min)
    {
        let app = app.clone();
        let mut hidden_since: HashMap<&'static str, std::time::Instant> = HashMap::new();
        let mut tray_prune_tick = 0u32;
        spawn_safe_loop("ram-gc", move || {
            let now = std::time::Instant::now();
            // Keep interactive fast-response windows ("dock", "launcher", "contextmenu", "preview") warm;
            // only auto-reclaim heavy infrequent windows after 3 minutes hidden.
            for lbl in ["settings", "snip", "videoplayer"] {
                if let Some(w) = app.get_webview_window(lbl) {
                    if w.is_visible().unwrap_or(false) {
                        hidden_since.remove(lbl);
                    } else {
                        let since = *hidden_since.entry(lbl).or_insert(now);
                        if now.duration_since(since) >= Duration::from_secs(180) {
                            hidden_since.remove(lbl);
                            crate::core::window_manager::destroy_window_deferred(&app, lbl);
                            log_info("ram-gc", &format!("Auto-reclaimed idle WebView2 window: {lbl}"));
                        }
                    }
                } else {
                    hidden_since.remove(lbl);
                }
            }
            // Prune dead tray icons every 5 minutes
            tray_prune_tick = tray_prune_tick.wrapping_add(1);
            if tray_prune_tick % 5 == 0 {
                let _ = win::systray::list_tray_icons();
            }
            Duration::from_secs(60)
        });
    }

    // 6. Real-time WASAPI Loopback Audio Spectrum Visualizer
    {
        let app = app.clone();
        std::thread::Builder::new()
            .name("worker-audio-viz".into())
            .spawn(move || {
                let _ = catch_unwind(AssertUnwindSafe(|| {
                    win::audio_viz::run_audio_visualizer_loop(app);
                }));
            })
            .ok();
    }

    // 8. Top-edge File Drag watcher: auto-pops Dynamic Island (even when Auto-Hide is ON)
    //    ONLY during genuine OS file drags to the top-center edge — NEVER when clicking or
    //    dragging browser tabs, titlebars, or dragging files OUT of the Island shelf itself.
    #[cfg(target_os = "windows")]
    {
        let app = app.clone();
        let mut drag_edge_active = false;
        let mut prev_lbtn_down = false;
        let mut drag_start_pt: Option<(i32, i32)> = None;
        let mut drag_started_in_top_strip = false;
        let mut top_dwell_ticks: u8 = 0;

        spawn_safe_loop("island-drag-edge", move || {
            use windows::core::w;
            use windows::Win32::Foundation::POINT;
            use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};
            use windows::Win32::UI::WindowsAndMessaging::{
                FindWindowW, GetCursorPos, GetForegroundWindow, GetGUIThreadInfo,
                GetWindowThreadProcessId, IsWindowVisible, GUITHREADINFO, GUI_INMOVESIZE,
            };

            if !DYNAMIC_ISLAND_ON.load(Ordering::Relaxed)
                || GAME_FULLSCREEN_ACTIVE.load(Ordering::Relaxed)
                || DOCK_IS_LOCKED.load(Ordering::Relaxed)
                || ISLAND_DRAG_OUT_ACTIVE.load(Ordering::Relaxed)
                || is_dock_off()
            {
                if drag_edge_active {
                    drag_edge_active = false;
                    let _ = app.emit("island:file-drag-leave", ());
                }
                prev_lbtn_down = false;
                drag_start_pt = None;
                drag_started_in_top_strip = false;
                top_dwell_ticks = 0;
                return Duration::from_millis(600);
            }

            let lbtn_down = unsafe { (GetAsyncKeyState(VK_LBUTTON.0 as i32) as u16 & 0x8000) != 0 };
            if !lbtn_down {
                if drag_edge_active {
                    drag_edge_active = false;
                    // Brief grace so a genuine DragDrop::Drop event fires before clearing hover state
                    let app_l = app.clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(Duration::from_millis(160));
                        let _ = app_l.emit("island:file-drag-leave", ());
                    });
                }
                prev_lbtn_down = false;
                drag_start_pt = None;
                drag_started_in_top_strip = false;
                top_dwell_ticks = 0;
                return Duration::from_millis(90);
            }

            let mut pt = POINT::default();
            if unsafe { GetCursorPos(&mut pt) }.is_err() {
                return Duration::from_millis(90);
            }

            let mon_idx = ACTIVE_MONITOR_IDX.load(Ordering::Relaxed);
            let m = get_monitor_metrics_by_index(&app, mon_idx);

            // Capture rising edge of mouse-down so we know where the drag actually originated
            if !prev_lbtn_down {
                prev_lbtn_down = true;
                drag_start_pt = Some((pt.x, pt.y));
                // Anything starting in the top 84px is a browser tab strip, app toolbar, or titlebar
                drag_started_in_top_strip = pt.y <= m.y + 84;
                top_dwell_ticks = 0;
                return Duration::from_millis(85);
            }

            // Skip when dragging a normal window titlebar (Windows sets GUI_INMOVESIZE)
            let (in_move_size, fg_is_browser) = unsafe {
                let fg = GetForegroundWindow();
                if !fg.0.is_null() {
                    let mut pid = 0u32;
                    let tid = GetWindowThreadProcessId(fg, Some(&mut pid));
                    let mut gti = GUITHREADINFO {
                        cbSize: std::mem::size_of::<GUITHREADINFO>() as u32,
                        ..Default::default()
                    };
                    let move_size = GetGUIThreadInfo(tid, &mut gti).is_ok()
                        && (gti.flags.0 & GUI_INMOVESIZE.0) != 0;
                    let exe = {
                        use windows::core::PWSTR;
                        use windows::Win32::Foundation::CloseHandle;
                        use windows::Win32::System::Threading::{
                            OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
                            PROCESS_QUERY_LIMITED_INFORMATION,
                        };
                        let mut name = String::new();
                        if pid != 0 {
                            if let Ok(hp) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
                            {
                                let mut buf = [0u16; 512];
                                let mut len = buf.len() as u32;
                                if QueryFullProcessImageNameW(
                                    hp,
                                    PROCESS_NAME_WIN32,
                                    PWSTR(buf.as_mut_ptr()),
                                    &mut len,
                                )
                                .is_ok()
                                {
                                    let full = String::from_utf16_lossy(&buf[..len as usize]);
                                    if let Some(f) = full.rsplit('\\').next() {
                                        name = f.to_ascii_lowercase();
                                    }
                                }
                                let _ = CloseHandle(hp);
                            }
                        }
                        name
                    };
                    let browser = matches!(
                        exe.as_str(),
                        "chrome.exe"
                            | "msedge.exe"
                            | "brave.exe"
                            | "firefox.exe"
                            | "opera.exe"
                            | "vivaldi.exe"
                            | "coccoc.exe"
                            | "browser.exe"
                            | "arc.exe"
                            | "zen.exe"
                            | "thorium.exe"
                    );
                    (move_size, browser)
                } else {
                    (false, false)
                }
            };
            if in_move_size {
                return Duration::from_millis(95);
            }

            // Check if Windows Shell is displaying a real OLE drag ghost ("SysDragImage"),
            // which Explorer / Desktop / Shell-integrated file managers ALWAYS create during file drags.
            let has_shell_drag_image = unsafe {
                FindWindowW(w!("SysDragImage"), None)
                    .map(|h| !h.0.is_null() && IsWindowVisible(h).as_bool())
                    .unwrap_or(false)
            };

            // Never pop on clicks/drags that originated in a tab bar or titlebar unless Windows
            // itself confirms a Shell file drag is active!
            if drag_started_in_top_strip && !has_shell_drag_image {
                return Duration::from_millis(95);
            }

            // Require genuine drag travel (>= 36px from mouse-down origin) so clicks never trigger
            let moved_enough = if let Some((sx, sy)) = drag_start_pt {
                let dx = (pt.x - sx).abs();
                let dy = (pt.y - sy).abs();
                dx + dy >= 36
            } else {
                false
            };
            if !moved_enough {
                return Duration::from_millis(85);
            }

            let in_center_x = pt.x >= m.x + (m.w * 32) / 100 && pt.x <= m.x + (m.w * 68) / 100;
            let in_top_zone = if has_shell_drag_image {
                in_center_x && pt.y <= m.y + 20
            } else {
                // Fallback for 3rd-party file managers without SysDragImage (7-Zip, Everything, etc.):
                // never trigger over browsers, and require cursor to touch the very top 6px edge.
                !fg_is_browser && in_center_x && pt.y <= m.y + 6
            };

            if in_top_zone {
                top_dwell_ticks = top_dwell_ticks.saturating_add(1);
                let required_ticks = if has_shell_drag_image { 1 } else { 2 };
                if top_dwell_ticks >= required_ticks && !drag_edge_active {
                    drag_edge_active = true;
                    let app_ui = app.clone();
                    let _ = app.run_on_main_thread(move || {
                        let _ = crate::core::window_manager::position_dynamic_island(
                            &app_ui, true, true, true,
                        );
                    });
                    let _ = app.emit("island:file-drag-over", ());
                }
            } else {
                top_dwell_ticks = 0;
                if drag_edge_active && pt.y > m.y + 160 {
                    drag_edge_active = false;
                    let _ = app.emit("island:file-drag-leave", ());
                }
            }

            Duration::from_millis(85)
        });
    }
}
