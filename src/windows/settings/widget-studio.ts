import {
  DEFAULT_CLOCK_MODULES,
  esc,
  type ClockModules,
  type DockSettings,
  type MusicModulePos,
  type MusicModuleStyle,
  type VisualizerModulePos,
  type VisualizerModuleStyle,
} from "../../core/state";
import { getCurrentWallpaperDataUrl } from "../../core/tauri-bridge";
import {
  isCanvasOverlayMusicStyle,
  MUSIC_STYLE_PRESETS,
  renderModularMusicBar,
  renderModularVisualizer,
  VISUALIZER_PRESETS,
} from "../desktopwidget/module-renderers";

export interface WidgetStudioHost {
  getSettings: () => DockSettings;
  patchSettings: (patch: Partial<DockSettings>) => void;
}

type StudioTab = "visualizer" | "music" | "clock" | "osd";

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
    desc: "Hạt LED + Gọn + OSD CPU/GPU/RAM",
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
let previewRaf = 0;
let lastPreviewTs = 0;
let previewWpImg: HTMLImageElement | null = null;
let previewWpLoaded = false;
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
  draggingClock = false;
  if (overlayEl) {
    overlayEl.remove();
    overlayEl = null;
  }
  activeHost = null;
}

function getModules(S: DockSettings): ClockModules {
  return { ...DEFAULT_CLOCK_MODULES, ...(S.desktopWidgetModules || {}) };
}

function patchModules(partial: Partial<ClockModules>, extraPatch?: Partial<DockSettings>): void {
  if (!activeHost) return;
  const S = activeHost.getSettings();
  const nextModules: ClockModules = { ...getModules(S), ...partial };
  activeHost.patchSettings({
    ...(extraPatch || {}),
    desktopWidgetModules: nextModules,
  });
  renderControlsBody();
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

  const S = activeHost.getSettings();
  const m = getModules(S);
  const t = ts / 1000;

  // 1. Backdrop (real wallpaper or stylish dark aurora mesh)
  if (previewWpImg && previewWpImg.complete && previewWpImg.naturalWidth > 0) {
    const iw = previewWpImg.naturalWidth;
    const ih = previewWpImg.naturalHeight;
    const scale = Math.max(W / iw, H / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    g.drawImage(previewWpImg, (W - dw) / 2, (H - dh) / 2, dw, dh);
    g.fillStyle = "rgba(6, 10, 20, 0.28)";
    g.fillRect(0, 0, W, H);
  } else {
    const bg = g.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#0b1326");
    bg.addColorStop(0.5, "#111b34");
    bg.addColorStop(1, "#1c1330");
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
  }

  // Accent palette
  const accRaw = S.desktopWidgetAccent && S.desktopWidgetAccent.startsWith("#") ? S.desktopWidgetAccent : "";
  const colA = accRaw || "#5eead4";
  const colB = accRaw || "#a78bfa";
  const ink = S.desktopWidgetClockCustomColor && S.desktopWidgetClockCustomColor.startsWith("#")
    ? S.desktopWidgetClockCustomColor
    : "#eafcff";

  // Simulated lively spectrum bands for preview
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

  const bassScale = Math.max(0.4, Math.min(2, (S.desktopWidgetBassScale ?? 100) / 100));
  const barWidthScale = Math.max(0.5, Math.min(2, (S.desktopWidgetBarWidth ?? 100) / 100));
  const clkScale = Math.max(0.5, Math.min(1.5, (S.desktopWidgetScale ?? 100) / 100));
  const txtScale = Math.max(0.7, Math.min(1.4, (S.desktopWidgetTextScale ?? 100) / 100));
  const posX = Math.max(-40, Math.min(40, S.desktopWidgetPosX ?? 0));
  const posY = Math.max(-35, Math.min(35, S.desktopWidgetPosY ?? 0));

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
  const showMusic = S.desktopWidgetShowMusic !== false && m.musicStyle !== "off";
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
      // Built-in full / compact / auto-hide preview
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

  // 5. OSD preview
  if (S.desktopWidgetShowSys && (m.osdShowCpu || m.osdShowGpu || m.osdShowRam)) {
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
    g.fillStyle = "rgba(8, 12, 22, 0.72)";
    g.strokeStyle = "rgba(255, 255, 255, 0.14)";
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

  // Update coordinate badge
  const badge = overlayEl.querySelector<HTMLElement>("#ws-pos-badge");
  if (badge) {
    badge.textContent = `Vị trí đồng hồ: X ${posX >= 0 ? "+" : ""}${posX}% · Y ${posY >= 0 ? "+" : ""}${posY}% (Kéo trên hình để di chuyển)`;
  }

  previewRaf = requestAnimationFrame(renderPreviewFrame);
}

function renderControlsBody(): void {
  if (!overlayEl || !activeHost) return;
  const S = activeHost.getSettings();
  const m = getModules(S);

  // Sync tab buttons
  overlayEl.querySelectorAll<HTMLElement>("[data-ws-tab]").forEach((btn) => {
    btn.classList.toggle("on", btn.dataset.wsTab === activeTab);
  });

  const body = overlayEl.querySelector<HTMLElement>("#ws-body");
  if (!body) return;

  if (activeTab === "visualizer") {
    const vPos = m.visualizerPos || "bottom";
    body.innerHTML =
      `<div class="ws-sec-head"><span>Chọn kiểu Sóng nhạc (12 mẫu · áp dụng mọi bố cục)</span>` +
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
      `<label class="ws-sl"><span>📊 Chiều cao sóng / Bass</span><b id="ws-v-bass">${S.desktopWidgetBassScale ?? 100}%</b><input type="range" min="40" max="200" step="5" value="${S.desktopWidgetBassScale ?? 100}" data-ws-r="desktopWidgetBassScale"></label>` +
      `<label class="ws-sl"><span>📏 Độ dày cột / Nét sóng</span><b id="ws-v-bar">${S.desktopWidgetBarWidth ?? 100}%</b><input type="range" min="50" max="200" step="5" value="${S.desktopWidgetBarWidth ?? 100}" data-ws-r="desktopWidgetBarWidth"></label>` +
      `</div>`;
  } else if (activeTab === "music") {
    const mPos = m.musicPos || "bottom";
    const showMusic = S.desktopWidgetShowMusic !== false;
    body.innerHTML =
      `<div class="ws-sec-head"><span>Chọn kiểu Thanh nhạc (7 mẫu)</span>` +
      `<div class="ws-seg">` +
      `<button type="button" class="ws-sb${showMusic ? " on" : ""}" data-ws-toggle="desktopWidgetShowMusic">${showMusic ? "🎵 Đang bật" : "🔇 Đang tắt"}</button>` +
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
      `<div class="ws-sec-head" style="margin-top:10px"><span>Vị trí Thanh nhạc (áp dụng cho Liquid Glass, Đĩa Than & Tối Giản)</span>` +
      `<div class="ws-seg">` +
      `<button type="button" class="ws-sb${mPos === "bottom" ? " on" : ""}" data-ws-mpos="bottom">⬇️ Giữa dưới</button>` +
      `<button type="button" class="ws-sb${mPos === "top" ? " on" : ""}" data-ws-mpos="top">⬆️ Giữa trên</button>` +
      `<button type="button" class="ws-sb${mPos === "bottom-left" ? " on" : ""}" data-ws-mpos="bottom-left">↙️ Góc trái</button>` +
      `<button type="button" class="ws-sb${mPos === "bottom-right" ? " on" : ""}" data-ws-mpos="bottom-right">↘️ Góc phải</button>` +
      `</div></div>`;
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
      `<label class="ws-sl"><span>🕒 Cỡ đồng hồ</span><b id="ws-v-scale">${S.desktopWidgetScale ?? 100}%</b><input type="range" min="50" max="150" step="5" value="${S.desktopWidgetScale ?? 100}" data-ws-r="desktopWidgetScale"></label>` +
      `<label class="ws-sl"><span>🔠 Cỡ chữ Ngày & Nhạc</span><b id="ws-v-tscale">${S.desktopWidgetTextScale ?? 100}%</b><input type="range" min="70" max="140" step="5" value="${S.desktopWidgetTextScale ?? 100}" data-ws-r="desktopWidgetTextScale"></label>` +
      `</div>` +
      `<div class="ws-sec-head" style="margin-top:10px"><span>Màu nhấn nhanh (Sóng nhạc, Thanh tiến độ & Viền)</span>` +
      `<div class="ws-swatches">` +
      `<button type="button" class="ws-sb${!S.desktopWidgetAccent ? " on" : ""}" data-ws-acc="">Mặc định</button>` +
      ["#5eead4", "#4cc2ff", "#a78bfa", "#ff5d8f", "#ff9a3c", "#ffd23f", "#4ade80"]
        .map(
          (hex) =>
            `<button type="button" class="ws-sw${S.desktopWidgetAccent === hex ? " on" : ""}" data-ws-acc="${hex}" style="background:${hex}" title="${hex}"></button>`
        )
        .join("") +
      `</div></div>`;
  } else {
    const showSys = Boolean(S.desktopWidgetShowSys);
    body.innerHTML =
      `<div class="ws-sec-head"><span>Thẻ OSD phần cứng (RivaTuner style · 0% CPU khi tắt)</span>` +
      `<div class="ws-seg">` +
      `<button type="button" class="ws-sb${showSys ? " on" : ""}" data-ws-toggle="desktopWidgetShowSys">${showSys ? "📊 Đang bật OSD" : "Tắt OSD"}</button>` +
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

export function openWidgetStudio(host: WidgetStudioHost, initialTab: StudioTab = "visualizer"): void {
  closeWidgetStudio();
  activeHost = host;
  activeTab = initialTab;
  loadPreviewWallpaperOnce();

  const el = document.createElement("div");
  el.className = "ws-ov";
  el.innerHTML =
    `<div class="ws-modal" role="dialog" aria-label="Widget Studio">` +
    `<header class="ws-hdr">` +
    `<div class="ws-title"><b>🧩 Widget Studio</b><span>Tùy chỉnh từng Module Sóng nhạc · Thanh nhạc · Đồng hồ · OSD trực quan</span></div>` +
    `<div class="ws-combos">` +
    QUICK_COMBOS.map(
      (c) => `<button type="button" class="ws-combo" data-ws-combo="${c.id}" title="${esc(c.desc)}">${esc(c.label)}</button>`
    ).join("") +
    `</div>` +
    `<button type="button" class="ws-close" data-ws-close="1" title="Đóng (Esc)">✕</button>` +
    `</header>` +
    `<div class="ws-stage">` +
    `<canvas id="ws-preview"></canvas>` +
    `<div class="ws-stage-bar"><span id="ws-pos-badge">Kéo trực tiếp trên khung hình để dịch chuyển Đồng hồ</span><span class="ws-live-dot">● LIVE SYNC</span></div>` +
    `</div>` +
    `<nav class="ws-tabs">` +
    `<button type="button" class="ws-tab" data-ws-tab="visualizer">🌊 Sóng nhạc (12)</button>` +
    `<button type="button" class="ws-tab" data-ws-tab="music">🎵 Thanh nhạc (7)</button>` +
    `<button type="button" class="ws-tab" data-ws-tab="clock">🕒 Đồng hồ & Màu</button>` +
    `<button type="button" class="ws-tab" data-ws-tab="osd">📊 OSD Phần cứng</button>` +
    `</nav>` +
    `<div class="ws-body" id="ws-body"></div>` +
    `</div>`;

  // Backdrop click closes modal
  el.addEventListener("click", (e) => {
    if (e.target === el) {
      closeWidgetStudio();
      return;
    }
    const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-ws-close],[data-ws-tab],[data-ws-combo],[data-ws-viz],[data-ws-vpos],[data-ws-music],[data-ws-mpos],[data-ws-mtg],[data-ws-dfmt],[data-ws-osdpos],[data-ws-toggle],[data-ws-acc],[data-ws-reset-pos]");
    if (!btn || !activeHost) return;

    if (btn.dataset.wsClose) {
      closeWidgetStudio();
      return;
    }
    if (btn.dataset.wsTab) {
      activeTab = btn.dataset.wsTab as StudioTab;
      renderControlsBody();
      return;
    }
    if (btn.dataset.wsCombo) {
      const combo = QUICK_COMBOS.find((c) => c.id === btn.dataset.wsCombo);
      if (combo) {
        const extra: Partial<DockSettings> = {};
        if (combo.showMusic !== undefined) extra.desktopWidgetShowMusic = combo.showMusic;
        if (combo.showSys !== undefined) extra.desktopWidgetShowSys = combo.showSys;
        patchModules(combo.modules, extra);
      }
      return;
    }
    if (btn.dataset.wsViz) {
      patchModules({ visualizerStyle: btn.dataset.wsViz as VisualizerModuleStyle });
      return;
    }
    if (btn.dataset.wsVpos) {
      patchModules({ visualizerPos: btn.dataset.wsVpos as VisualizerModulePos });
      return;
    }
    if (btn.dataset.wsMusic) {
      const st = btn.dataset.wsMusic as MusicModuleStyle;
      patchModules({ musicStyle: st }, st !== "off" ? { desktopWidgetShowMusic: true } : undefined);
      return;
    }
    if (btn.dataset.wsMpos) {
      patchModules({ musicPos: btn.dataset.wsMpos as MusicModulePos });
      return;
    }
    if (btn.dataset.wsMtg) {
      const key = btn.dataset.wsMtg as keyof ClockModules;
      const cur = getModules(activeHost.getSettings());
      patchModules({ [key]: !cur[key] } as Partial<ClockModules>);
      return;
    }
    if (btn.dataset.wsDfmt) {
      patchModules({ dateFormat: btn.dataset.wsDfmt as ClockModules["dateFormat"] });
      return;
    }
    if (btn.dataset.wsOsdpos) {
      patchModules({ osdPosition: btn.dataset.wsOsdpos as ClockModules["osdPosition"] });
      return;
    }
    if (btn.dataset.wsToggle) {
      const key = btn.dataset.wsToggle as "desktopWidgetShowMusic" | "desktopWidgetShowSys";
      const cur = Boolean(activeHost.getSettings()[key]);
      activeHost.patchSettings({ [key]: !cur });
      renderControlsBody();
      return;
    }
    if (btn.dataset.wsAcc !== undefined) {
      activeHost.patchSettings({ desktopWidgetAccent: btn.dataset.wsAcc });
      renderControlsBody();
      return;
    }
    if (btn.dataset.wsResetPos) {
      activeHost.patchSettings({ desktopWidgetPosX: 0, desktopWidgetPosY: 0 });
      return;
    }
  });

  // Sliders live update
  el.addEventListener("input", (e) => {
    const inp = e.target as HTMLInputElement | null;
    if (!inp || !inp.dataset.wsR || !activeHost) return;
    const key = inp.dataset.wsR as
      | "desktopWidgetBassScale"
      | "desktopWidgetBarWidth"
      | "desktopWidgetScale"
      | "desktopWidgetTextScale";
    const val = Number(inp.value);
    if (Number.isNaN(val)) return;
    activeHost.patchSettings({ [key]: val });
    const lblMap: Record<typeof key, string> = {
      desktopWidgetBassScale: "#ws-v-bass",
      desktopWidgetBarWidth: "#ws-v-bar",
      desktopWidgetScale: "#ws-v-scale",
      desktopWidgetTextScale: "#ws-v-tscale",
    };
    const lbl = el.querySelector<HTMLElement>(lblMap[key]);
    if (lbl) lbl.textContent = `${val}%`;
  });

  // Direct drag-to-position clock on preview canvas
  const cv = el.querySelector<HTMLCanvasElement>("#ws-preview");
  if (cv) {
    cv.addEventListener("pointerdown", (e) => {
      if (!activeHost) return;
      draggingClock = true;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      const S = activeHost.getSettings();
      dragOrigPosX = S.desktopWidgetPosX ?? 0;
      dragOrigPosY = S.desktopWidgetPosY ?? 0;
      cv.setPointerCapture(e.pointerId);
    });
    cv.addEventListener("pointermove", (e) => {
      if (!draggingClock || !activeHost) return;
      const rect = cv.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dxPct = Math.round(((e.clientX - dragStartX) / rect.width) * 100);
      const dyPct = Math.round(((e.clientY - dragStartY) / rect.height) * 100);
      const nx = Math.max(-40, Math.min(40, dragOrigPosX + dxPct));
      const ny = Math.max(-35, Math.min(35, dragOrigPosY + dyPct));
      activeHost.patchSettings({ desktopWidgetPosX: nx, desktopWidgetPosY: ny });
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
  lastPreviewTs = 0;
  previewRaf = requestAnimationFrame(renderPreviewFrame);
}
