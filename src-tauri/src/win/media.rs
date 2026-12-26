use serde::Serialize;
use std::sync::{Condvar, Mutex, OnceLock};
use std::time::Duration;

static MEDIA_EVT_SIG: OnceLock<(Mutex<u64>, Condvar)> = OnceLock::new();

fn media_evt_sig() -> &'static (Mutex<u64>, Condvar) {
    MEDIA_EVT_SIG.get_or_init(|| (Mutex::new(0), Condvar::new()))
}

pub fn notify_media_changed() {
    let (mu, cv) = media_evt_sig();
    if let Ok(mut seq) = mu.lock() {
        *seq = seq.wrapping_add(1);
        cv.notify_all();
    }
}

pub fn wait_for_media_event(last_seq: u64, timeout: Duration) -> u64 {
    let (mu, cv) = media_evt_sig();
    let Ok(guard) = mu.lock() else {
        std::thread::sleep(timeout);
        return last_seq;
    };
    if *guard != last_seq {
        return *guard;
    }
    match cv.wait_timeout(guard, timeout) {
        Ok((g, _)) => *g,
        Err(e) => *e.into_inner().0,
    }
}

/// Starts a zero-idle-CPU WinRT GSMTC event listener (`SessionsChanged`, `MediaPropertiesChanged`,
/// `PlaybackInfoChanged`) that wakes the media worker in `<5ms` whenever a track changes or play/pause toggles.
#[cfg(target_os = "windows")]
pub fn start_media_event_listener_once() {
    use windows::Foundation::TypedEventHandler;
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSession,
        GlobalSystemMediaTransportControlsSessionManager,
        MediaPropertiesChangedEventArgs,
        PlaybackInfoChangedEventArgs,
        SessionsChangedEventArgs,
    };

    static STARTED: OnceLock<()> = OnceLock::new();
    if STARTED.set(()).is_err() {
        return;
    }

    fn bind_session_events(
        mgr: &GlobalSystemMediaTransportControlsSessionManager,
        bound: &mut Vec<GlobalSystemMediaTransportControlsSession>,
    ) {
        bound.clear();
        let Ok(list) = mgr.GetSessions() else {
            return;
        };
        let count = list.Size().unwrap_or(0).min(8);
        for i in 0..count {
            let Ok(s) = list.GetAt(i) else {
                continue;
            };
            let _ = s.MediaPropertiesChanged(&TypedEventHandler::<
                GlobalSystemMediaTransportControlsSession,
                MediaPropertiesChangedEventArgs,
            >::new(|_, _| {
                notify_media_changed();
                Ok(())
            }));
            let _ = s.PlaybackInfoChanged(&TypedEventHandler::<
                GlobalSystemMediaTransportControlsSession,
                PlaybackInfoChangedEventArgs,
            >::new(|_, _| {
                notify_media_changed();
                Ok(())
            }));
            bound.push(s);
        }
    }

    std::thread::Builder::new()
        .name("winrt-media-events".into())
        .spawn(|| {
            use std::sync::atomic::{AtomicBool, Ordering};
            use std::sync::Arc;

            loop {
                let Ok(op) = GlobalSystemMediaTransportControlsSessionManager::RequestAsync() else {
                    std::thread::sleep(Duration::from_secs(5));
                    continue;
                };
                let Ok(mgr) = op.get() else {
                    std::thread::sleep(Duration::from_secs(5));
                    continue;
                };

                let rebind_flag = Arc::new(AtomicBool::new(false));
                let rebind_cb = rebind_flag.clone();
                let _ = mgr.SessionsChanged(&TypedEventHandler::<
                    GlobalSystemMediaTransportControlsSessionManager,
                    SessionsChangedEventArgs,
                >::new(move |_, _| {
                    rebind_cb.store(true, Ordering::SeqCst);
                    notify_media_changed();
                    Ok(())
                }));

                let mut bound_sessions: Vec<GlobalSystemMediaTransportControlsSession> = Vec::new();
                bind_session_events(&mgr, &mut bound_sessions);
                notify_media_changed();

                // Keep `mgr` & session COM references alive; rebind only when `SessionsChanged` fires
                let mut last_seq = 0u64;
                loop {
                    last_seq = wait_for_media_event(last_seq, Duration::from_secs(60));
                    if rebind_flag.swap(false, Ordering::SeqCst) {
                        bind_session_events(&mgr, &mut bound_sessions);
                    }
                }
            }
        })
        .ok();
}

#[cfg(not(target_os = "windows"))]
pub fn start_media_event_listener_once() {}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaState {
    pub has_session: bool,
    pub title: String,
    pub artist: String,
    pub source_app: String,
    pub playing: bool,
    pub position: u64,
    pub duration: u64,
    pub cover_data_url: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaSessionSummary {
    pub id: String,
    pub source_app: String,
    pub title: String,
    pub artist: String,
    pub playing: bool,
    pub active: bool,
}

impl Default for MediaState {
    fn default() -> Self {
        Self {
            has_session: false,
            title: String::new(),
            artist: String::new(),
            source_app: String::new(),
            playing: false,
            position: 0,
            duration: 0,
            cover_data_url: None,
        }
    }
}

static LAST_COVER: OnceLock<Mutex<(String, Option<String>, u64, usize)>> = OnceLock::new();

fn cover_cache() -> &'static Mutex<(String, Option<String>, u64, usize)> {
    LAST_COVER.get_or_init(|| Mutex::new((String::new(), None, 0, 0)))
}

#[cfg(target_os = "windows")]
fn read_thumbnail_data_url(
    thumb: &windows::Storage::Streams::IRandomAccessStreamReference,
) -> Option<(String, usize)> {
    use base64::Engine;
    use windows::Storage::Streams::DataReader;

    let stream = thumb.OpenReadAsync().ok()?.get().ok()?;
    let size = stream.Size().ok()?;
    if size == 0 || size > 4 * 1024 * 1024 {
        return None;
    }
    let content_type = stream
        .ContentType()
        .map(|s| s.to_string())
        .unwrap_or_else(|_| "image/jpeg".to_string());
    let mime = if content_type.starts_with("image/") {
        content_type
    } else {
        "image/jpeg".to_string()
    };

    let input = stream.GetInputStreamAt(0).ok()?;
    let reader = DataReader::CreateDataReader(&input).ok()?;
    let loaded = reader.LoadAsync(size as u32).ok()?.get().ok()?;
    let mut buf = vec![0u8; loaded as usize];
    reader.ReadBytes(&mut buf).ok()?;
    let len = buf.len();
    let b64 = base64::engine::general_purpose::STANDARD.encode(&buf);
    Some((format!("data:{mime};base64,{b64}"), len))
}

#[cfg(target_os = "windows")]
fn pick_best_session(
    mgr: &windows::Media::Control::GlobalSystemMediaTransportControlsSessionManager,
) -> Option<windows::Media::Control::GlobalSystemMediaTransportControlsSession> {
    use windows::Media::Control::GlobalSystemMediaTransportControlsSessionPlaybackStatus;

    let current = mgr.GetCurrentSession().ok();
    if let Some(ref cur) = current {
        let playing = cur
            .GetPlaybackInfo()
            .ok()
            .and_then(|info| info.PlaybackStatus().ok())
            .map(|s| s == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing)
            .unwrap_or(false);
        if playing {
            return current;
        }
    }
    if let Ok(list) = mgr.GetSessions() {
        let count = list.Size().unwrap_or(0);
        for i in 0..count {
            if let Ok(s) = list.GetAt(i) {
                let playing = s
                    .GetPlaybackInfo()
                    .ok()
                    .and_then(|info| info.PlaybackStatus().ok())
                    .map(|st| st == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing)
                    .unwrap_or(false);
                if playing {
                    return Some(s);
                }
            }
        }
        if current.is_none() && count > 0 {
            if let Ok(first) = list.GetAt(0) {
                return Some(first);
            }
        }
    }
    current
}

#[cfg(target_os = "windows")]
fn send_media_vk(vk: u16) {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VIRTUAL_KEY,
    };
    let inputs = [
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: VIRTUAL_KEY(vk),
                    ..Default::default()
                },
            },
        },
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: VIRTUAL_KEY(vk),
                    dwFlags: KEYEVENTF_KEYUP,
                    ..Default::default()
                },
            },
        },
    ];
    unsafe {
        SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
    }
}

#[cfg(target_os = "windows")]
pub fn get_media_state() -> MediaState {
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSessionManager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus,
    };
    use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};

    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }

    let Ok(op) = GlobalSystemMediaTransportControlsSessionManager::RequestAsync() else {
        return MediaState::default();
    };
    let Ok(mgr) = op.get() else {
        return MediaState::default();
    };
    let Some(session) = pick_best_session(&mgr) else {
        return MediaState::default();
    };

    let props = session
        .TryGetMediaPropertiesAsync()
        .ok()
        .and_then(|o| o.get().ok());

    let (title, artist, thumb_ref) = match props {
        Some(p) => (
            p.Title().map(|s| s.to_string()).unwrap_or_default(),
            p.Artist().map(|s| s.to_string()).unwrap_or_default(),
            p.Thumbnail().ok(),
        ),
        None => (String::new(), String::new(), None),
    };

    if title.is_empty() && artist.is_empty() {
        return MediaState::default();
    }

    let playing = session
        .GetPlaybackInfo()
        .ok()
        .and_then(|info| info.PlaybackStatus().ok())
        .map(|s| s == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing)
        .unwrap_or(false);

    let (position, duration) = session
        .GetTimelineProperties()
        .ok()
        .map(|tl| {
            let raw_pos_ticks = tl.Position().map(|t| t.Duration.max(0)).unwrap_or(0);
            let end_ticks = tl.EndTime().map(|t| t.Duration.max(0)).unwrap_or(0);

            // Compensate GSMTC timeline staleness: Position() is frozen at LastUpdatedTime() while playing!
            let live_pos_ticks = if playing {
                let last_upd = tl.LastUpdatedTime().map(|dt| dt.UniversalTime).unwrap_or(0);
                if last_upd > 0 {
                    let now_unix_100ns = std::time::SystemTime::now()
                        .duration_since(std::time::UNIX_EPOCH)
                        .map(|d| (d.as_nanos() / 100) as i64)
                        .unwrap_or(0);
                    let now_filetime_100ns = now_unix_100ns + 116_444_736_000_000_000_i64;
                    let delta = (now_filetime_100ns - last_upd).clamp(0, 600_000_000_0);
                    let est = raw_pos_ticks.saturating_add(delta);
                    if end_ticks > 0 {
                        est.min(end_ticks)
                    } else {
                        est
                    }
                } else {
                    raw_pos_ticks
                }
            } else {
                raw_pos_ticks
            };

            let pos = (live_pos_ticks / 10_000_000) as u64;
            let dur = (end_ticks / 10_000_000) as u64;
            (pos, dur)
        })
        .unwrap_or((0, 0));

    let track_key = format!("{title}|{artist}");
    let now_secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let cover_data_url = {
        let mut cache = cover_cache().lock().unwrap_or_else(|e| e.into_inner());
        let same_track = cache.0 == track_key;
        // Browsers (especially Cốc Cốc / Chrome) often publish their app logo as GSMTC thumbnail
        // for the first few seconds before the real YouTube thumbnail finishes downloading.
        // Re-poll thumbnail for the first 12s (or while small < 12KB) so real artwork replaces it.
        if same_track && cache.1.is_some() && now_secs.saturating_sub(cache.2) >= 12 && cache.3 >= 12_000 {
            cache.1.clone()
        } else {
            let fetched = thumb_ref.as_ref().and_then(read_thumbnail_data_url);
            let first_seen = if same_track { cache.2 } else { now_secs };
            match fetched {
                Some((url, len)) => {
                    *cache = (track_key, Some(url.clone()), first_seen, len);
                    Some(url)
                }
                None if same_track => cache.1.clone(),
                None => {
                    *cache = (track_key, None, first_seen, 0);
                    None
                }
            }
        }
    };

    let source_raw = session
        .SourceAppUserModelId()
        .map(|s| s.to_string())
        .unwrap_or_default();
    let lower_src = source_raw.to_ascii_lowercase();
    let source_app = if lower_src.contains("msedge") || lower_src.contains("edge") {
        "Edge".to_string()
    } else if lower_src.contains("chrome") {
        "Chrome".to_string()
    } else if lower_src.contains("spotify") {
        "Spotify".to_string()
    } else if lower_src.contains("firefox") {
        "Firefox".to_string()
    } else if lower_src.contains("brave") {
        "Brave".to_string()
    } else if lower_src.contains("coccoc") {
        "Cốc Cốc".to_string()
    } else if lower_src.contains("vlc") {
        "VLC".to_string()
    } else if lower_src.contains("foobar") {
        "foobar2000".to_string()
    } else {
        source_raw
            .rsplit('\\')
            .next()
            .unwrap_or(&source_raw)
            .split('!')
            .next()
            .unwrap_or("")
            .trim_end_matches(".exe")
            .to_string()
    };

    MediaState {
        has_session: true,
        title,
        artist,
        source_app,
        playing,
        position,
        duration,
        cover_data_url,
    }
}

#[cfg(target_os = "windows")]
pub fn media_command(cmd: &str, seek_secs: Option<u64>) -> Result<(), String> {
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSessionManager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus,
    };
    use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};

    const VK_MEDIA_NEXT_TRACK: u16 = 0xB0;
    const VK_MEDIA_PREV_TRACK: u16 = 0xB1;
    const VK_MEDIA_PLAY_PAUSE: u16 = 0xB3;

    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }

    let mgr = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
        .map_err(|e| e.to_string())?
        .get()
        .map_err(|e| e.to_string())?;
    let Some(session) = pick_best_session(&mgr) else {
        match cmd {
            "toggle" => send_media_vk(VK_MEDIA_PLAY_PAUSE),
            "next" => send_media_vk(VK_MEDIA_NEXT_TRACK),
            "prev" => send_media_vk(VK_MEDIA_PREV_TRACK),
            _ => {}
        }
        return Ok(());
    };

    match cmd {
        "toggle" => {
            let is_playing = session
                .GetPlaybackInfo()
                .ok()
                .and_then(|info| info.PlaybackStatus().ok())
                .map(|s| s == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing)
                .unwrap_or(false);
            let mut ok = if is_playing {
                session
                    .TryPauseAsync()
                    .and_then(|o| o.get())
                    .unwrap_or(false)
            } else {
                session
                    .TryPlayAsync()
                    .and_then(|o| o.get())
                    .unwrap_or(false)
            };
            if !ok {
                ok = session
                    .TryTogglePlayPauseAsync()
                    .and_then(|o| o.get())
                    .unwrap_or(false);
            }
            if !ok {
                send_media_vk(VK_MEDIA_PLAY_PAUSE);
            }
        }
        "next" => {
            let ok = session
                .TrySkipNextAsync()
                .and_then(|o| o.get())
                .unwrap_or(false);
            if !ok {
                send_media_vk(VK_MEDIA_NEXT_TRACK);
            }
        }
        "prev" => {
            let ok = session
                .TrySkipPreviousAsync()
                .and_then(|o| o.get())
                .unwrap_or(false);
            if !ok {
                send_media_vk(VK_MEDIA_PREV_TRACK);
            }
        }
        "seek" => {
            if let Some(secs) = seek_secs {
                let ticks = (secs as i64) * 10_000_000;
                let _ = session.TryChangePlaybackPositionAsync(ticks).and_then(|o| o.get());
            }
        }
        _ => {}
    }
    Ok(())
}

#[cfg(target_os = "windows")]
pub fn list_media_sessions() -> Vec<MediaSessionSummary> {
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSessionManager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus,
    };
    use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};

    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }

    let Ok(op) = GlobalSystemMediaTransportControlsSessionManager::RequestAsync() else {
        return Vec::new();
    };
    let Ok(mgr) = op.get() else {
        return Vec::new();
    };
    let best_id = pick_best_session(&mgr)
        .and_then(|s| s.SourceAppUserModelId().ok())
        .map(|s| s.to_string())
        .unwrap_or_default();

    let Ok(list) = mgr.GetSessions() else {
        return Vec::new();
    };
    let count = list.Size().unwrap_or(0);
    let mut out = Vec::with_capacity(count as usize);
    for i in 0..count {
        let Ok(s) = list.GetAt(i) else {
            continue;
        };
        let raw_id = s
            .SourceAppUserModelId()
            .map(|x| x.to_string())
            .unwrap_or_default();
        if raw_id.is_empty() {
            continue;
        }
        let playing = s
            .GetPlaybackInfo()
            .ok()
            .and_then(|info| info.PlaybackStatus().ok())
            .map(|st| st == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing)
            .unwrap_or(false);
        let props = s
            .TryGetMediaPropertiesAsync()
            .ok()
            .and_then(|p| p.get().ok());
        let title = props
            .as_ref()
            .and_then(|p| p.Title().ok())
            .map(|x| x.to_string())
            .unwrap_or_default();
        let artist = props
            .as_ref()
            .and_then(|p| p.Artist().ok())
            .map(|x| x.to_string())
            .unwrap_or_default();
        if title.is_empty() && !playing {
            continue;
        }
        let pretty = raw_id
            .rsplit('\\')
            .next()
            .unwrap_or(&raw_id)
            .split('!')
            .next()
            .unwrap_or(&raw_id)
            .trim_end_matches(".exe")
            .to_string();
        out.push(MediaSessionSummary {
            active: raw_id == best_id,
            id: raw_id,
            source_app: pretty,
            title,
            artist,
            playing,
        });
    }
    out
}

#[cfg(target_os = "windows")]
pub fn switch_media_session(source_app_id: &str) -> Result<(), String> {
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSessionManager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus,
    };
    use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};

    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }

    let mgr = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
        .map_err(|e| e.to_string())?
        .get()
        .map_err(|e| e.to_string())?;
    let list = mgr.GetSessions().map_err(|e| e.to_string())?;
    let count = list.Size().unwrap_or(0);
    for i in 0..count {
        let Ok(s) = list.GetAt(i) else {
            continue;
        };
        let raw_id = s
            .SourceAppUserModelId()
            .map(|x| x.to_string())
            .unwrap_or_default();
        let playing = s
            .GetPlaybackInfo()
            .ok()
            .and_then(|info| info.PlaybackStatus().ok())
            .map(|st| st == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing)
            .unwrap_or(false);
        if raw_id == source_app_id {
            if !playing {
                let _ = s.TryPlayAsync().and_then(|o| o.get());
            } else {
                let _ = s.TryPauseAsync().and_then(|o| o.get());
            }
        } else if playing {
            let _ = s.TryPauseAsync().and_then(|o| o.get());
        }
    }
    Ok(())
}

#[cfg(not(target_os = "windows"))]
pub fn get_media_state() -> MediaState {
    MediaState::default()
}

#[cfg(not(target_os = "windows"))]
pub fn media_command(_cmd: &str, _seek_secs: Option<u64>) -> Result<(), String> {
    Ok(())
}

#[cfg(not(target_os = "windows"))]
pub fn list_media_sessions() -> Vec<MediaSessionSummary> {
    Vec::new()
}

#[cfg(not(target_os = "windows"))]
pub fn switch_media_session(_source_app_id: &str) -> Result<(), String> {
    Ok(())
}
