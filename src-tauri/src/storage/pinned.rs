use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PinnedApp {
    pub id: String,
    pub name: String,
    pub path: String,
}

static PINNED_CACHE: OnceLock<Mutex<Option<Vec<PinnedApp>>>> = OnceLock::new();

fn pinned_cache() -> &'static Mutex<Option<Vec<PinnedApp>>> {
    PINNED_CACHE.get_or_init(|| Mutex::new(None))
}

fn pinned_file_path() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."));
    base.join("antiSky_dock").join("pinned_apps.json")
}

pub fn load_pinned_apps() -> Vec<PinnedApp> {
    if let Ok(guard) = pinned_cache().lock() {
        if let Some(ref cached) = *guard {
            return cached.clone();
        }
    }
    let path = pinned_file_path();
    let loaded: Vec<PinnedApp> = std::fs::read_to_string(&path)
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default();
    if let Ok(mut guard) = pinned_cache().lock() {
        *guard = Some(loaded.clone());
    }
    loaded
}

pub fn save_pinned_apps(apps: &[PinnedApp]) -> Result<(), String> {
    let path = pinned_file_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let tmp = path.with_extension("json.tmp");
    let json = serde_json::to_string_pretty(apps).map_err(|e| e.to_string())?;
    std::fs::write(&tmp, json).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    if let Ok(mut guard) = pinned_cache().lock() {
        *guard = Some(apps.to_vec());
    }
    Ok(())
}
