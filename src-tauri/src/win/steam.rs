use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamGameEntry {
    pub app_id: String,
    pub name: String,
    pub launch_uri: String,
}

#[cfg(target_os = "windows")]
fn read_steam_path_from_registry() -> Option<PathBuf> {
    use windows::core::PCWSTR;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER, KEY_READ, REG_SZ,
        REG_VALUE_TYPE,
    };

    let subkey: Vec<u16> = "Software\\Valve\\Steam\0".encode_utf16().collect();
    let val_name: Vec<u16> = "SteamPath\0".encode_utf16().collect();
    unsafe {
        let mut hkey = HKEY::default();
        if RegOpenKeyExW(
            HKEY_CURRENT_USER,
            PCWSTR(subkey.as_ptr()),
            0,
            KEY_READ,
            &mut hkey,
        )
        .is_err()
        {
            return None;
        }
        let mut reg_type = REG_VALUE_TYPE(0);
        let mut buf = vec![0u8; 1024];
        let mut len = buf.len() as u32;
        let ok = RegQueryValueExW(
            hkey,
            PCWSTR(val_name.as_ptr()),
            None,
            Some(&mut reg_type),
            Some(buf.as_mut_ptr()),
            Some(&mut len),
        )
        .is_ok();
        let _ = RegCloseKey(hkey);
        if !ok || reg_type != REG_SZ || len < 2 {
            return None;
        }
        let u16_len = (len as usize) / 2;
        let wide: Vec<u16> = buf[..u16_len * 2]
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .take_while(|&c| c != 0)
            .collect();
        let s = String::from_utf16_lossy(&wide).trim().to_string();
        if s.is_empty() {
            None
        } else {
            Some(PathBuf::from(s.replace('/', "\\")))
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn read_steam_path_from_registry() -> Option<PathBuf> {
    None
}

fn parse_vdf_kv_pairs(content: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    for line in content.lines() {
        let trimmed = line.trim();
        if !trimmed.starts_with('"') {
            continue;
        }
        let mut parts = Vec::new();
        let mut chars = trimmed.chars().peekable();
        while let Some(c) = chars.next() {
            if c == '"' {
                let mut val = String::new();
                while let Some(nc) = chars.next() {
                    if nc == '\\' {
                        if let Some(esc) = chars.next() {
                            val.push(esc);
                        }
                    } else if nc == '"' {
                        break;
                    } else {
                        val.push(nc);
                    }
                }
                parts.push(val);
            }
        }
        if parts.len() >= 2 {
            out.push((parts[0].to_lowercase(), parts[1].clone()));
        }
    }
    out
}

fn discover_steam_libraries() -> Vec<PathBuf> {
    let mut libs = Vec::new();
    let mut seen = HashSet::new();

    let mut push_lib = |p: PathBuf| {
        let steamapps = if p
            .file_name()
            .and_then(|s| s.to_str())
            .map(|s| s.eq_ignore_ascii_case("steamapps"))
            .unwrap_or(false)
        {
            p
        } else {
            p.join("steamapps")
        };
        if steamapps.is_dir() {
            let key = steamapps.to_string_lossy().to_lowercase();
            if seen.insert(key) {
                libs.push(steamapps);
            }
        }
    };

    let mut roots: Vec<PathBuf> = Vec::new();
    if let Some(reg_path) = read_steam_path_from_registry() {
        roots.push(reg_path);
    }
    for fallback in [
        "C:\\Program Files (x86)\\Steam",
        "C:\\Program Files\\Steam",
        "D:\\Steam",
        "D:\\SteamLibrary",
        "E:\\Steam",
        "E:\\SteamLibrary",
    ] {
        roots.push(PathBuf::from(fallback));
    }

    for root in roots {
        let vdf = root.join("steamapps").join("libraryfolders.vdf");
        push_lib(root);
        if let Ok(content) = fs::read_to_string(&vdf) {
            for (k, v) in parse_vdf_kv_pairs(&content) {
                if k == "path" && !v.is_empty() {
                    push_lib(PathBuf::from(v.replace("\\\\", "\\")));
                }
            }
        }
    }
    libs
}

fn parse_app_manifest(path: &Path) -> Option<SteamGameEntry> {
    let content = fs::read_to_string(path).ok()?;
    let mut map: HashMap<String, String> = HashMap::new();
    for (k, v) in parse_vdf_kv_pairs(&content) {
        if matches!(k.as_str(), "appid" | "name") {
            map.entry(k).or_insert(v);
        }
    }
    let app_id = map.get("appid")?.trim().to_string();
    let name = map.get("name")?.trim().to_string();
    if app_id.is_empty() || name.is_empty() {
        return None;
    }
    // Skip Steamworks Common Redistributables & runtime tools
    let lower = name.to_lowercase();
    if app_id == "228980"
        || lower.contains("steamworks common redistributables")
        || lower.starts_with("proton ")
        || lower.starts_with("steam linux runtime")
    {
        return None;
    }
    Some(SteamGameEntry {
        launch_uri: format!("steam://rungameid/{app_id}"),
        app_id,
        name,
    })
}

pub fn list_steam_games() -> Vec<SteamGameEntry> {
    let mut games: Vec<SteamGameEntry> = Vec::new();
    let mut seen_ids = HashSet::new();

    for steamapps in discover_steam_libraries() {
        let Ok(entries) = fs::read_dir(&steamapps) else {
            continue;
        };
        for entry in entries.flatten() {
            let p = entry.path();
            let Some(fname) = p.file_name().and_then(|s| s.to_str()) else {
                continue;
            };
            if fname.starts_with("appmanifest_") && fname.ends_with(".acf") {
                if let Some(game) = parse_app_manifest(&p) {
                    if seen_ids.insert(game.app_id.clone()) {
                        games.push(game);
                    }
                }
            }
        }
    }
    games.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    games
}
