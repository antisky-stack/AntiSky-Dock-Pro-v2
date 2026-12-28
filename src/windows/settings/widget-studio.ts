import {
  DEFAULT_CLOCK_MODULES,
  esc,
  type ClockModules,
  type CustomWidgetTheme,
  type DesktopWidgetTheme,
  type DockSettings,
  type MusicModulePos,
  type MusicModuleStyle,
  type VisualizerModulePos,
  type VisualizerModuleStyle,
} from "../../core/state";
import {
  getCurrentWallpaperDataUrl,
  listWallpaperFolderMedia,
  pickWallpaperFolder,
  type WallpaperMediaItem,
} from "../../core/tauri-bridge";
import {
  isCanvasOverlayMusicStyle,
  MUSIC_STYLE_PRESETS,
  renderModularMusicBar,
  renderModularVisualizer,
  VISUALIZER_PRESETS,
} from "../desktopwidget/module-renderers";
import { showSettingsToast } from "./toast";

export interface WidgetStudioHost {
  getSettings: () => DockSettings;
  patchSettings: (patch: Partial<DockSettings>) => void;
}

type StudioTab = "visualizer" | "music" | "media" | "clock" | "osd";
type MediaFilter = "all" | "image" | "video";

interface QuickCombo {
  id: string;
  label: string;
  desc: string;
  modules: Partial<ClockModules>;
  showMusic?: boolean;
  showSys?: boolean;
}

const QUICK_COMBOS: QuickCombo[] = [
  {
    id: "neon-glass",
    label: "🔥 Neon + Glass",
    desc: "Cột Bass Neon + Liquid Glass Pill",
    modules: { visualizerStyle: "bars", visualizerPos: "bottom", musicStyle: "glass", musicPos: "bottom" },
    showMusic: true,
  },
  {
    id: "vinyl-orb",
    label: "💿 Đĩa Than + Cầu",
    desc: "Quả cầu năng lượng + Đĩa Vinyl xoay",
    modules: { visualizerStyle: "orb", visualizerPos: "center", musicStyle: "vinyl", musicPos: "bottom-left" },
    showMusic: true,
  },
  {
    id: "mirror-min",
    label: "✨ Gương + Tối Giản",
    desc: "Sóng gương đối xứng + Thanh tối giản",
    modules: { visualizerStyle: "mirror", visualizerPos: "bottom", musicStyle: "minimal", musicPos: "bottom" },
    showMusic: true,
  },
  {
    id: "gaming-osd",
    label: "🎮 Gaming OSD",
    desc: "Hạt LED + Tối giản + OSD CPU/GPU/RAM",
    modules: {
      visualizerStyle: "dots",
      visualizerPos: "bottom",
      musicStyle: "minimal",
      musicPos: "bottom-left",
      osdPosition: "top-right",
      osdShowCpu: true,
      osdShowGpu: true,
      osdShowRam: true,
    },
    showMusic: true,
    showSys: true,
  },
];

const VIZ_THUMB_SVG: Record<VisualizerModuleStyle, string> = {
  theme: `<svg viewBox="0 0 64 24"><path d="M4 16 Q16 4 32 14 T60 10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="32" cy="12" r="2.2" fill="currentColor"/></svg>`,
  bars: `<svg viewBox="0 0 64 24"><rect x="6" y="12" width="4" height="10" rx="2" fill="currentColor"/><rect x="14" y="6" width="4" height="16" rx="2" fill="currentColor"/><rect x="22" y="3" width="4" height="19" rx="2" fill="currentColor"/><rect x="30" y="8" width="4" height="14" rx="2" fill="currentColor"/><rect x="38" y="4" width="4" height="18" rx="2" fill="currentColor"/><rect x="46" y="10" width="4" height="12" rx="2" fill="currentColor"/><rect x="54" y="14" width="4" height="8" rx="2" fill="currentColor"/></svg>`,
  mirror: `<svg viewBox="0 0 64 24"><rect x="8" y="9" width="3.5" height="6" rx="1.7" fill="currentColor"/><rect x="16" y="6" width="3.5" height="12" rx="1.7" fill="currentColor"/><rect x="24" y="3" width="3.5" height="18" rx="1.7" fill="currentColor"/><rect x="32" y="5" width="3.5" height="14" rx="1.7" fill="currentColor"/><rect x="40" y="3" width="3.5" height="18" rx="1.7" fill="currentColor"/><rect x="48" y="6" width="3.5" height="12" rx="1.7" fill="currentColor"/><rect x="56" y="9" width="3.5" height="6" rx="1.7" fill="currentColor"/></svg>`,
  aurora: `<svg viewBox="0 0 64 24"><path d="M2 14 C14 4, 24 22, 34 12 C44 2, 52 20, 62 10" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>`,
  ring: `<svg viewBox="0 0 64 24"><circle cx="32" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="6 2.5"/></svg>`,
  orb: `<svg viewBox="0 0 64 24"><circle cx="32" cy="12" r="5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M32 2v3M32 19v3M22 12h3M39 12h3M25 5l2 2M37 17l2 2M39 5l-2 2M27 17l-2 2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`,
  ribbon: `<svg viewBox="0 0 64 24"><path d="M2 10 Q18 3 32 12 T62 9" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M2 14 Q18 7 32 16 T62 13" fill="none" stroke="currentColor" stroke-width="1.4" opacity="0.65"/><path d="M2 18 Q18 11 32 20 T62 17" fill="none" stroke="currentColor" stroke-width="1.2" opacity="0.38"/></svg>`,
  dots: `<svg viewBox="0 0 64 24"><circle cx="12" cy="18" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="24" cy="18" r="2" fill="currentColor"/><circle cx="24" cy="12" r="2" fill="currentColor"/><circle cx="24" cy="6" r="2" fill="currentColor"/><circle cx="36" cy="18" r="2" fill="currentColor"/><circle cx="36" cy="12" r="2" fill="currentColor"/><circle cx="48" cy="18" r="2" fill="currentColor"/><circle cx="48" cy="12" r="2" fill="currentColor"/><circle cx="48" cy="6" r="2" fill="currentColor"/></svg>`,
  corner: `<svg viewBox="0 0 64 24"><polyline points="2,16 14,16 19,6 24,20 29,12 36,16 44,16 49,4 54,19 62,16" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>`,
  stack: `<svg viewBox="0 0 64 24"><path d="M12 6v12M18 4v16M24 8v8M30 3v18M36 7v10M42 5v14M48 9v6M54 6v12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`,
  edge: `<svg viewBox="0 0 64 24"><path d="M12 2 C18 7, 6 12, 14 17 C20 20, 10 22, 12 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><line x1="26" y1="12" x2="54" y2="12" stroke="currentColor" stroke-width="1.4" opacity="0.3" stroke-dasharray="3 3"/></svg>`,
  off: `<svg viewBox="0 0 64 24"><line x1="18" y1="12" x2="46" y2="12" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity="0.5"/><line x1="24" y1="6" x2="40" y2="18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`,
};

const MUSIC_THUMB_SVG: Record<MusicModuleStyle, string> = {
  full: `<svg viewBox="0 0 64 24"><circle cx="10" cy="12" r="5" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="20" y="7" width="28" height="3" rx="1.5" fill="currentColor"/><rect x="20" y="13" width="36" height="2.2" rx="1.1" fill="currentColor" opacity="0.5"/></svg>`,
  glass: `<svg viewBox="0 0 64 24"><rect x="4" y="3" width="56" height="18" rx="9" fill="currentColor" opacity="0.18" stroke="currentColor" stroke-width="1.4"/><circle cx="14" cy="12" r="5" fill="currentColor" opacity="0.85"/><rect x="23" y="8" width="24" height="2.6" rx="1.3" fill="currentColor"/><rect x="23" y="14" width="30" height="2" rx="1" fill="currentColor" opacity="0.6"/></svg>`,
  vinyl: `<svg viewBox="0 0 64 24"><circle cx="16" cy="12" r="9" fill="currentColor" opacity="0.24" stroke="currentColor" stroke-width="1.6"/><circle cx="16" cy="12" r="3" fill="currentColor"/><rect x="29" y="7" width="26" height="3" rx="1.5" fill="currentColor"/><rect x="29" y="13" width="20" height="2.2" rx="1.1" fill="currentColor" opacity="0.55"/></svg>`,
  minimal: `<svg viewBox="0 0 64 24"><rect x="10" y="9" width="2" height="6" rx="1" fill="currentColor"/><rect x="14" y="6" width="2" height="12" rx="1" fill="currentColor"/><rect x="18" y="8" width="2" height="8" rx="1" fill="currentColor"/><rect x="25" y="10" width="28" height="3" rx="1.5" fill="currentColor"/><line x1="25" y1="16" x2="53" y2="16" stroke="currentColor" stroke-width="1.5" opacity="0.55"/></svg>`,
  compact: `<svg viewBox="0 0 64 24"><rect x="12" y="10" width="40" height="4" rx="2" fill="currentColor"/></svg>`,
  "auto-hide": `<svg viewBox="0 0 64 24"><rect x="10" y="9" width="44" height="6" rx="3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="4 3"/></svg>`,
  off: `<svg viewBox="0 0 64 24"><line x1="18" y1="12" x2="46" y2="12" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity="0.5"/><line x1="24" y1="6" x2="40" y2="18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`,
};

let overlayEl: HTMLElement | null = null;
let activeHost: WidgetStudioHost | null = null;
let activeTab: StudioTab = "visualizer";
let mediaFilter: MediaFilter = "all";
let folderItems: WallpaperMediaItem[] = [];
let folderLoading = false;
let editingExistingId: string | null = null;
let draft!: CustomWidgetTheme;

let previewRaf = 0;
let lastPreviewTs = 0;
let previewWpImg: HTMLImageElement | null = null;
let previewWpLoaded = false;
let previewCustomImg: HTMLImageElement | null = null;
let previewCustomImgUrl = "";
let previewVideoEl: HTMLVideoElement | null = null;
let previewVideoUrl = "";

let draggingClock = false;
let dragStartX = 0;
let dragStartY = 0;
let dragOrigPosX = 0;
let dragOrigPosY = 0;

export function isWidgetStudioOpen(): boolean {
  return Boolean(overlayEl && overlayEl.isConnected);
}

export function closeWidgetStudio(): void {
  if (previewRaf) {
    cancelAnimationFrame(previewRaf);
    previewRaf = 0;
  }
  if (previewVideoEl) {
    previewVideoEl.pause();
    previewVideoEl.removeAttribute("src");
    previewVideoEl.load();
    previewVideoEl = null;
    previewVideoUrl = "";
  }
  draggingClock = false;
  if (overlayEl) {
    overlayEl.remove();
    overlayEl = null;
  }
  activeHost = null;
}

export function buildPatchForCustomTheme(
  S: DockSettings,
  theme: CustomWidgetTheme
): Partial<DockSettings> {
  const patch: Partial<DockSettings> = {
    desktopWidgetActiveCustomId: theme.id,
    desktopWidgetTheme: theme.baseTheme || "aurora",
    desktopWidgetModules: { ...DEFAULT_CLOCK_MODULES, ...theme.modules },
    desktopWidgetScale: theme.scale ?? 100,
    desktopWidgetTextScale: theme.textScale ?? 100,
    desktopWidgetBassScale: theme.bassScale ?? 100,
    desktopWidgetBarWidth: theme.barWidth ?? 100,
    desktopWidgetPosX: theme.posX ?? 0,
    desktopWidgetPosY: theme.posY ?? 0,
    desktopWidgetAccent: theme.accent ?? "",
    desktopWidgetClockCustomColor: theme.clockCustomColor ?? "",
    desktopWidgetShowMusic: theme.showMusic !== false,
    desktopWidgetShowSys: Boolean(theme.showSys),
  };
  if (theme.mediaPath) {
    // Keep user's built-in theme presets untouched; point active playback to chosen media via preset or folder
    patch.desktopWidgetMediaMode = "folder";
    const curPresets = { ...(S.desktopWidgetThemePresets || {}) };
    const existingBase = curPresets[theme.baseTheme] || {};
    curPresets[theme.baseTheme] = {
      ...existingBase,
      selectedMedia: [theme.mediaPath],
    };
    patch.desktopWidgetThemePresets = curPresets;
  }
  return patch;
}

function getActiveFolderPath(S: DockSettings): string {
  return (
    (S.desktopWidgetMediaFolders && S.desktopWidgetMediaFolders[0]) ||
    S.desktopWidgetMediaFolder ||
    ""
  ).trim();
}

function syncDraftMediaPreview(): void {
  if (!draft.mediaPath) {
    previewCustomImg = null;
    previewCustomImgUrl = "";
    if (previewVideoEl) {
      previewVideoEl.pause();
      previewVideoEl.removeAttribute("src");
      previewVideoEl.load();
      previewVideoEl = null;
      previewVideoUrl = "";
    }
    return;
  }
  const norm = draft.mediaPath.replace(/\\/g, "/").toLowerCase();
  const found = folderItems.find((it) => it.path.replace(/\\/g, "/").toLowerCase() === norm);
  if (!found) return;
  if (found.kind === "video") {
    previewCustomImg = null;
    previewCustomImgUrl = "";
    if (previewVideoUrl !== found.url) {
      previewVideoUrl = found.url;
      if (!previewVideoEl) {
        previewVideoEl = document.createElement("video");
        previewVideoEl.muted = true;
        previewVideoEl.loop = true;
        previewVideoEl.playsInline = true;
      }
      previewVideoEl.src = found.url;
      void previewVideoEl.play().catch(() => {});
    }
  } else {
    if (previewVideoEl) {
      previewVideoEl.pause();
      previewVideoEl.removeAttribute("src");
      previewVideoEl.load();
      previewVideoEl = null;
      previewVideoUrl = "";
    }
    if (previewCustomImgUrl !== found.url) {
      previewCustomImgUrl = found.url;
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        if (previewCustomImgUrl === found.url) previewCustomImg = img;
      };
      img.src = found.url;
    }
  }
}

async function refreshMediaFolderList(): Promise<void> {
  if (!activeHost) return;
  const folder = getActiveFolderPath(activeHost.getSettings());
  if (!folder) {
    folderItems = [];
    if (activeTab === "media") renderControlsBody();
    return;
  }
  folderLoading = true;
  if (activeTab === "media") renderControlsBody();
  try {
    folderItems = await listWallpaperFolderMedia(folder);
    syncDraftMediaPreview();
  } catch {
    folderItems = [];
  } finally {
    folderLoading = false;
    if (activeTab === "media") renderControlsBody();
  }
}

function loadPreviewWallpaperOnce(): void {
  if (previewWpLoaded) return;
  previewWpLoaded = true;
  void getCurrentWallpaperDataUrl()
    .then((wp) => {
      const url = wp?.dataUrl;
      if (!url) return;
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        previewWpImg = img;
      };
      img.src = url;
    })
    .catch(() => {});
}

function renderPreviewFrame(ts: number): void {
  if (!overlayEl || !overlayEl.isConnected || !activeHost) {
    previewRaf = 0;
    return;
  }
  // Smooth ~24 FPS preview only while modal is open (0% CPU when closed)
  if (ts - lastPreviewTs < 40) {
    previewRaf = requestAnimationFrame(renderPreviewFrame);
    return;
  }
  lastPreviewTs = ts;

  const cv = overlayEl.querySelector<HTMLCanvasElement>("#ws-preview");
  if (!cv) {
    previewRaf = requestAnimationFrame(renderPreviewFrame);
    return;
  }
  const g = cv.getContext("2d");
  if (!g) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  const rect = cv.getBoundingClientRect();
  const W = Math.max(320, Math.round(rect.width));
  const H = Math.max(180, Math.round(rect.height));
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
  }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);

  const m = draft.modules;
  const t = ts / 1000;

  // 1. Backdrop (chosen Video -> chosen Image -> Windows Wallpaper -> Aurora mesh)
  let drewBg = false;
  if (previewVideoEl && previewVideoEl.readyState >= 2 && previewVideoEl.videoWidth > 0) {
    const vw = previewVideoEl.videoWidth;
    const vh = previewVideoEl.videoHeight;
    const s = Math.max(W / vw, H / vh);
    g.drawImage(previewVideoEl, (W - vw * s) / 2, (H - vh * s) / 2, vw * s, vh * s);
    drewBg = true;
  } else if (previewCustomImg && previewCustomImg.complete && previewCustomImg.naturalWidth > 0) {
    const iw = previewCustomImg.naturalWidth;
    const ih = previewCustomImg.naturalHeight;
    const s = Math.max(W / iw, H / ih);
    g.drawImage(previewCustomImg, (W - iw * s) / 2, (H - ih * s) / 2, iw * s, ih * s);
    drewBg = true;
  } else if (previewWpImg && previewWpImg.complete && previewWpImg.naturalWidth > 0) {
    const iw = previewWpImg.naturalWidth;
    const ih = previewWpImg.naturalHeight;
    const s = Math.max(W / iw, H / ih);
    g.drawImage(previewWpImg, (W - iw * s) / 2, (H - ih * s) / 2, iw * s, ih * s);
    drewBg = true;
  }
  if (drewBg) {
    g.fillStyle = "rgba(6, 10, 20, 0.24)";
    g.fillRect(0, 0, W, H);
  } else {
    const bg = g.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#0b1326");
    bg.addColorStop(0.5, "#111b34");
    bg.addColorStop(1, "#1c1330");
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
  }

  const accRaw = draft.accent && draft.accent.startsWith("#") ? draft.accent : "";
  const colA = accRaw || "#5eead4";
  const colB = accRaw || "#a78bfa";
  const ink =
    draft.clockCustomColor && draft.clockCustomColor.startsWith("#")
      ? draft.clockCustomColor
      : "#eafcff";

  const bands: number[] = [];
  for (let i = 0; i < 32; i++) {
    const u = i / 31;
    const v =
      0.34 +
      0.32 * Math.sin(t * 3.1 + u * 8.5) +
      0.24 * Math.abs(Math.sin(t * 2.1 - u * 14)) +
      0.16 * Math.cos(t * 4.4 + u * 21);
    bands.push(Math.max(0.08, Math.min(1, v)));
  }

  const bassScale = Math.max(0.4, Math.min(2, (draft.bassScale ?? 100) / 100));
  const barWidthScale = Math.max(0.5, Math.min(2, (draft.barWidth ?? 100) / 100));
  const clkScale = Math.max(0.5, Math.min(1.5, (draft.scale ?? 100) / 100));
  const txtScale = Math.max(0.7, Math.min(1.4, (draft.textScale ?? 100) / 100));
  const posX = Math.max(-40, Math.min(40, draft.posX ?? 0));
  const posY = Math.max(-35, Math.min(35, draft.posY ?? 0));

  // 2. Visualizer preview
  const vizStyle = m.visualizerStyle === "theme" ? "aurora" : m.visualizerStyle;
  if (vizStyle !== "off") {
    renderModularVisualizer(g, vizStyle, {
      W,
      H,
      t,
      energy: 0.92,
      playing: true,
      bands,
      colA,
      colB,
      pos: m.visualizerPos || "bottom",
      bassScale,
      barWidthScale,
      safeTop: 10,
      safeBottom: 22,
    });
  }

  // 3. Clock + Date preview (draggable!)
  if (m.showClock) {
    const cx = W * (0.5 + posX / 100);
    const cy = H * (0.4 + posY / 100);
    const d = new Date();
    const rawH = d.getHours();
    const dispH = m.clock24h ? rawH : (rawH % 12) || 12;
    const hh = String(dispH).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    const ss = m.showSeconds ? `:${String(d.getSeconds()).padStart(2, "0")}` : "";

    g.save();
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.shadowBlur = 16;
    g.shadowColor = "rgba(0,0,0,0.45)";
    g.fillStyle = ink;
    const fontPx = Math.round(Math.min(W * 0.13, H * 0.24) * clkScale);
    g.font = `300 ${fontPx}px "Outfit", "Segoe UI", sans-serif`;
    g.fillText(`${hh}:${mm}${ss}`, cx, cy);

    if (m.showDate) {
      const dateStr =
        m.dateFormat === "en"
          ? d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })
          : m.dateFormat === "short"
            ? `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`
            : `Thứ ${d.getDay() === 0 ? "CN" : d.getDay() + 1}, ${d.getDate()} tháng ${d.getMonth() + 1}`;
      g.font = `500 ${Math.round(12 * txtScale)}px "Be Vietnam Pro", "Segoe UI", sans-serif`;
      g.fillStyle = "rgba(230, 244, 255, 0.85)";
      g.fillText(dateStr, cx, cy + fontPx * 0.56);
    }

    if (draggingClock) {
      g.strokeStyle = "rgba(94, 234, 212, 0.7)";
      g.lineWidth = 1;
      g.setLineDash([4, 4]);
      g.beginPath();
      g.moveTo(cx, 0);
      g.lineTo(cx, H);
      g.moveTo(0, cy);
      g.lineTo(W, cy);
      g.stroke();
    }
    g.restore();
  }

  // 4. Music Bar preview
  const showMusic = draft.showMusic !== false && m.musicStyle !== "off";
  if (showMusic) {
    if (isCanvasOverlayMusicStyle(m.musicStyle)) {
      renderModularMusicBar(g, m.musicStyle, {
        W,
        H,
        t,
        playing: true,
        title: "Chờ Anh Về (Live Preview)",
        artist: "B Ray x AMEE x Masew",
        progress: (t * 0.05) % 1,
        curTime: "1:28",
        totTime: "3:45",
        coverImg: null,
        colA,
        colB,
        inkColor: ink,
        muteColor: "rgba(215, 240, 248, 0.72)",
        pos: m.musicPos || "bottom",
        textScale: txtScale * 1.15,
        safeTop: 10,
        safeBottom: 14,
      });
    } else {
      g.save();
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillStyle = ink;
      g.font = `500 ${Math.round(11.5 * txtScale)}px "Be Vietnam Pro", "Segoe UI", sans-serif`;
      const label =
        m.musicStyle === "compact"
          ? "♫ Chờ Anh Về — B Ray x AMEE"
          : m.musicStyle === "auto-hide"
            ? "♫ Chờ Anh Về (tự ẩn khi dừng nhạc)"
            : "❚❚  Chờ Anh Về — B Ray x AMEE x Masew";
      g.fillText(label, W / 2, H - 22);
      if (m.musicStyle === "full" || m.musicStyle === "auto-hide") {
        const bw = Math.min(200, W * 0.42);
        g.fillStyle = "rgba(255,255,255,0.2)";
        g.fillRect((W - bw) / 2, H - 12, bw, 2.2);
        g.fillStyle = colA;
        g.fillRect((W - bw) / 2, H - 12, bw * ((t * 0.05) % 1), 2.2);
      }
      g.restore();
    }
  }

  // 5. OSD preview (all 4 corners are 100% unobstructed!)
  if (draft.showSys && (m.osdShowCpu || m.osdShowGpu || m.osdShowRam)) {
    const rows: { tag: string; val: string; col: string }[] = [];
    if (m.osdShowCpu) rows.push({ tag: "CPU", val: "14% 52°C", col: "#4cc2ff" });
    if (m.osdShowGpu) rows.push({ tag: "GPU", val: "22% 48°C", col: "#4ade80" });
    if (m.osdShowRam) rows.push({ tag: "RAM", val: "46% 14.8G", col: "#a78bfa" });
    const cw = 112;
    const ch = 12 + rows.length * 15;
    let ox = W - cw - 12;
    let oy = 12;
    if (m.osdPosition === "top-left") {
      ox = 12;
      oy = 12;
    } else if (m.osdPosition === "bottom-left") {
      ox = 12;
      oy = H - ch - 12;
    } else if (m.osdPosition === "bottom-right") {
      ox = W - cw - 12;
      oy = H - ch - 12;
    }
    g.save();
    g.fillStyle = "rgba(8, 12, 22, 0.76)";
    g.strokeStyle = "rgba(255, 255, 255, 0.16)";
    g.lineWidth = 1;
    g.beginPath();
    g.roundRect(ox, oy, cw, ch, 8);
    g.fill();
    g.stroke();
    g.font = `600 9.5px "JetBrains Mono", monospace`;
    g.textBaseline = "middle";
    rows.forEach((r, idx) => {
      const ry = oy + 12 + idx * 15;
      g.textAlign = "left";
      g.fillStyle = r.col;
      g.fillText(r.tag, ox + 8, ry);
      g.textAlign = "right";
      g.fillStyle = "#e2e8f0";
      g.fillText(r.val, ox + cw - 8, ry);
    });
    g.restore();
  }

  const badge = overlayEl.querySelector<HTMLElement>("#ws-pos-badge");
  if (badge) {
    const mediaTag = draft.mediaPath
      ? ` · ${draft.mediaKind === "video" ? "🎬" : "🖼️"} ${draft.mediaPath.split(/[\\/]/).pop() || ""}`
      : " · 🖼️ Nền Windows";
    badge.textContent = `Vị trí đồng hồ: X ${posX >= 0 ? "+" : ""}${posX}% · Y ${posY >= 0 ? "+" : ""}${posY}% (Kéo trên hình để di chuyển)${mediaTag}`;
  }

  previewRaf = requestAnimationFrame(renderPreviewFrame);
}

function renderControlsBody(): void {
  if (!overlayEl || !activeHost) return;
  const m = draft.modules;

  overlayEl.querySelectorAll<HTMLElement>("[data-ws-tab]").forEach((btn) => {
    btn.classList.toggle("on", btn.dataset.wsTab === activeTab);
  });

  const body = overlayEl.querySelector<HTMLElement>("#ws-body");
  if (!body) return;

  if (activeTab === "visualizer") {
    const vPos = m.visualizerPos || "bottom";
    body.innerHTML =
      `<div class="ws-sec-head"><span>Chọn kiểu Sóng nhạc (12 mẫu · tự ẩn sóng cũ khi áp dụng)</span>` +
      `<div class="ws-seg">` +
      `<button type="button" class="ws-sb${vPos === "top" ? " on" : ""}" data-ws-vpos="top">⬆️ Trên</button>` +
      `<button type="button" class="ws-sb${vPos === "center" ? " on" : ""}" data-ws-vpos="center">⏺️ Giữa</button>` +
      `<button type="button" class="ws-sb${vPos === "bottom" ? " on" : ""}" data-ws-vpos="bottom">⬇️ Dưới</button>` +
      `</div></div>` +
      `<div class="ws-grid">` +
      VISUALIZER_PRESETS.map(
        (p) =>
          `<button type="button" class="ws-card${m.visualizerStyle === p.id ? " on" : ""}" data-ws-viz="${p.id}">` +
          (p.tag ? `<em class="ws-tag">${esc(p.tag)}</em>` : "") +
          `<div class="ws-thumb">${VIZ_THUMB_SVG[p.id]}</div>` +
          `<b>${esc(p.name)}</b>` +
          `<span>${esc(p.desc)}</span>` +
          `</button>`
      ).join("") +
      `</div>` +
      `<div class="ws-sliders">` +
      `<label class="ws-sl"><span>📊 Chiều cao sóng / Bass</span><b id="ws-v-bass">${draft.bassScale ?? 100}%</b><input type="range" min="40" max="200" step="5" value="${draft.bassScale ?? 100}" data-ws-r="bassScale"></label>` +
      `<label class="ws-sl"><span>📏 Độ dày cột / Nét sóng</span><b id="ws-v-bar">${draft.barWidth ?? 100}%</b><input type="range" min="50" max="200" step="5" value="${draft.barWidth ?? 100}" data-ws-r="barWidth"></label>` +
      `</div>`;
  } else if (activeTab === "music") {
    const mPos = m.musicPos || "bottom";
    const showMusic = draft.showMusic !== false;
    body.innerHTML =
      `<div class="ws-sec-head"><span>Chọn kiểu Thanh nhạc (7 mẫu)</span>` +
      `<div class="ws-seg">` +
      `<button type="button" class="ws-sb${showMusic ? " on" : ""}" data-ws-toggle="showMusic">${showMusic ? "🎵 Đang bật" : "🔇 Đang tắt"}</button>` +
      `</div></div>` +
      `<div class="ws-grid">` +
      MUSIC_STYLE_PRESETS.map(
        (p) =>
          `<button type="button" class="ws-card${m.musicStyle === p.id ? " on" : ""}" data-ws-music="${p.id}">` +
          (p.tag ? `<em class="ws-tag">${esc(p.tag)}</em>` : "") +
          `<div class="ws-thumb">${MUSIC_THUMB_SVG[p.id]}</div>` +
          `<b>${esc(p.name)}</b>` +
          `<span>${esc(p.desc)}</span>` +
          `</button>`
      ).join("") +
      `</div>` +
      `<div class="ws-sec-head" style="margin-top:10px"><span>Vị trí Thanh nhạc (Liquid Glass · Đĩa Than · Tối Giản)</span>` +
      `<div class="ws-seg">` +
      `<button type="button" class="ws-sb${mPos === "bottom" ? " on" : ""}" data-ws-mpos="bottom">⬇️ Giữa dưới</button>` +
      `<button type="button" class="ws-sb${mPos === "top" ? " on" : ""}" data-ws-mpos="top">⬆️ Giữa trên</button>` +
      `<button type="button" class="ws-sb${mPos === "bottom-left" ? " on" : ""}" data-ws-mpos="bottom-left">↙️ Góc trái</button>` +
      `<button type="button" class="ws-sb${mPos === "bottom-right" ? " on" : ""}" data-ws-mpos="bottom-right">↘️ Góc phải</button>` +
      `</div></div>`;
  } else if (activeTab === "media") {
    const folder = getActiveFolderPath(activeHost.getSettings());
    const imgCount = folderItems.filter((i) => i.kind === "image").length;
    const vidCount = folderItems.filter((i) => i.kind === "video").length;
    const filtered =
      mediaFilter === "all"
        ? folderItems
        : folderItems.filter((i) => i.kind === mediaFilter);
    const activeNorm = (draft.mediaPath || "").replace(/\\/g, "/").toLowerCase();

    body.innerHTML =
      `<div class="ws-sec-head">` +
      `<div class="ws-seg">` +
      `<button type="button" class="ws-sb${mediaFilter === "all" ? " on" : ""}" data-ws-mflt="all">Tất cả (${folderItems.length})</button>` +
      `<button type="button" class="ws-sb${mediaFilter === "image" ? " on" : ""}" data-ws-mflt="image">🖼️ Ảnh (${imgCount})</button>` +
      `<button type="button" class="ws-sb${mediaFilter === "video" ? " on" : ""}" data-ws-mflt="video">🎬 Video (${vidCount})</button>` +
      `</div>` +
      `<div class="ws-seg">` +
      `<button type="button" class="ws-sb${!draft.mediaPath ? " on" : ""}" data-ws-pick-media="">🖼️ Nền Windows</button>` +
      `<button type="button" class="ws-sb" data-ws-pick-folder="1">📂 ${folder ? "Đổi thư mục" : "Chọn thư mục Ảnh+Video"}</button>` +
      `</div></div>` +
      (folderLoading
        ? `<div class="ws-empty">⏳ Đang quét ảnh & video trong thư mục…</div>`
        : !folder
          ? `<div class="ws-empty">Chưa chọn thư mục Ảnh + Video. Bấm <b>📂 Chọn thư mục Ảnh+Video</b> phía trên để chọn ảnh nền hoặc video động cho theme riêng này!</div>`
          : filtered.length === 0
            ? `<div class="ws-empty">Không có file nào khớp bộ lọc trong thư mục hiện tại.</div>`
            : `<div class="ws-media-grid">` +
              filtered
                .map((it) => {
                  const isOn = activeNorm && it.path.replace(/\\/g, "/").toLowerCase() === activeNorm;
                  return (
                    `<button type="button" class="ws-mcard${isOn ? " on" : ""}" data-ws-pick-media="${esc(it.path)}" data-ws-pick-kind="${it.kind}" title="${esc(it.name)}">` +
                    `<div class="ws-mthumb">` +
                    (it.kind === "video"
                      ? `<video src="${esc(it.url)}" muted preload="metadata"></video><em class="ws-mbadge">🎬 VIDEO</em>`
                      : `<img src="${esc(it.url)}" loading="lazy" alt="" /><em class="ws-mbadge">🖼️ ẢNH</em>`) +
                    `</div>` +
                    `<span>${esc(it.name)}</span>` +
                    `</button>`
                  );
                })
                .join("") +
              `</div>`);
  } else if (activeTab === "clock") {
    body.innerHTML =
      `<div class="ws-opts-row">` +
      `<button type="button" class="ws-pill${m.showClock ? " on" : ""}" data-ws-mtg="showClock">🕒 Hiện Đồng hồ</button>` +
      `<button type="button" class="ws-pill${m.clock24h ? " on" : ""}" data-ws-mtg="clock24h">${m.clock24h ? "24 giờ" : "12 giờ AM/PM"}</button>` +
      `<button type="button" class="ws-pill${m.showSeconds ? " on" : ""}" data-ws-mtg="showSeconds">⏱️ Hiện Giây :ss</button>` +
      `<button type="button" class="ws-pill${m.showDate ? " on" : ""}" data-ws-mtg="showDate">📅 Hiện Ngày</button>` +
      `<button type="button" class="ws-pill" data-ws-reset-pos="1">↺ Đưa về giữa (0, 0)</button>` +
      `</div>` +
      `<div class="ws-sec-head" style="margin-top:10px"><span>Định dạng Ngày</span>` +
      `<div class="ws-seg">` +
      `<button type="button" class="ws-sb${m.dateFormat === "vi" ? " on" : ""}" data-ws-dfmt="vi">Tiếng Việt</button>` +
      `<button type="button" class="ws-sb${m.dateFormat === "en" ? " on" : ""}" data-ws-dfmt="en">English</button>` +
      `<button type="button" class="ws-sb${m.dateFormat === "short" ? " on" : ""}" data-ws-dfmt="short">28.12.2026</button>` +
      `</div></div>` +
      `<div class="ws-sliders" style="margin-top:10px">` +
      `<label class="ws-sl"><span>🕒 Cỡ đồng hồ</span><b id="ws-v-scale">${draft.scale ?? 100}%</b><input type="range" min="50" max="150" step="5" value="${draft.scale ?? 100}" data-ws-r="scale"></label>` +
      `<label class="ws-sl"><span>🔠 Cỡ chữ Ngày & Nhạc</span><b id="ws-v-tscale">${draft.textScale ?? 100}%</b><input type="range" min="70" max="140" step="5" value="${draft.textScale ?? 100}" data-ws-r="textScale"></label>` +
      `</div>` +
      `<div class="ws-sec-head" style="margin-top:10px"><span>Màu nhấn nhanh (Sóng nhạc, Thanh tiến độ & Viền)</span>` +
      `<div class="ws-swatches">` +
      `<button type="button" class="ws-sb${!draft.accent ? " on" : ""}" data-ws-acc="">Mặc định</button>` +
      ["#5eead4", "#4cc2ff", "#a78bfa", "#ff5d8f", "#ff9a3c", "#ffd23f", "#4ade80"]
        .map(
          (hex) =>
            `<button type="button" class="ws-sw${draft.accent === hex ? " on" : ""}" data-ws-acc="${hex}" style="background:${hex}" title="${hex}"></button>`
        )
        .join("") +
      `</div></div>`;
  } else {
    const showSys = Boolean(draft.showSys);
    body.innerHTML =
      `<div class="ws-sec-head"><span>Thẻ OSD phần cứng (RivaTuner style · 0% CPU khi tắt)</span>` +
      `<div class="ws-seg">` +
      `<button type="button" class="ws-sb${showSys ? " on" : ""}" data-ws-toggle="showSys">${showSys ? "📊 Đang bật OSD" : "Tắt OSD"}</button>` +
      `</div></div>` +
      `<div class="ws-opts-row" style="margin-top:10px">` +
      `<button type="button" class="ws-pill${m.osdShowCpu ? " on" : ""}" data-ws-mtg="osdShowCpu">🔵 Hiện CPU (% & °C)</button>` +
      `<button type="button" class="ws-pill${m.osdShowGpu ? " on" : ""}" data-ws-mtg="osdShowGpu">🟢 Hiện GPU (% & °C)</button>` +
      `<button type="button" class="ws-pill${m.osdShowRam ? " on" : ""}" data-ws-mtg="osdShowRam">🟣 Hiện RAM (% & GB)</button>` +
      `</div>` +
      `<div class="ws-sec-head" style="margin-top:12px"><span>Góc hiển thị OSD</span>` +
      `<div class="ws-seg">` +
      `<button type="button" class="ws-sb${m.osdPosition === "top-left" ? " on" : ""}" data-ws-osdpos="top-left">↖ Trái trên</button>` +
      `<button type="button" class="ws-sb${m.osdPosition === "top-right" ? " on" : ""}" data-ws-osdpos="top-right">↗ Phải trên</button>` +
      `<button type="button" class="ws-sb${m.osdPosition === "bottom-left" ? " on" : ""}" data-ws-osdpos="bottom-left">↙ Trái dưới</button>` +
      `<button type="button" class="ws-sb${m.osdPosition === "bottom-right" ? " on" : ""}" data-ws-osdpos="bottom-right">↘ Phải dưới</button>` +
      `</div></div>`;
  }
}

function saveDraftAsCustomTheme(asNewCopy: boolean): void {
  if (!activeHost || !overlayEl) return;
  const S = activeHost.getSettings();
  const list = [...(S.desktopWidgetCustomThemes || [])];
  const nameInp = overlayEl.querySelector<HTMLInputElement>("#ws-theme-name");
  const rawName = (nameInp?.value || draft.name || "").trim();
  const finalName = rawName || `Theme của tôi #${list.length + 1}`;

  let saved: CustomWidgetTheme;
  if (!asNewCopy && editingExistingId) {
    saved = { ...draft, id: editingExistingId, name: finalName, modules: { ...draft.modules } };
    const idx = list.findIndex((c) => c.id === editingExistingId);
    if (idx >= 0) list[idx] = saved;
    else list.push(saved);
  } else {
    const newId = `custom_${Date.now().toString(36)}`;
    saved = { ...draft, id: newId, name: finalName, modules: { ...draft.modules } };
    list.push(saved);
    editingExistingId = newId;
    draft.id = newId;
  }

  const patch: Partial<DockSettings> = {
    ...buildPatchForCustomTheme(S, saved),
    desktopWidgetCustomThemes: list,
  };
  activeHost.patchSettings(patch);
  showSettingsToast(
    "💾 Đã lưu thành Theme riêng!",
    `"${finalName}" đã được lưu & áp dụng (16 theme gốc vẫn giữ nguyên)`
  );
  closeWidgetStudio();
}

export function openWidgetStudio(
  host: WidgetStudioHost,
  initialTab: StudioTab = "visualizer",
  editCustomThemeId?: string
): void {
  closeWidgetStudio();
  activeHost = host;
  activeTab = initialTab;
  mediaFilter = "all";
  loadPreviewWallpaperOnce();

  const S = host.getSettings();
  const customList = S.desktopWidgetCustomThemes || [];
  const existing = editCustomThemeId
    ? customList.find((c) => c.id === editCustomThemeId)
    : undefined;

  if (existing) {
    editingExistingId = existing.id;
    draft = {
      ...existing,
      modules: { ...DEFAULT_CLOCK_MODULES, ...existing.modules },
    };
  } else {
    editingExistingId = null;
    draft = {
      id: `draft_${Date.now().toString(36)}`,
      name: `Theme của tôi #${customList.length + 1}`,
      baseTheme: (S.desktopWidgetTheme || "aurora") as DesktopWidgetTheme,
      modules: { ...DEFAULT_CLOCK_MODULES, ...(S.desktopWidgetModules || {}) },
      scale: S.desktopWidgetScale ?? 100,
      textScale: S.desktopWidgetTextScale ?? 100,
      bassScale: S.desktopWidgetBassScale ?? 100,
      barWidth: S.desktopWidgetBarWidth ?? 100,
      posX: S.desktopWidgetPosX ?? 0,
      posY: S.desktopWidgetPosY ?? 0,
      accent: S.desktopWidgetAccent ?? "",
      clockCustomColor: S.desktopWidgetClockCustomColor ?? "",
      showMusic: S.desktopWidgetShowMusic !== false,
      showSys: Boolean(S.desktopWidgetShowSys),
    };
  }

  const el = document.createElement("div");
  el.className = "ws-ov";
  el.innerHTML =
    `<div class="ws-modal" role="dialog" aria-label="Widget Studio">` +
    `<header class="ws-hdr">` +
    `<div class="ws-hdr-top">` +
    `<div class="ws-title"><b>🧩 Widget Studio</b><span>Tạo & lưu thành Theme riêng · Không ghi đè 16 bố cục gốc</span></div>` +
    `<span class="ws-live-badge">● LIVE PREVIEW</span>` +
    `<button type="button" class="ws-close" data-ws-close="1" title="Đóng (Esc)">✕</button>` +
    `</div>` +
    `<div class="ws-toolbar">` +
    `<div class="ws-combos">` +
    QUICK_COMBOS.map(
      (c) => `<button type="button" class="ws-combo" data-ws-combo="${c.id}" title="${esc(c.desc)}">${esc(c.label)}</button>`
    ).join("") +
    `</div>` +
    `<div class="ws-save-bar">` +
    `<input type="text" id="ws-theme-name" class="ws-name-inp" value="${esc(draft.name)}" placeholder="Đặt tên Theme riêng..." maxlength="36" />` +
    (editingExistingId
      ? `<button type="button" class="ws-save-btn" data-ws-save="update">✓ Cập nhật Theme</button>` +
        `<button type="button" class="ws-combo" data-ws-save="new" title="Lưu thêm 1 bản sao mới">+ Lưu bản mới</button>`
      : `<button type="button" class="ws-save-btn" data-ws-save="new">💾 Lưu thành Theme mới</button>`) +
    `</div>` +
    `</div>` +
    `</header>` +
    `<div class="ws-stage">` +
    `<canvas id="ws-preview"></canvas>` +
    `</div>` +
    `<div class="ws-stage-foot"><span id="ws-pos-badge">Kéo trực tiếp trên khung hình để dịch chuyển Đồng hồ</span></div>` +
    `<nav class="ws-tabs">` +
    `<button type="button" class="ws-tab" data-ws-tab="visualizer">🌊 Sóng nhạc (12)</button>` +
    `<button type="button" class="ws-tab" data-ws-tab="music">🎵 Thanh nhạc (7)</button>` +
    `<button type="button" class="ws-tab" data-ws-tab="media">🖼️ Ảnh & Video</button>` +
    `<button type="button" class="ws-tab" data-ws-tab="clock">🕒 Đồng hồ & Màu</button>` +
    `<button type="button" class="ws-tab" data-ws-tab="osd">📊 OSD Phần cứng</button>` +
    `</nav>` +
    `<div class="ws-body" id="ws-body"></div>` +
    `</div>`;

  el.addEventListener("click", (e) => {
    if (e.target === el) {
      closeWidgetStudio();
      return;
    }
    const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>(
      "[data-ws-close],[data-ws-tab],[data-ws-combo],[data-ws-save],[data-ws-viz],[data-ws-vpos],[data-ws-music],[data-ws-mpos],[data-ws-mtg],[data-ws-dfmt],[data-ws-osdpos],[data-ws-toggle],[data-ws-acc],[data-ws-reset-pos],[data-ws-mflt],[data-ws-pick-media],[data-ws-pick-folder]"
    );
    if (!btn || !activeHost) return;

    if (btn.dataset.wsClose) {
      closeWidgetStudio();
      return;
    }
    if (btn.dataset.wsSave) {
      saveDraftAsCustomTheme(btn.dataset.wsSave === "new");
      return;
    }
    if (btn.dataset.wsTab) {
      activeTab = btn.dataset.wsTab as StudioTab;
      if (activeTab === "media" && !folderItems.length && !folderLoading) {
        void refreshMediaFolderList();
      }
      renderControlsBody();
      return;
    }
    if (btn.dataset.wsCombo) {
      const combo = QUICK_COMBOS.find((c) => c.id === btn.dataset.wsCombo);
      if (combo) {
        draft.modules = { ...draft.modules, ...combo.modules };
        if (combo.showMusic !== undefined) draft.showMusic = combo.showMusic;
        if (combo.showSys !== undefined) draft.showSys = combo.showSys;
        renderControlsBody();
      }
      return;
    }
    if (btn.dataset.wsViz) {
      draft.modules.visualizerStyle = btn.dataset.wsViz as VisualizerModuleStyle;
      renderControlsBody();
      return;
    }
    if (btn.dataset.wsVpos) {
      draft.modules.visualizerPos = btn.dataset.wsVpos as VisualizerModulePos;
      renderControlsBody();
      return;
    }
    if (btn.dataset.wsMusic) {
      const st = btn.dataset.wsMusic as MusicModuleStyle;
      draft.modules.musicStyle = st;
      if (st !== "off") draft.showMusic = true;
      renderControlsBody();
      return;
    }
    if (btn.dataset.wsMpos) {
      draft.modules.musicPos = btn.dataset.wsMpos as MusicModulePos;
      renderControlsBody();
      return;
    }
    if (btn.dataset.wsMflt) {
      mediaFilter = btn.dataset.wsMflt as MediaFilter;
      renderControlsBody();
      return;
    }
    if (btn.dataset.wsPickFolder) {
      void pickWallpaperFolder().then((folder) => {
        if (!folder || !activeHost) return;
        const curS = activeHost.getSettings();
        const nextMap: Record<number, string> = { ...(curS.desktopWidgetMediaFolders || {}), 0: folder };
        activeHost.patchSettings({
          desktopWidgetMediaFolder: folder,
          desktopWidgetMediaFolders: nextMap,
        });
        void refreshMediaFolderList();
      });
      return;
    }
    if (btn.dataset.wsPickMedia !== undefined) {
      const p = btn.dataset.wsPickMedia;
      if (!p) {
        draft.mediaPath = undefined;
        draft.mediaKind = undefined;
      } else {
        draft.mediaPath = p;
        draft.mediaKind = btn.dataset.wsPickKind === "video" ? "video" : "image";
      }
      syncDraftMediaPreview();
      renderControlsBody();
      return;
    }
    if (btn.dataset.wsMtg) {
      const key = btn.dataset.wsMtg as keyof ClockModules;
      (draft.modules as unknown as Record<string, unknown>)[key] = !draft.modules[key];
      renderControlsBody();
      return;
    }
    if (btn.dataset.wsDfmt) {
      draft.modules.dateFormat = btn.dataset.wsDfmt as ClockModules["dateFormat"];
      renderControlsBody();
      return;
    }
    if (btn.dataset.wsOsdpos) {
      draft.modules.osdPosition = btn.dataset.wsOsdpos as ClockModules["osdPosition"];
      renderControlsBody();
      return;
    }
    if (btn.dataset.wsToggle) {
      if (btn.dataset.wsToggle === "showMusic") draft.showMusic = draft.showMusic === false;
      if (btn.dataset.wsToggle === "showSys") draft.showSys = !draft.showSys;
      renderControlsBody();
      return;
    }
    if (btn.dataset.wsAcc !== undefined) {
      draft.accent = btn.dataset.wsAcc;
      renderControlsBody();
      return;
    }
    if (btn.dataset.wsResetPos) {
      draft.posX = 0;
      draft.posY = 0;
      return;
    }
  });

  el.addEventListener("input", (e) => {
    const inp = e.target as HTMLInputElement | null;
    if (!inp) return;
    if (inp.id === "ws-theme-name") {
      draft.name = inp.value;
      return;
    }
    if (!inp.dataset.wsR) return;
    const key = inp.dataset.wsR as "bassScale" | "barWidth" | "scale" | "textScale";
    const val = Number(inp.value);
    if (Number.isNaN(val)) return;
    draft[key] = val;
    const lblMap: Record<typeof key, string> = {
      bassScale: "#ws-v-bass",
      barWidth: "#ws-v-bar",
      scale: "#ws-v-scale",
      textScale: "#ws-v-tscale",
    };
    const lbl = el.querySelector<HTMLElement>(lblMap[key]);
    if (lbl) lbl.textContent = `${val}%`;
  });

  const cv = el.querySelector<HTMLCanvasElement>("#ws-preview");
  if (cv) {
    cv.addEventListener("pointerdown", (e) => {
      draggingClock = true;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      dragOrigPosX = draft.posX ?? 0;
      dragOrigPosY = draft.posY ?? 0;
      cv.setPointerCapture(e.pointerId);
    });
    cv.addEventListener("pointermove", (e) => {
      if (!draggingClock) return;
      const rect = cv.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dxPct = Math.round(((e.clientX - dragStartX) / rect.width) * 100);
      const dyPct = Math.round(((e.clientY - dragStartY) / rect.height) * 100);
      draft.posX = Math.max(-40, Math.min(40, dragOrigPosX + dxPct));
      draft.posY = Math.max(-35, Math.min(35, dragOrigPosY + dyPct));
    });
    const endDrag = () => {
      draggingClock = false;
    };
    cv.addEventListener("pointerup", endDrag);
    cv.addEventListener("pointercancel", endDrag);
  }

  document.body.appendChild(el);
  overlayEl = el;
  renderControlsBody();
  void refreshMediaFolderList();
  lastPreviewTs = 0;
  previewRaf = requestAnimationFrame(renderPreviewFrame);
}
