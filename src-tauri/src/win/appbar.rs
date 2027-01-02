use std::path::PathBuf;
use std::sync::Mutex;

fn appbar_lock_path() -> PathBuf {
    let base = std::env::var("APPDATA").unwrap_or_else(|_| ".".to_string());
    PathBuf::from(base).join("antiSky_dock").join("appbar.lock")
}

fn write_appbar_lock(hwnd_raw: isize) {
    let path = appbar_lock_path();
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let _ = std::fs::write(path, hwnd_raw.to_string());
}

fn clear_appbar_lock() {
    let _ = std::fs::remove_file(appbar_lock_path());
}

/// Cleans up any leftover AppBar reservation from a previous hard crash/Task Manager kill.
#[cfg(target_os = "windows")]
pub fn cleanup_stale_appbar_on_startup() {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::Shell::{SHAppBarMessage, ABM_REMOVE, APPBARDATA};

    let path = appbar_lock_path();
    if let Ok(content) = std::fs::read_to_string(&path) {
        if let Ok(stale_hwnd) = content.trim().parse::<isize>() {
            if stale_hwnd != 0 {
                let mut abd = APPBARDATA {
                    cbSize: std::mem::size_of::<APPBARDATA>() as u32,
                    hWnd: HWND(stale_hwnd as *mut core::ffi::c_void),
                    ..Default::default()
                };
                unsafe {
                    let _ = SHAppBarMessage(ABM_REMOVE, &mut abd);
                }
            }
        }
        let _ = std::fs::remove_file(&path);
    }
}

#[cfg(not(target_os = "windows"))]
pub fn cleanup_stale_appbar_on_startup() {}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AppBarEdge {
    Top,
    Bottom,
    Left,
    Right,
}

impl AppBarEdge {
    pub fn from_str(s: &str) -> Self {
        match s {
            "top" => Self::Top,
            "left" => Self::Left,
            "right" => Self::Right,
            _ => Self::Bottom,
        }
    }
}

#[derive(PartialEq, Eq)]
struct AppBarState {
    registered: bool,
    hwnd_raw: isize,
    edge: AppBarEdge,
    mon_x: i32,
    mon_y: i32,
    mon_w: i32,
    mon_h: i32,
    thickness_px: i32,
}

static APPBAR_STATE: Mutex<AppBarState> = Mutex::new(AppBarState {
    registered: false,
    hwnd_raw: 0,
    edge: AppBarEdge::Bottom,
    mon_x: 0,
    mon_y: 0,
    mon_w: 0,
    mon_h: 0,
    thickness_px: 0,
});

/// Returns true if an AppBar is currently registered.
pub fn is_registered() -> bool {
    APPBAR_STATE.lock().unwrap_or_else(|e| e.into_inner()).registered
}

/// Returns true if an AppBar is currently registered on a DIFFERENT edge.
pub fn needs_edge_change(edge: AppBarEdge) -> bool {
    let st = APPBAR_STATE.lock().unwrap_or_else(|e| e.into_inner());
    st.registered && st.edge != edge
}

/// Returns true if an AppBar is currently registered on a different edge or with a different thickness (> 8px).
pub fn needs_reposition(edge: AppBarEdge, thickness_px: i32) -> bool {
    let st = APPBAR_STATE.lock().unwrap_or_else(|e| e.into_inner());
    st.registered && (st.edge != edge || (st.thickness_px - thickness_px).abs() > 8)
}

/// Verifies with Windows (`GetMonitorInfoW`) that the OS work area (`rcWork`) on the target
/// monitor actually reflects an active AppBar reservation along `edge`.
/// On Windows 11, Explorer's async `ABM_SETSTATE(ABS_AUTOHIDE)` transition can silently reset
/// `rcWork` ~150-350ms after `ABM_SETPOS`; checking `rcWork` directly prevents stale local state.
#[cfg(target_os = "windows")]
pub fn is_workarea_reserved(
    edge: AppBarEdge,
    mon_x: i32,
    mon_y: i32,
    mon_w: i32,
    mon_h: i32,
    thickness_px: i32,
) -> bool {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    };

    let min_expected = (thickness_px / 2).max(16);
    unsafe {
        let hmon = MonitorFromPoint(
            POINT {
                x: mon_x + mon_w / 2,
                y: mon_y + mon_h / 2,
            },
            MONITOR_DEFAULTTONEAREST,
        );
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if GetMonitorInfoW(hmon, &mut info).as_bool() {
            let r = info.rcWork;
            return match edge {
                AppBarEdge::Bottom => (mon_y + mon_h) - r.bottom >= min_expected,
                AppBarEdge::Top => r.top - mon_y >= min_expected,
                AppBarEdge::Left => r.left - mon_x >= min_expected,
                AppBarEdge::Right => (mon_x + mon_w) - r.right >= min_expected,
            };
        }
    }
    true
}

#[cfg(not(target_os = "windows"))]
pub fn is_workarea_reserved(
    _edge: AppBarEdge,
    _mon_x: i32,
    _mon_y: i32,
    _mon_w: i32,
    _mon_h: i32,
    _thickness_px: i32,
) -> bool {
    true
}

/// Dedicated invisible Win32 helper HWND for `SHAppBarMessage`.
/// Decoupling the AppBar reservation from the real WebView2 `dock` HWND guarantees
/// Windows Explorer NEVER shifts, clips, or pushes the Dock 48px upward on `Alt+Tab`
/// or when exiting fullscreen games!
#[cfg(target_os = "windows")]
fn get_or_create_appbar_helper_hwnd() -> isize {
    use std::sync::mpsc;
    use std::sync::OnceLock;
    use windows::core::w;
    use windows::Win32::Foundation::{HINSTANCE, HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, RegisterClassW,
        TranslateMessage, MSG, WNDCLASSW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_POPUP,
    };

    static HELPER_HWND: OnceLock<isize> = OnceLock::new();
    *HELPER_HWND.get_or_init(|| {
        unsafe extern "system" fn wndproc(
            hwnd: HWND,
            msg: u32,
            wparam: WPARAM,
            lparam: LPARAM,
        ) -> LRESULT {
            DefWindowProcW(hwnd, msg, wparam, lparam)
        }

        let (tx, rx) = mpsc::channel::<isize>();
        let _ = std::thread::Builder::new()
            .name("win32-appbar-host".into())
            .spawn(move || unsafe {
                let hinst: HINSTANCE = GetModuleHandleW(None).map(Into::into).unwrap_or_default();
                let cls = w!("antiSkyAppBarHostWnd");
                let wc = WNDCLASSW {
                    lpfnWndProc: Some(wndproc),
                    hInstance: hinst,
                    lpszClassName: cls,
                    ..Default::default()
                };
                let _ = RegisterClassW(&wc);
                let hwnd = CreateWindowExW(
                    WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
                    cls,
                    w!("antiSkyAppBarHost"),
                    WS_POPUP,
                    0,
                    0,
                    0,
                    0,
                    None,
                    None,
                    hinst,
                    None,
                )
                .map(|h| h.0 as isize)
                .unwrap_or(0);
                let _ = tx.send(hwnd);
                if hwnd == 0 {
                    return;
                }
                let mut msg = MSG::default();
                while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                    let _ = TranslateMessage(&msg);
                    DispatchMessageW(&msg);
                }
            });
        rx.recv_timeout(std::time::Duration::from_millis(800)).unwrap_or(0)
    })
}

#[cfg(target_os = "windows")]
pub fn set_appbar(
    hwnd_raw: isize,
    edge: AppBarEdge,
    mon_x: i32,
    mon_y: i32,
    mon_w: i32,
    mon_h: i32,
    thickness_px: i32,
) {
    use windows::Win32::Foundation::{HWND, LPARAM, RECT};
    use windows::Win32::UI::Shell::{
        SHAppBarMessage, ABE_BOTTOM, ABE_LEFT, ABE_RIGHT, ABE_TOP, ABM_NEW, ABM_QUERYPOS,
        ABM_REMOVE, ABM_SETPOS, APPBARDATA,
    };
    use windows::Win32::UI::WindowsAndMessaging::WM_USER;

    // Always prefer our dedicated invisible AppBar helper HWND so Explorer never moves `dock`!
    let helper = get_or_create_appbar_helper_hwnd();
    let target_hwnd_raw = if helper != 0 { helper } else { hwnd_raw };

    let mut st = APPBAR_STATE.lock().unwrap_or_else(|e| e.into_inner());
    let workarea_ok = is_workarea_reserved(edge, mon_x, mon_y, mon_w, mon_h, thickness_px);
    if st.registered
        && workarea_ok
        && st.hwnd_raw == target_hwnd_raw
        && st.edge == edge
        && st.mon_x == mon_x
        && st.mon_y == mon_y
        && st.mon_w == mon_w
        && st.mon_h == mon_h
        && (st.thickness_px - thickness_px).abs() <= 2
    {
        return;
    }

    let hwnd = HWND(target_hwnd_raw as *mut core::ffi::c_void);
    let was_taskbar_hidden = crate::win::taskbar::is_os_taskbar_actually_hidden();

    // Edge-case protection: if edge, monitor, hwnd, thickness changed significantly, OR Windows 11
    // dropped our workarea reservation (workarea_ok == false), cleanly ABM_REMOVE and re-register
    // so Windows 10/11 ALWAYS reflows maximized apps immediately!
    let thickness_jumped = (st.thickness_px - thickness_px).abs() > 8;
    if st.registered
        && (!workarea_ok
            || st.edge != edge
            || st.mon_x != mon_x
            || st.mon_y != mon_y
            || st.hwnd_raw != target_hwnd_raw
            || thickness_jumped)
    {
        let mut old_abd = APPBARDATA {
            cbSize: std::mem::size_of::<APPBARDATA>() as u32,
            hWnd: HWND(st.hwnd_raw as *mut core::ffi::c_void),
            ..Default::default()
        };
        unsafe {
            let _ = SHAppBarMessage(ABM_REMOVE, &mut old_abd);
        }
        st.registered = false;
    }

    let u_edge = match edge {
        AppBarEdge::Top => ABE_TOP,
        AppBarEdge::Bottom => ABE_BOTTOM,
        AppBarEdge::Left => ABE_LEFT,
        AppBarEdge::Right => ABE_RIGHT,
    };

    let build_rect = || match edge {
        AppBarEdge::Top => RECT {
            left: mon_x,
            top: mon_y,
            right: mon_x + mon_w,
            bottom: mon_y + thickness_px,
        },
        AppBarEdge::Bottom => RECT {
            left: mon_x,
            top: mon_y + mon_h - thickness_px,
            right: mon_x + mon_w,
            bottom: mon_y + mon_h,
        },
        AppBarEdge::Left => RECT {
            left: mon_x,
            top: mon_y,
            right: mon_x + thickness_px,
            bottom: mon_y + mon_h,
        },
        AppBarEdge::Right => RECT {
            left: mon_x + mon_w - thickness_px,
            top: mon_y,
            right: mon_x + mon_w,
            bottom: mon_y + mon_h,
        },
    };

    let mut abd = APPBARDATA {
        cbSize: std::mem::size_of::<APPBARDATA>() as u32,
        hWnd: hwnd,
        uCallbackMessage: WM_USER + 101,
        uEdge: u_edge,
        rc: build_rect(),
        lParam: LPARAM(0),
    };

    unsafe {
        if !st.registered {
            let _ = SHAppBarMessage(ABM_NEW, &mut abd);
            st.registered = true;
            st.hwnd_raw = target_hwnd_raw;
        }
        let _ = SHAppBarMessage(ABM_QUERYPOS, &mut abd);
        // Preserve requested thickness on the target edge while letting Windows negotiate around Taskbar
        match edge {
            AppBarEdge::Top => {
                abd.rc.left = mon_x;
                abd.rc.right = mon_x + mon_w;
                abd.rc.bottom = abd.rc.top + thickness_px;
            }
            AppBarEdge::Bottom => {
                abd.rc.left = mon_x;
                abd.rc.right = mon_x + mon_w;
                abd.rc.top = abd.rc.bottom - thickness_px;
            }
            AppBarEdge::Left => {
                abd.rc.left = mon_x;
                abd.rc.right = mon_x + thickness_px;
            }
            AppBarEdge::Right => {
                abd.rc.right = mon_x + mon_w;
                abd.rc.left = mon_x + mon_w - thickness_px;
            }
        }
        let _ = SHAppBarMessage(ABM_SETPOS, &mut abd);
    }

    st.edge = edge;
    st.mon_x = mon_x;
    st.mon_y = mon_y;
    st.mon_w = mon_w;
    st.mon_h = mon_h;
    st.thickness_px = thickness_px;
    write_appbar_lock(target_hwnd_raw);

    let should_hide_tb = was_taskbar_hidden
        || crate::core::state::PINNED_BAR_ON.load(std::sync::atomic::Ordering::SeqCst)
        || crate::core::state::HIDE_TASKBAR_ONLY.load(std::sync::atomic::Ordering::SeqCst);
    if should_hide_tb {
        crate::win::taskbar::preserve_hidden_taskbar_now();
        std::thread::spawn(|| {
            std::thread::sleep(std::time::Duration::from_millis(90));
            crate::win::taskbar::preserve_hidden_taskbar_now();
            std::thread::sleep(std::time::Duration::from_millis(160));
            crate::win::taskbar::preserve_hidden_taskbar_now();
        });
    }

    // Windows 11 sometimes leaves already-maximized Electron/Chromium windows (VS Code,
    // Antigravity IDE, Chrome, Discord) overflowing behind the newly registered AppBar until
    // a resize/focus event happens. Gently clamp any overflowing maximized window into rcWork.
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(140));
        reflow_maximized_windows_to_workarea(mon_x, mon_y, mon_w, mon_h);
    });
}

#[cfg(target_os = "windows")]
fn reflow_maximized_windows_to_workarea(mon_x: i32, mon_y: i32, mon_w: i32, mon_h: i32) {
    use windows::Win32::Foundation::{BOOL, HWND, LPARAM, POINT, RECT};
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, MonitorFromWindow, HMONITOR, MONITORINFO,
        MONITOR_DEFAULTTONEAREST,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetSystemMetrics, GetWindowLongW, GetWindowRect, GetWindowThreadProcessId,
        IsIconic, IsWindowVisible, IsZoomed, SetWindowPos, GWL_EXSTYLE, GWL_STYLE,
        SM_CXPADDEDBORDER, SM_CXSIZEFRAME, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOZORDER,
        WS_CAPTION, WS_EX_TOOLWINDOW,
    };

    unsafe {
        let hmon = MonitorFromPoint(
            POINT {
                x: mon_x + mon_w / 2,
                y: mon_y + mon_h / 2,
            },
            MONITOR_DEFAULTTONEAREST,
        );
        if hmon.0.is_null() {
            return;
        }
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if !GetMonitorInfoW(hmon, &mut info).as_bool() {
            return;
        }
        let work = info.rcWork;
        let border = (GetSystemMetrics(SM_CXSIZEFRAME) + GetSystemMetrics(SM_CXPADDEDBORDER)).max(0);

        struct Ctx {
            self_pid: u32,
            target_hmon: HMONITOR,
            work: RECT,
            border: i32,
        }

        unsafe extern "system" fn enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
            let ctx = &*(lparam.0 as *const Ctx);
            if !IsWindowVisible(hwnd).as_bool() || IsIconic(hwnd).as_bool() || !IsZoomed(hwnd).as_bool() {
                return BOOL(1);
            }
            let mut pid: u32 = 0;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if pid == 0 || pid == ctx.self_pid {
                return BOOL(1);
            }
            let ex = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
            let st = GetWindowLongW(hwnd, GWL_STYLE) as u32;
            if (ex & WS_EX_TOOLWINDOW.0) != 0 || (st & WS_CAPTION.0) == 0 {
                return BOOL(1);
            }
            if MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST) != ctx.target_hmon {
                return BOOL(1);
            }
            let mut rc = RECT::default();
            if GetWindowRect(hwnd, &mut rc).is_err() {
                return BOOL(1);
            }
            let pad = ctx.border;
            let overflows = rc.bottom > ctx.work.bottom + pad + 6
                || rc.top < ctx.work.top - pad - 6
                || rc.left < ctx.work.left - pad - 6
                || rc.right > ctx.work.right + pad + 6;
            if overflows {
                let x = ctx.work.left - pad;
                let y = ctx.work.top - pad;
                let w = (ctx.work.right - ctx.work.left) + pad * 2;
                let h = (ctx.work.bottom - ctx.work.top) + pad * 2;
                let _ = SetWindowPos(
                    hwnd,
                    None,
                    x,
                    y,
                    w,
                    h,
                    SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
                );
            }
            BOOL(1)
        }

        let ctx = Ctx {
            self_pid: std::process::id(),
            target_hmon: hmon,
            work,
            border,
        };
        let _ = EnumWindows(Some(enum_proc), LPARAM(&ctx as *const Ctx as isize));
    }
}

#[cfg(not(target_os = "windows"))]
pub fn set_appbar(
    _hwnd_raw: isize,
    _edge: AppBarEdge,
    _mon_x: i32,
    _mon_y: i32,
    _mon_w: i32,
    _mon_h: i32,
    _thickness_px: i32,
) {
}

#[cfg(target_os = "windows")]
pub fn remove_appbar() {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::Shell::{SHAppBarMessage, ABM_REMOVE, APPBARDATA};

    let mut st = APPBAR_STATE.lock().unwrap_or_else(|e| e.into_inner());
    if !st.registered || st.hwnd_raw == 0 {
        return;
    }
    let was_taskbar_hidden = crate::win::taskbar::is_os_taskbar_actually_hidden();
    let mut abd = APPBARDATA {
        cbSize: std::mem::size_of::<APPBARDATA>() as u32,
        hWnd: HWND(st.hwnd_raw as *mut core::ffi::c_void),
        ..Default::default()
    };
    unsafe {
        let _ = SHAppBarMessage(ABM_REMOVE, &mut abd);
    }
    st.registered = false;
    st.hwnd_raw = 0;
    clear_appbar_lock();

    let should_hide_tb = was_taskbar_hidden
        || crate::core::state::PINNED_BAR_ON.load(std::sync::atomic::Ordering::SeqCst)
        || crate::core::state::HIDE_TASKBAR_ONLY.load(std::sync::atomic::Ordering::SeqCst);
    if should_hide_tb {
        crate::win::taskbar::preserve_hidden_taskbar_now();
        std::thread::spawn(|| {
            std::thread::sleep(std::time::Duration::from_millis(90));
            crate::win::taskbar::preserve_hidden_taskbar_now();
            std::thread::sleep(std::time::Duration::from_millis(160));
            crate::win::taskbar::preserve_hidden_taskbar_now();
        });
    }
}

#[cfg(not(target_os = "windows"))]
pub fn remove_appbar() {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn appbar_edge_parses_all_edges_and_defaults_to_bottom() {
        assert_eq!(AppBarEdge::from_str("top"), AppBarEdge::Top);
        assert_eq!(AppBarEdge::from_str("bottom"), AppBarEdge::Bottom);
        assert_eq!(AppBarEdge::from_str("left"), AppBarEdge::Left);
        assert_eq!(AppBarEdge::from_str("right"), AppBarEdge::Right);
        assert_eq!(AppBarEdge::from_str("unknown"), AppBarEdge::Bottom);
    }
}
