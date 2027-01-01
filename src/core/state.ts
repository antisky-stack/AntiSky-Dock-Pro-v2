export type LayoutMode = "full" | "row" | "mini";
export type ThemeMode =
  | "night"
  | "light"
  | "graphite"
  | "aurora"
  | "dark-glass"
  | "catppuccin"
  | "frost";
export type DockPos = "top" | "bottom" | "left" | "right";
export type BackdropMode = "live" | "wallpaper" | "solid";
export type AutoHideMode = "off" | "mini" | "line" | "intellihide";
export type DockWidthMode = "compact" | "wide" | "full";
export type RightActionId = "notif" | "qs" | "taskmgr" | "settings";
export const DEFAULT_RIGHT_ACTIONS: RightActionId[] = ["notif", "qs", "taskmgr", "settings"];

export type WidgetId =
  | "mc"
  | "clk"
  | "apps"
  | "tabs"
  | "np"
  | "sc"
  | "wscn"
  | "wsys"
  | "wwx"
  | "wvol"
  | "wclip";

export interface WidgetLayoutItem {
  id: WidgetId;
  order: number;
  col: number; // 1..12 explicit grid column start (Horizontal profile)
  row: number; // 1..4 explicit grid row start (Horizontal profile)
  colSpan: number; // 1..12 in horizontal Bento Grid
  rowSpan: number; // 1..2 in horizontal Bento Grid
  minHeight?: number;
}

export interface VerticalWidgetItem {
  id: WidgetId;
  order: number;
  spanFull: boolean; // spans 2 cols when verticalWidth >= 410
  heightPx: number; // explicit height in vertical sidebar (64..340)
}

export interface AppFolderEntry {
  id: string;
  name: string;
  path: string;
  iconDataUrl?: string | null;
  hwnd?: number | null;
  running?: boolean;
  active?: boolean;
}

export interface AppFolder {
  id: string;
  name: string;
  color?: string;
  showNames?: boolean;
  apps: AppFolderEntry[];
}

export type DesktopWidgetTheme =
  | "aurora"
  | "ring"
  | "corner"
  | "stack"
  | "ribbon"
  | "edge"
  | "depth"
  | "frame"
  | "flip"
  | "vertical"
  | "dial"
  | "hud"
  | "polaroid"
  | "film"
  | "ripple"
  | "collage";

export interface DesktopWidgetThemePreset {
  scale?: number;
  posX?: number;
  posY?: number;
  opacity?: number;
  clockColor?: "auto" | "smart" | "light" | "dark";
  clockCustomColor?: string;
  accent?: string;
  depthEffect?: boolean;
  depthTol?: number;
  mediaFolder?: string;
  selectedMedia?: string[];
}

export type DesktopWidgetImageDepthMode = "auto" | "manual" | "sky" | "off";
export type DesktopWidgetDepthAiMode = "fast" | "refined" | "pro";

export type VisualizerModuleStyle =
  | "theme"
  | "aurora"
  | "bars"
  | "mirror"
  | "ring"
  | "orb"
  | "corner"
  | "stack"
  | "ribbon"
  | "edge"
  | "dots"
  | "off";

export type VisualizerModulePos = "bottom" | "center" | "top";

export type MusicModuleStyle =
  | "full"
  | "compact"
  | "glass"
  | "vinyl"
  | "minimal"
  | "auto-hide"
  | "off";

export type MusicModulePos = "bottom" | "top" | "bottom-left" | "bottom-right";

export interface ClockModules {
  showClock: boolean;
  clock24h: boolean;
  showSeconds: boolean;
  showDate: boolean;
  dateFormat: "vi" | "en" | "short";
  visualizerStyle: VisualizerModuleStyle;
  visualizerPos?: VisualizerModulePos;
  musicStyle: MusicModuleStyle;
  musicPos?: MusicModulePos;
  osdPosition: "top-right" | "top-left" | "bottom-right" | "bottom-left";
  osdShowCpu: boolean;
  osdShowGpu: boolean;
  osdShowRam: boolean;
}

export const DEFAULT_CLOCK_MODULES: ClockModules = {
  showClock: true,
  clock24h: true,
  showSeconds: false,
  showDate: true,
  dateFormat: "vi",
  visualizerStyle: "theme",
  visualizerPos: "bottom",
  musicStyle: "full",
  musicPos: "bottom",
  osdPosition: "top-right",
  osdShowCpu: true,
  osdShowGpu: true,
  osdShowRam: true,
};

export interface CustomWidgetTheme {
  id: string;
  name: string;
  baseTheme: DesktopWidgetTheme;
  modules: ClockModules;
  mediaPath?: string;
  mediaKind?: "image" | "video";
  scale?: number;
  textScale?: number;
  bassScale?: number;
  barWidth?: number;
  posX?: number;
  posY?: number;
  accent?: string;
  clockCustomColor?: string;
  showMusic?: boolean;
  showSys?: boolean;
}

export interface DesktopWidgetImageDepthOverride {
  mode: DesktopWidgetImageDepthMode;
  tol?: number;
  updatedAt?: number;
}

export type LayoutPresetId = "minimal" | "pro" | "dashboard";

export interface DockSettings {
  schemaVersion: number;
  layout: LayoutMode;
  th: ThemeMode;
  pos: DockPos;
  widthMode: DockWidthMode;
  verticalWidth: number;
  rowHeight: number;
  size: number;
  dockPad?: number;
  iconPad?: number;
  dockOffset?: number;
  iconRadius: number;
  mag: number;
  col: boolean;
  off: boolean;
  showClock: boolean;
  showTabs: boolean;
  sc: boolean;
  np: boolean;
  mc: boolean;
  auto: boolean; // deprecated v1 flag, always kept in sync with autoHideMode !== "off"
  autoHideMode: AutoHideMode;
  autoHideDelay: number;
  wsys: boolean;
  wwx: boolean;
  wvol: boolean;
  wclip: boolean;
  wscn: boolean;
  lg: boolean;
  blur: number;
  backdropMode?: BackdropMode;
  dynamicWallpaperAccent: boolean;
  autoThemeByWallpaper?: boolean;
  wallpaperAccentHex?: string;
  adaptiveGlass: boolean;
  audioVisualizer: boolean;
  customCss: string;
  appFolders: AppFolder[];
  hideTaskbarOnly: boolean;
  replaceTaskbar: boolean;
  pinnedBar: boolean;
  autoHideFullscreen: boolean;
  showDesktopDockMonitorOnly?: boolean;
  autoHideOnSwitch: boolean;
  autoCheckUpdate: boolean;
  lastSeenVersion?: string;
  lastUpdateNotes?: string;
  pro2Bar?: boolean;
  pro2UnifiedBar?: boolean;
  dockShowWeather?: boolean;
  dockShowSys?: boolean;
  dockShowAgyQuota?: boolean;
  rightActions?: RightActionId[];
  dockBgColor?: string;
  dockOpacity?: number;
  desktopWidget?: boolean;
  desktopWidgetTheme?: DesktopWidgetTheme;
  desktopWidgetThemeBg?: boolean;
  desktopWidgetClockColor?: "auto" | "smart" | "light" | "dark";
  desktopWidgetClockCustomColor?: string;
  desktopWidgetAccent?: string;
  desktopWidgetAvoidDock?: boolean;
  desktopWidgetDepthEffect?: boolean;
  desktopWidgetDepthAiMode?: DesktopWidgetDepthAiMode;
  desktopWidgetTextScale?: number;
  desktopWidgetBassScale?: number;
  desktopWidgetBarWidth?: number;
  desktopWidgetPosX?: number;
  desktopWidgetPosY?: number;
  desktopWidgetDepthTol?: number;
  desktopWidgetDepthX?: number;
  desktopWidgetDepthY?: number;
  desktopWidgetPos?: "center" | "top-center" | "top-left" | "top-right";
  desktopWidgetScale?: number;
  desktopWidgetOpacity?: number;
  desktopWidgetShowMusic?: boolean;
  desktopWidgetShowSys?: boolean;
  desktopWidgetMediaMode?: "wallpaper" | "folder";
  desktopWidgetMediaFolder?: string;
  desktopWidgetMediaFolders?: Record<number, string>;
  desktopWidgetAllMonitors?: boolean;
  desktopWidgetVideoLoops?: number;
  desktopWidgetSlideSec?: number;
  desktopWidgetShuffle?: boolean;
  desktopWidgetVideoMuted?: boolean;
  desktopWidgetSmartPause?: boolean;
  desktopWidgetFpsCap?: 30 | 60;
  desktopWidgetAutoRotateTheme?: boolean;
  desktopWidgetOnlyMappedMedia?: boolean;
  desktopWidgetThemePresets?: Partial<Record<DesktopWidgetTheme, DesktopWidgetThemePreset>>;
  desktopWidgetMediaThemeMap?: Record<string, DesktopWidgetTheme>;
  desktopWidgetExcludedMedia?: string[];
  desktopWidgetImageDepth?: Record<string, DesktopWidgetImageDepthOverride>;
  desktopWidgetModules?: Partial<ClockModules>;
  desktopWidgetCustomThemes?: CustomWidgetTheme[];
  desktopWidgetActiveCustomId?: string;
  desktopWidgetEnabledThemes?: DesktopWidgetTheme[];
  activeProfile?: "work" | "game";
  preGameDesktopWidget?: boolean;
  preGameDynamicIsland?: boolean;
  preGameAudioVisualizer?: boolean;
  geminiApiKey?: string;
  geminiModel?: string;
  geminiModelsList?: string[];
  geminiSystemPrompt?: string;
  miniWidgets: WidgetId[];
  dynamicIsland: boolean;
  dynamicIslandAutoHide: boolean;
  dynamicIslandReportsOnly: boolean;
  nasaniReportAlerts: boolean;
  islandLockKeysHud?: boolean;
  islandBtBatteryHud?: boolean;
  ecoMode: boolean;
  lowEndMode?: boolean;
  hideShortcutArrow?: boolean;
  hideDesktopIcons?: boolean;
  githubRepo: string;
  monitorIndex: number;
  mcSide: "left" | "right";
  widgetLayout: WidgetLayoutItem[];
  verticalLayout: VerticalWidgetItem[];
}

export interface MonitorInfo {
  index: number;
  name: string;
  width: number;
  height: number;
  scale: number;
  isPrimary: boolean;
}

export interface AppItem {
  name: string;
  icon: string;
  color: string;
  running: boolean;
}

export interface AppWindowInfo {
  hwnd: number;
  title: string;
  active: boolean;
}

export interface DockAppEntry {
  id: string;
  name: string;
  path: string;
  iconDataUrl: string | null;
  running: boolean;
  active: boolean;
  pinned: boolean;
  hwnd: number | null;
  windowCount: number;
  title: string;
  badgeCount?: number;
  windows?: AppWindowInfo[];
}

export interface SystemStatus {
  online: boolean;
  layout: string;
}

export interface InstalledAppEntry {
  name: string;
  path: string;
  iconDataUrl: string | null;
}

export interface MediaState {
  hasSession: boolean;
  title: string;
  artist: string;
  sourceApp?: string;
  playing: boolean;
  position: number;
  duration: number;
  coverDataUrl: string | null;
}

export interface AudioOutputDevice {
  id: string;
  name: string;
  isDefault: boolean;
}

export interface QuickTogglesState {
  wifi: boolean;
  bluetooth: boolean;
  airplane: boolean;
  batterySaver: boolean;
  nightLight: boolean;
  hotspot: boolean;
}

export interface AgyQuotaBucket {
  id: string;
  group: string;
  description: string;
  remainingPct: number;
  resetTime: string;
}

export interface AntigravityQuotaPayload {
  available: boolean;
  cliFound: boolean;
  error?: string | null;
  fiveHourPct?: number | null;
  fiveHourReset?: string | null;
  weeklyPct?: number | null;
  weeklyReset?: string | null;
  buckets: AgyQuotaBucket[];
  fetchedAt: number;
  source?: "agy-cli" | "manual";
}

export interface WeatherForecastPayload {
  city: string;
  temp: number;
  condition: string;
  icon: string;
  high: number;
  low: number;
  humidity: number;
  wind: number;
  hourly: Array<{ label: string; icon: string; temp: number }>;
}

export interface AudioState {
  volume: number;
  muted: boolean;
}

export interface SystemStats {
  cpu: number;
  ram: number;
  gpu: number | null;
  temp: number | null;
}

export interface PersistedMediaFrame {
  mode: "char" | "video" | "img" | "yt" | "live2d";
  videoFile: string | null;
  imgFile: string | null;
  yt: string | null;
  live2dUrl?: string | null;
  live2dFile?: string | null;
}

export interface PersistedAppState {
  settings: Partial<DockSettings>;
  calendar: CalendarState;
  mediaFrame: PersistedMediaFrame;
  shortcuts: ShortcutItem[];
  scenes: SceneItem[];
  activeScene: number;
  clips: ClipItem[];
}

export interface TabItem {
  id?: number;
  windowId?: number;
  clientId?: number;
  browser?: string;
  title: string;
  url: string;
  color: string;
  favIconUrl?: string | null;
  active?: boolean;
  previewDataUrl?: string | null;
}

export interface TrackItem {
  title: string;
  artist: string;
  duration: number;
  colors: [string, string];
}

export type MacroType = "app" | "url" | "keys";

export interface ShortcutItem {
  label: string;
  combo: string;
  action: string | null;
  hidden?: boolean;
  macroType?: MacroType;
  macroValue?: string;
}

export interface SceneItem {
  n: string;
  i: string;
  cfg: Partial<DockSettings>;
  apps: string[];
}

export interface ReminderItem {
  id: number;
  date: string;
  time: string;
  text: string;
  fired: boolean;
}

export interface ClipItem {
  t: string;
  pin: boolean;
  kind?: "text" | "color" | "files" | "image";
  color?: string;
  files?: string[];
  imageDataUrl?: string;
}

export interface TodoItem {
  id: number;
  text: string;
  done: boolean;
}

export interface CalendarState {
  notes: Record<string, string[]>;
  rem: ReminderItem[];
  todos?: TodoItem[];
}

export interface TabPreviewPayload {
  tabId?: number | null;
  title: string;
  url: string;
  color: string;
  previewDataUrl?: string | null;
  x: number;
  y: number;
}

export interface NotificationPayload {
  title: string;
  body: string;
}

export function normalizeRightActions(raw?: unknown): RightActionId[] {
  if (!Array.isArray(raw)) return [...DEFAULT_RIGHT_ACTIONS];
  const valid = new Set<RightActionId>(DEFAULT_RIGHT_ACTIONS);
  const out: RightActionId[] = [];
  for (const item of raw) {
    if (typeof item === "string" && valid.has(item as RightActionId) && !out.includes(item as RightActionId)) {
      out.push(item as RightActionId);
    }
  }
  return out;
}

export const DEFAULT_SETTINGS: DockSettings = {
  schemaVersion: 2,
  layout: "full",
  th: "night",
  pos: "bottom",
  widthMode: "compact",
  verticalWidth: 310,
  rowHeight: 92,
  size: 42,
  dockPad: 10,
  iconPad: 4,
  iconRadius: 22,
  mag: 1.55,
  col: false,
  off: false,
  showClock: true,
  showTabs: true,
  sc: true,
  np: true,
  mc: true,
  auto: false,
  autoHideMode: "off",
  autoHideDelay: 6,
  wsys: true,
  wwx: true,
  wvol: true,
  wclip: true,
  wscn: true,
  lg: false,
  blur: 20,
  dynamicWallpaperAccent: false,
  autoThemeByWallpaper: false,
  wallpaperAccentHex: "",
  adaptiveGlass: false,
  audioVisualizer: true,
  customCss: "",
  appFolders: [],
  hideTaskbarOnly: false,
  replaceTaskbar: false,
  pinnedBar: false,
  autoHideFullscreen: true,
  showDesktopDockMonitorOnly: false,
  autoHideOnSwitch: false,
  autoCheckUpdate: true,
  pro2Bar: true,
  pro2UnifiedBar: true,
  dockShowWeather: true,
  dockShowSys: false,
  dockShowAgyQuota: false,
  rightActions: [...DEFAULT_RIGHT_ACTIONS],
  miniWidgets: ["clk", "apps", "np"],
  dynamicIsland: false,
  dynamicIslandAutoHide: false,
  dynamicIslandReportsOnly: false,
  nasaniReportAlerts: true,
  islandLockKeysHud: true,
  islandBtBatteryHud: true,
  ecoMode: false,
  hideShortcutArrow: true,
  githubRepo: "antisky-stack/AntiSky-Dock-Pro-v2",
  monitorIndex: 0,
  mcSide: "left",
  widgetLayout: [],
  verticalLayout: [],
};

export function migrateSettings(raw?: Partial<DockSettings> | null): DockSettings {
  const merged: DockSettings = {
    ...DEFAULT_SETTINGS,
    ...(raw || {}),
    schemaVersion: 2,
    off: false,
    col: false,
  };

  // Pro 2 is always horizontal (top or bottom)
  if (merged.pos !== "top" && merged.pos !== "bottom") {
    merged.pos = "bottom";
  }

  if (!["off", "mini"].includes(merged.autoHideMode)) {
    merged.autoHideMode = "off";
  }
  merged.auto = merged.autoHideMode !== "off";
  if (merged.autoHideMode === "off") {
    merged.autoHideOnSwitch = false;
  }

  if (!Array.isArray(merged.appFolders)) merged.appFolders = [];
  if (typeof merged.customCss !== "string") merged.customCss = "";
  if (!merged.githubRepo || merged.githubRepo.trim().toLowerCase() === "antisky-stack/antisky-dock") {
    merged.githubRepo = "antisky-stack/AntiSky-Dock-Pro-v2";
  }
  merged.rightActions = normalizeRightActions(raw?.rightActions);
  if (!Array.isArray(merged.widgetLayout)) merged.widgetLayout = [];
  if (!Array.isArray(merged.verticalLayout)) merged.verticalLayout = [];
  return merged;
}

export function isVerticalEdge(pos: DockPos): boolean {
  return pos === "left" || pos === "right";
}

export const INITIAL_SHORTCUTS: ShortcutItem[] = [
  { label: "Tìm nhanh (Spotlight)", combo: "Alt+Space", action: "launcher" },
  { label: "📸 Chụp màn hình (Lightshot + AI)", combo: "Alt+S", action: "snip" },
  { label: "🎮 Chụp & Dịch Game tức thì", combo: "Alt+T", action: "game_translate" },
  { label: "🎮 Bật/tắt Chế độ Game", combo: "Alt+G", action: "profile" },
  { label: "🎨 Chấm mã màu màn hình", combo: "Alt+P", action: "picker" },
  { label: "🎬 Ẩn/hiện Video Player nổi", combo: "Alt+V", action: "video" },
  { label: "🖥️ Ẩn/hiện Icon Desktop", combo: "Alt+D", action: "desktop_icons" },
  { label: "Chuyển cửa sổ (Liquid Glass)", combo: "Alt+W", action: "switcher" },
  { label: "Phát / Dừng nhạc", combo: "Alt+Shift+P", action: "play" },
  { label: "Bài sau", combo: "Alt+ArrowRight", action: "next" },
  { label: "Bài trước", combo: "Alt+ArrowLeft", action: "prev" },
  { label: "Tắt / bật tiếng", combo: "Alt+M", action: "mute" },
  { label: "Mở lịch", combo: "Alt+L", action: "cal" },
];

export function pad(n: number): string {
  return String(n).padStart(2, "0");
}

export function ymd(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] ?? c));
}

let contextMenuGuardBound = false;
export const WP_GLASS_STORAGE_KEY = "antisky.wpGlass";

export function applyWallpaperGlassVar(dataUrl: string | null | undefined): void {
  const root = document.documentElement;
  if (dataUrl && dataUrl.startsWith("data:image/")) {
    root.style.setProperty("--p2-wp-glass", `url("${dataUrl}")`);
  } else {
    root.style.removeProperty("--p2-wp-glass");
  }
}

export function applyThemeTokens(s: DockSettings): void {
  if (!contextMenuGuardBound && typeof window !== "undefined") {
    contextMenuGuardBound = true;
    window.addEventListener("contextmenu", (e) => {
      const t = e.target as HTMLElement | null;
      if (!t?.closest("input, textarea")) {
        e.preventDefault();
      }
    });
    window.addEventListener("storage", (e) => {
      if (e.key === WP_GLASS_STORAGE_KEY) {
        if (document.documentElement.dataset.backdrop === "wallpaper") {
          applyWallpaperGlassVar(e.newValue);
        }
      }
    });
  }
  const root = document.documentElement;
  const backdrop: BackdropMode = s.backdropMode || "live";
  root.dataset.th = s.th;
  root.dataset.pos = s.pos;
  root.dataset.backdrop = backdrop;
  root.dataset.orient = isVerticalEdge(s.pos) ? "vertical" : "horizontal";
  root.classList.toggle("lg", s.lg);
  root.classList.toggle("adaptive-glass", Boolean(s.adaptiveGlass));
  root.classList.toggle("low-end", Boolean(s.lowEndMode));
  root.style.setProperty("--lb", `${s.blur}px`);
  root.style.setProperty("--p2-blur", `${Math.max(0, Math.min(40, s.blur ?? 28))}px`);
  if (backdrop === "wallpaper") {
    try {
      applyWallpaperGlassVar(localStorage.getItem(WP_GLASS_STORAGE_KEY));
    } catch {
      /* ignore storage errors */
    }
  } else {
    root.style.removeProperty("--p2-wp-glass");
  }
  const alpha = Math.max(0.15, Math.min(0.96, (s.dockOpacity ?? 56) / 100));
  root.style.setProperty("--p2-alpha", String(alpha));
  root.style.setProperty("--p2-alpha-top", String(Math.max(0.1, alpha - 0.1)));
  if (s.dockBgColor && /^#[0-9a-f]{6}$/i.test(s.dockBgColor)) {
    const r = parseInt(s.dockBgColor.slice(1, 3), 16);
    const g = parseInt(s.dockBgColor.slice(3, 5), 16);
    const b = parseInt(s.dockBgColor.slice(5, 7), 16);
    root.style.setProperty("--p2-bg-rgb", `${r}, ${g}, ${b}`);
  } else {
    root.style.removeProperty("--p2-bg-rgb");
  }

  // Dynamic Wallpaper Accent override
  const hasDynAccent = Boolean(
    s.dynamicWallpaperAccent && s.wallpaperAccentHex && /^#[0-9a-f]{6}$/i.test(s.wallpaperAccentHex)
  );
  root.classList.toggle("dyn-accent", hasDynAccent);
  if (hasDynAccent && s.wallpaperAccentHex) {
    root.style.setProperty("--acc", s.wallpaperAccentHex);
  } else {
    root.style.removeProperty("--acc");
  }

  // Live Custom CSS injection
  let styleEl = document.getElementById("antisky-custom-css") as HTMLStyleElement | null;
  const css = (s.customCss || "").trim();
  if (css) {
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = "antisky-custom-css";
      document.head.appendChild(styleEl);
    }
    if (styleEl.textContent !== css) {
      styleEl.textContent = css;
    }
  } else if (styleEl) {
    styleEl.remove();
  }
}
