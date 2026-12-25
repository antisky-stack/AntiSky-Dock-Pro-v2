import {
  esc,
  type DesktopWidgetDepthAiMode,
  type DesktopWidgetImageDepthOverride,
  type DesktopWidgetTheme,
  type DesktopWidgetThemePreset,
  type DockSettings,
} from "../../core/state";
import {
  getCurrentWallpaperDataUrl,
  listWallpaperFolderMedia,
  loadDepthMaskCache,
  pickWallpaperFolder,
  safeEmit,
  saveDepthMaskCache,
  type WallpaperMediaItem,
} from "../../core/tauri-bridge";
import {
  clearGalleryImages,
  computeSkyMaskForStudio,
  isCanvasTheme,
  renderCanvasTheme,
  runAiSegByMode,
  setCustomBackgroundImage,
  setGalleryImages,
  setVideoBackgroundActive,
} from "../desktopwidget/canvas-themes";
import { showSettingsToast } from "./toast";

export const THEME_LABELS: Record<DesktopWidgetTheme, string> = {
  aurora: "Aurora",
  ring: "Vòng sáng",
  corner: "Góc sáng",
  stack: "Xếp dọc",
  ribbon: "Dải lụa",
  edge: "Cạnh dọc",
  depth: "Chiều sâu",
  frame: "Khung nổi",
  flip: "Lật số",
  vertical: "Cột dọc",
  dial: "Vòng số",
  hud: "HUD Sci-Fi",
  polaroid: "Polaroid",
  film: "Cuộn phim",
  ripple: "Giọt nhạc",
  collage: "Chồng ảnh",
};

export type StudioMode = "depth" | "playlist";
type PreviewView = "clock" | "overlay" | "cutout";
type BrushTool = "add" | "erase" | "box-ai" | "box-erase";
type MediaFilter = "all" | "image" | "video";

const THEME_IDS = Object.keys(THEME_LABELS) as DesktopWidgetTheme[];

interface StudioContext {
  getSettings: () => DockSettings;
  patchSettings: (patch: Partial<DockSettings>) => void;
}

let modalEl: HTMLElement | null = null;
let ctxRef: StudioContext | null = null;
let studioTab: StudioMode = "depth";
let targetTheme: DesktopWidgetTheme = "depth";
let mediaFilter: MediaFilter = "all";

let folderItems: WallpaperMediaItem[] = [];
let activeFolder = "";
let selectedIdx = 0;
let previewView: PreviewView = "clock";
let brushTool: BrushTool = "add";
let brushSize = 32;
let skyTol = 12;
let busyText = "";
let maskDirty = false;
let cacheStatusMap = new Map<string, "manual" | "ai" | "none">();

// Working canvases for the currently selected image
let srcImg: HTMLImageElement | null = null;
let maskCanvas: HTMLCanvasElement | null = null;
let undoStack: ImageData[] = [];
let isPainting = false;
let lastPt: { x: number; y: number } | null = null;
let dragBoxStage: { x0: number; y0: number; x1: number; y1: number } | null = null;
let previewRaf = 0;
let lastPreviewTick = 0;
let studioGalleryLoadedFor = "";

function stopPreviewLoop(): void {
  if (previewRaf) {
    window.cancelAnimationFrame(previewRaf);
    previewRaf = 0;
  }
}

function startPreviewLoopIfNeeded(): void {
  if (previewRaf) return;
  const tick = (ts: number) => {
    if (!modalEl?.classList.contains("open") || studioTab !== "depth") {
      previewRaf = 0;
      return;
    }
    const cur = getActiveItem();
    const isVid = cur?.kind === "video";
    if (!cur || (!isVid && previewView !== "clock")) {
      previewRaf = 0;
      return;
    }
    // Smooth ~20 FPS live preview (only while Depth Studio is open; 0% CPU when closed)
    if (ts - lastPreviewTick >= 48) {
      lastPreviewTick = ts;
      if (isVid) {
        renderVideoOverlayCanvas(ts);
      } else if (srcImg) {
        renderStageCanvas(ts);
      }
    }
    previewRaf = window.requestAnimationFrame(tick);
  };
  previewRaf = window.requestAnimationFrame(tick);
}

async function syncStudioGalleryThumbs(): Promise<void> {
  const imgs = folderItems.filter((it) => it.kind === "image").slice(0, 6);
  const sig = imgs.map((i) => i.path).join("|");
  if (sig === studioGalleryLoadedFor) return;
  studioGalleryLoadedFor = sig;
  if (!imgs.length) {
    clearGalleryImages();
    return;
  }
  const loaded: HTMLImageElement[] = [];
  for (const it of imgs) {
    const im = await loadImage(it.url);
    if (im) loaded.push(im);
  }
  setGalleryImages(loaded);
}

function getEffectiveBaseFolder(S: DockSettings): string {
  return (
    (S.desktopWidgetMediaFolders && S.desktopWidgetMediaFolders[0]) ||
    S.desktopWidgetMediaFolder ||
    ""
  ).trim();
}

function getEffectiveThemeFolder(S: DockSettings, th: DesktopWidgetTheme): string {
  return (S.desktopWidgetThemePresets?.[th]?.mediaFolder || "").trim() || getEffectiveBaseFolder(S);
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img.naturalWidth > 0 ? img : null);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function createSizedCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  return c;
}

function ensureMaskCanvas(): HTMLCanvasElement | null {
  if (!srcImg) return null;
  if (!maskCanvas || maskCanvas.width !== srcImg.naturalWidth || maskCanvas.height !== srcImg.naturalHeight) {
    maskCanvas = createSizedCanvas(srcImg.naturalWidth, srcImg.naturalHeight);
  }
  return maskCanvas;
}

function pushUndo(): void {
  if (!maskCanvas) return;
  const g = maskCanvas.getContext("2d", { willReadFrequently: true });
  if (!g) return;
  undoStack.push(g.getImageData(0, 0, maskCanvas.width, maskCanvas.height));
  if (undoStack.length > 16) undoStack.shift();
}

function popUndo(): void {
  if (!maskCanvas || !undoStack.length) return;
  const snap = undoStack.pop()!;
  const g = maskCanvas.getContext("2d");
  if (g) {
    g.putImageData(snap, 0, 0);
    maskDirty = true;
    renderStageCanvas();
  }
}

function drawMaskCanvasFromSource(src: HTMLCanvasElement | HTMLImageElement): void {
  const mc = ensureMaskCanvas();
  if (!mc) return;
  const g = mc.getContext("2d")!;
  g.clearRect(0, 0, mc.width, mc.height);
  g.drawImage(src, 0, 0, mc.width, mc.height);
}

function renderRealThemePreview(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  nowMs: number,
  isVideo: boolean
): void {
  const S = ctxRef?.getSettings();
  if (!S) return;
  const preset = S.desktopWidgetThemePresets?.[targetTheme];
  const effClockColor = preset?.clockColor ?? S.desktopWidgetClockColor ?? "auto";
  const effCustomInk = (preset?.clockCustomColor ?? S.desktopWidgetClockCustomColor ?? "").trim();
  const effAccent = (preset?.accent ?? S.desktopWidgetAccent ?? "").trim();
  const effScale = Math.max(0.5, Math.min(1.5, (preset?.scale ?? S.desktopWidgetScale ?? 100) / 100));
  const effTextScale = Math.max(0.7, Math.min(1.4, (S.desktopWidgetTextScale ?? 100) / 100));
  const effBassScale = Math.max(0.4, Math.min(2.0, (S.desktopWidgetBassScale ?? 100) / 100));
  const effBarWidth = Math.max(0.5, Math.min(2.0, (S.desktopWidgetBarWidth ?? 100) / 100));
  const effOffX = Math.max(-0.4, Math.min(0.4, (preset?.posX ?? S.desktopWidgetPosX ?? 0) / 100));
  const effOffY = Math.max(-0.35, Math.min(0.35, (preset?.posY ?? S.desktopWidgetPosY ?? 0) / 100));

  let inkColor = "#eafcff";
  let muteColor = "rgba(215, 240, 248, 0.82)";
  if (effCustomInk && effCustomInk.startsWith("#")) {
    inkColor = effCustomInk;
    muteColor = effCustomInk;
  } else if (effClockColor === "dark") {
    inkColor = "#0f172a";
    muteColor = "rgba(15, 23, 42, 0.74)";
  }
  const accentHex = effAccent === "ink" ? inkColor : effAccent;
  const cur = getActiveItem();
  const t = nowMs / 1000;

  if (isCanvasTheme(targetTheme)) {
    setVideoBackgroundActive(isVideo);
    setCustomBackgroundImage(isVideo ? null : srcImg, cur?.cacheKey || "");
    try {
      renderCanvasTheme(targetTheme, {
        g,
        W: w,
        H: h,
        t,
        dt: 0.05,
        now: nowMs,
        playing: true,
        showMusic: S.desktopWidgetShowMusic !== false,
        solidBg: Boolean(S.desktopWidgetThemeBg),
        title: "antiSky Live Preview — Đang phát nhạc",
        coverDataUrl: null,
        hdCoverUrl: null,
        scale: effScale,
        textScale: effTextScale,
        bassScale: effBassScale,
        barWidthScale: effBarWidth,
        posOffX: effOffX,
        posOffY: effOffY,
        depthEffect: false,
        accentHex,
        inkColor,
        muteColor,
        safeTop: 0,
        safeBottom: 0,
        depthTol: skyTol,
        depthX: (S.desktopWidgetDepthX ?? 50) / 100,
        depthY: (S.desktopWidgetDepthY ?? 45) / 100,
      });
    } catch {
      // ignore single preview frame error
    }
    return;
  }

  // Exact real preview for the 6 Classic Wave themes (aurora, ring, corner, stack, ribbon, edge)
  if (!isVideo && srcImg) {
    g.drawImage(srcImg, 0, 0, w, h);
  }
  const CLASSIC_PALETTE: Record<string, { a: string; b: string; font: string; weight: string }> = {
    aurora: { a: "#5eead4", b: "#a78bfa", font: '"Outfit", sans-serif', weight: "200" },
    ring: { a: "#ff5d8f", b: "#ffd166", font: '"Sora", sans-serif', weight: "200" },
    corner: { a: "#38bdf8", b: "#60a5fa", font: '"Space Grotesk", sans-serif', weight: "300" },
    stack: { a: "#f472b6", b: "#c084fc", font: '"Sora", sans-serif', weight: "200" },
    ribbon: { a: "#ffe29a", b: "#ff7a7a", font: '"Instrument Serif", Georgia, serif', weight: "400" },
    edge: { a: "#86efac", b: "#22d3ee", font: '"Space Grotesk", sans-serif', weight: "300" },
  };
  const pal = CLASSIC_PALETTE[targetTheme] || CLASSIC_PALETTE.aurora;
  const colA = accentHex || pal.a;
  const colB = accentHex || pal.b;

  // 1) Classic live wave matching desktopwidget/main.ts DRAW_MODES
  const env = (u: number) => Math.sin(Math.PI * u);
  const sig = (u: number, k: number) =>
    (Math.sin(u * 9 + t * 1.7 * k) * 0.5 + Math.sin(u * 23 - t * 2.3) * 0.3 + Math.sin(u * 41 + t * 3.1) * 0.2) *
    (0.45 + 0.55 * Math.abs(Math.sin(t * 0.9 + u * 3)));
  const energy = 0.95 * effBassScale;

  g.save();
  g.lineWidth = Math.max(1.2, 1.5 * effBarWidth);
  g.lineCap = "round";
  g.shadowColor = colA;
  g.shadowBlur = 8;
  const grad = g.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, colA);
  grad.addColorStop(1, colB);
  g.strokeStyle = grad;

  const drawWave = (n: number, fn: (u: number) => [number, number]) => {
    g.beginPath();
    for (let i = 0; i <= n; i++) {
      const [px, py] = fn(i / n);
      if (i) g.lineTo(px, py);
      else g.moveTo(px, py);
    }
    g.stroke();
  };

  if (targetTheme === "aurora") {
    drawWave(140, (u) => [u * w, h * 0.58 + sig(u, 1) * h * 0.1 * energy * env(u)]);
  } else if (targetTheme === "ring") {
    const cx = w * 0.5;
    const cy = h * 0.48;
    const r = Math.min(w, h) * 0.31;
    const A = r * 0.14 * energy;
    g.beginPath();
    for (let i = 0; i <= 140; i++) {
      const a = (i / 140) * Math.PI * 2;
      const s = Math.sin(a * 6 + t * 1.5) * 0.5 + Math.sin(a * 13 - t * 2) * 0.3;
      const rr = r + s * A;
      const px = cx + Math.cos(a - Math.PI / 2) * rr;
      const py = cy + Math.sin(a - Math.PI / 2) * rr;
      if (i) g.lineTo(px, py);
      else g.moveTo(px, py);
    }
    g.closePath();
    g.stroke();
  } else if (targetTheme === "corner") {
    drawWave(180, (u) => {
      const s = sig(u * 1.6, 1);
      return [u * w, h * 0.88 - Math.pow(Math.abs(s), 3) * Math.sign(s) * h * 0.095 * energy];
    });
  } else if (targetTheme === "stack") {
    const x0 = w * 0.52;
    const x1 = w * 0.94;
    const cy = h * 0.45;
    g.beginPath();
    for (let x = x0; x <= x1; x += 6) {
      const u = (x - x0) / Math.max(1, x1 - x0);
      const hh = (0.05 + Math.abs(sig(u, 1))) * h * 0.2 * energy * env(u) + 2;
      g.moveTo(x, cy - hh);
      g.lineTo(x, cy + hh);
    }
    g.stroke();
  } else if (targetTheme === "ribbon") {
    for (let k = 0; k < 3; k++) {
      g.globalAlpha = 1 - k * 0.3;
      drawWave(140, (u) => [u * w, h * 0.5 + sig(u + k * 0.17, 1 + k * 0.2) * h * 0.13 * energy * env(u)]);
    }
    g.globalAlpha = 1;
  } else if (targetTheme === "edge") {
    const vGrad = g.createLinearGradient(0, 0, 0, h);
    vGrad.addColorStop(0, colA);
    vGrad.addColorStop(1, colB);
    g.strokeStyle = vGrad;
    drawWave(140, (u) => [w * 0.1 + sig(u, 1) * w * 0.045 * energy * env(u), u * h]);
  }
  g.restore();

  // 2) Exact Classic clock, date & music track label
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const dateStr = d.toLocaleDateString("vi-VN", { weekday: "long", day: "numeric", month: "long" });
  const U = Math.min(w, h);
  const ox = effOffX * w;
  const oy = effOffY * h;

  g.save();
  g.fillStyle = inkColor;
  g.shadowColor = effClockColor === "dark" ? "rgba(255,255,255,0.45)" : "rgba(0,0,0,0.52)";
  g.shadowBlur = 14;
  g.textBaseline = "middle";

  if (targetTheme === "stack") {
    const sz = Math.round(U * 0.24 * effScale);
    g.textAlign = "left";
    g.font = `${pal.weight} ${sz}px ${pal.font}`;
    g.fillText(hh, w * 0.08 + ox, h * 0.34 + oy);
    g.fillText(mm, w * 0.08 + ox, h * 0.34 + sz * 0.92 + oy);
    g.font = `400 ${Math.round(U * 0.036 * effTextScale)}px "Be Vietnam Pro", sans-serif`;
    g.fillStyle = muteColor;
    g.fillText(dateStr, w * 0.08 + ox, h * 0.34 + sz * 1.62 + oy);
  } else if (targetTheme === "corner") {
    const sz = Math.round(U * 0.2 * effScale);
    g.textAlign = "left";
    g.font = `${pal.weight} ${sz}px ${pal.font}`;
    g.fillText(`${hh}:${mm}`, w * 0.07 + ox, h * 0.22 + oy);
    g.font = `400 ${Math.round(U * 0.036 * effTextScale)}px "Be Vietnam Pro", sans-serif`;
    g.fillStyle = muteColor;
    g.fillText(dateStr, w * 0.07 + ox, h * 0.22 + sz * 0.72 + oy);
  } else if (targetTheme === "edge") {
    const sz = Math.round(U * 0.24 * effScale);
    g.textAlign = "right";
    g.font = `${pal.weight} ${sz}px ${pal.font}`;
    g.fillText(`${hh}:${mm}`, w * 0.93 + ox, h * 0.44 + oy);
    g.font = `400 ${Math.round(U * 0.036 * effTextScale)}px "Be Vietnam Pro", sans-serif`;
    g.fillStyle = muteColor;
    g.fillText(dateStr, w * 0.93 + ox, h * 0.44 + sz * 0.72 + oy);
  } else {
    // aurora / ring / ribbon centered
    const sz = Math.round(U * (targetTheme === "ring" ? 0.2 : 0.24) * effScale);
    const cy = h * (targetTheme === "ring" ? 0.46 : 0.38) + oy;
    g.textAlign = "center";
    g.font = `${targetTheme === "ribbon" ? "italic " : ""}${pal.weight} ${sz}px ${pal.font}`;
    g.fillText(`${hh}:${mm}`, w * 0.5 + ox, cy);
    g.font = `400 ${Math.round(U * 0.036 * effTextScale)}px "Be Vietnam Pro", sans-serif`;
    g.fillStyle = muteColor;
    g.fillText(dateStr, w * 0.5 + ox, cy + sz * 0.72);
  }

  if (S.desktopWidgetShowMusic !== false) {
    g.textAlign = "center";
    g.font = `500 ${Math.round(U * 0.032 * effTextScale)}px "Be Vietnam Pro", sans-serif`;
    g.fillStyle = muteColor;
    g.fillText("▶  antiSky Live Preview — Đang phát nhạc", w * 0.5, h * 0.91);
  }
  g.restore();
}

function renderVideoOverlayCanvas(nowMs = performance.now()): void {
  const cv = modalEl?.querySelector<HTMLCanvasElement>("#ds-vid-overlay-cv");
  const vid = modalEl?.querySelector<HTMLVideoElement>("#ds-stage-vid");
  if (!cv || !vid) return;
  const r = vid.getBoundingClientRect();
  const w = Math.max(1, Math.round(r.width));
  const h = Math.max(1, Math.round(r.height));
  if (cv.width !== w || cv.height !== h) {
    cv.width = w;
    cv.height = h;
  }
  const g = cv.getContext("2d")!;
  g.clearRect(0, 0, w, h);
  renderRealThemePreview(g, w, h, nowMs, true);
}

function renderStageCanvas(nowMs = performance.now()): void {
  const cv = modalEl?.querySelector<HTMLCanvasElement>("#ds-stage-cv");
  if (!cv || !srcImg) return;
  const wrap = cv.parentElement;
  const maxW = Math.max(320, (wrap?.clientWidth || 640) - 16);
  const maxH = Math.max(220, (wrap?.clientHeight || 380) - 16);
  const ratio = Math.min(maxW / srcImg.naturalWidth, maxH / srcImg.naturalHeight, 1);
  const w = Math.max(1, Math.round(srcImg.naturalWidth * ratio));
  const h = Math.max(1, Math.round(srcImg.naturalHeight * ratio));
  if (cv.width !== w || cv.height !== h) {
    cv.width = w;
    cv.height = h;
  }
  const g = cv.getContext("2d")!;
  g.clearRect(0, 0, w, h);

  if (previewView === "cutout") {
    // Checkerboard background
    const sz = 14;
    for (let y = 0; y < h; y += sz) {
      for (let x = 0; x < w; x += sz) {
        g.fillStyle = ((x / sz + y / sz) & 1) === 0 ? "#1f2430" : "#2c3342";
        g.fillRect(x, y, sz, sz);
      }
    }
    if (maskCanvas) {
      g.drawImage(maskCanvas, 0, 0, w, h);
    }
    drawSelectionBoxOverlay(g);
    return;
  }

  if (previewView === "clock") {
    renderRealThemePreview(g, w, h, nowMs, false);
    if (maskCanvas) {
      g.drawImage(maskCanvas, 0, 0, w, h);
    }
    drawSelectionBoxOverlay(g);
    return;
  }

  // Draw original image + translucent red mask overlay
  g.drawImage(srcImg, 0, 0, w, h);
  if (previewView === "overlay" && maskCanvas) {
    const tint = createSizedCanvas(w, h);
    const tg = tint.getContext("2d")!;
    tg.drawImage(maskCanvas, 0, 0, w, h);
    tg.globalCompositeOperation = "source-in";
    tg.fillStyle = "rgba(255, 64, 96, 0.58)";
    tg.fillRect(0, 0, w, h);
    g.drawImage(tint, 0, 0);
  }
  drawSelectionBoxOverlay(g);
}

function drawSelectionBoxOverlay(g: CanvasRenderingContext2D): void {
  if (!dragBoxStage) return;
  const x = Math.min(dragBoxStage.x0, dragBoxStage.x1);
  const y = Math.min(dragBoxStage.y0, dragBoxStage.y1);
  const bw = Math.abs(dragBoxStage.x1 - dragBoxStage.x0);
  const bh = Math.abs(dragBoxStage.y1 - dragBoxStage.y0);
  if (bw < 3 || bh < 3) return;
  const isErase = brushTool === "box-erase";
  g.save();
  g.fillStyle = isErase ? "rgba(248, 113, 113, 0.18)" : "rgba(56, 189, 248, 0.16)";
  g.fillRect(x, y, bw, bh);
  g.strokeStyle = isErase ? "#f87171" : "#38bdf8";
  g.lineWidth = 2;
  g.setLineDash([6, 4]);
  g.strokeRect(x, y, bw, bh);
  g.setLineDash([]);
  const tag = isErase ? "Thả chuột để xóa vùng này" : "Thả chuột để AI cắt vùng này";
  g.font = '600 11px "Be Vietnam Pro", sans-serif';
  const tw = g.measureText(tag).width + 14;
  const tx = Math.max(4, Math.min(g.canvas.width - tw - 4, x));
  const ty = y > 26 ? y - 24 : y + 6;
  g.fillStyle = isErase ? "rgba(127, 29, 29, 0.92)" : "rgba(12, 74, 110, 0.92)";
  g.beginPath();
  g.roundRect(tx, ty, tw, 20, 6);
  g.fill();
  g.fillStyle = "#f8fafc";
  g.fillText(tag, tx + 7, ty + 14);
  g.restore();
}

async function applyRegionBoxTool(box: { x0: number; y0: number; x1: number; y1: number }): Promise<void> {
  const cv = modalEl?.querySelector<HTMLCanvasElement>("#ds-stage-cv");
  const mc = ensureMaskCanvas();
  if (!cv || !mc || !srcImg || !ctxRef) return;
  const scaleX = mc.width / Math.max(1, cv.width);
  const scaleY = mc.height / Math.max(1, cv.height);
  const rx = Math.max(0, Math.round(Math.min(box.x0, box.x1) * scaleX));
  const ry = Math.max(0, Math.round(Math.min(box.y0, box.y1) * scaleY));
  const rw = Math.min(mc.width - rx, Math.round(Math.abs(box.x1 - box.x0) * scaleX));
  const rh = Math.min(mc.height - ry, Math.round(Math.abs(box.y1 - box.y0) * scaleY));
  if (rw < 12 || rh < 12) return;

  if (brushTool === "box-erase") {
    pushUndo();
    mc.getContext("2d")!.clearRect(rx, ry, rw, rh);
    maskDirty = true;
    renderStageCanvas();
    renderModal();
    showSettingsToast("✂️ Đã xóa vùng khoanh", "Bấm 'Lưu mask' để lưu xuống đĩa");
    return;
  }

  // box-ai: crop around drawn region (+12% context padding), run AI only on that crop,
  // then paste crisp AI cutout back clipped strictly to the user's drawn box!
  const padX = Math.round(rw * 0.12);
  const padY = Math.round(rh * 0.12);
  const px = Math.max(0, rx - padX);
  const py = Math.max(0, ry - padY);
  const pw = Math.min(mc.width - px, rw + padX * 2);
  const ph = Math.min(mc.height - py, rh + padY * 2);

  const maxSide = 1024;
  const down = Math.min(1, maxSide / Math.max(pw, ph));
  const cropCv = createSizedCanvas(Math.max(16, Math.round(pw * down)), Math.max(16, Math.round(ph * down)));
  cropCv.getContext("2d")!.drawImage(srcImg, px, py, pw, ph, 0, 0, cropCv.width, cropCv.height);

  const aiMode: DesktopWidgetDepthAiMode = ctxRef.getSettings().desktopWidgetDepthAiMode || "fast";
  const modeName = aiMode === "pro" ? "AI Siêu nét" : aiMode === "refined" ? "AI Tinh viền" : "AI Nhanh";
  try {
    busyText = `⬚ Đang chạy ${modeName} cho vùng khoanh…`;
    renderModal();
    const seg = await runAiSegByMode(cropCv, aiMode, (label) => {
      busyText = label;
      const st = modalEl?.querySelector<HTMLElement>(".ds-status");
      if (st) st.textContent = label;
    });
    if (seg) {
      pushUndo();
      const mg = mc.getContext("2d")!;
      mg.clearRect(rx, ry, rw, rh);
      mg.save();
      mg.beginPath();
      mg.rect(rx, ry, rw, rh);
      mg.clip();
      mg.drawImage(seg, px, py, pw, ph);
      mg.restore();
      maskDirty = true;
      busyText = "";
      renderModal();
      showSettingsToast(`✅ Đã cắt ${modeName} vùng khoanh`, "Bấm 'Lưu mask' để lưu xuống đĩa");
    } else {
      busyText = "";
      renderModal();
      showSettingsToast("⚠️ AI không tách được vùng khoanh", "Thử khoanh rộng hơn một chút hoặc đổi sang 'Siêu nét'");
    }
  } catch (err) {
    busyText = "";
    renderModal();
    showSettingsToast("❌ Lỗi cắt vùng khoanh", err instanceof Error ? err.message : String(err));
  }
}

function paintBrushAt(clientX: number, clientY: number, isStart: boolean): void {
  const cv = modalEl?.querySelector<HTMLCanvasElement>("#ds-stage-cv");
  const mc = ensureMaskCanvas();
  if (!cv || !mc || !srcImg) return;
  const r = cv.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return;

  const sx = ((clientX - r.left) / r.width) * mc.width;
  const sy = ((clientY - r.top) / r.height) * mc.height;
  const radius = Math.max(4, (brushSize / r.width) * mc.width);

  const mg = mc.getContext("2d")!;
  const from = isStart || !lastPt ? { x: sx, y: sy } : lastPt;
  const dx = sx - from.x;
  const dy = sy - from.y;
  const dist = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(dist / Math.max(2, radius * 0.35)));

  mg.save();
  if (brushTool === "erase") {
    mg.globalCompositeOperation = "destination-out";
    mg.fillStyle = "rgba(0,0,0,1)";
    for (let i = 0; i <= steps; i++) {
      const px = from.x + (dx * i) / steps;
      const py = from.y + (dy * i) / steps;
      mg.beginPath();
      mg.arc(px, py, radius, 0, Math.PI * 2);
      mg.fill();
    }
  } else {
    // Paint foreground pixels back from original image
    mg.globalCompositeOperation = "source-over";
    for (let i = 0; i <= steps; i++) {
      const px = from.x + (dx * i) / steps;
      const py = from.y + (dy * i) / steps;
      mg.save();
      mg.beginPath();
      mg.arc(px, py, radius, 0, Math.PI * 2);
      mg.clip();
      mg.drawImage(srcImg, 0, 0, mc.width, mc.height);
      mg.restore();
    }
  }
  mg.restore();

  lastPt = { x: sx, y: sy };
  maskDirty = true;
  renderStageCanvas();
}

function getStudioMediaItems(): WallpaperMediaItem[] {
  if (mediaFilter === "image") return folderItems.filter((it) => it.kind === "image");
  if (mediaFilter === "video") return folderItems.filter((it) => it.kind === "video");
  return folderItems;
}

function getImageItems(): WallpaperMediaItem[] {
  return folderItems.filter((it) => it.kind === "image");
}

function getActiveItem(): WallpaperMediaItem | null {
  const list = getStudioMediaItems();
  if (!list.length) return null;
  if (selectedIdx < 0 || selectedIdx >= list.length) selectedIdx = 0;
  return list[selectedIdx];
}

function drawStyledClockOnCanvas(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  th: DesktopWidgetTheme,
  clk: { font: string; fillCol: string; accentCol: string; scale: number; isDark: boolean }
): void {
  const baseSz = Math.round(Math.min(w * 0.2, h * 0.32) * clk.scale);
  const acc = clk.accentCol || "#5ee6c8";
  const shCol = clk.isDark ? "rgba(255,255,255,0.55)" : "rgba(0,0,0,0.52)";

  g.save();
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.shadowColor = shCol;
  g.shadowBlur = 16;

  if (th === "stack") {
    const sz = Math.round(baseSz * 0.82);
    g.font = `800 ${sz}px ${clk.font}`;
    g.fillStyle = clk.fillCol;
    g.fillText("10", w * 0.5, h * 0.32);
    g.fillText("24", w * 0.5, h * 0.32 + sz * 0.9);
  } else if (th === "corner") {
    const sz = Math.round(baseSz * 0.78);
    g.textAlign = "right";
    g.font = `700 ${sz}px ${clk.font}`;
    g.fillStyle = clk.fillCol;
    g.fillText("10:24", w * 0.9, h * 0.78);
  } else if (th === "edge" || th === "vertical") {
    const sz = Math.round(baseSz * 0.76);
    const xPos = th === "edge" ? w * 0.16 : w * 0.5;
    g.translate(xPos, h * 0.45);
    g.rotate(-Math.PI / 2);
    g.font = `800 ${sz}px ${clk.font}`;
    g.fillStyle = clk.fillCol;
    g.fillText("10:24", 0, 0);
  } else if (th === "ring" || th === "dial") {
    const sz = Math.round(baseSz * 0.85);
    const r = Math.min(w, h) * 0.26 * clk.scale;
    g.strokeStyle = th === "dial" ? "#ffd479" : acc;
    g.lineWidth = Math.max(2, baseSz * 0.04);
    if (th === "dial") g.setLineDash([4, 6]);
    g.beginPath();
    g.arc(w * 0.5, h * 0.42, r, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
    g.font = `800 ${sz}px ${clk.font}`;
    g.fillStyle = clk.fillCol;
    g.fillText("10:24", w * 0.5, h * 0.42);
  } else if (th === "frame") {
    const bw = w * 0.62;
    const bh = h * 0.46;
    const bx = (w - bw) / 2;
    const by = h * 0.22;
    g.strokeStyle = acc;
    g.lineWidth = 3;
    g.strokeRect(bx, by, bw, bh);
    g.font = `900 ${baseSz}px ${clk.font}`;
    g.fillStyle = clk.fillCol;
    g.fillText("10:24", w * 0.5, by + bh * 0.52);
  } else if (th === "flip") {
    const sz = Math.round(baseSz * 0.82);
    const cw = sz * 1.45;
    const ch = sz * 1.25;
    g.fillStyle = "rgba(8,10,16,0.82)";
    g.fillRect(w * 0.5 - cw - 6, h * 0.4 - ch / 2, cw, ch);
    g.fillRect(w * 0.5 + 6, h * 0.4 - ch / 2, cw, ch);
    g.font = `900 ${sz}px ${clk.font}`;
    g.fillStyle = clk.fillCol;
    g.fillText("10", w * 0.5 - cw / 2 - 6, h * 0.4);
    g.fillText("24", w * 0.5 + cw / 2 + 6, h * 0.4);
  } else if (th === "hud") {
    const sz = Math.round(baseSz * 0.85);
    g.font = `700 ${sz}px ${clk.font}`;
    g.fillStyle = clk.accentCol || "#5ee6ff";
    g.fillText("10:24", w * 0.5, h * 0.4);
    g.strokeStyle = clk.accentCol || "#5ee6ff";
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(w * 0.3, h * 0.4 + sz * 0.58);
    g.lineTo(w * 0.7, h * 0.4 + sz * 0.58);
    g.stroke();
  } else if (th === "polaroid" || th === "collage") {
    const sz = Math.round(baseSz * 0.72);
    const cw = sz * 2.8;
    const ch = sz * 1.65;
    g.translate(w * 0.5, h * 0.42);
    if (th === "collage") g.rotate(-0.06);
    g.fillStyle = th === "polaroid" ? "rgba(255,255,255,0.92)" : "rgba(38,44,62,0.9)";
    g.fillRect(-cw / 2, -ch / 2, cw, ch);
    g.font = `800 ${sz}px ${clk.font}`;
    g.fillStyle = th === "polaroid" ? "#1e293b" : clk.fillCol;
    g.shadowBlur = 0;
    g.fillText("10:24", 0, -ch * 0.04);
  } else if (th === "film") {
    const sz = Math.round(baseSz * 0.92);
    g.strokeStyle = "#c9a86a";
    g.lineWidth = 4;
    g.setLineDash([10, 8]);
    g.beginPath();
    g.moveTo(w * 0.14, h * 0.25);
    g.lineTo(w * 0.86, h * 0.25);
    g.moveTo(w * 0.14, h * 0.56);
    g.lineTo(w * 0.86, h * 0.56);
    g.stroke();
    g.setLineDash([]);
    g.font = `900 ${sz}px ${clk.font}`;
    g.fillStyle = clk.fillCol;
    g.fillText("10:24", w * 0.5, h * 0.41);
  } else if (th === "ribbon") {
    g.font = `italic 700 ${baseSz}px ${clk.font}`;
    g.fillStyle = clk.accentCol || "#f3a8d8";
    g.fillText("10:24", w * 0.5, h * 0.4);
  } else if (th === "ripple") {
    g.strokeStyle = acc;
    g.lineWidth = 2;
    g.beginPath();
    g.arc(w * 0.5, h * 0.42, baseSz * 1.15, 0, Math.PI * 2);
    g.stroke();
    g.font = `900 ${baseSz}px ${clk.font}`;
    g.fillStyle = clk.fillCol;
    g.fillText("10:24", w * 0.5, h * 0.42);
  } else {
    // aurora / depth
    const sz = th === "depth" ? Math.round(baseSz * 1.25) : baseSz;
    g.font = `${th === "aurora" ? "300" : "900"} ${sz}px ${clk.font}`;
    g.fillStyle = th === "aurora" && !clk.isDark ? (clk.accentCol || "#8ff0d8") : clk.fillCol;
    g.fillText("10:24", w * 0.5, h * 0.39);
    if (clk.accentCol && th === "depth") {
      g.lineWidth = Math.max(1.5, sz * 0.02);
      g.strokeStyle = clk.accentCol;
      g.shadowBlur = 0;
      g.strokeText("10:24", w * 0.5, h * 0.39);
    }
  }
  g.restore();
}

function getClockPreviewStyle(S: DockSettings): { font: string; fillCol: string; accentCol: string; scale: number; isDark: boolean } {
  const preset = S.desktopWidgetThemePresets?.[targetTheme];
  const effClockColor = preset?.clockColor ?? S.desktopWidgetClockColor ?? "auto";
  const effCustomInk = (preset?.clockCustomColor ?? S.desktopWidgetClockCustomColor ?? "").trim();
  const effAccent = (preset?.accent ?? S.desktopWidgetAccent ?? "").trim();
  const scale = Math.max(0.5, Math.min(1.5, (preset?.scale ?? S.desktopWidgetScale ?? 100) / 100));

  let fillCol = "#ffffff";
  if (effCustomInk && effCustomInk.startsWith("#")) {
    fillCol = effCustomInk;
  } else if (effClockColor === "dark") {
    fillCol = "#0f172a";
  } else if (effClockColor === "light") {
    fillCol = "#eafcff";
  }

  const font =
    targetTheme === "film" || targetTheme === "ripple" || targetTheme === "collage"
      ? '"Big Shoulders Display", "Anton", sans-serif'
      : targetTheme === "hud"
        ? '"Chakra Petch", sans-serif'
        : targetTheme === "vertical" || targetTheme === "polaroid"
          ? '"Oswald", sans-serif'
          : targetTheme === "depth" || targetTheme === "frame" || targetTheme === "flip" || targetTheme === "dial"
            ? '"Anton", "Segoe UI", sans-serif'
            : '"Outfit", "Segoe UI", sans-serif';

  const accentCol = effAccent && effAccent !== "ink" && effAccent.startsWith("#") ? effAccent : "";
  return { font, fillCol, accentCol, scale, isDark: effClockColor === "dark" && !effCustomInk };
}

async function loadSelectedImageIntoStage(): Promise<void> {
  const item = getActiveItem();
  srcImg = null;
  maskCanvas = null;
  undoStack = [];
  maskDirty = false;
  if (!item || !ctxRef) {
    renderModal();
    return;
  }

  if (item.kind === "video") {
    busyText = "";
    renderModal();
    return;
  }

  busyText = "⏳ Đang tải ảnh & mask hiện có…";
  renderModal();

  const img = await loadImage(item.url);
  srcImg = img;
  if (!img) {
    busyText = "❌ Không tải được ảnh này";
    renderModal();
    return;
  }

  const S = ctxRef.getSettings();
  const ov = S.desktopWidgetImageDepth?.[item.cacheKey];
  skyTol = ov?.tol ?? S.desktopWidgetDepthTol ?? 12;

  const mc = ensureMaskCanvas()!;
  mc.getContext("2d")!.clearRect(0, 0, mc.width, mc.height);

  if (ov?.mode !== "off") {
    const aiMode: DesktopWidgetDepthAiMode = S.desktopWidgetDepthAiMode || "fast";
    const modePrefix = aiMode === "pro" ? "v3p" : aiMode === "refined" ? "v3r" : "v3";
    const manualUrl = await loadDepthMaskCache(`manual:${item.cacheKey}`);
    const aiUrl = manualUrl
      ? undefined
      : (await loadDepthMaskCache(`${modePrefix}:${item.cacheKey}`)) ||
        (modePrefix !== "v3p" ? await loadDepthMaskCache(`v3p:${item.cacheKey}`) : undefined) ||
        (modePrefix !== "v3r" ? await loadDepthMaskCache(`v3r:${item.cacheKey}`) : undefined) ||
        (modePrefix !== "v3" ? await loadDepthMaskCache(`v3:${item.cacheKey}`) : undefined);
    const cachedUrl = manualUrl || aiUrl;
    if (cachedUrl) {
      const mImg = await loadImage(cachedUrl);
      if (mImg) drawMaskCanvasFromSource(mImg);
      cacheStatusMap.set(item.cacheKey, manualUrl ? "manual" : "ai");
    } else if (ov?.mode === "sky") {
      const sky = computeSkyMaskForStudio(img, skyTol);
      if (sky) drawMaskCanvasFromSource(sky);
    } else {
      cacheStatusMap.set(item.cacheKey, "none");
    }
  }

  busyText = "";
  renderModal();
  renderStageCanvas();
}

async function scanCacheStatuses(): Promise<void> {
  const imgs = getImageItems();
  busyText = `⏳ Đang kiểm tra cache ${imgs.length} ảnh…`;
  renderModal();
  for (const it of imgs) {
    const m = await loadDepthMaskCache(`manual:${it.cacheKey}`);
    if (m) {
      cacheStatusMap.set(it.cacheKey, "manual");
      continue;
    }
    const a = await loadDepthMaskCache(`v3:${it.cacheKey}`);
    cacheStatusMap.set(it.cacheKey, a ? "ai" : "none");
  }
  busyText = "";
  renderModal();
  renderStageCanvas();
}

async function loadFolderItems(): Promise<void> {
  if (!ctxRef) return;
  const S = ctxRef.getSettings();
  const dir = studioTab === "playlist" ? getEffectiveThemeFolder(S, targetTheme) : getEffectiveBaseFolder(S);
  activeFolder = dir;
  if (dir) {
    folderItems = await listWallpaperFolderMedia(dir);
  } else {
    // Fallback: let user review current Windows wallpaper even if folder mode is off!
    const wp = await getCurrentWallpaperDataUrl();
    if (wp?.dataUrl) {
      folderItems = [
        {
          path: "windows-wallpaper",
          name: "Hình nền Windows hiện tại",
          kind: "image",
          url: wp.dataUrl,
          cacheKey: wp.key,
        },
      ];
    } else {
      folderItems = [];
    }
  }
  selectedIdx = 0;
  if (studioTab === "depth") {
    await loadSelectedImageIntoStage();
  } else {
    renderModal();
  }
}

function updateImageDepthOverride(cacheKey: string, next: DesktopWidgetImageDepthOverride | null): void {
  if (!ctxRef) return;
  const S = ctxRef.getSettings();
  const map: Record<string, DesktopWidgetImageDepthOverride> = { ...(S.desktopWidgetImageDepth || {}) };
  if (next === null) {
    delete map[cacheKey];
  } else {
    map[cacheKey] = next;
  }
  ctxRef.patchSettings({ desktopWidgetImageDepth: map });
  void safeEmit("desktopwidget:depth-updated", { cacheKey });
}

function updateThemePreset(
  th: DesktopWidgetTheme,
  updater: (prev: DesktopWidgetThemePreset) => DesktopWidgetThemePreset | null
): void {
  if (!ctxRef) return;
  const S = ctxRef.getSettings();
  const presets = { ...(S.desktopWidgetThemePresets || {}) };
  const updated = updater({ ...(presets[th] || {}) });
  if (updated === null) {
    delete presets[th];
  } else {
    presets[th] = updated;
  }
  ctxRef.patchSettings({ desktopWidgetThemePresets: presets });
}

function renderDepthTab(S: DockSettings): string {
  const items = getStudioMediaItems();
  const totalImgs = folderItems.filter((it) => it.kind === "image").length;
  const totalVids = folderItems.filter((it) => it.kind === "video").length;
  const cur = getActiveItem();
  const isVideo = cur?.kind === "video";
  const ov = cur && !isVideo ? S.desktopWidgetImageDepth?.[cur.cacheKey] : undefined;
  const preset = S.desktopWidgetThemePresets?.[targetTheme] || {};
  const mediaThemeMap = S.desktopWidgetMediaThemeMap || {};
  const effClockColor = preset.clockColor ?? S.desktopWidgetClockColor ?? "auto";
  const effCustomInk = (preset.clockCustomColor ?? S.desktopWidgetClockCustomColor ?? "").trim();
  const effAccent = (preset.accent ?? S.desktopWidgetAccent ?? "").trim();
  const effScale = preset.scale ?? S.desktopWidgetScale ?? 100;
  const aiMode: DesktopWidgetDepthAiMode = S.desktopWidgetDepthAiMode || "fast";

  const modeBadge = isVideo
    ? `🎬 Video · Mẫu ${THEME_LABELS[targetTheme]}`
    : ov?.mode === "off"
      ? "🚫 Tắt tách nền"
      : ov?.mode === "manual"
        ? "✏️ Mask chỉnh tay"
        : ov?.mode === "sky"
          ? `🏔️ Nền trời (${ov.tol ?? skyTol})`
          : cur && cacheStatusMap.get(cur.cacheKey) === "ai"
            ? "✅ Có AI Cache"
            : "🤖 Tự động";

  const clockCardsHtml = THEME_IDS.map((id, idx) => {
    const p = S.desktopWidgetThemePresets?.[id];
    const hasPreset = Boolean(p && Object.keys(p).length > 0);
    const labelTxt = id === "stack" ? "10<br>24" : "10:24";
    return (
      `<button type="button" class="ds-clk${id === targetTheme ? " on" : ""}" data-ds-pick-th="${id}" title="Chọn mẫu ${esc(THEME_LABELS[id])}">` +
      `<i><b class="ds-cs ds-cs-${idx}">${labelTxt}</b></i>` +
      `<span>${esc(THEME_LABELS[id])}${hasPreset ? " ★" : ""}</span>` +
      `</button>`
    );
  }).join("");

  return (
    `<div class="ds-grid3">` +
    // ===== LEFT COLUMN: Folder + Scan + Filter (Tất cả / Ảnh / Video) + Thumbnails =====
    `<nav class="ds-nav">` +
    `<div class="ds-nav-acts">` +
    `<button type="button" class="ds-btn" data-ds-pick-dir="1" title="Chọn thư mục ảnh/video"><svg viewBox="0 0 24 24"><path d="M3 6h6l2 2h10v11H3z"/></svg><span>Thư mục</span></button>` +
    `<button type="button" class="ds-btn" data-ds-scan="1" title="Quét trạng thái cache trên đĩa"><svg viewBox="0 0 24 24"><path d="M13 2L4 14h7l-1 8 9-12h-7z"/></svg><span>Quét</span></button>` +
    `</div>` +
    `<div class="ds-seg ds-filter-seg">` +
    `<button type="button" class="${mediaFilter === "all" ? "on" : ""}" data-ds-filter="all">Tất cả</button>` +
    `<button type="button" class="${mediaFilter === "image" ? "on" : ""}" data-ds-filter="image">Ảnh (${totalImgs})</button>` +
    `<button type="button" class="${mediaFilter === "video" ? "on" : ""}" data-ds-filter="video">Video (${totalVids})</button>` +
    `</div>` +
    `<div class="ds-thumbs">` +
    (items.length
      ? items
          .map((it, idx) => {
            const isVidItem = it.kind === "video";
            const iov = !isVidItem ? S.desktopWidgetImageDepth?.[it.cacheKey] : undefined;
            const cst = !isVidItem ? cacheStatusMap.get(it.cacheKey) : undefined;
            const assignedTh = mediaThemeMap[it.path.toLowerCase()];
            const tag = isVidItem
              ? "🎬"
              : iov?.mode === "off"
                ? "🚫"
                : iov?.mode === "manual" || cst === "manual"
                  ? "✏️"
                  : iov?.mode === "sky"
                    ? "🏔️"
                    : cst === "ai"
                      ? "✅"
                      : "🤖";
            const mediaThumb = isVidItem
              ? `<video class="ds-vid-thumb" src="${esc(it.url)}" muted preload="metadata" playsinline></video>`
              : `<img src="${esc(it.url)}" loading="lazy" alt="" />`;
            return (
              `<button type="button" class="ds-thumb${idx === selectedIdx ? " on" : ""}" data-ds-pick="${idx}" title="${esc(it.name)}">` +
              mediaThumb +
              `<span class="ds-tag">${tag}</span>` +
              (assignedTh ? `<span class="ds-star" title="File này dùng mẫu ${esc(THEME_LABELS[assignedTh])}">★ ${esc(THEME_LABELS[assignedTh])}</span>` : "") +
              `<small>${esc(it.name)}</small>` +
              `</button>`
            );
          })
          .join("")
      : `<div class="ds-empty">Không có ${mediaFilter === "video" ? "video" : mediaFilter === "image" ? "ảnh" : "file"} nào.<br/>Bấm <b>Thư mục</b> ở trên để chọn.</div>`) +
    `</div>` +
    `</nav>` +
    // ===== CENTER COLUMN: View Toolbar + Stage + 16 Clock Cards =====
    `<main class="ds-center">` +
    `<div class="ds-toolbar">` +
    (isVideo
      ? `<span class="ds-vid-badge">🎬 Xem trước Video · Mẫu: <b>${esc(THEME_LABELS[targetTheme])}</b></span>`
      : `<div class="ds-seg ds-view-seg">` +
        `<button type="button" class="${previewView === "clock" ? "on" : ""}" data-ds-view="clock">Với đồng hồ</button>` +
        `<button type="button" class="${previewView === "overlay" ? "on" : ""}" data-ds-view="overlay">Phủ đỏ chỗ cắt</button>` +
        `<button type="button" class="${previewView === "cutout" ? "on" : ""}" data-ds-view="cutout">Chỉ chủ thể</button>` +
        `</div>`) +
    `<span class="ds-status">${esc(busyText || modeBadge)}</span>` +
    `</div>` +
    `<div class="ds-stage">` +
    (cur
      ? isVideo
        ? `<div class="ds-vid-stage">` +
          `<video id="ds-stage-vid" src="${esc(cur.url)}" autoplay loop muted playsinline></video>` +
          `<canvas id="ds-vid-overlay-cv" class="ds-vid-overlay-cv"></canvas>` +
          `</div>`
        : `<canvas id="ds-stage-cv"></canvas>`
      : `<div class="ds-empty">Chọn một ảnh hoặc video bên trái để xem trước &amp; chỉnh sửa.</div>`) +
    `</div>` +
    `<div class="ds-clk-bar"><h2>Mẫu đồng hồ · 16</h2><span class="ds-clk-cur">${esc(THEME_LABELS[targetTheme])}</span></div>` +
    `<div class="ds-clocks" id="ds-clocks">${clockCardsHtml}</div>` +
    `</main>` +
    // ===== RIGHT COLUMN: 3 Numbered Step Cards =====
    `<aside class="ds-aside">` +
    (cur && !isVideo
      ? `<section class="ds-sec">` +
        `<h2><b>1</b>Tách nền</h2>` +
        `<div class="ds-seg">` +
        `<button type="button" class="${aiMode === "fast" ? "on" : ""}" data-ds-aimode="fast">Nhanh</button>` +
        `<button type="button" class="${aiMode === "refined" ? "on" : ""}" data-ds-aimode="refined">Tinh viền</button>` +
        `<button type="button" class="${aiMode === "pro" ? "on" : ""}" data-ds-aimode="pro">Siêu nét</button>` +
        `</div>` +
        `<div class="ds-row2">` +
        `<button type="button" class="ds-btn ds-btn-ai" data-ds-recut-ai="1"><svg viewBox="0 0 24 24"><path d="M4 4l16 12M4 20L20 8M4 7a2 2 0 100-4 2 2 0 000 4zm0 14a2 2 0 100-4 2 2 0 000 4z"/></svg>Cắt bằng AI</button>` +
        `<button type="button" class="ds-btn" data-ds-recut-sky="1"><svg viewBox="0 0 24 24"><path d="M2 19l7-11 5 7 3-4 5 8z"/></svg>Cắt nền trời</button>` +
        `</div>` +
        `<label class="ds-range"><span>Ngưỡng</span><input type="range" min="3" max="60" step="1" value="${skyTol}" data-ds-tol="1"><b id="ds-tol-v">${skyTol}</b></label>` +
        `<div class="ds-row2">` +
        `<button type="button" class="ds-btn" data-ds-auto="1"><svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 108-8H5m3-3L5 4l3 3"/></svg>Về tự động</button>` +
        `<button type="button" class="ds-btn ds-btn-wn" data-ds-off="1"><svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 100 18 9 9 0 000-18zM6 6l12 12"/></svg>Tắt tách nền</button>` +
        `</div>` +
        `</section>` +
        `<section class="ds-sec">` +
        `<h2><b>2</b>Chỉnh mép &amp; Khoanh vùng</h2>` +
        `<div class="ds-seg">` +
        `<button type="button" class="${brushTool === "add" ? "on" : ""}" data-ds-tool="add">Tô thêm (+)</button>` +
        `<button type="button" class="${brushTool === "erase" ? "on" : ""}" data-ds-tool="erase">Tẩy bớt (-)</button>` +
        `</div>` +
        `<div class="ds-seg">` +
        `<button type="button" class="${brushTool === "box-ai" ? "on" : ""}" data-ds-tool="box-ai" title="Kéo khung trên ảnh để AI chỉ cắt lại đúng vùng khoanh">⬚ Khoanh AI</button>` +
        `<button type="button" class="${brushTool === "box-erase" ? "on" : ""}" data-ds-tool="box-erase" title="Kéo khung trên ảnh để xóa nhanh toàn bộ vùng thừa">✂️ Khoanh xóa</button>` +
        `</div>` +
        `<label class="ds-range"><span>Cỡ cọ</span><input type="range" min="8" max="90" step="2" value="${brushSize}" data-ds-bsz="1"><b id="ds-bsz-v">${brushSize}px</b></label>` +
        `<div class="ds-row2">` +
        `<button type="button" class="ds-btn" data-ds-undo="1"${undoStack.length ? "" : " disabled"}><svg viewBox="0 0 24 24"><path d="M9 7L4 12l5 5M4 12h11a5 5 0 010 10"/></svg>Hoàn tác (${undoStack.length})</button>` +
        `<button type="button" class="ds-btn" data-ds-clear-mask="1"><svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14"/></svg>Xóa nét</button>` +
        `<button type="button" class="ds-btn ds-btn-save ds-span2" data-ds-save="1"><svg viewBox="0 0 24 24"><path d="M4 4h13l3 3v13H4zM8 4v5h7V4M8 20v-6h8v6"/></svg>Lưu mask${maskDirty ? " *" : ""}</button>` +
        `</div>` +
        `</section>`
      : isVideo
        ? `<div class="ds-vid-note">🎬 Video nền không tách được chủ thể AI, nên bạn chọn mẫu đồng hồ ở giữa, chỉnh màu chữ &amp; cỡ chữ bên dưới rồi bấm <b>Gán cho mẫu</b> hoặc <b>Dùng mẫu này</b>.</div>`
        : "") +
    `<section class="ds-sec">` +
    `<h2><b>${isVideo ? "1" : "3"}</b>Màu chữ và cỡ</h2>` +
    `<div class="ds-seg">` +
    `<button type="button" class="${!effCustomInk && effClockColor === "auto" ? "on" : ""}" data-ds-ink="auto">Tự động</button>` +
    `<button type="button" class="${!effCustomInk && effClockColor === "smart" ? "on" : ""}" data-ds-ink="smart">Đa vùng</button>` +
    `<button type="button" class="${!effCustomInk && effClockColor === "light" ? "on" : ""}" data-ds-ink="light">Sáng</button>` +
    `<button type="button" class="${!effCustomInk && effClockColor === "dark" ? "on" : ""}" data-ds-ink="dark">Tối</button>` +
    `</div>` +
    `<div class="ds-color-row">` +
    `<label class="ds-col-chip"><input type="color" class="ds-colpick" value="${effCustomInk && effCustomInk.startsWith("#") ? effCustomInk : "#eafcff"}" data-ds-ink-pick="1"><span>Màu chữ riêng</span></label>` +
    `<label class="ds-col-chip"><input type="color" class="ds-colpick" value="${effAccent && effAccent.startsWith("#") ? effAccent : "#5ee6c8"}" data-ds-acc-pick="1"><span>Màu nhấn riêng</span></label>` +
    `</div>` +
    `<div class="ds-seg">` +
    `<button type="button" class="${!effAccent ? "on" : ""}" data-ds-acc="">Nhấn mặc định</button>` +
    `<button type="button" class="${effAccent === "ink" ? "on" : ""}" data-ds-acc="ink">Theo chữ</button>` +
    `</div>` +
    `<label class="ds-range"><span>Cỡ chữ</span><input type="range" min="50" max="150" step="5" value="${effScale}" data-ds-scale="1"><b id="ds-sc-v">${effScale}%</b></label>` +
    `</section>` +
    `</aside>` +
    `</div>`
  );
}

function renderPlaylistTab(S: DockSettings): string {
  const preset = S.desktopWidgetThemePresets?.[targetTheme] || {};
  const selectedSet = new Set((preset.selectedMedia || []).map((p) => p.toLowerCase()));
  const excludedSet = new Set((S.desktopWidgetExcludedMedia || []).map((p) => p.toLowerCase()));
  const themeFolder = (preset.mediaFolder || "").trim();
  const effectiveFolder = getEffectiveThemeFolder(S, targetTheme);

  return (
    `<div class="ds-pl">` +
    `<div class="ds-pl-bar">` +
    `<label class="ds-pl-th">Mẫu đồng hồ:` +
    `<select data-ds-pl-th="1">` +
    (Object.keys(THEME_LABELS) as DesktopWidgetTheme[])
      .map(
        (id) =>
          `<option value="${id}"${id === targetTheme ? " selected" : ""}>${esc(THEME_LABELS[id])}${S.desktopWidgetThemePresets?.[id]?.selectedMedia?.length || S.desktopWidgetThemePresets?.[id]?.mediaFolder ? " ★" : ""}</option>`
      )
      .join("") +
    `</select></label>` +
    `<div class="ds-pl-acts">` +
    `<button type="button" class="sb on" data-ds-pl-dir="1">📂 Thư mục riêng</button>` +
    (themeFolder ? `<button type="button" class="sb" data-ds-pl-clrdir="1">✕ Dùng thư mục chung</button>` : "") +
    `<button type="button" class="sb" data-ds-pl-all="1">✓ Chọn hết</button>` +
    `<button type="button" class="sb" data-ds-pl-reset="1">↺ Mặc định (tất cả)</button>` +
    `</div>` +
    `</div>` +
    `<div class="ds-pl-sub">` +
    `<span>Nguồn: <b>${esc(effectiveFolder || "Chưa chọn thư mục")}</b>${themeFolder ? " (Thư mục riêng của mẫu này)" : " (Thư mục chung)"}</span>` +
    `<span>${selectedSet.size > 0 ? `Đã chọn riêng <b>${selectedSet.size}</b> / ${folderItems.length} file` : `Đang dùng toàn bộ <b>${folderItems.length}</b> file (trừ ${excludedSet.size} file bị loại)`}</span>` +
    `</div>` +
    `<div class="ds-pl-grid">` +
    (folderItems.length
      ? folderItems
          .map((it) => {
            const lower = it.path.toLowerCase();
            const isSel = selectedSet.has(lower);
            const isExc = excludedSet.has(lower);
            return (
              `<div class="ds-pl-card${isSel ? " sel" : ""}${isExc ? " exc" : ""}">` +
              `<button type="button" class="ds-pl-pick" data-ds-pl-toggle="${esc(it.path)}" title="${esc(it.name)}">` +
              (it.kind === "video"
                ? `<div class="ds-pl-vid">🎬 VIDEO</div>`
                : `<img src="${esc(it.url)}" loading="lazy" alt="" />`) +
              `<span class="ds-pl-chk">${isSel ? "✓" : ""}</span>` +
              `<small>${esc(it.name)}</small>` +
              `</button>` +
              `<button type="button" class="ds-pl-exc" data-ds-pl-exc="${esc(it.path)}" title="${isExc ? "Bỏ ẩn (hiện lại trong mọi slide)" : "Ẩn file này khỏi tất cả slide"}">${isExc ? "👁️" : "🚫"}</button>` +
              `</div>`
            );
          })
          .join("")
      : `<div class="ds-empty">Hãy chọn thư mục Ảnh + Video để lọc ảnh riêng cho từng mẫu đồng hồ.</div>`) +
    `</div>` +
    `</div>`
  );
}

function renderModal(): void {
  if (!modalEl || !ctxRef) return;
  const S = ctxRef.getSettings();
  const isCurrentActive = (S.desktopWidgetTheme || "aurora") === targetTheme;
  const cur = getActiveItem();
  const assignedTh = cur ? S.desktopWidgetMediaThemeMap?.[cur.path.toLowerCase()] : undefined;
  const isSameAssigned = Boolean(assignedTh && assignedTh === targetTheme);
  const pinLabel = isSameAssigned
    ? `Đã gán · ${THEME_LABELS[targetTheme]}`
    : assignedTh
      ? `Đổi sang ${THEME_LABELS[targetTheme]}`
      : `Gán cho file này`;

  modalEl.innerHTML =
    `<div class="ds-backdrop" data-ds-close="1"></div>` +
    `<div class="ds-dialog">` +
    `<header class="ds-head">` +
    `<div class="ds-title"><h1>Depth Studio</h1></div>` +
    `<button type="button" class="ds-hbtn${studioTab === "playlist" ? " on" : ""}" data-ds-tab="${studioTab === "playlist" ? "depth" : "playlist"}"><svg viewBox="0 0 24 24"><path d="M3 4h18v16H3zM3 17l6-6 5 5 3-3 4 4"/></svg>${studioTab === "playlist" ? "Quay lại Studio" : "Bộ ảnh riêng"}</button>` +
    (cur && studioTab === "depth"
      ? `<button type="button" class="ds-hbtn${isSameAssigned ? " pinned" : ""}" data-ds-pin-img="1" title="Khi slider chạy tới ảnh/video này sẽ tự bật mẫu ${esc(THEME_LABELS[targetTheme])}"><svg viewBox="0 0 24 24"><path d="M12 3l3 6 6 1-4.5 4 1 6-5.5-3-5.5 3 1-6L3 10l6-1z"/></svg>${esc(pinLabel)}</button>`
      : "") +
    `<button type="button" class="ds-hbtn ds-primary" data-ds-apply-th="1" title="Áp dụng mẫu ${esc(THEME_LABELS[targetTheme])} cho Widget Desktop"><svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></svg>${isCurrentActive ? `Đang dùng · ${esc(THEME_LABELS[targetTheme])}` : `Dùng ${esc(THEME_LABELS[targetTheme])}`}</button>` +
    `<button type="button" class="ds-xbtn" data-ds-close="1" aria-label="Đóng" title="Đóng">×</button>` +
    `</header>` +
    `<div class="ds-body">` +
    (studioTab === "depth" ? renderDepthTab(S) : renderPlaylistTab(S)) +
    `</div>` +
    `</div>`;

  if (studioTab === "depth") {
    void syncStudioGalleryThumbs();
    if (cur?.kind === "video") {
      window.requestAnimationFrame(() => {
        renderVideoOverlayCanvas();
        startPreviewLoopIfNeeded();
      });
    } else if (srcImg) {
      window.requestAnimationFrame(() => {
        renderStageCanvas();
        if (previewView === "clock") startPreviewLoopIfNeeded();
        else stopPreviewLoop();
      });
    } else {
      stopPreviewLoop();
    }
  } else {
    stopPreviewLoop();
  }
}

function bindModalEvents(el: HTMLElement): void {
  el.addEventListener("pointerdown", (e) => {
    const cv = (e.target as HTMLElement | null)?.closest<HTMLCanvasElement>("#ds-stage-cv");
    if (!cv || studioTab !== "depth" || !srcImg) return;
    e.preventDefault();
    cv.setPointerCapture(e.pointerId);
    if (brushTool === "box-ai" || brushTool === "box-erase") {
      const r = cv.getBoundingClientRect();
      const x = ((e.clientX - r.left) / Math.max(1, r.width)) * cv.width;
      const y = ((e.clientY - r.top) / Math.max(1, r.height)) * cv.height;
      dragBoxStage = { x0: x, y0: y, x1: x, y1: y };
      isPainting = true;
      renderStageCanvas();
      return;
    }
    pushUndo();
    isPainting = true;
    lastPt = null;
    paintBrushAt(e.clientX, e.clientY, true);
  });

  el.addEventListener("pointermove", (e) => {
    if (!isPainting) return;
    if (dragBoxStage) {
      const cv = el.querySelector<HTMLCanvasElement>("#ds-stage-cv");
      if (!cv) return;
      const r = cv.getBoundingClientRect();
      dragBoxStage.x1 = Math.max(0, Math.min(cv.width, ((e.clientX - r.left) / Math.max(1, r.width)) * cv.width));
      dragBoxStage.y1 = Math.max(0, Math.min(cv.height, ((e.clientY - r.top) / Math.max(1, r.height)) * cv.height));
      renderStageCanvas();
      return;
    }
    paintBrushAt(e.clientX, e.clientY, false);
  });

  const endPaint = () => {
    if (dragBoxStage) {
      const finishedBox = { ...dragBoxStage };
      dragBoxStage = null;
      isPainting = false;
      renderStageCanvas();
      void applyRegionBoxTool(finishedBox);
      return;
    }
    isPainting = false;
    lastPt = null;
  };
  el.addEventListener("pointerup", endPaint);
  el.addEventListener("pointercancel", endPaint);

  el.addEventListener("input", (e) => {
    const inp = e.target as HTMLInputElement | null;
    if (!inp) return;
    if (inp.dataset.dsBsz) {
      brushSize = Math.max(8, Math.min(90, Number(inp.value) || 32));
      const lbl = el.querySelector("#ds-bsz-v");
      if (lbl) lbl.textContent = `${brushSize}px`;
      return;
    }
    if (inp.dataset.dsTol) {
      skyTol = Math.max(3, Math.min(60, Number(inp.value) || 12));
      const lbl = el.querySelector("#ds-tol-v");
      if (lbl) lbl.textContent = `${skyTol}`;
      if (srcImg) {
        const sky = computeSkyMaskForStudio(srcImg, skyTol);
        if (sky) {
          drawMaskCanvasFromSource(sky);
          maskDirty = true;
          renderStageCanvas();
        }
      }
      return;
    }
    if (inp.dataset.dsScale) {
      const sc = Math.max(50, Math.min(150, Number(inp.value) || 100));
      const lbl = el.querySelector("#ds-sc-v");
      if (lbl) lbl.textContent = `${sc}%`;
      updateThemePreset(targetTheme, (prev) => ({ ...prev, scale: sc }));
      if (ctxRef && (ctxRef.getSettings().desktopWidgetTheme || "aurora") === targetTheme) {
        ctxRef.patchSettings({ desktopWidgetScale: sc });
      }
      renderStageCanvas();
      renderVideoOverlayCanvas();
      return;
    }
    if (inp.dataset.dsInkPick) {
      updateThemePreset(targetTheme, (prev) => ({ ...prev, clockCustomColor: inp.value }));
      if (ctxRef && (ctxRef.getSettings().desktopWidgetTheme || "aurora") === targetTheme) {
        ctxRef.patchSettings({ desktopWidgetClockCustomColor: inp.value });
      }
      renderStageCanvas();
      renderVideoOverlayCanvas();
      return;
    }
    if (inp.dataset.dsAccPick) {
      updateThemePreset(targetTheme, (prev) => ({ ...prev, accent: inp.value }));
      if (ctxRef && (ctxRef.getSettings().desktopWidgetTheme || "aurora") === targetTheme) {
        ctxRef.patchSettings({ desktopWidgetAccent: inp.value });
      }
      renderStageCanvas();
      renderVideoOverlayCanvas();
    }
  });

  // Vertical mouse wheel scrolls the horizontal 16-clock strip smoothly
  el.addEventListener(
    "wheel",
    (e) => {
      const strip = (e.target as HTMLElement | null)?.closest<HTMLElement>("#ds-clocks");
      if (strip && strip.scrollWidth > strip.clientWidth) {
        strip.scrollLeft += e.deltaY;
        e.preventDefault();
      }
    },
    { passive: false }
  );

  el.addEventListener("change", (e) => {
    const sel = (e.target as HTMLElement | null)?.closest<HTMLSelectElement>("[data-ds-pl-th]");
    if (sel?.value) {
      targetTheme = sel.value as DesktopWidgetTheme;
      void loadFolderItems();
    }
  });

  el.addEventListener("click", (e) => {
    const t = (e.target as HTMLElement | null)?.closest<HTMLElement>(
      "[data-ds-close],[data-ds-tab],[data-ds-pick],[data-ds-pick-dir],[data-ds-filter],[data-ds-pick-th],[data-ds-apply-th],[data-ds-pin-img],[data-ds-clear-mask],[data-ds-ink],[data-ds-acc],[data-ds-view],[data-ds-tool],[data-ds-undo],[data-ds-save],[data-ds-aimode],[data-ds-recut-ai],[data-ds-recut-sky],[data-ds-off],[data-ds-auto],[data-ds-scan],[data-ds-pl-dir],[data-ds-pl-clrdir],[data-ds-pl-all],[data-ds-pl-reset],[data-ds-pl-toggle],[data-ds-pl-exc]"
    );
    if (!t || !ctxRef) return;

    if (t.dataset.dsClose) {
      closeDepthStudio();
      return;
    }
    if (t.dataset.dsFilter) {
      const nextF = t.dataset.dsFilter as MediaFilter;
      if (nextF !== mediaFilter) {
        mediaFilter = nextF;
        selectedIdx = 0;
        void loadSelectedImageIntoStage();
      }
      return;
    }
    if (t.dataset.dsPickTh) {
      const nextTh = t.dataset.dsPickTh as DesktopWidgetTheme;
      const prevFolder = getEffectiveThemeFolder(ctxRef.getSettings(), targetTheme);
      targetTheme = nextTh;
      const nextFolder = getEffectiveThemeFolder(ctxRef.getSettings(), targetTheme);
      if (prevFolder !== nextFolder) {
        void loadFolderItems();
      } else {
        renderModal();
      }
      return;
    }
    if (t.dataset.dsApplyTh) {
      ctxRef.patchSettings({ desktopWidgetTheme: targetTheme });
      renderModal();
      showSettingsToast("🎨 Đã chuyển mẫu Widget", THEME_LABELS[targetTheme]);
      return;
    }
    if (t.dataset.dsPickDir) {
      void pickWallpaperFolder().then((folder) => {
        if (!folder || !ctxRef) return;
        const S = ctxRef.getSettings();
        const folders = { ...(S.desktopWidgetMediaFolders || {}), 0: folder };
        ctxRef.patchSettings({
          desktopWidgetMediaMode: "folder",
          desktopWidgetMediaFolder: folder,
          desktopWidgetMediaFolders: folders,
        });
        void loadFolderItems();
        showSettingsToast("📂 Đã chọn thư mục ảnh nền", folder);
      });
      return;
    }
    if (t.dataset.dsPinImg) {
      const cur = getActiveItem();
      if (!cur) return;
      const lower = cur.path.toLowerCase();
      const S = ctxRef.getSettings();
      const nextMap: Record<string, DesktopWidgetTheme> = { ...(S.desktopWidgetMediaThemeMap || {}) };
      const wasSame = nextMap[lower] === targetTheme;
      if (wasSame) {
        delete nextMap[lower];
        showSettingsToast("☆ Đã bỏ gán mẫu đồng hồ", cur.name);
      } else {
        nextMap[lower] = targetTheme;
        showSettingsToast(`★ Đã gán ${THEME_LABELS[targetTheme]}`, cur.name);
      }
      // Also release any accidental 1-file selectedMedia lock on this theme so the folder slideshow keeps rotating
      const presets = { ...(S.desktopWidgetThemePresets || {}) };
      const curP = presets[targetTheme];
      if (curP?.selectedMedia && curP.selectedMedia.length === 1 && curP.selectedMedia[0].toLowerCase() === lower) {
        const cleaned = { ...curP };
        delete cleaned.selectedMedia;
        if (Object.keys(cleaned).length) presets[targetTheme] = cleaned;
        else delete presets[targetTheme];
        ctxRef.patchSettings({ desktopWidgetMediaThemeMap: nextMap, desktopWidgetThemePresets: presets });
      } else {
        ctxRef.patchSettings({ desktopWidgetMediaThemeMap: nextMap });
      }
      renderModal();
      return;
    }
    if (t.dataset.dsClearMask) {
      if (maskCanvas) {
        pushUndo();
        maskCanvas.getContext("2d")!.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
        maskDirty = true;
        renderStageCanvas();
        renderModal();
      }
      return;
    }
    if (t.dataset.dsInk) {
      const mode = t.dataset.dsInk as "auto" | "smart" | "light" | "dark";
      updateThemePreset(targetTheme, (prev) => ({ ...prev, clockColor: mode, clockCustomColor: "" }));
      if ((ctxRef.getSettings().desktopWidgetTheme || "aurora") === targetTheme) {
        ctxRef.patchSettings({ desktopWidgetClockColor: mode, desktopWidgetClockCustomColor: "" });
      }
      renderModal();
      return;
    }
    if (t.dataset.dsAcc !== undefined) {
      const acc = t.dataset.dsAcc;
      updateThemePreset(targetTheme, (prev) => ({ ...prev, accent: acc }));
      if ((ctxRef.getSettings().desktopWidgetTheme || "aurora") === targetTheme) {
        ctxRef.patchSettings({ desktopWidgetAccent: acc });
      }
      renderModal();
      return;
    }
    if (t.dataset.dsTab) {
      studioTab = t.dataset.dsTab === "playlist" ? "playlist" : "depth";
      void loadFolderItems();
      return;
    }
    if (t.dataset.dsScan) {
      void scanCacheStatuses();
      return;
    }
    if (t.dataset.dsPick !== undefined) {
      selectedIdx = Number(t.dataset.dsPick) || 0;
      const picked = getActiveItem();
      const assigned = picked ? ctxRef.getSettings().desktopWidgetMediaThemeMap?.[picked.path.toLowerCase()] : undefined;
      if (assigned && THEME_IDS.includes(assigned)) {
        targetTheme = assigned;
      }
      void loadSelectedImageIntoStage();
      return;
    }
    if (t.dataset.dsView) {
      previewView = t.dataset.dsView as PreviewView;
      renderModal();
      return;
    }
    if (t.dataset.dsTool) {
      const nextTool = t.dataset.dsTool as BrushTool;
      brushTool =
        nextTool === "erase" || nextTool === "box-ai" || nextTool === "box-erase" ? nextTool : "add";
      renderModal();
      return;
    }
    if (t.dataset.dsUndo) {
      popUndo();
      renderModal();
      return;
    }
    if (t.dataset.dsSave) {
      const item = getActiveItem();
      if (!item || !maskCanvas) return;
      void (async () => {
        try {
          busyText = "💾 Đang lưu mask vào đĩa…";
          renderModal();
          const dataUrl = maskCanvas!.toDataURL("image/png");
          await saveDepthMaskCache(`manual:${item.cacheKey}`, dataUrl);
          cacheStatusMap.set(item.cacheKey, "manual");
          updateImageDepthOverride(item.cacheKey, {
            mode: "manual",
            tol: skyTol,
            updatedAt: Date.now(),
          });
          maskDirty = false;
          busyText = "";
          renderModal();
          showSettingsToast("💾 Đã lưu Mask chỉnh tay", item.name);
        } catch (err) {
          busyText = "";
          renderModal();
          showSettingsToast("❌ Lưu Mask thất bại", String(err));
        }
      })();
      return;
    }
    if (t.dataset.dsAimode) {
      const nextMode: DesktopWidgetDepthAiMode =
        t.dataset.dsAimode === "pro"
          ? "pro"
          : t.dataset.dsAimode === "refined"
            ? "refined"
            : "fast";
      ctxRef.patchSettings({ desktopWidgetDepthAiMode: nextMode });
      renderModal();
      return;
    }
    if (t.dataset.dsRecutAi) {
      const item = getActiveItem();
      if (!item || !srcImg) return;
      const aiMode: DesktopWidgetDepthAiMode = ctxRef.getSettings().desktopWidgetDepthAiMode || "fast";
      const modePrefix = aiMode === "pro" ? "v3p" : aiMode === "refined" ? "v3r" : "v3";
      const modeName = aiMode === "pro" ? "AI Siêu nét (ISNet)" : aiMode === "refined" ? "AI Tinh viền" : "AI Nhanh";
      void (async () => {
        try {
          busyText = `🤖 Đang chạy ${modeName}…`;
          renderModal();
          const seg = await runAiSegByMode(srcImg!, aiMode, (label) => {
            busyText = label;
            const st = modalEl?.querySelector<HTMLElement>(".ds-status");
            if (st) st.textContent = label;
          });
          if (seg) {
            pushUndo();
            drawMaskCanvasFromSource(seg);
            maskDirty = true;
            try {
              const dataUrl = seg.toDataURL("image/png");
              await saveDepthMaskCache(`${modePrefix}:${item.cacheKey}`, dataUrl);
              cacheStatusMap.set(item.cacheKey, "ai");
            } catch {
              // ignore
            }
            busyText = "";
            renderModal();
            showSettingsToast(`✅ ${modeName} đã cắt xong`, "Bấm 'Lưu Mask' nếu muốn khóa kết quả này");
          } else {
            busyText = "";
            renderModal();
            showSettingsToast("⚠️ AI không tách được chủ thể", "Thử chế độ '✨ Siêu nét', 'Cắt theo nền trời' hoặc tô tay (+)");
          }
        } catch (err) {
          busyText = "";
          renderModal();
          showSettingsToast(`❌ Lỗi ${modeName}`, err instanceof Error ? err.message : String(err));
        }
      })();
      return;
    }
    if (t.dataset.dsRecutSky) {
      const item = getActiveItem();
      if (!item || !srcImg) return;
      const sky = computeSkyMaskForStudio(srcImg, skyTol);
      if (sky) {
        pushUndo();
        drawMaskCanvasFromSource(sky);
        maskDirty = true;
        updateImageDepthOverride(item.cacheKey, { mode: "sky", tol: skyTol, updatedAt: Date.now() });
        renderModal();
        showSettingsToast("🏔️ Đã áp dụng cắt theo nền trời", `Ngưỡng ${skyTol} · Có thể tô/tẩy thêm rồi bấm Lưu Mask`);
      } else {
        showSettingsToast("⚠️ Không tách được nền trời", "Thử kéo tăng thanh 'Ngưỡng trời' hoặc dùng cọ tô tay");
      }
      return;
    }
    if (t.dataset.dsOff) {
      const item = getActiveItem();
      if (!item) return;
      updateImageDepthOverride(item.cacheKey, { mode: "off", updatedAt: Date.now() });
      if (maskCanvas) {
        maskCanvas.getContext("2d")!.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
      }
      maskDirty = false;
      renderModal();
      showSettingsToast("🚫 Đã tắt Depth cho ảnh này", item.name);
      return;
    }
    if (t.dataset.dsAuto) {
      const item = getActiveItem();
      if (!item) return;
      updateImageDepthOverride(item.cacheKey, null);
      showSettingsToast("↺ Đã khôi phục chế độ Tự động", item.name);
      void loadSelectedImageIntoStage();
      return;
    }

    // Playlist tab actions
    if (t.dataset.dsPlDir) {
      void pickWallpaperFolder().then((folder) => {
        if (!folder) return;
        updateThemePreset(targetTheme, (prev) => ({
          ...prev,
          mediaFolder: folder,
          selectedMedia: [],
        }));
        void loadFolderItems();
      });
      return;
    }
    if (t.dataset.dsPlClrdir) {
      updateThemePreset(targetTheme, (prev) => {
        const next = { ...prev };
        delete next.mediaFolder;
        delete next.selectedMedia;
        return Object.keys(next).length ? next : null;
      });
      void loadFolderItems();
      return;
    }
    if (t.dataset.dsPlAll) {
      const allPaths = folderItems.map((it) => it.path);
      updateThemePreset(targetTheme, (prev) => ({ ...prev, selectedMedia: allPaths }));
      renderModal();
      return;
    }
    if (t.dataset.dsPlReset) {
      updateThemePreset(targetTheme, (prev) => {
        const next = { ...prev };
        delete next.selectedMedia;
        return Object.keys(next).length ? next : null;
      });
      renderModal();
      return;
    }
    if (t.dataset.dsPlToggle) {
      const p = t.dataset.dsPlToggle;
      const lower = p.toLowerCase();
      updateThemePreset(targetTheme, (prev) => {
        const cur = prev.selectedMedia || [];
        const exists = cur.some((x) => x.toLowerCase() === lower);
        const nextSel = exists ? cur.filter((x) => x.toLowerCase() !== lower) : [...cur, p];
        return { ...prev, selectedMedia: nextSel };
      });
      renderModal();
      return;
    }
    if (t.dataset.dsPlExc) {
      const p = t.dataset.dsPlExc;
      const lower = p.toLowerCase();
      const S = ctxRef.getSettings();
      const cur = S.desktopWidgetExcludedMedia || [];
      const exists = cur.some((x) => x.toLowerCase() === lower);
      const nextExc = exists ? cur.filter((x) => x.toLowerCase() !== lower) : [...cur, p];
      ctxRef.patchSettings({ desktopWidgetExcludedMedia: nextExc });
      renderModal();
    }
  });
}

export function openDepthStudio(
  ctx: StudioContext,
  initialTab: StudioMode = "depth",
  initialTheme?: DesktopWidgetTheme
): void {
  ctxRef = ctx;
  studioTab = initialTab;
  targetTheme = initialTheme || ctx.getSettings().desktopWidgetTheme || "depth";
  if (!modalEl) {
    modalEl = document.createElement("div");
    modalEl.className = "ds-root";
    bindModalEvents(modalEl);
    document.body.appendChild(modalEl);
  }
  modalEl.classList.add("open");
  renderModal();
  void loadFolderItems();
}

export function closeDepthStudio(): void {
  stopPreviewLoop();
  if (!modalEl) return;
  modalEl.classList.remove("open");
  srcImg = null;
  maskCanvas = null;
  undoStack = [];
  isPainting = false;
  lastPt = null;
}

export function isDepthStudioOpen(): boolean {
  return Boolean(modalEl?.classList.contains("open"));
}
