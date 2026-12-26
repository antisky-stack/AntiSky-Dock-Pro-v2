//! 0% CPU Microphone & Camera Privacy Indicator Watcher (inspired by fursonek/smooth `platform/src/privacy.rs`).
//! Sleeps on `RegNotifyChangeKeyValue` + `WaitForSingleObject(INFINITE)` watching Windows
//! CapabilityAccessManager ConsentStore and emits `"privacy:in-use"` to Dynamic Island.

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrivacyInUse {
    pub mic: Vec<String>,
    pub cam: Vec<String>,
}

#[cfg(target_os = "windows")]
mod imp {
    use super::PrivacyInUse;
    use std::path::PathBuf;
    use tauri::{AppHandle, Emitter};
    use windows::core::{HSTRING, PCWSTR, PWSTR};
    use windows::Win32::Foundation::{CloseHandle, WAIT_OBJECT_0};
    use windows::Win32::System::Registry::{
        RegCloseKey, RegEnumKeyExW, RegNotifyChangeKeyValue, RegOpenKeyExW, RegQueryValueExW, HKEY,
        HKEY_CURRENT_USER, KEY_NOTIFY, KEY_READ, REG_NOTIFY_CHANGE_LAST_SET,
        REG_NOTIFY_CHANGE_NAME, REG_QWORD, REG_VALUE_TYPE,
    };
    use windows::Win32::System::Threading::{CreateEventW, WaitForSingleObject, INFINITE};

    const STORE: &str =
        r"SOFTWARE\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore";

    fn read_qword(subkey: &str, name: &str) -> Option<u64> {
        let sk = HSTRING::from(subkey);
        let vn = HSTRING::from(name);
        unsafe {
            let mut k = HKEY::default();
            if RegOpenKeyExW(HKEY_CURRENT_USER, PCWSTR(sk.as_ptr()), 0, KEY_READ, &mut k).is_err() {
                return None;
            }
            let mut ty = REG_VALUE_TYPE(0);
            let mut buf = [0u8; 8];
            let mut len = buf.len() as u32;
            let ok = RegQueryValueExW(
                k,
                PCWSTR(vn.as_ptr()),
                None,
                Some(&mut ty),
                Some(buf.as_mut_ptr()),
                Some(&mut len),
            )
            .is_ok();
            let _ = RegCloseKey(k);
            if ok && ty == REG_QWORD && len == 8 {
                Some(u64::from_le_bytes(buf))
            } else {
                None
            }
        }
    }

    fn enum_subkeys(subkey: &str) -> Vec<String> {
        let sk = HSTRING::from(subkey);
        unsafe {
            let mut k = HKEY::default();
            if RegOpenKeyExW(HKEY_CURRENT_USER, PCWSTR(sk.as_ptr()), 0, KEY_READ, &mut k).is_err() {
                return Vec::new();
            }
            let mut out = Vec::new();
            for i in 0..256 {
                let mut buf = [0u16; 256];
                let mut len = buf.len() as u32;
                if RegEnumKeyExW(
                    k,
                    i,
                    PWSTR(buf.as_mut_ptr()),
                    &mut len,
                    None,
                    PWSTR::null(),
                    None,
                    None,
                )
                .is_err()
                {
                    break;
                }
                out.push(String::from_utf16_lossy(&buf[..len as usize]));
            }
            let _ = RegCloseKey(k);
            out
        }
    }

    fn pretty_label(raw: &str) -> String {
        let norm = raw.replace('#', "\\");
        let lower = norm.to_lowercase();
        if lower.contains("\\windows\\system32\\") {
            return String::new();
        }
        if let Some(stem) = PathBuf::from(&norm).file_stem().and_then(|s| s.to_str()) {
            let s = stem.trim();
            if !s.is_empty() {
                let mut ch = s.chars();
                return match ch.next() {
                    Some(f) => f.to_uppercase().collect::<String>() + ch.as_str(),
                    None => s.to_string(),
                };
            }
        }
        // Packaged app name (e.g. Microsoft.Teams_8wekyb3d8bbwe -> Teams)
        let base = raw.split('_').next().unwrap_or(raw);
        base.rsplit('.').next().unwrap_or(base).to_string()
    }

    fn active_apps(kind: &str) -> Vec<String> {
        let base = format!("{STORE}\\{kind}");
        let is_active = |p: &str| {
            read_qword(p, "LastUsedTimeStart").is_some_and(|v| v > 0)
                && read_qword(p, "LastUsedTimeStop") == Some(0)
        };
        let mut out = Vec::new();
        for c in enum_subkeys(&base) {
            if c == "NonPackaged" {
                continue;
            }
            if is_active(&format!("{base}\\{c}")) {
                let lbl = pretty_label(&c);
                if !lbl.is_empty() && !out.contains(&lbl) {
                    out.push(lbl);
                }
            }
        }
        let non_pkg = format!("{base}\\NonPackaged");
        for c in enum_subkeys(&non_pkg) {
            if is_active(&format!("{non_pkg}\\{c}")) {
                let lbl = pretty_label(&c);
                if !lbl.is_empty() && !out.contains(&lbl) {
                    out.push(lbl);
                }
            }
        }
        out
    }

    pub fn spawn_watcher(app: AppHandle) {
        let _ = std::thread::Builder::new()
            .name("antisky-privacy-watch".into())
            .spawn(move || unsafe {
                let sk = HSTRING::from(STORE);
                let mut k = HKEY::default();
                if RegOpenKeyExW(
                    HKEY_CURRENT_USER,
                    PCWSTR(sk.as_ptr()),
                    0,
                    KEY_NOTIFY | KEY_READ,
                    &mut k,
                )
                .is_err()
                {
                    return;
                }
                let Ok(ev) = CreateEventW(None, false, false, None) else {
                    let _ = RegCloseKey(k);
                    return;
                };
                let mut last = PrivacyInUse::default();
                loop {
                    if RegNotifyChangeKeyValue(
                        k,
                        true,
                        REG_NOTIFY_CHANGE_NAME | REG_NOTIFY_CHANGE_LAST_SET,
                        ev,
                        true,
                    )
                    .is_err()
                    {
                        break;
                    }
                    let now = PrivacyInUse {
                        mic: active_apps("microphone"),
                        cam: active_apps("webcam"),
                    };
                    if now != last {
                        last = now.clone();
                        let _ = app.emit("privacy:in-use", &now);
                    }
                    if WaitForSingleObject(ev, INFINITE) != WAIT_OBJECT_0 {
                        break;
                    }
                }
                let _ = CloseHandle(ev);
                let _ = RegCloseKey(k);
            });
    }
}

#[cfg(not(target_os = "windows"))]
mod imp {
    use tauri::AppHandle;
    pub fn spawn_watcher(_app: AppHandle) {}
}

pub fn spawn_privacy_watcher(app: AppHandle) {
    imp::spawn_watcher(app);
}
