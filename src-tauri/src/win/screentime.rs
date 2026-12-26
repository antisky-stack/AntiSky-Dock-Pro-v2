use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenTimeAppEntry {
    pub app: String,
    pub seconds: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenTimeReport {
    pub total_seconds: u64,
    pub apps: Vec<ScreenTimeAppEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DevToolStatusItem {
    pub name: String,
    pub installed: bool,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DevStatusReport {
    pub tools: Vec<DevToolStatusItem>,
    pub github_user: Option<String>,
}

struct TrackerState {
    day_key: u64,
    current_app: Option<String>,
    last_switch: Instant,
    totals: HashMap<String, u64>,
}

fn today_day_key() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() / 86_400)
        .unwrap_or(0)
}

fn tracker() -> &'static Mutex<TrackerState> {
    static TRACKER: OnceLock<Mutex<TrackerState>> = OnceLock::new();
    TRACKER.get_or_init(|| {
        Mutex::new(TrackerState {
            day_key: today_day_key(),
            current_app: None,
            last_switch: Instant::now(),
            totals: HashMap::new(),
        })
    })
}

#[cfg(target_os = "windows")]
fn foreground_app_label() -> Option<String> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowThreadProcessId,
    };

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
        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buf = [0u16; 512];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(
            h,
            PROCESS_NAME_WIN32,
            windows::core::PWSTR(buf.as_mut_ptr()),
            &mut len,
        )
        .is_ok();
        let _ = CloseHandle(h);
        if !ok || len == 0 {
            return None;
        }
        let full = String::from_utf16_lossy(&buf[..len as usize]);
        let stem = PathBuf::from(&full)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if stem.is_empty() {
            return None;
        }
        let lower = stem.to_lowercase();
        if matches!(
            lower.as_str(),
            "explorer" | "searchhost" | "shellexperiencehost" | "startmenuexperiencehost" | "lockapp"
        ) {
            return None;
        }
        Some(pretty_app_name(&stem))
    }
}

#[cfg(not(target_os = "windows"))]
fn foreground_app_label() -> Option<String> {
    None
}

fn pretty_app_name(stem: &str) -> String {
    match stem.to_lowercase().as_str() {
        "code" => "VS Code".into(),
        "chrome" => "Google Chrome".into(),
        "msedge" => "Microsoft Edge".into(),
        "firefox" => "Firefox".into(),
        "brave" => "Brave".into(),
        "discord" => "Discord".into(),
        "spotify" => "Spotify".into(),
        "telegram" => "Telegram".into(),
        "zalo" => "Zalo".into(),
        "windowsterminal" | "wt" => "Terminal".into(),
        "cursor" => "Cursor".into(),
        "antigravity" => "Antigravity".into(),
        "steam" => "Steam".into(),
        _ => {
            let mut chars = stem.chars();
            match chars.next() {
                Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
                None => stem.to_string(),
            }
        }
    }
}

fn flush_elapsed(st: &mut TrackerState) {
    let day = today_day_key();
    if day != st.day_key {
        st.day_key = day;
        st.totals.clear();
    }
    let elapsed = st.last_switch.elapsed().as_secs().min(3600);
    st.last_switch = Instant::now();
    if elapsed > 0 {
        if let Some(app) = st.current_app.clone() {
            *st.totals.entry(app).or_insert(0) += elapsed;
        }
    }
}

/// Called on EVENT_SYSTEM_FOREGROUND (0% idle CPU, zero polling!)
pub fn record_foreground_sample() {
    let next_app = foreground_app_label();
    if let Ok(mut st) = tracker().lock() {
        flush_elapsed(&mut st);
        st.current_app = next_app;
    }
}

pub fn get_screen_time_today() -> ScreenTimeReport {
    let mut apps: Vec<ScreenTimeAppEntry> = Vec::new();
    let mut total_seconds = 0u64;
    if let Ok(mut st) = tracker().lock() {
        flush_elapsed(&mut st);
        for (app, secs) in &st.totals {
            if *secs >= 5 {
                total_seconds += *secs;
                apps.push(ScreenTimeAppEntry {
                    app: app.clone(),
                    seconds: *secs,
                });
            }
        }
    }
    apps.sort_by(|a, b| b.seconds.cmp(&a.seconds));
    apps.truncate(10);
    ScreenTimeReport {
        total_seconds,
        apps,
    }
}

fn dir_recent_count(dir: &PathBuf) -> usize {
    let Ok(rd) = fs::read_dir(dir) else {
        return 0;
    };
    rd.flatten().count()
}

pub fn get_dev_tools_status() -> DevStatusReport {
    let home = std::env::var("USERPROFILE").map(PathBuf::from).ok();
    let appdata = std::env::var("APPDATA").map(PathBuf::from).ok();
    let mut tools = Vec::new();

    if let Some(ref h) = home {
        let claude_dir = h.join(".claude");
        let claude_ok = claude_dir.is_dir();
        let claude_projects = dir_recent_count(&claude_dir.join("projects"));
        tools.push(DevToolStatusItem {
            name: "Claude Code".into(),
            installed: claude_ok,
            detail: if claude_ok {
                if claude_projects > 0 {
                    format!("{claude_projects} workspace local")
                } else {
                    "Đã cấu hình local".into()
                }
            } else {
                "Chưa cài".into()
            },
        });

        let codex_dir = h.join(".codex");
        let codex_ok = codex_dir.is_dir();
        let codex_sessions = dir_recent_count(&codex_dir.join("sessions"));
        tools.push(DevToolStatusItem {
            name: "Codex CLI".into(),
            installed: codex_ok,
            detail: if codex_ok {
                if codex_sessions > 0 {
                    format!("{codex_sessions} phiên lưu local")
                } else {
                    "Đã cấu hình local".into()
                }
            } else {
                "Chưa cài".into()
            },
        });
    }

    if let Some(ref ad) = appdata {
        let cursor_dir = ad.join("Cursor");
        let cursor_ok = cursor_dir.is_dir();
        tools.push(DevToolStatusItem {
            name: "Cursor IDE".into(),
            installed: cursor_ok,
            detail: if cursor_ok {
                "Đã cài đặt".into()
            } else {
                "Chưa cài".into()
            },
        });
    }

    // Read local GitHub username from ~/.config/gh/hosts.yml or ~/.gitconfig (read-only, zero tokens!)
    let mut github_user: Option<String> = None;
    if let Some(ref h) = home {
        if let Ok(yml) = fs::read_to_string(h.join(".config").join("gh").join("hosts.yml")) {
            for line in yml.lines() {
                let t = line.trim();
                if let Some(rest) = t.strip_prefix("user:") {
                    let u = rest.trim().trim_matches('"').trim_matches('\'');
                    if !u.is_empty() {
                        github_user = Some(u.to_string());
                        break;
                    }
                }
            }
        }
        if github_user.is_none() {
            if let Ok(cfg) = fs::read_to_string(h.join(".gitconfig")) {
                let mut in_user = false;
                for line in cfg.lines() {
                    let t = line.trim();
                    if t.starts_with('[') {
                        in_user = t.eq_ignore_ascii_case("[user]");
                    } else if in_user {
                        if let Some(rest) = t.strip_prefix("name") {
                            if let Some((_, val)) = rest.split_once('=') {
                                let u = val.trim();
                                if !u.is_empty() {
                                    github_user = Some(u.to_string());
                                    break;
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    DevStatusReport { tools, github_user }
}
