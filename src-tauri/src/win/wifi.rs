use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::process::Command;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WifiNetworkInfo {
    pub ssid: String,
    pub signal: u8,
    pub secured: bool,
    pub connected: bool,
    pub saved: bool,
    pub auth: String,
}

#[cfg(target_os = "windows")]
fn run_netsh(args: &[&str]) -> Option<String> {
    let mut cmd = Command::new("netsh");
    cmd.args(args);
    cmd.creation_flags(CREATE_NO_WINDOW);
    let out = cmd.output().ok()?;
    let txt = String::from_utf8_lossy(&out.stdout).into_owned();
    Some(txt)
}

#[cfg(target_os = "windows")]
fn parse_connected_ssid() -> Option<String> {
    let txt = run_netsh(&["wlan", "show", "interfaces"])?;
    for line in txt.lines() {
        let trimmed = line.trim();
        // Match "SSID : MyWifi" (exclude "BSSID" / "AP BSSID")
        if trimmed.starts_with("SSID") && !trimmed.starts_with("BSSID") {
            if let Some((_, val)) = trimmed.split_once(':') {
                let ssid = val.trim();
                if !ssid.is_empty() {
                    return Some(ssid.to_string());
                }
            }
        }
    }
    None
}

#[cfg(target_os = "windows")]
fn parse_saved_profiles() -> HashSet<String> {
    let mut set = HashSet::new();
    let Some(txt) = run_netsh(&["wlan", "show", "profiles"]) else {
        return set;
    };
    for line in txt.lines() {
        if let Some((left, right)) = line.split_once(':') {
            let l = left.trim().to_ascii_lowercase();
            if l.contains("profile") || l.contains("hồ sơ") {
                let name = right.trim();
                if !name.is_empty() {
                    set.insert(name.to_string());
                }
            }
        }
    }
    set
}

/// Native Win32 WLAN API (`wlanapi.dll`) active scanner:
/// Triggers a real `WlanScan` and reads `WlanGetAvailableNetworkList` directly in UTF-8/UTF-16
/// (100% independent of Windows display language & OEM codepage, zero extra crates).
#[cfg(target_os = "windows")]
fn scan_wifi_via_wlanapi() -> Option<Vec<WifiNetworkInfo>> {
    use std::ffi::c_void;
    use windows::core::{GUID, PCSTR, PCWSTR};
    use windows::Win32::Foundation::FreeLibrary;
    use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};

    #[repr(C)]
    struct Dot11Ssid {
        ssid_len: u32,
        ssid: [u8; 32],
    }

    #[repr(C)]
    struct WlanInterfaceInfo {
        interface_guid: GUID,
        interface_description: [u16; 256],
        is_state: u32,
    }

    #[repr(C)]
    struct WlanInterfaceInfoList {
        number_of_items: u32,
        index: u32,
        interface_info: [WlanInterfaceInfo; 1],
    }

    #[repr(C)]
    struct WlanAvailableNetwork {
        profile_name: [u16; 256],
        dot11_ssid: Dot11Ssid,
        dot11_bss_type: u32,
        number_of_bssids: u32,
        network_connectable: i32,
        wlan_not_connectable_reason: u32,
        number_of_phy_types: u32,
        dot11_phy_types: [u32; 8],
        more_phy_types: i32,
        wlan_signal_quality: u32,
        security_enabled: i32,
        dot11_default_auth_algorithm: u32,
        dot11_default_cipher_algorithm: u32,
        flags: u32,
        reserved: u32,
    }

    #[repr(C)]
    struct WlanAvailableNetworkList {
        number_of_items: u32,
        index: u32,
        network: [WlanAvailableNetwork; 1],
    }

    type FnWlanOpenHandle = unsafe extern "system" fn(u32, *mut c_void, *mut u32, *mut *mut c_void) -> u32;
    type FnWlanCloseHandle = unsafe extern "system" fn(*mut c_void, *mut c_void) -> u32;
    type FnWlanEnumInterfaces = unsafe extern "system" fn(*mut c_void, *mut c_void, *mut *mut WlanInterfaceInfoList) -> u32;
    type FnWlanScan = unsafe extern "system" fn(*mut c_void, *const GUID, *const c_void, *const c_void, *mut c_void) -> u32;
    type FnWlanGetAvailableNetworkList = unsafe extern "system" fn(
        *mut c_void,
        *const GUID,
        u32,
        *mut c_void,
        *mut *mut WlanAvailableNetworkList,
    ) -> u32;
    type FnWlanFreeMemory = unsafe extern "system" fn(*mut c_void);

    unsafe {
        let dll: Vec<u16> = "wlanapi.dll\0".encode_utf16().collect();
        let hmod = LoadLibraryW(PCWSTR(dll.as_ptr())).ok()?;
        if hmod.is_invalid() {
            return None;
        }

        let res = (|| -> Option<Vec<WifiNetworkInfo>> {
            macro_rules! sym {
                ($name:literal, $ty:ty) => {{
                    let p = GetProcAddress(hmod, PCSTR(concat!($name, "\0").as_ptr()))?;
                    std::mem::transmute::<_, $ty>(p)
                }};
            }
            let wlan_open: FnWlanOpenHandle = sym!("WlanOpenHandle", FnWlanOpenHandle);
            let wlan_close: FnWlanCloseHandle = sym!("WlanCloseHandle", FnWlanCloseHandle);
            let wlan_enum: FnWlanEnumInterfaces = sym!("WlanEnumInterfaces", FnWlanEnumInterfaces);
            let wlan_scan: FnWlanScan = sym!("WlanScan", FnWlanScan);
            let wlan_list: FnWlanGetAvailableNetworkList =
                sym!("WlanGetAvailableNetworkList", FnWlanGetAvailableNetworkList);
            let wlan_free: FnWlanFreeMemory = sym!("WlanFreeMemory", FnWlanFreeMemory);

            let mut negotiated: u32 = 0;
            let mut client: *mut c_void = std::ptr::null_mut();
            if wlan_open(2, std::ptr::null_mut(), &mut negotiated, &mut client) != 0 || client.is_null() {
                return None;
            }

            let mut iface_list_ptr: *mut WlanInterfaceInfoList = std::ptr::null_mut();
            let mut map: HashMap<String, WifiNetworkInfo> = HashMap::new();
            if wlan_enum(client, std::ptr::null_mut(), &mut iface_list_ptr) == 0 && !iface_list_ptr.is_null() {
                let count = (*iface_list_ptr).number_of_items as usize;
                let ifaces = std::slice::from_raw_parts((*iface_list_ptr).interface_info.as_ptr(), count);

                // Trigger active scan on all wireless interfaces first
                for iface in ifaces {
                    let _ = wlan_scan(
                        client,
                        &iface.interface_guid,
                        std::ptr::null(),
                        std::ptr::null(),
                        std::ptr::null_mut(),
                    );
                }
                if count > 0 {
                    std::thread::sleep(std::time::Duration::from_millis(450));
                }

                // WLAN_AVAILABLE_NETWORK_INCLUDE_ALL_ADHOC_PROFILES (1) |
                // WLAN_AVAILABLE_NETWORK_INCLUDE_ALL_MANUAL_HIDDEN_PROFILES (2)
                for iface in ifaces {
                    let mut net_list_ptr: *mut WlanAvailableNetworkList = std::ptr::null_mut();
                    if wlan_list(client, &iface.interface_guid, 3, std::ptr::null_mut(), &mut net_list_ptr) == 0
                        && !net_list_ptr.is_null()
                    {
                        let ncount = (*net_list_ptr).number_of_items as usize;
                        let nets = std::slice::from_raw_parts((*net_list_ptr).network.as_ptr(), ncount);
                        for net in nets {
                            let slen = (net.dot11_ssid.ssid_len as usize).min(32);
                            if slen == 0 {
                                continue;
                            }
                            let ssid = String::from_utf8_lossy(&net.dot11_ssid.ssid[..slen]).trim().to_string();
                            if ssid.is_empty() {
                                continue;
                            }
                            let signal = net.wlan_signal_quality.min(100) as u8;
                            let secured = net.security_enabled != 0;
                            let connected = (net.flags & 1) != 0;
                            let saved = (net.flags & 2) != 0 || connected;
                            let auth = match net.dot11_default_auth_algorithm {
                                1 => "Open",
                                2 => "Shared",
                                3 => "WPA",
                                4 => "WPA-PSK",
                                6 => "WPA2",
                                7 => "WPA2-PSK",
                                8 => "WPA3",
                                9 => "WPA3-SAE",
                                _ => if secured { "WPA2" } else { "Open" },
                            }
                            .to_string();

                            map.entry(ssid.clone())
                                .and_modify(|e| {
                                    if signal > e.signal {
                                        e.signal = signal;
                                    }
                                    e.connected = e.connected || connected;
                                    e.saved = e.saved || saved;
                                })
                                .or_insert(WifiNetworkInfo {
                                    ssid,
                                    signal,
                                    secured,
                                    connected,
                                    saved,
                                    auth,
                                });
                        }
                        wlan_free(net_list_ptr as *mut c_void);
                    }
                }
                wlan_free(iface_list_ptr as *mut c_void);
            }

            let _ = wlan_close(client, std::ptr::null_mut());
            Some(map.into_values().collect())
        })();

        let _ = FreeLibrary(hmod);
        res
    }
}

#[cfg(target_os = "windows")]
fn parse_netsh_networks(
    txt: &str,
    connected_ssid: &Option<String>,
    saved_profiles: &HashSet<String>,
    map: &mut HashMap<String, WifiNetworkInfo>,
) {
    let mut cur_ssid: Option<String> = None;

    for line in txt.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if trimmed.starts_with("SSID ") || trimmed.starts_with("SSID\t") {
            if let Some((_, val)) = trimmed.split_once(':') {
                let ssid = val.trim().to_string();
                if ssid.is_empty() {
                    cur_ssid = None;
                } else {
                    cur_ssid = Some(ssid.clone());
                    let is_conn = connected_ssid.as_deref() == Some(ssid.as_str());
                    let is_saved = saved_profiles.contains(&ssid) || is_conn;
                    map.entry(ssid.clone()).or_insert(WifiNetworkInfo {
                        ssid,
                        signal: 0,
                        secured: true,
                        connected: is_conn,
                        saved: is_saved,
                        auth: String::new(),
                    });
                }
            }
            continue;
        }

        let Some(ref ssid) = cur_ssid else {
            continue;
        };

        if let Some((left, right)) = trimmed.split_once(':') {
            let l = left.trim().to_ascii_lowercase();
            let r = right.trim();
            if l.starts_with("authentication") || l.contains("xác thực") {
                let secured = !r.to_ascii_lowercase().contains("open");
                if let Some(entry) = map.get_mut(ssid) {
                    entry.auth = r.to_string();
                    entry.secured = secured;
                }
            } else if l.starts_with("signal") || l.contains("tín hiệu") {
                let pct = r.trim_end_matches('%').trim().parse::<u8>().unwrap_or(0);
                if let Some(entry) = map.get_mut(ssid) {
                    if pct > entry.signal {
                        entry.signal = pct;
                    }
                }
            }
        }
    }
}

#[cfg(target_os = "windows")]
pub fn list_wifi_networks() -> Vec<WifiNetworkInfo> {
    let mut map: HashMap<String, WifiNetworkInfo> = HashMap::new();

    // 1. Primary: Native Win32 wlanapi.dll active scan (language-independent, triggers WlanScan)
    if let Some(native_list) = scan_wifi_via_wlanapi() {
        for item in native_list {
            map.insert(item.ssid.clone(), item);
        }
    }

    let connected_ssid = parse_connected_ssid();
    let saved_profiles = parse_saved_profiles();

    // 2. Fallback: netsh (mode=bssid, then basic mode if 24H2 Location restricted bssid)
    if map.is_empty() {
        if let Some(txt) = run_netsh(&["wlan", "show", "networks", "mode=bssid"]) {
            parse_netsh_networks(&txt, &connected_ssid, &saved_profiles, &mut map);
        }
    }
    if map.is_empty() {
        if let Some(txt) = run_netsh(&["wlan", "show", "networks"]) {
            parse_netsh_networks(&txt, &connected_ssid, &saved_profiles, &mut map);
        }
    }

    // 3. Ensure currently connected network appears even if scan cache omitted it
    if let Some(ref conn) = connected_ssid {
        map.entry(conn.clone())
            .and_modify(|e| {
                e.connected = true;
                e.saved = true;
            })
            .or_insert(WifiNetworkInfo {
                ssid: conn.clone(),
                signal: 100,
                secured: true,
                connected: true,
                saved: true,
                auth: "WPA2".to_string(),
            });
    }

    // 4. If Win11 24H2 Location Services blocked active scanning (only 0-1 networks visible),
    //    surface saved Wi-Fi profiles so user can still switch between known networks!
    if map.len() <= 1 && !saved_profiles.is_empty() {
        for prof in &saved_profiles {
            map.entry(prof.clone()).or_insert(WifiNetworkInfo {
                ssid: prof.clone(),
                signal: 50,
                secured: true,
                connected: connected_ssid.as_deref() == Some(prof.as_str()),
                saved: true,
                auth: "Đã lưu".to_string(),
            });
        }
    }

    let mut list: Vec<WifiNetworkInfo> = map.into_values().collect();
    list.sort_by(|a, b| {
        b.connected
            .cmp(&a.connected)
            .then_with(|| b.saved.cmp(&a.saved))
            .then_with(|| b.signal.cmp(&a.signal))
            .then_with(|| a.ssid.to_lowercase().cmp(&b.ssid.to_lowercase()))
    });
    list
}

#[cfg(target_os = "windows")]
fn escape_xml(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

#[cfg(target_os = "windows")]
pub fn connect_wifi_network(ssid: &str, password: Option<&str>) -> Result<(), String> {
    let clean_ssid = ssid.trim();
    if clean_ssid.is_empty() {
        return Err("Tên mạng Wi-Fi không hợp lệ".into());
    }

    let pw_opt = password.map(str::trim).filter(|s| !s.is_empty());
    let need_open_profile = pw_opt.is_none() && !parse_saved_profiles().contains(clean_ssid);
    if pw_opt.is_some() || need_open_profile {
        let ssid_xml = escape_xml(clean_ssid);
        let security_xml = if let Some(pw) = pw_opt {
            let pw_xml = escape_xml(pw);
            format!(
                r#"      <authEncryption>
        <authentication>WPA2PSK</authentication>
        <encryption>AES</encryption>
        <useOneX>false</useOneX>
      </authEncryption>
      <sharedKey>
        <keyType>passPhrase</keyType>
        <protected>false</protected>
        <keyMaterial>{pw_xml}</keyMaterial>
      </sharedKey>"#
            )
        } else {
            r#"      <authEncryption>
        <authentication>open</authentication>
        <encryption>none</encryption>
        <useOneX>false</useOneX>
      </authEncryption>"#
                .to_string()
        };
        let xml = format!(
            r#"<?xml version="1.0"?>
<WLANProfile xmlns="http://www.microsoft.com/networking/WLAN/profile/v1">
  <name>{ssid_xml}</name>
  <SSIDConfig>
    <SSID>
      <name>{ssid_xml}</name>
    </SSID>
  </SSIDConfig>
  <connectionType>ESS</connectionType>
  <connectionMode>auto</connectionMode>
  <MSM>
    <security>
{security_xml}
    </security>
  </MSM>
</WLANProfile>"#
        );
        let tmp = std::env::temp_dir().join(format!("antisky_wifi_{}.xml", std::process::id()));
        std::fs::write(&tmp, xml).map_err(|e| format!("Không tạo được profile Wi-Fi: {e}"))?;
        let tmp_str = tmp.to_string_lossy().to_string();
        let arg = format!("filename={tmp_str}");
        let mut add_cmd = Command::new("netsh");
        add_cmd.args(["wlan", "add", "profile", &arg]);
        add_cmd.creation_flags(CREATE_NO_WINDOW);
        let add_out = add_cmd.output();
        let _ = std::fs::remove_file(&tmp);
        if let Ok(o) = add_out {
            if !o.status.success() {
                return Err(format!(
                    "Không lưu được cấu hình Wi-Fi: {}",
                    String::from_utf8_lossy(&o.stdout).trim()
                ));
            }
        }
    }

    let name_arg = format!("name={clean_ssid}");
    let ssid_arg = format!("ssid={clean_ssid}");
    let mut cmd = Command::new("netsh");
    cmd.args(["wlan", "connect", &name_arg, &ssid_arg]);
    cmd.creation_flags(CREATE_NO_WINDOW);
    let out = cmd
        .output()
        .map_err(|e| format!("Không chạy được lệnh kết nối Wi-Fi: {e}"))?;
    if !out.status.success() {
        let msg = String::from_utf8_lossy(&out.stdout).trim().to_string();
        return Err(if msg.is_empty() {
            "Không thể kết nối mạng Wi-Fi này (kiểm tra lại mật khẩu)".into()
        } else {
            msg
        });
    }
    Ok(())
}

#[cfg(target_os = "windows")]
pub fn disconnect_wifi() -> Result<(), String> {
    let mut cmd = Command::new("netsh");
    cmd.args(["wlan", "disconnect"]);
    cmd.creation_flags(CREATE_NO_WINDOW);
    let _ = cmd.output();
    Ok(())
}

#[cfg(not(target_os = "windows"))]
pub fn list_wifi_networks() -> Vec<WifiNetworkInfo> {
    Vec::new()
}

#[cfg(not(target_os = "windows"))]
pub fn connect_wifi_network(_ssid: &str, _password: Option<&str>) -> Result<(), String> {
    Ok(())
}

#[cfg(not(target_os = "windows"))]
pub fn disconnect_wifi() -> Result<(), String> {
    Ok(())
}
