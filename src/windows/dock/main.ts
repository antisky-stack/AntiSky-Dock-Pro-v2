import "../../styles/tokens.css";
import "../../styles/pro2.css";
import { Pro2Bar } from "../../components/pro2-bar";

import {
  applyThemeTokens,
  applyWallpaperGlassVar,
  WP_GLASS_STORAGE_KEY,
  type AppFolder,
  type AudioState,
  type CalendarState,
  type DockAppEntry,
  type DockSettings,
  type MediaState,
  type ShortcutItem,
  type SystemStatus,
  type TabItem,
} from "../../core/state";
import { AppStore } from "../../core/store";
import { GeometrySync } from "../../core/geometry-sync";
import {
  activateApp,
  applyBlurEffect,
  broadcastSettings,
  checkGithubUpdate,
  executeMacro,
  getAudioState,
  getBrightness,
  getCurrentWallpaperDataUrl,
  getDesktopLuminance,
  getDockApps,
  getDockRuntimeState,
  getMediaState,
  getSystemStatus,
  getWallpaperAccent,
  hideTabPreview,
  isTauri,
  listInstalledApps,
  mediaControl,
  pinApp,
  pushNotification,
  safeEmit,
  safeListen,
  sendBrowserCommand,
  setActiveWidgets,
  setAdaptiveGlass,
  setAudioVisualizer,
  setDockEcoMode,
  setDockOff,
  setDynamicIsland,
  setFullscreenAutoHide,
  setHideShortcutArrow,
  setHideTaskbarOnly,
  setReplaceTaskbar,
  syncDesktopWidget,
  syncGlobalHotkeys,
  toggleCalendarWindow,
  toggleDesktopIcons,
  toggleLauncherWindow,
  toggleMute,
} from "../../core/tauri-bridge";

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const shell = $("#shell");
const pro2BarEl = $("#pro2-bar");

const store = new AppStore();
let realApps: DockAppEntry[] = [];
let browserTabs: TabItem[] = [];
let browserConnected = false;
let currentAudio: AudioState = { volume: 65, muted: false };

function notify(title: string, body: string): void {
  if (store.settings.ecoMode) return;
  void pushNotification({ title, body }, store.settings.pos);
}

const geo = new GeometrySync({
  getSettings: () => store.settings,
  getShellEl: () => shell,
});

const pro2Bar = new Pro2Bar(pro2BarEl, store, () => {});

function pushHotkeysToOS(): void {
  if (!isTauri()) return;
  const bindings = store.shortcuts
    .filter((s) => !s.hidden && s.combo && s.combo.trim())
    .map((s) => ({ combo: s.combo.trim(), action: s.action || `macro:${s.label}` }));
  void syncGlobalHotkeys(bindings);
}

const ACTIONS: Record<string, () => void> = {
  play: () => void mediaControl("toggle"),
  next: () => void mediaControl("next"),
  prev: () => void mediaControl("prev"),
  mute: () => void toggleMute(),
  cal: () => {
    const r = pro2BarEl.getBoundingClientRect();
    void toggleCalendarWindow(Math.round(r.right - 140), store.settings.pos, undefined, Math.round(r.top));
  },
  launcher: () => void toggleLauncherWindow(),
  switcher: () => {
    void toggleLauncherWindow(true).then(() => {
      window.setTimeout(() => void safeEmit("launcher:open-switcher"), 60);
    });
  },
};

function runShortcutItem(item: ShortcutItem): void {
  if (item.macroType && item.macroValue) {
    void executeMacro(item.macroType, item.macroValue);
    return;
  }
  if (item.action && ACTIONS[item.action]) {
    ACTIONS[item.action]();
  }
}

// Settings sync & native state
let lastOffState = false;
let lastHideTbOnly = false;
let lastReplaceState = false;
let lastReplaceMonIdx: number | null = null;
let lastThemeSent = "";
let lastFsAuto = true;
let lastAdaptiveGlass = false;
let lastAudioViz: boolean | null = null;
let lastWallpaperDyn = false;
let lastAutoThemeByWp = false;
let lastBackdropMode = "";
let wpGlassBuildInFlight = false;
let lastEdgeSent = "";
let lastIslandSig = "";
let lastHideShortcutArrow: boolean | null = null;
let lastHideDesktopIcons: boolean | null = null;
let lastDesktopWidgetSig = "";
let hasHydratedBoot = false;
let pendingSettingsRequest = false;
let hasInitialMaximizedSync = false;
let broadcastTimer = 0;

function scheduleBroadcastSettings(s: DockSettings): void {
  window.clearTimeout(broadcastTimer);
  broadcastTimer = window.setTimeout(() => {
    broadcastTimer = 0;
    void broadcastSettings(s);
  }, 32);
}

function applyMaximizedVisual(maximized: boolean): void {
  const isMax = Boolean(maximized);
  document.documentElement.classList.toggle("has-max-win", isMax && Boolean(store.settings.adaptiveGlass));
  const skipAnim = !hasInitialMaximizedSync || Boolean(store.settings.lowEndMode) || Date.now() < skipMorphUntil;
  hasInitialMaximizedSync = true;
  pro2Bar.animateMaximizedMorph(isMax, skipAnim);
}

async function syncRuntimeStateFromOS(): Promise<void> {
  if (!isTauri()) return;
  const rt = await getDockRuntimeState();
  if (!rt) return;
  applyMaximizedVisual(rt.maximized);
}

function applyAll(fromRemote = false): void {
  const S = store.settings;
  // Always horizontal Pro 2 (top or bottom)
  if (S.pos !== "top" && S.pos !== "bottom") {
    S.pos = "bottom";
  }
  S.pro2Bar = true;

  shell.classList.add("pro2-active");
  shell.style.setProperty("--p2-icon", `${Math.max(32, Math.min(60, S.size || 42))}px`);
  shell.style.setProperty("--p2-pad", `${Math.max(4, Math.min(20, S.dockPad ?? 10))}px`);
  shell.style.setProperty("--p2-icon-pad", `${Math.max(0, Math.min(12, S.iconPad ?? 4))}px`);
  shell.style.setProperty("--p2-offset", `${Math.max(0, Math.min(36, S.dockOffset ?? 10))}px`);
  shell.style.setProperty("--p2-radius", `${S.iconRadius ?? 22}%`);

  applyThemeTokens(S);
  void hideTabPreview();
  pro2Bar.setUnified(Boolean(S.pro2UnifiedBar));
  pro2Bar.renderRightActions(S.rightActions);
  pro2Bar.refreshLeftPill();
  pro2Bar.scheduleHitRegionsSync();

  const isEco = Boolean(S.off || S.ecoMode || S.lowEndMode);
  void setDockEcoMode(isEco);

  const wantIsland = Boolean(S.dynamicIsland) && !S.off;
  const wantIslandAutoHide = Boolean(S.dynamicIslandAutoHide || S.dynamicIslandReportsOnly);
  const islandSig = `${Number(wantIsland)}:${Number(wantIslandAutoHide)}`;
  if (islandSig !== lastIslandSig) {
    lastIslandSig = islandSig;
    void setDynamicIsland(wantIsland, false, wantIsland && !wantIslandAutoHide);
  }

  const wantHideDesktop = Boolean(S.hideDesktopIcons);
  if (wantHideDesktop !== lastHideDesktopIcons) {
    const isInitialBoot = lastHideDesktopIcons === null;
    lastHideDesktopIcons = wantHideDesktop;
    if (wantHideDesktop) {
      void toggleDesktopIcons(false);
      // Re-apply once after Explorer settles on Windows login/reboot
      if (isInitialBoot) {
        window.setTimeout(() => {
          if (store.settings.hideDesktopIcons) void toggleDesktopIcons(false);
        }, 2500);
      }
    } else if (!isInitialBoot) {
      void toggleDesktopIcons(true);
    }
  }

  const wantHideArrow = S.hideShortcutArrow !== false;
  if (wantHideArrow !== lastHideShortcutArrow) {
    const wasInit = lastHideShortcutArrow !== null;
    lastHideShortcutArrow = wantHideArrow;
    void setHideShortcutArrow(wantHideArrow).then(() => {
      if (wasInit) {
        void listInstalledApps(true).then((installed) => {
          if (!installed || !store.settings.appFolders?.length) return;
          const byPath = new Map(installed.map((i) => [i.path.toLowerCase(), i.iconDataUrl]));
          const updated = store.settings.appFolders.map((f) => ({
            ...f,
            apps: f.apps.map((a) => {
              const fresh = byPath.get(a.path.toLowerCase());
              return fresh ? { ...a, iconDataUrl: fresh } : a;
            }),
          }));
          store.patchSettings({ appFolders: updated });
          pro2Bar.setApps(realApps);
          void broadcastSettings(store.settings);
        });
      }
    });
  }

  const backdropMode = S.backdropMode || "live";
  const wantLiveBlur = backdropMode === "live" && S.blur > 0;
  const blurKey = `${S.th}:${backdropMode}:${wantLiveBlur ? 1 : 0}`;
  if (blurKey !== lastThemeSent) {
    lastThemeSent = blurKey;
    void applyBlurEffect(wantLiveBlur, S.th);
  }
  if (backdropMode !== lastBackdropMode) {
    lastBackdropMode = backdropMode;
    if (backdropMode === "wallpaper") {
      void refreshWallpaperGlassSnapshot();
    }
  }
  if (S.off !== lastOffState) {
    lastOffState = S.off;
    void setDockOff(S.off, S.pos, S.monitorIndex);
  }
  if (S.autoHideFullscreen !== lastFsAuto) {
    lastFsAuto = S.autoHideFullscreen;
    void setFullscreenAutoHide(S.autoHideFullscreen);
  }
  if (Boolean(S.adaptiveGlass) !== lastAdaptiveGlass) {
    lastAdaptiveGlass = Boolean(S.adaptiveGlass);
    void setAdaptiveGlass(lastAdaptiveGlass);
  }
  const wantViz = Boolean(S.audioVisualizer) && !S.off && !S.lowEndMode;
  if (wantViz !== lastAudioViz) {
    lastAudioViz = wantViz;
    void setAudioVisualizer(wantViz);
  }
  void setActiveWidgets({
    sysinfo: Boolean(S.dockShowSys || (S.desktopWidget && S.desktopWidgetShowSys)),
    media: true,
    volume: true,
    clipboard: false,
    clock: true,
  });

  if (Boolean(S.dynamicWallpaperAccent) !== lastWallpaperDyn) {
    lastWallpaperDyn = Boolean(S.dynamicWallpaperAccent);
    if (lastWallpaperDyn) void refreshWallpaperAccent();
  }
  if (Boolean(S.autoThemeByWallpaper) !== lastAutoThemeByWp) {
    lastAutoThemeByWp = Boolean(S.autoThemeByWallpaper);
    if (lastAutoThemeByWp) void refreshAutoThemeFromWallpaper();
  }

  const wantHideTb = Boolean(S.hideTaskbarOnly) && !S.off;
  if (wantHideTb !== lastHideTbOnly) {
    lastHideTbOnly = wantHideTb;
    void setHideTaskbarOnly(wantHideTb);
  }

  const edgeUpdated = S.pos !== lastEdgeSent;
  lastEdgeSent = S.pos;

  const wantReplace = Boolean(S.replaceTaskbar) && !S.off;
  const monChanged = wantReplace && lastReplaceMonIdx !== null && lastReplaceMonIdx !== S.monitorIndex;
  const replaceChanged = wantReplace !== lastReplaceState || (wantReplace && edgeUpdated) || monChanged;
  if (replaceChanged) {
    lastReplaceState = wantReplace;
    lastReplaceMonIdx = S.monitorIndex;
    // Serialize geometry sync strictly AFTER setReplaceTaskbar so sync_dock_geometry
    // NEVER races with stale `replace_enabled=false` and wipes out AppBar on Win10/Win11 boot!
    void setReplaceTaskbar(wantReplace, S.pos, 48, S.monitorIndex).then(() => {
      geo.invalidate();
      geo.syncNow(true);
      void syncRuntimeStateFromOS();
    });
  }

  const dwEnabled = Boolean(S.desktopWidget) && !S.off;
  const dwAllMon = Boolean(S.desktopWidgetAllMonitors);
  const dwSig = `${Number(dwEnabled)}:${S.desktopWidgetPos || "center"}:${Number(dwAllMon)}`;
  if (dwSig !== lastDesktopWidgetSig) {
    lastDesktopWidgetSig = dwSig;
    void syncDesktopWidget(dwEnabled, S.desktopWidgetPos || "center", false, dwAllMon);
  }

  if (!replaceChanged) {
    if (edgeUpdated) {
      geo.syncNow(true);
    } else {
      geo.schedule(24);
    }
  }

  if (!fromRemote) {
    scheduleBroadcastSettings(S);
  }
}

async function refreshWallpaperAccent(): Promise<void> {
  if (!isTauri() || !store.settings.dynamicWallpaperAccent) return;
  const hex = await getWallpaperAccent();
  if (hex && hex !== store.settings.wallpaperAccentHex) {
    store.settings.wallpaperAccentHex = hex;
    applyThemeTokens(store.settings);
    scheduleBroadcastSettings(store.settings);
    store.schedulePersist();
  }
}

function applyAutoThemeFromLuminance(lum: number): void {
  if (!store.settings.autoThemeByWallpaper || typeof lum !== "number" || Number.isNaN(lum)) return;
  const cur = store.settings.th;
  const isLight = cur === "frost" || cur === "light";
  let next: DockSettings["th"] | null = null;
  if (lum > 162 && !isLight) {
    next = "frost";
  } else if (lum < 142 && isLight) {
    next = "dark-glass";
  }
  if (next && next !== cur) {
    store.settings.th = next;
    applyThemeTokens(store.settings);
    const backdropMode = store.settings.backdropMode || "live";
    const wantLiveBlur = backdropMode === "live" && store.settings.blur > 0;
    lastThemeSent = `${next}:${backdropMode}:${wantLiveBlur ? 1 : 0}`;
    void applyBlurEffect(wantLiveBlur, next);
    scheduleBroadcastSettings(store.settings);
    store.schedulePersist();
  }
}

async function refreshAutoThemeFromWallpaper(): Promise<void> {
  if (!isTauri() || !store.settings.autoThemeByWallpaper) return;
  const ry = store.settings.pos === "top" ? 0.01 : 0.85;
  const lum = await getDesktopLuminance(0.15, ry, 0.7, 0.14);
  applyAutoThemeFromLuminance(lum);
}

async function refreshWallpaperGlassSnapshot(): Promise<void> {
  if (!isTauri() || (store.settings.backdropMode || "live") !== "wallpaper" || wpGlassBuildInFlight) return;
  wpGlassBuildInFlight = true;
  try {
    const payload = await getCurrentWallpaperDataUrl();
    if (!payload?.dataUrl) return;
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("wp load failed"));
      img.src = payload.dataUrl;
    });
    // Pre-blur onto a tiny 240x135 canvas (<12KB JPEG) so Wallpaper Glass costs ~0% realtime GPU!
    const w = 240;
    const h = 135;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.filter = "blur(14px) saturate(165%)";
    // Slightly overscan by 16px to hide blur edge vignette
    ctx.drawImage(img, -16, -16, w + 32, h + 32);
    const blurredUrl = canvas.toDataURL("image/jpeg", 0.72);
    applyWallpaperGlassVar(blurredUrl);
    try {
      localStorage.setItem(WP_GLASS_STORAGE_KEY, blurredUrl);
    } catch {
      /* ignore quota */
    }
  } catch {
    /* ignore wallpaper decode errors */
  } finally {
    wpGlassBuildInFlight = false;
  }
}

// Event-driven wallpaper accent & Wallpaper Glass snapshot sync (zero idle GDI polling; triggered by Win32 SPI_SETDESKWALLPAPER)
void safeListen("system:wallpaper-changed", () => {
  if (store.settings.off) return;
  if (store.settings.dynamicWallpaperAccent) {
    window.setTimeout(() => void refreshWallpaperAccent(), 300);
  }
  if (store.settings.autoThemeByWallpaper) {
    window.setTimeout(() => void refreshAutoThemeFromWallpaper(), 350);
  }
  if ((store.settings.backdropMode || "live") === "wallpaper") {
    window.setTimeout(() => void refreshWallpaperGlassSnapshot(), 350);
  }
});

void safeListen<number>("desktopwidget:bg-luminance", (lum) => {
  if (store.settings.off || !store.settings.autoThemeByWallpaper) return;
  applyAutoThemeFromLuminance(lum);
});

// Tauri Cross-Window Events
void safeListen<{
  action: "rename" | "color" | "remove-app" | "extract-app" | "reorder-apps" | "delete" | "toggle-names";
  folderId: string;
  name?: string;
  color?: string;
  showNames?: boolean;
  index?: number;
  apps?: AppFolder["apps"];
}>("folder:mutate", (p) => {
  const cur = store.settings.appFolders || [];
  let next = cur;
  if (p.action === "rename" && p.name) {
    next = cur.map((f) => (f.id === p.folderId ? { ...f, name: p.name! } : f));
    notify("✎ Đã đổi tên thư mục", p.name);
  } else if (p.action === "color" && p.color) {
    next = cur.map((f) => (f.id === p.folderId ? { ...f, color: p.color } : f));
  } else if (p.action === "toggle-names" && typeof p.showNames === "boolean") {
    next = cur.map((f) => (f.id === p.folderId ? { ...f, showNames: p.showNames } : f));
  } else if ((p.action === "remove-app" || p.action === "extract-app") && typeof p.index === "number") {
    const targetFolder = cur.find((f) => f.id === p.folderId);
    const extracted = targetFolder?.apps[p.index];
    next = cur
      .map((f) =>
        f.id === p.folderId ? { ...f, apps: f.apps.filter((_, i) => i !== p.index) } : f
      )
      .filter((f) => !(f.id === p.folderId && f.apps.length === 0 && /^Nhóm\s+\d+$/i.test(f.name)));
    if (extracted) {
      if (isTauri() && extracted.path) {
        const alreadyVisible = realApps.some(
          (ra) => ra.path.toLowerCase() === extracted.path.toLowerCase()
        );
        if (!alreadyVisible) {
          void pinApp(extracted.name, extracted.path);
        }
      }
      notify("📤 Đã đưa về thanh Dock", extracted.name);
    }
  } else if (p.action === "reorder-apps" && Array.isArray(p.apps)) {
    next = cur.map((f) => (f.id === p.folderId ? { ...f, apps: p.apps! } : f));
  } else if (p.action === "delete") {
    next = cur.filter((f) => f.id !== p.folderId);
    notify("🗑️ Đã xóa thư mục", "Các ứng dụng gốc đã trở lại thanh Dock");
  }
  store.patchSettings({ appFolders: next });
  pro2Bar.setApps(realApps);
  void broadcastSettings(store.settings);
});

void safeListen<Partial<DockSettings>>("settings:update", (patch) => {
  store.patchSettings(patch);
  applyAll();
});

void safeListen<boolean>("dock:maximized-state", (maximized) => {
  applyMaximizedVisual(maximized);
});

void safeListen<{ paths?: string[] }>("dock:file-drop", (payload) => {
  const paths = Array.isArray(payload.paths) ? payload.paths : [];
  for (const p of paths) {
    const lower = p.toLowerCase();
    if (lower.endsWith(".exe") || lower.endsWith(".lnk")) {
      const base = p.split(/[\\/]/).pop() || "App";
      const name = base.replace(/\.(exe|lnk)$/i, "");
      void pinApp(name, p).then(() => notify("📌 Đã ghim lên Dock", name));
    }
  }
});

void safeListen("dock:restore", async () => {
  store.settings.off = false;
  lastOffState = false;
  await setDockOff(false, store.settings.pos, store.settings.monitorIndex);
  geo.invalidate();
  applyAll(false);
});

void safeListen("dock:safe-reset", () => {
  store.safeResetAllPositionAndLayout();
  geo.invalidate();
  applyAll(false);
  notify("🛡️ Đã khôi phục mặc định", "Vị trí và cấu hình Dock đã được đặt lại an toàn");
});

void safeListen("backup:restored", () => {
  void hydrateAndSync();
  void getDockApps().then((list) => {
    if (list) {
      realApps = list;
      pro2Bar.setApps(list);
    }
  });
  notify("💾 Đã khôi phục bản sao lưu", "Toàn bộ cấu hình đã được nạp lại");
});

void safeListen("taskbar:restored", () => {
  store.patchSettings({ replaceTaskbar: false, hideTaskbarOnly: false, pinnedBar: false });
  lastHideTbOnly = false;
  lastReplaceState = false;
  applyAll();
  notify("🛡️ Đã khôi phục Taskbar", "Windows Taskbar gốc đã được bật lại an toàn");
});

void safeListen("dock:reposition", () => {
  geo.invalidate();
  geo.schedule(60);
  void syncRuntimeStateFromOS();
});

void safeListen("dock:flush-state", () => {
  store.persistNow();
});

void safeListen("dock:force-resync", () => {
  lastThemeSent = "";
  lastReplaceState = false;
  lastReplaceMonIdx = null;
  lastIslandSig = "";
  lastDesktopWidgetSig = "";
  lastAudioViz = null;
  lastAdaptiveGlass = !Boolean(store.settings.adaptiveGlass);
  lastWallpaperDyn = false;
  applyAll(false);
  void syncRuntimeStateFromOS();
  geo.invalidate();
  if (!store.settings.replaceTaskbar) {
    geo.syncNow(true);
  }
  void safeEmit("desktopwidget:refresh-wallpaper");
  notify("🔄 Đã đồng bộ lại", "Dock, AppBar & Desktop Widget đã được làm mới");
});

void safeListen<DockAppEntry[]>("apps:sync", (nextApps) => {
  realApps = nextApps;
  pro2Bar.setApps(nextApps);
});

void safeListen<{ title: string; body: string }>("app:ctx-toast", (p) => notify(p.title, p.body));
void safeListen<MediaState>("media:sync", (m) => pro2Bar.setMedia(m));
void safeListen<AudioState>("audio:sync", (a) => {
  currentAudio = a;
  pro2Bar.setAudio(a);
});
void safeListen<SystemStatus>("status:sync", (st) => pro2Bar.setSystemStatus(st));

// Forward YouTube browser extension tabs to contextmenu & videoplayer
void safeListen<{ tabs?: TabItem[] }>("browser:tabs", (payload) => {
  if (Array.isArray(payload.tabs)) {
    browserConnected = true;
    browserTabs = payload.tabs;
    void safeEmit("tabs:sync", browserTabs);
  }
});

void safeListen<
  | string
  | {
      kind?: "text" | "color" | "files" | "image";
      text?: string;
      color?: string | null;
      files?: string[] | null;
      imageDataUrl?: string | null;
    }
>("clipboard:new", (raw) => {
  const item =
    typeof raw === "string"
      ? { t: raw.trim(), pin: false, kind: "text" as const }
      : {
          t: (raw?.text || "").trim(),
          pin: false,
          kind: raw?.kind || "text",
          ...(raw?.color ? { color: raw.color } : {}),
          ...(Array.isArray(raw?.files) && raw.files.length ? { files: raw.files } : {}),
          ...(raw?.imageDataUrl ? { imageDataUrl: raw.imageDataUrl } : {}),
        };
  if (!item.t) return;
  const dedupKey = item.imageDataUrl
    ? `img:${item.imageDataUrl.slice(-40)}`
    : item.files?.length
      ? `files:${item.files.join("|").toLowerCase()}`
      : item.t;
  const existingIdx = store.clips.findIndex((c) => {
    const k = c.imageDataUrl
      ? `img:${c.imageDataUrl.slice(-40)}`
      : c.files?.length
        ? `files:${c.files.join("|").toLowerCase()}`
        : c.t;
    return k === dedupKey;
  });
  if (existingIdx >= 0) {
    const prev = store.clips.splice(existingIdx, 1)[0];
    item.pin = Boolean(prev.pin);
  }
  store.clips.unshift(item);
  if (store.clips.length > 20) {
    store.clips.length = 20;
  }
  store.schedulePersist();
  void safeEmit("clips:sync", store.clips);
});

void safeListen<CalendarState>("calendar:update", (nextCal) => {
  store.calendar.notes = nextCal.notes;
  store.calendar.rem = nextCal.rem;
  store.schedulePersist();
});

void safeListen<ShortcutItem[]>("shortcuts:update", (nextList) => {
  store.shortcuts.splice(0, store.shortcuts.length, ...nextList);
  pushHotkeysToOS();
  store.schedulePersist();
});

void safeListen<string>("hotkey:fired", (action) => {
  if (ACTIONS[action]) {
    ACTIONS[action]();
    return;
  }
  const found = store.shortcuts.find((s) => s.action === action || `macro:${s.label}` === action);
  if (found) runShortcutItem(found);
});

void safeListen<boolean>("desktop-icons:changed", (vis) => {
  if (typeof vis !== "boolean") return;
  const wantHide = !vis;
  lastHideDesktopIcons = wantHide;
  if (Boolean(store.settings.hideDesktopIcons) !== wantHide) {
    store.patchSettings({ hideDesktopIcons: wantHide });
    void broadcastSettings(store.settings);
  }
});

void safeListen("dock:toggle-profile", () => {
  const S = store.settings;
  const nextMode: "work" | "game" = S.activeProfile === "game" ? "work" : "game";
  const patch: Partial<DockSettings> =
    nextMode === "game"
      ? {
          activeProfile: "game",
          preGameDesktopWidget: Boolean(S.desktopWidget),
          preGameDynamicIsland: Boolean(S.dynamicIsland),
          preGameAudioVisualizer: Boolean(S.audioVisualizer),
          ecoMode: true,
          audioVisualizer: false,
          desktopWidget: false,
          dynamicIsland: false,
        }
      : {
          activeProfile: "work",
          ecoMode: false,
          audioVisualizer: S.preGameAudioVisualizer ?? true,
          desktopWidget: S.preGameDesktopWidget ?? true,
          dynamicIsland: S.preGameDynamicIsland ?? true,
        };
  store.patchSettings(patch);
  applyAll();
  void safeEmit("island:alert", {
    id: `prof_${Date.now()}`,
    title: nextMode === "game" ? "🎮 Chế độ Chơi game (Alt+G)" : "💼 Chế độ Làm việc (Alt+G)",
    body:
      nextMode === "game"
        ? "Đã tắt Widget & hiệu ứng nền"
        : "Đã khôi phục Widget Desktop & Dynamic Island",
    urgency: "info",
  });
});

let skipMorphUntil = 0;

void safeListen<boolean>("dock:fullscreen-state", (fs) => {
  if (!fs) {
    // Snap cleanly without FLIP spring morph right after waking WebView2 from a fullscreen game
    skipMorphUntil = Date.now() + 900;
  }
  const S = store.settings;
  if (!fs && S.desktopWidget && !S.off) {
    window.setTimeout(() => {
      void syncDesktopWidget(
        true,
        S.desktopWidgetPos || "center",
        false,
        Boolean(S.desktopWidgetAllMonitors)
      );
    }, 220);
  }
});

void safeListen("settings:request", () => {
  if (!hasHydratedBoot) {
    pendingSettingsRequest = true;
    return;
  }
  void broadcastSettings(store.settings);
  void safeEmit("shortcuts:sync", store.shortcuts);
  void safeEmit("tabs:sync", browserTabs);
  void safeEmit("clips:sync", store.clips);
});

void safeListen("launcher:opened", () => {
  void broadcastSettings(store.settings);
  void safeEmit("shortcuts:sync", store.shortcuts);
  void safeEmit("tabs:sync", browserTabs);
  void safeEmit("clips:sync", store.clips);
});

void safeListen("calendar:request", () => {
  void broadcastSettings(store.settings);
  void safeEmit("calendar:state", store.calendar);
});

void safeListen<{ cpu?: number; ram?: number }>("sysinfo:sync", (stats) => {
  if (stats && typeof stats.cpu === "number" && typeof stats.ram === "number") {
    pro2Bar.setSysStats(stats.cpu, stats.ram);
  }
});

// Prevent browser default context menu
document.addEventListener("contextmenu", (e) => e.preventDefault());

// Boot
async function hydrateAndSync(): Promise<void> {
  await store.hydrate();
  hasHydratedBoot = true;
  applyAll();
  pushHotkeysToOS();
  if (pendingSettingsRequest) {
    pendingSettingsRequest = false;
    void broadcastSettings(store.settings);
    void safeEmit("shortcuts:sync", store.shortcuts);
  }
  // Query live OS maximized state immediately so post-update / restart while a browser is
  // already maximized NEVER gets stuck in floating home mode!
  void syncRuntimeStateFromOS();

  if (isTauri()) {
    void getDockApps().then((list) => {
      if (list?.length) {
        realApps = list;
        pro2Bar.setApps(list);
      }
    });
  }

  // Re-verify live OS state & re-broadcast hydrated settings to late-booting child windows
  // (desktopwidget / island) without racing against setReplaceTaskbar.
  window.setTimeout(() => {
    void syncRuntimeStateFromOS();
    void broadcastSettings(store.settings);
    pro2Bar.scheduleHitRegionsSync();
  }, 650);
  window.setTimeout(() => {
    void syncRuntimeStateFromOS();
    void broadcastSettings(store.settings);
    if (!store.settings.replaceTaskbar) {
      geo.syncNow(true);
    }
    pro2Bar.scheduleHitRegionsSync();
  }, 1600);
}

geo.attach();
void hydrateAndSync();

if (isTauri()) {
  void sendBrowserCommand({ cmd: "sync" });
  window.setTimeout(() => {
    if (!browserConnected) void sendBrowserCommand({ cmd: "sync" });
  }, 1500);
  void getMediaState().then((m) => {
    if (m) pro2Bar.setMedia(m);
  });
  void getAudioState().then((a) => {
    if (a) {
      currentAudio = a;
      pro2Bar.setAudio(a);
    }
  });
  void getBrightness().then((b) => {
    if (typeof b === "number") pro2Bar.setAudio(currentAudio, b);
  });
  void getSystemStatus().then((st) => {
    if (st) pro2Bar.setSystemStatus(st);
  });
  window.setTimeout(() => {
    if (!store.settings.autoCheckUpdate) return;
    void checkGithubUpdate(store.settings.githubRepo).then((res) => {
      if (res?.hasUpdate) {
        notify(
          `🎉 Có bản cập nhật v${res.latestVersion}`,
          "Mở Cài đặt → Hệ thống để cập nhật 1 chạm từ GitHub"
        );
      }
    });
  }, 8000);
}

// Unused import guard for activateApp if needed by future dock helpers
void activateApp;
