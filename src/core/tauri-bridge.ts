import { invoke } from "@tauri-apps/api/core";
import { emit, listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  AntigravityQuotaPayload,
  AppFolder,
  AudioOutputDevice,
  AudioState,
  DockAppEntry,
  DockPos,
  DockSettings,
  DockWidthMode,
  InstalledAppEntry,
  MediaState,
  MonitorInfo,
  NotificationPayload,
  PersistedAppState,
  QuickTogglesState,
  SystemStatus,
  TabPreviewPayload,
  WeatherForecastPayload,
} from "./state";

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

// Block accidental WebView2 browser reload/print/navigation shortcuts (F5, Ctrl+R, Ctrl+P, Alt+Left/Right)
// across ALL app windows (Dock, Settings, Island, Launcher, Popups) so pressing F5 never reloads/jumps the Dock!
if (typeof window !== "undefined" && isTauri()) {
  window.addEventListener(
    "keydown",
    (e) => {
      const key = e.key.toLowerCase();
      const isReload = e.key === "F5" || ((e.ctrlKey || e.metaKey) && key === "r");
      const isBrowserJunk =
        e.key === "F3" ||
        ((e.ctrlKey || e.metaKey) && (key === "p" || key === "u")) ||
        (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight"));
      if (isReload || isBrowserJunk) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    { capture: true }
  );
}

export async function safeInvoke<T = void>(cmd: string, args?: Record<string, unknown>): Promise<T | undefined> {
  if (!isTauri()) return undefined;
  try {
    return await invoke<T>(cmd, args);
  } catch (err) {
    console.warn(`[tauri-bridge] invoke(${cmd}) failed:`, err);
    return undefined;
  }
}

export async function safeEmit<T>(event: string, payload?: T): Promise<void> {
  if (!isTauri()) return;
  try {
    await emit(event, payload);
  } catch (err) {
    console.warn(`[tauri-bridge] emit(${event}) failed:`, err);
  }
}

export async function safeListen<T>(event: string, cb: (payload: T) => void): Promise<UnlistenFn> {
  if (!isTauri()) return () => {};
  return listen<T>(event, (e) => cb(e.payload));
}

/**
 * Unified IPC contract for `audio:spectrum`:
 * Rust WASAPI `audio_viz` emits integer bands in `[0..100]`.
 * Always normalize into `[0.0..1.0]` floats here so every consumer (Desktop Widget,
 * Dynamic Island, future visualizers) shares the exact same unit with zero 100x drift.
 */
export function listenAudioSpectrum(cb: (bandsNormalized: number[]) => void): Promise<UnlistenFn> {
  return safeListen<number[]>("audio:spectrum", (raw) => {
    if (!Array.isArray(raw) || !raw.length) return;
    cb(raw.map((v) => Math.max(0, Math.min(1, Number(v || 0) / 100))));
  });
}

// High-level window & dock commands
export function syncDockGeometry(
  height: number,
  pos: DockPos,
  mini: boolean,
  width?: number,
  monitorIndex = 0,
  widthMode: DockWidthMode = "compact",
  pinnedBar = false
): Promise<void> {
  return safeInvoke("sync_dock_geometry", {
    height,
    pos,
    mini,
    width: width ?? null,
    monitorIndex,
    widthMode,
    pinnedBar,
  });
}

export function setHideTaskbarOnly(hidden: boolean): Promise<void> {
  return safeInvoke("set_hide_taskbar_only", { hidden });
}

export function setDockOff(off: boolean, pos: DockPos, monitorIndex = 0): Promise<void> {
  return safeInvoke("set_dock_off", { off, pos, monitorIndex });
}

export function setDockEcoMode(eco: boolean): Promise<void> {
  return safeInvoke("set_dock_eco_mode", { eco });
}

export function listMonitors(): Promise<MonitorInfo[] | undefined> {
  return safeInvoke<MonitorInfo[]>("list_monitors");
}

export function setReplaceTaskbar(
  enabled: boolean,
  pos: DockPos,
  height: number,
  monitorIndex = 0
): Promise<void> {
  return safeInvoke("set_replace_taskbar", { enabled, pos, height, monitorIndex });
}

export function setFullscreenAutoHide(enabled: boolean): Promise<void> {
  return safeInvoke("set_fullscreen_auto_hide", { enabled });
}

export function setAdaptiveGlass(enabled: boolean): Promise<void> {
  return safeInvoke("set_adaptive_glass", { enabled });
}

export function setAudioVisualizer(enabled: boolean): Promise<void> {
  return safeInvoke("set_audio_visualizer", { enabled });
}

export function setActiveWidgets(flags: {
  sysinfo: boolean;
  media: boolean;
  volume: boolean;
  clipboard: boolean;
  clock: boolean;
}): Promise<void> {
  return safeInvoke("set_active_widgets", flags);
}

export function getWallpaperAccent(): Promise<string | undefined> {
  return safeInvoke<string>("get_wallpaper_accent");
}

export function restoreSystemTaskbar(): Promise<void> {
  return safeInvoke("restore_system_taskbar");
}

export function getDockApps(): Promise<DockAppEntry[] | undefined> {
  return safeInvoke<DockAppEntry[]>("get_dock_apps");
}

export async function activateApp(
  hwnd: number | null,
  path: string,
  forceFocus = false
): Promise<string | null> {
  if (!isTauri()) return null;
  try {
    await invoke("activate_app", { hwnd, path, forceFocus });
    return null;
  } catch (err) {
    return typeof err === "string" ? err : String(err ?? "Không thể kích hoạt ứng dụng");
  }
}

export async function launchAppAsAdmin(path: string): Promise<string | null> {
  if (!isTauri()) return null;
  try {
    await invoke("launch_app_as_admin", { path });
    return null;
  } catch (err) {
    return typeof err === "string" ? err : String(err ?? "Không thể mở với quyền Admin");
  }
}

export function pinApp(name: string, path: string): Promise<DockAppEntry[] | undefined> {
  return safeInvoke<DockAppEntry[]>("pin_app", { name, path });
}

export function unpinApp(id: string): Promise<DockAppEntry[] | undefined> {
  return safeInvoke<DockAppEntry[]>("unpin_app", { id });
}

export function reorderPinnedApps(ids: string[]): Promise<DockAppEntry[] | undefined> {
  return safeInvoke<DockAppEntry[]>("reorder_pinned_apps", { ids });
}

export function listInstalledApps(forceRefresh = false): Promise<InstalledAppEntry[] | undefined> {
  return safeInvoke<InstalledAppEntry[]>("list_installed_apps", { forceRefresh });
}

export function setHideShortcutArrow(hide: boolean): Promise<void> {
  return safeInvoke("set_hide_shortcut_arrow", { hide });
}

export interface MediaQueueItem {
  id: string;
  title: string;
  artist?: string;
  duration?: string;
  thumb?: string;
  url?: string;
  active?: boolean;
  index: number;
  kind?: string;
}

export interface MediaQueuePayload {
  clientId?: number;
  tabId?: number;
  windowId?: number;
  browser?: string;
  site?: string;
  tabUrl?: string;
  items: MediaQueueItem[];
}

export interface MediaSessionSummary {
  id: string;
  sourceApp: string;
  title: string;
  artist: string;
  playing: boolean;
  active: boolean;
}

export function getMediaState(): Promise<MediaState | undefined> {
  return safeInvoke<MediaState>("get_media_state");
}

export function mediaControl(cmd: "toggle" | "next" | "prev" | "seek", seekSecs?: number): Promise<void> {
  return safeInvoke("media_control", { cmd, seekSecs: seekSecs ?? null });
}

export function getMediaQueue(): Promise<MediaQueuePayload | null> {
  return safeInvoke<MediaQueuePayload | null>("get_media_queue").then((v) => v ?? null);
}

export function playMediaQueueItem(params: {
  clientId?: number;
  tabId: number;
  windowId?: number;
  index: number;
  url?: string;
  kind?: string;
  id?: string;
}): Promise<void> {
  return safeInvoke("play_media_queue_item", {
    clientId: params.clientId ?? null,
    tabId: params.tabId,
    windowId: params.windowId ?? null,
    index: params.index,
    url: params.url ?? null,
    kind: params.kind ?? null,
    id: params.id ?? null,
  });
}

export function listMediaSessions(): Promise<MediaSessionSummary[]> {
  return safeInvoke<MediaSessionSummary[]>("list_media_sessions").then((v) => v ?? []);
}

export function switchMediaSession(sourceAppId: string): Promise<void> {
  return safeInvoke("switch_media_session", { sourceAppId });
}

export function getAudioState(): Promise<AudioState | undefined> {
  return safeInvoke<AudioState>("get_audio_state");
}

export function setMasterVolume(volume: number): Promise<AudioState | undefined> {
  return safeInvoke<AudioState>("set_master_volume", { volume });
}

export function toggleMute(): Promise<AudioState | undefined> {
  return safeInvoke<AudioState>("toggle_mute");
}

export interface AppAudioSession {
  pid: number;
  name: string;
  volume: number;
  muted: boolean;
}

export function listAudioSessions(): Promise<AppAudioSession[] | undefined> {
  return safeInvoke<AppAudioSession[]>("list_audio_sessions");
}

export function setAppVolume(appName: string, volume: number, muted?: boolean): Promise<void> {
  return safeInvoke("set_app_volume", { appName, volume, muted: muted ?? null });
}

export function getBrightness(): Promise<number | undefined> {
  return safeInvoke<number>("get_brightness");
}

export function setBrightness(percent: number): Promise<number | undefined> {
  return safeInvoke<number>("set_brightness", { percent });
}

export interface MonitorBrightnessInfo {
  id: string;
  name: string;
  isPrimary: boolean;
  brightness: number;
  method: string;
}

export function listBrightnessMonitors(): Promise<MonitorBrightnessInfo[] | undefined> {
  return safeInvoke<MonitorBrightnessInfo[]>("list_brightness_monitors");
}

export function setMonitorBrightness(monitorId: string, percent: number): Promise<number | undefined> {
  return safeInvoke<number>("set_monitor_brightness", { monitorId, percent });
}

export interface WifiNetworkInfo {
  ssid: string;
  signal: number;
  secured: boolean;
  connected: boolean;
  saved: boolean;
  auth: string;
}

export function listWifiNetworks(): Promise<WifiNetworkInfo[] | undefined> {
  return safeInvoke<WifiNetworkInfo[]>("list_wifi_networks");
}

export function connectWifiNetwork(ssid: string, password?: string): Promise<void> {
  return safeInvoke("connect_wifi_network", { ssid, password: password ?? null });
}

export function disconnectWifi(): Promise<void> {
  return safeInvoke("disconnect_wifi");
}

export function syncGlobalHotkeys(bindings: Array<{ combo: string; action: string }>): Promise<void> {
  return safeInvoke("sync_global_hotkeys", { bindings });
}

export interface DockRuntimeState {
  maximized: boolean;
  fullscreen: boolean;
  locked: boolean;
  replaceTaskbarActive: boolean;
  appbarReserved: boolean;
  desktopWidgetActive: boolean;
  isAdmin: boolean;
}

export function getDockRuntimeState(): Promise<DockRuntimeState | undefined> {
  return safeInvoke<DockRuntimeState>("get_dock_runtime_state");
}

export function loadAppState(): Promise<PersistedAppState | undefined> {
  return safeInvoke<PersistedAppState>("load_app_state");
}

export function saveAppState(state: PersistedAppState): Promise<void> {
  return safeInvoke("save_app_state", { state });
}

export function saveMediaFile(kind: "video" | "img", ext: string, bytes: number[]): Promise<string | undefined> {
  return safeInvoke<string>("save_media_file", { kind, ext, bytes });
}

export function setClipboardText(text: string): Promise<void> {
  return safeInvoke("set_clipboard_text", { text });
}

export interface ShelfFileInfo {
  path: string;
  name: string;
  ext: string;
  sizeBytes: number;
  sizeLabel: string;
  isDir: boolean;
  kind: "image" | "video" | "audio" | "archive" | "doc" | "folder" | "file";
  iconDataUrl?: string | null;
  exists: boolean;
}

export function copyFilesToClipboard(paths: string[]): Promise<number | undefined> {
  return safeInvoke<number>("copy_files_to_clipboard", { paths });
}

export function inspectShelfFiles(paths: string[]): Promise<ShelfFileInfo[] | undefined> {
  return safeInvoke<ShelfFileInfo[]>("inspect_shelf_files", { paths });
}

export function revealInExplorer(path: string): Promise<void> {
  return safeInvoke("reveal_in_explorer", { path });
}

export function startFileDrag(paths: string[]): Promise<boolean | undefined> {
  return safeInvoke<boolean>("start_file_drag", { paths });
}

export function sendBrowserCommand(payload: Record<string, unknown>): Promise<void> {
  return safeInvoke("browser_command", { payload });
}

export function executeMacro(macroType: "app" | "url" | "keys", value: string): Promise<void> {
  return safeInvoke("execute_macro", { macroType, value });
}

export function getAutostart(): Promise<boolean | undefined> {
  return safeInvoke<boolean>("get_autostart");
}

export function setAutostart(enabled: boolean): Promise<boolean | undefined> {
  return safeInvoke<boolean>("set_autostart", { enabled });
}

export function toggleLauncherWindow(open?: boolean): Promise<void> {
  return safeInvoke("toggle_launcher_window", { open: open ?? null });
}

export function setDynamicIsland(enabled: boolean, expanded = false, visible?: boolean): Promise<void> {
  return safeInvoke("set_dynamic_island", { enabled, expanded, visible: visible ?? enabled });
}

export function exportBackup(): Promise<string | undefined> {
  return safeInvoke<string>("export_backup");
}

export function importBackup(jsonStr: string): Promise<void> {
  return safeInvoke("import_backup", { jsonStr });
}

export function closeAppWindow(hwnd: number): Promise<void> {
  return safeInvoke("close_app_window", { hwnd });
}

export function minimizeAppWindow(hwnd: number): Promise<void> {
  return safeInvoke("minimize_app_window", { hwnd });
}

export function openFilesWithApp(appPath: string, files: string[]): Promise<void> {
  return safeInvoke("open_files_with_app", { appPath, files });
}

export function getSystemStatus(): Promise<SystemStatus | undefined> {
  return safeInvoke<SystemStatus>("get_system_status");
}

export function openStartMenu(): Promise<void> {
  return safeInvoke("open_start_menu");
}

export function switchInputLanguage(): Promise<void> {
  return safeInvoke("switch_input_language");
}

export function openWifiSettings(): Promise<void> {
  return safeInvoke("open_wifi_settings");
}

export function openTaskManager(): Promise<void> {
  return safeInvoke("open_task_manager");
}

export interface WinNotificationItem {
  id: string;
  app: string;
  primaryId: string;
  tag: string;
  group: string;
  title: string;
  body: string;
  timestampMs: number;
  link?: string | null;
}

export function openNotificationCenter(): Promise<void> {
  return safeInvoke("open_notification_center");
}

export function listWindowsNotifications(): Promise<WinNotificationItem[]> {
  return safeInvoke<WinNotificationItem[]>("list_windows_notifications").then((v) =>
    Array.isArray(v) ? v : []
  );
}

export function dismissWindowsNotification(
  primaryId: string,
  tag: string,
  group: string
): Promise<boolean> {
  return safeInvoke<boolean>("dismiss_windows_notification", { primaryId, tag, group }).then(
    (v) => Boolean(v)
  );
}

export function clearAllWindowsNotifications(primaryIds: string[]): Promise<number> {
  return safeInvoke<number>("clear_all_windows_notifications", { primaryIds }).then((v) =>
    typeof v === "number" ? v : 0
  );
}

export function showNotificationsPopupWindow(
  anchorX: number,
  anchorY: number,
  pos: string
): Promise<void> {
  return safeInvoke("show_notifications_popup", { anchorX, anchorY, pos });
}

export function openTrayOverflow(
  anchorX?: number,
  anchorY?: number,
  pos?: DockPos
): Promise<void> {
  return safeInvoke("open_tray_overflow", {
    anchorX: anchorX ?? null,
    anchorY: anchorY ?? null,
    pos: pos ?? null,
  });
}

export function showAppContextPopup(
  entry: DockAppEntry,
  anchorX: number,
  anchorY: number,
  pos: DockPos
): Promise<void> {
  return safeInvoke("show_app_context_popup", { entry, anchorX, anchorY, pos });
}

export function showFolderPopupWindow(
  folder: AppFolder,
  anchorX: number,
  anchorY: number,
  pos: DockPos
): Promise<void> {
  return safeInvoke("show_folder_popup", { folder, anchorX, anchorY, pos });
}

export function showVolumePopupWindow(
  volume: number,
  muted: boolean,
  brightness: number,
  anchorX: number,
  anchorY: number,
  pos: DockPos
): Promise<void> {
  return safeInvoke("show_volume_popup", { volume, muted, brightness, anchorX, anchorY, pos });
}

export interface TrayIconEntry {
  id: string;
  hwnd: number;
  uid: number;
  callbackMsg: number;
  version: number;
  tooltip: string;
  processName: string;
  iconDataUrl: string | null;
}

export function showSystrayPopupWindow(anchorX: number, anchorY: number, pos: DockPos): Promise<void> {
  return safeInvoke("show_systray_popup", { anchorX, anchorY, pos });
}

export async function invokeSystrayIcon(
  hwnd: number,
  uid: number,
  callbackMsg: number,
  version: number,
  button: "left" | "right" | "double"
): Promise<string | null> {
  if (!isTauri()) return null;
  try {
    await invoke("invoke_systray_icon", { hwnd, uid, callbackMsg, version, button });
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

export function refreshSystrayIcons(): Promise<void> {
  return safeInvoke("refresh_systray_icons");
}

export function showStartMenuPopupWindow(anchorX: number, anchorY: number, pos: DockPos): Promise<void> {
  return safeInvoke("show_start_menu_popup", { anchorX, anchorY, pos });
}

export function showQuickSettingsPopupWindow(
  payload: {
    online: boolean;
    layout: string;
    volume: number;
    muted: boolean;
    brightness: number;
    ecoMode: boolean;
    dynamicIsland: boolean;
  },
  anchorX: number,
  anchorY: number,
  pos: DockPos
): Promise<void> {
  return safeInvoke("show_quick_settings_popup", { ...payload, anchorX, anchorY, pos });
}

export function importLive2dFolder(): Promise<string | undefined> {
  return safeInvoke<string>("import_live2d_folder");
}

export function openLogsFolder(): Promise<void> {
  return safeInvoke("open_logs_folder");
}

export function getRecentLogs(): Promise<string | undefined> {
  return safeInvoke<string>("get_recent_logs");
}

export function mediaPathUrl(relPath: string): string {
  const encoded = relPath
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  return `http://antiskymedia.localhost/${encoded}`;
}

export function mediaProtocolUrl(filename: string): string {
  return `http://antiskymedia.localhost/${encodeURIComponent(filename)}?t=${Date.now()}`;
}

export function toggleSettingsWindow(open?: boolean): Promise<void> {
  return safeInvoke("toggle_settings_window", { open: open ?? null });
}

export function focusWindowInput(label: string): Promise<void> {
  return safeInvoke("focus_window_input", { label });
}

export function toggleCalendarWindow(
  anchorX: number,
  pos: DockPos,
  open?: boolean,
  anchorY = 0
): Promise<void> {
  return safeInvoke("toggle_calendar_window", { anchorX, anchorY, pos, open: open ?? null });
}

export function showTabPreview(payload: TabPreviewPayload, pos: DockPos): Promise<void> {
  return safeInvoke("show_tab_preview", {
    tabId: payload.tabId ?? null,
    title: payload.title,
    url: payload.url,
    color: payload.color,
    previewDataUrl: payload.previewDataUrl ?? null,
    anchorX: payload.x,
    anchorY: payload.y,
    pos,
  });
}

export function showWindowPreview(
  hwnd: number,
  title: string,
  anchorX: number,
  anchorY: number,
  pos: DockPos
): Promise<void> {
  return safeInvoke("show_window_preview", {
    hwnd,
    title,
    anchorX,
    anchorY,
    pos,
  });
}

export function showMultiWindowPreview(
  windows: Array<{ hwnd: number; title: string; active: boolean }>,
  anchorX: number,
  anchorY: number,
  pos: DockPos
): Promise<void> {
  return safeInvoke("show_multi_window_preview", {
    windows,
    anchorX,
    anchorY,
    pos,
  });
}

export function hideTabPreview(): Promise<void> {
  return safeInvoke("hide_tab_preview");
}

export function pushNotification(payload: NotificationPayload, _pos: DockPos): Promise<void> {
  return safeEmit("island:alert", {
    id: `noti_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: payload.title,
    body: payload.body,
    urgency: "info",
  });
}

export function applyBlurEffect(enabled: boolean, theme: string): Promise<void> {
  return safeInvoke("apply_blur_effect", { enabled, theme });
}

export function startScreenshotSnip(): Promise<void> {
  return safeInvoke("start_screenshot_snip");
}

export interface BluetoothBatteryItem {
  name: string;
  battery: number;
  connected: boolean;
}

export function ocrImageBase64(pngBase64: string): Promise<string> {
  return safeInvoke<string>("ocr_image_base64", { pngBase64 }).then((v) => v ?? "");
}

export function getBluetoothBatteries(): Promise<BluetoothBatteryItem[]> {
  return safeInvoke<BluetoothBatteryItem[]>("get_bluetooth_batteries").then((v) => v ?? []);
}

export function toggleShowDesktopSmart(dockMonitorOnly = false): Promise<string> {
  return safeInvoke<string>("toggle_show_desktop_smart", { dockMonitorOnly }).then((v) => v ?? "noop");
}

export function cycleOpenWindows(direction: number): Promise<boolean> {
  return safeInvoke<boolean>("cycle_open_windows", { direction }).then((v) => Boolean(v));
}

export function startColorPicker(): Promise<void> {
  return safeInvoke("start_color_picker");
}

export function areDesktopIconsVisible(): Promise<boolean> {
  return safeInvoke<boolean>("are_desktop_icons_visible").then((v) => v !== false);
}

export function toggleDesktopIcons(show?: boolean): Promise<boolean> {
  return safeInvoke<boolean>("toggle_desktop_icons", { show: show ?? null }).then((v) => Boolean(v));
}

export function syncDesktopWidget(
  enabled: boolean,
  pos: string,
  interactive = false,
  allMonitors = false
): Promise<void> {
  return safeInvoke("sync_desktop_widget", { enabled, pos, interactive, allMonitors });
}

export interface WallpaperMediaItem {
  path: string;
  name: string;
  kind: "image" | "video";
  url: string;
  cacheKey: string;
}

export function pickWallpaperFolder(): Promise<string | null> {
  return safeInvoke<string | null>("pick_wallpaper_folder").then((v) => v ?? null);
}

export function listWallpaperFolderMedia(folderPath: string): Promise<WallpaperMediaItem[]> {
  return safeInvoke<WallpaperMediaItem[]>("list_wallpaper_folder_media", { folderPath }).then(
    (v) => v ?? []
  );
}

export function getDesktopLuminance(rx?: number, ry?: number, rw?: number, rh?: number): Promise<number> {
  return safeInvoke<number>("get_desktop_luminance", {
    rx: rx ?? null,
    ry: ry ?? null,
    rw: rw ?? null,
    rh: rh ?? null,
  }).then((v) => (typeof v === "number" ? v : 40));
}

export function isRunningAsAdmin(): Promise<boolean> {
  return safeInvoke<boolean>("is_running_as_admin").then((v) => Boolean(v));
}

export async function restartAsAdmin(): Promise<string | null> {
  if (!isTauri()) return null;
  try {
    await invoke("restart_as_admin");
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

export function quitDockApp(): Promise<void> {
  return safeInvoke("quit_dock_app");
}

export function broadcastSettings(settings: DockSettings): Promise<void> {
  return safeEmit("settings:sync", settings);
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseUrl: string;
  downloadUrl: string | null;
  assetName: string | null;
  notes: string;
  publishedAt: string;
  message: string;
}

export function checkGithubUpdate(repo?: string): Promise<UpdateCheckResult | undefined> {
  return safeInvoke<UpdateCheckResult>("check_github_update", { repo: repo || null });
}

export function installGithubUpdate(downloadUrl: string, assetName: string): Promise<void> {
  return safeInvoke("install_github_update", { downloadUrl, assetName });
}

// antiSky dock pro 2 — Audio Output, Quick Settings, Weather & Media Popups
export function listAudioOutputDevices(): Promise<AudioOutputDevice[] | undefined> {
  return safeInvoke<AudioOutputDevice[]>("list_audio_output_devices");
}

export function setDefaultAudioOutput(deviceId: string): Promise<AudioOutputDevice[] | undefined> {
  return safeInvoke<AudioOutputDevice[]>("set_default_audio_output", { deviceId });
}

export function openSoundSettings(): Promise<void> {
  return safeInvoke("open_sound_settings");
}

export function getQuickToggles(): Promise<QuickTogglesState | undefined> {
  return safeInvoke<QuickTogglesState>("get_quick_toggles");
}

export function openQuickSettingUri(key: string): Promise<void> {
  return safeInvoke("open_quick_setting_uri", { key });
}

export function openRecycleBin(): Promise<void> {
  return safeInvoke("open_recycle_bin");
}

export function listSystrayIconsInline(): Promise<TrayIconEntry[] | undefined> {
  return safeInvoke<TrayIconEntry[]>("list_systray_icons_inline");
}

export function showWeatherPopupWindow(
  weather: WeatherForecastPayload,
  anchorX: number,
  anchorY: number,
  pos: DockPos
): Promise<void> {
  return safeInvoke("show_weather_popup", { weather, anchorX, anchorY, pos });
}

export function showAgyQuotaPopupWindow(
  quota: AntigravityQuotaPayload,
  anchorX: number,
  anchorY: number,
  pos: DockPos
): Promise<void> {
  return safeInvoke("show_agy_quota_popup", { quota, anchorX, anchorY, pos });
}

export async function getAntigravityQuota(): Promise<AntigravityQuotaPayload | null> {
  return (await safeInvoke<AntigravityQuotaPayload>("get_antigravity_quota")) ?? null;
}

export function showMediaPopupWindow(
  media: MediaState,
  anchorX: number,
  anchorY: number,
  pos: DockPos
): Promise<void> {
  return safeInvoke("show_media_popup", { media, anchorX, anchorY, pos });
}

export interface DockHitRect {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
}

export function setDockHitRegions(rects: DockHitRect[], viewportW?: number): Promise<void> {
  return safeInvoke("set_dock_hit_regions", {
    rects,
    viewportW: typeof viewportW === "number" && viewportW > 0 ? viewportW : null,
  });
}

export interface DesktopRegionColor {
  r: number;
  g: number;
  b: number;
  lum: number;
}

export interface WallpaperImagePayload {
  key: string;
  dataUrl: string;
}

export function getCurrentWallpaperDataUrl(): Promise<WallpaperImagePayload | undefined> {
  return safeInvoke<WallpaperImagePayload>("get_current_wallpaper_data_url");
}

export function loadDepthMaskCache(key: string): Promise<string | undefined> {
  return safeInvoke<string>("load_depth_mask_cache", { key });
}

export interface AiDepthJob {
  key: string;
  dataUrl: string;
  mode: "fast" | "refined" | "pro";
  lowEnd: boolean;
  forLiveWidget: boolean;
}

export function requestAiDepthJob(job: AiDepthJob): Promise<void> {
  return safeInvoke("request_ai_depth_job", { job });
}

export function aiWorkerReady(): Promise<void> {
  return safeInvoke("ai_worker_ready");
}

export function aiWorkerJobDone(key: string, ok: boolean, method: string): Promise<void> {
  return safeInvoke("ai_worker_job_done", { key, ok, method });
}

export function saveDepthMaskCache(key: string, dataUrl: string): Promise<void> {
  return safeInvoke("save_depth_mask_cache", { key, dataUrl });
}

export interface SteamGameEntry {
  appId: string;
  name: string;
  launchUri: string;
}

export interface ScreenTimeAppEntry {
  app: string;
  seconds: number;
}

export interface ScreenTimeReport {
  totalSeconds: number;
  apps: ScreenTimeAppEntry[];
}

export interface DevToolStatusItem {
  name: string;
  installed: boolean;
  detail: string;
}

export interface DevStatusReport {
  tools: DevToolStatusItem[];
  githubUser: string | null;
}

export function listSteamGames(): Promise<SteamGameEntry[]> {
  return safeInvoke<SteamGameEntry[]>("list_steam_games").then((v) => v ?? []);
}

export function getScreenTimeToday(): Promise<ScreenTimeReport | undefined> {
  return safeInvoke<ScreenTimeReport>("get_screen_time_today");
}

export function getDevToolsStatus(): Promise<DevStatusReport | undefined> {
  return safeInvoke<DevStatusReport>("get_dev_tools_status");
}

export interface DiagnosticsReport {
  appVersion: string;
  osLabel: string;
  isWin11: boolean;
  runningAsAdmin: boolean;
  replaceTaskbarEnabled: boolean;
  appbarRegistered: boolean;
  workareaReserved: boolean;
  taskbarHidden: boolean;
  audioVizOn: boolean;
  audioVizDevice: string;
  dynamicIslandOn: boolean;
  desktopWidgetOn: boolean;
  selfHealCount: number;
  processRamMb: number;
  powerSummary: string;
  monitorSummary: string;
  workareaSummary: string;
  activeWindows: string[];
}

export function getDiagnosticsReport(): Promise<DiagnosticsReport | undefined> {
  return safeInvoke<DiagnosticsReport>("get_diagnostics_report");
}

export function reclaimIdleMemory(): Promise<number | undefined> {
  return safeInvoke<number>("reclaim_idle_memory");
}

export function getDesktopRegionColor(
  rx?: number,
  ry?: number,
  rw?: number,
  rh?: number,
  monitorIndex?: number
): Promise<DesktopRegionColor> {
  return safeInvoke<DesktopRegionColor>("get_desktop_region_color", {
    rx: rx ?? null,
    ry: ry ?? null,
    rw: rw ?? null,
    rh: rh ?? null,
    monitorIndex: typeof monitorIndex === "number" && monitorIndex >= 0 ? monitorIndex : null,
  }).then((v) => v ?? { r: 18, g: 22, b: 32, lum: 22 });
}
