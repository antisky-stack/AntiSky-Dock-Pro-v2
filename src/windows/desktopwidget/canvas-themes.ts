import {
  getCurrentWallpaperDataUrl,
  loadDepthMaskCache,
  requestAiDepthJob,
  safeEmit,
  safeListen,
  saveDepthMaskCache,
} from "../../core/tauri-bridge";
import type {
  DesktopWidgetDepthAiMode,
  DesktopWidgetImageDepthOverride,
} from "../../core/state";

export interface DepthStatusPayload {
  state: "off" | "loading" | "ai-ok" | "sky-ok" | "skipped-complex" | "offline" | "video";
  label: string;
}

let lastDepthStatus: DepthStatusPayload = {
  state: "off",
  label: "Chưa phân tích hình nền hiện tại",
};

function reportDepthStatus(state: DepthStatusPayload["state"], label: string): void {
  if (lastDepthStatus.state === state && lastDepthStatus.label === label) return;
  lastDepthStatus = { state, label };
  void safeEmit("desktopwidget:depth-status", lastDepthStatus);
}

export function emitCurrentDepthStatus(): void {
  void safeEmit("desktopwidget:depth-status", lastDepthStatus);
}

export type CanvasThemeId =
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

export function isCanvasTheme(t: string): t is CanvasThemeId {
  return (
    t === "depth" ||
    t === "frame" ||
    t === "flip" ||
    t === "vertical" ||
    t === "dial" ||
    t === "hud" ||
    t === "polaroid" ||
    t === "film" ||
    t === "ripple" ||
    t === "collage"
  );
}

export interface CanvasRenderContext {
  g: CanvasRenderingContext2D;
  W: number;
  H: number;
  t: number;
  dt: number;
  now: number;
  playing: boolean;
  showMusic: boolean;
  solidBg: boolean;
  title: string;
  coverDataUrl: string | null;
  hdCoverUrl: string | null;
  scale: number; // 0.5 .. 1.5 (clock/widget size)
  textScale: number; // 0.7 .. 1.4 (date & track title size)
  bassScale: number; // 0.4 .. 2.0 (visualizer bar height / sensitivity)
  barWidthScale: number; // 0.5 .. 2.0 (bar thickness / stroke width)
  posOffX: number; // -0.4 .. 0.4 (horizontal shift)
  posOffY: number; // -0.35 .. 0.35 (vertical shift)
  depthEffect: boolean; // global Depth Effect toggle
  accentHex: string; // "" = theme default
  inkColor: string;
  muteColor: string;
  musicInkColor?: string;
  musicMuteColor?: string;
  clockHaloColor?: string;
  safeTop: number;
  safeBottom: number;
  depthTol: number;
  depthX: number; // 0.1..0.9
  depthY: number; // 0.15..0.8
  clock24h?: boolean;
  showSeconds?: boolean;
  showDate?: boolean;
  dateFormat?: "vi" | "en" | "short";
  hideBuiltinViz?: boolean;
}

let lastClassicBg: DrawableBg | null = null;
let lastClassicFront: HTMLCanvasElement | null = null;
let lastClassicW = 0;
let lastClassicH = 0;
let lastClassicDrawFg = false;
let lastClassicVideo = false;

export function invalidateClassicDepthCache(): void {
  lastClassicBg = null;
  lastClassicFront = null;
  lastClassicW = 0;
  lastClassicH = 0;
}

/**
 * Downscales oversized 4K/8K slide images to viewport resolution so WebView2 does not hold
 * 33–132 MB raw RGBA bitmaps in RAM/VRAM on a 1080p/1440p monitor.
 */
export function downscaleImageForViewport(
  img: HTMLImageElement,
  maxW: number,
  maxH: number
): DrawableBg {
  const nw = img.naturalWidth || img.width;
  const nh = img.naturalHeight || img.height;
  if (nw <= 0 || nh <= 0) return img;
  const limitW = Math.max(640, maxW);
  const limitH = Math.max(360, maxH);
  if (nw <= limitW && nh <= limitH) return img;
  const ratio = Math.min(limitW / nw, limitH / nh);
  const tw = Math.max(1, Math.round(nw * ratio));
  const th = Math.max(1, Math.round(nh * ratio));
  const c = document.createElement("canvas");
  c.width = tw;
  c.height = th;
  const cx = c.getContext("2d");
  if (!cx) return img;
  cx.imageSmoothingEnabled = true;
  cx.imageSmoothingQuality = "high";
  cx.drawImage(img, 0, 0, tw, th);
  return c;
}

/**
 * Draws the full-screen wallpaper background + AI foreground mask on separate canvases
 * so ALL 6 classic HTML themes (Aurora, Ring, Corner, Stack, Ribbon, Edge) also get Depth Effect!
 * Cached by `(bg, front, W, H, drawFg)` so idle frames do 0 redundant full-screen redraws.
 */
export function renderClassicDepthLayers(
  bgCanvas: HTMLCanvasElement,
  fgCanvas: HTMLCanvasElement,
  W: number,
  H: number,
  tol: number,
  drawFg = true
): void {
  if (videoBgActive) {
    if (!lastClassicVideo) {
      lastClassicVideo = true;
      lastClassicBg = null;
      lastClassicFront = null;
      const bx = bgCanvas.getContext("2d");
      if (bx) bx.clearRect(0, 0, W, H);
      const fx = fgCanvas.getContext("2d");
      if (fx) fx.clearRect(0, 0, W, H);
    }
    return;
  }
  const bg: DrawableBg = getActiveWallpaperBg();
  const front = drawFg ? getForegroundLayer(bg, tol) : null;
  if (
    !lastClassicVideo &&
    bg === lastClassicBg &&
    front === lastClassicFront &&
    W === lastClassicW &&
    H === lastClassicH &&
    drawFg === lastClassicDrawFg
  ) {
    return;
  }
  lastClassicVideo = false;
  lastClassicBg = bg;
  lastClassicFront = front;
  lastClassicW = W;
  lastClassicH = H;
  lastClassicDrawFg = drawFg;

  const [x, y, w, hhImg] = fitCover(bg, W, H, 1.0);

  const bx = bgCanvas.getContext("2d");
  if (bx) {
    bx.clearRect(0, 0, W, H);
    bx.drawImage(bg, x, y, w, hhImg);
  }
  const fx = fgCanvas.getContext("2d");
  if (fx) {
    fx.clearRect(0, 0, W, H);
    if (front) fx.drawImage(front, x, y, w, hhImg);
  }
}

const N = 72;
const TAU = Math.PI * 2;
const S = new Array<number>(N).fill(0);
let bass = 0;

let liveBars: number[] = [];
let liveBarsAt = 0;

/** Receives normalized `[0.0..1.0]` spectrum bands from `listenAudioSpectrum`. */
export function pushLiveSpectrum(bars: number[]): void {
  liveBars = bars.map((v) => Math.max(0, Math.min(1, Number(v || 0))));
  liveBarsAt = Date.now();
}

function colorToRgba(col: string, alpha: number): string {
  const s = col.trim();
  const rgbMatch = s.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgbMatch) {
    return `rgba(${rgbMatch[1]},${rgbMatch[2]},${rgbMatch[3]},${alpha})`;
  }
  const clean = s.replace(/^#/, "");
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16) || 255;
    const g = parseInt(clean.slice(2, 4), 16) || 255;
    const b = parseInt(clean.slice(4, 6), 16) || 255;
    return `rgba(${r},${g},${b},${alpha})`;
  }
  return `rgba(255,255,255,${alpha})`;
}
const hexToRgba = colorToRgba;

function updateSpectrum(t: number, dt: number, playing: boolean): void {
  const hasLive = playing && liveBars.length > 0 && Date.now() - liveBarsAt < 1200;
  const raw = new Array<number>(N);

  for (let i = 0; i < N; i++) {
    if (!hasLive) {
      raw[i] = playing
        ? 0.28 + 0.18 * Math.sin(t * 2.4 + i * 0.24) + 0.1 * Math.cos(t * 1.5 - i * 0.14)
        : 0.12 + 0.06 * Math.sin(t * 1.4 + i * 0.22) + 0.04 * Math.sin(t * 0.8 - i * 0.11);
    } else {
      const pos = (i / (N - 1)) * (liveBars.length - 1);
      const lo = Math.floor(pos);
      const hi = Math.min(liveBars.length - 1, lo + 1);
      const frac = pos - lo;
      const v = liveBars[lo] * (1 - frac) + liveBars[hi] * frac;
      raw[i] = Math.min(1, Math.pow(Math.max(0, v * 1.35), 1.15) * (0.82 + 0.32 * (i / N)));
    }
  }

  for (let i = 0; i < N; i++) {
    const v = (raw[Math.max(0, i - 1)] + 2 * raw[i] + raw[Math.min(N - 1, i + 1)]) / 4;
    const rate = v > S[i] ? 14 : 6;
    S[i] += (v - S[i]) * (1 - Math.exp(-dt * rate));
  }
  const targetBass = (S[2] + S[5] + S[8]) / 3;
  bass += (targetBass - bass) * (1 - Math.exp(-dt * 8));
}

// ---------- Fallback procedural landscape scene ----------
let fallbackScene: HTMLCanvasElement | null = null;
function getFallbackScene(): HTMLCanvasElement {
  if (fallbackScene) return fallbackScene;
  const c = document.createElement("canvas");
  c.width = 1920;
  c.height = 1080;
  const x = c.getContext("2d")!;
  const sky = ["#2b2d6e", "#b5638b", "#ffc58f"];
  const hills = ["#9a5f86", "#6b4272", "#43295a", "#22163b"];
  const sun = "#fff1cf";
  const l = x.createLinearGradient(0, 0, 0, 820);
  sky.forEach((k, i) => l.addColorStop(i / (sky.length - 1), k));
  x.fillStyle = l;
  x.fillRect(0, 0, 1920, 1080);
  const r = x.createRadialGradient(1350, 480, 0, 1350, 480, 400);
  r.addColorStop(0, sun);
  r.addColorStop(0.14, sun);
  r.addColorStop(0.15, sun + "55");
  r.addColorStop(1, sun + "00");
  x.fillStyle = r;
  x.fillRect(0, 0, 1920, 1080);
  hills.forEach((col, k) => {
    x.fillStyle = col;
    x.beginPath();
    x.moveTo(0, 1080);
    for (let i = 0; i <= 1920; i += 12) {
      x.lineTo(
        i,
        540 + k * 130 + Math.sin(i * 0.004 + k * 2) * 85 + Math.sin(i * 0.013 + k * 5) * 32 + Math.sin(i * 0.041 + k) * 9
      );
    }
    x.lineTo(1920, 1080);
    x.fill();
  });
  fallbackScene = c;
  return c;
}

// ---------- Windows Wallpaper & Crisp HD Cover Cache ----------
type DrawableBg = HTMLImageElement | HTMLCanvasElement;
let wpKey = "";
let wpImg: HTMLImageElement | null = null;
let wpFetching = false;
let wpLastPoll = 0;
let onWpChangedCb: (() => void) | null = null;

export function setOnWallpaperChanged(cb: (() => void) | null): void {
  onWpChangedCb = cb;
}

let customBgImg: DrawableBg | null = null;
let customBgKey = "";
let videoBgActive = false;
let galleryImgs: DrawableBg[] = [];

export function setGalleryImages(imgs: DrawableBg[]): void {
  galleryImgs = imgs;
}

export function clearGalleryImages(): void {
  galleryImgs = [];
}

// Persistent animation state for Ripple ("Giọt nhạc") & Collage ("Chồng ảnh") themes
interface WaterDrop {
  x: number;
  y: number;
  t: number;
  p: number;
}
interface CollageCard {
  t: number;
  x: number;
  y: number;
  r: number;
  sx: number;
  sy: number;
  imgIdx: number;
}
let rippleDrops: WaterDrop[] = [];
let rippleBeatWas = false;
let collageCards: CollageCard[] = [];
let collageLastCardAt = 0;
let collageSeq = 0;

function drawImageCoverRect(
  g: CanvasRenderingContext2D,
  img: DrawableBg,
  dx: number,
  dy: number,
  dw: number,
  dh: number
): void {
  const bw = img instanceof HTMLImageElement ? img.naturalWidth || img.width : img.width;
  const bh = img instanceof HTMLImageElement ? img.naturalHeight || img.height : img.height;
  if (bw <= 0 || bh <= 0) return;
  const srcRatio = bw / bh;
  const dstRatio = dw / Math.max(1, dh);
  let sx = 0;
  let sy = 0;
  let sw = bw;
  let sh = bh;
  if (srcRatio > dstRatio) {
    sw = bh * dstRatio;
    sx = (bw - sw) / 2;
  } else {
    sh = bw / dstRatio;
    sy = (bh - sh) / 2;
  }
  g.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

function isDrawableReady(bg: DrawableBg | null): bg is DrawableBg {
  if (!bg) return false;
  if (bg instanceof HTMLImageElement) return bg.complete && bg.naturalWidth > 0;
  return bg.width > 0 && bg.height > 0;
}

export function setCustomBackgroundImage(img: DrawableBg | null, key: string): void {
  customBgImg = img;
  customBgKey = key;
  fgImgRef = null;
  invalidateClassicDepthCache();
}

export function setVideoBackgroundActive(active: boolean): void {
  videoBgActive = active;
  invalidateClassicDepthCache();
}

export function getLoadedWallpaperImage(): DrawableBg | null {
  if (isDrawableReady(customBgImg)) return customBgImg;
  if (isDrawableReady(wpImg)) return wpImg;
  return null;
}

function getActiveWallpaperBg(): DrawableBg {
  if (isDrawableReady(customBgImg)) {
    return customBgImg;
  }
  ensureWallpaperLoaded();
  return wpImg || getFallbackScene();
}

let hdCoverKey = "";
let hdCoverImg: HTMLImageElement | null = null;

let smtcCoverKey = "";
let smtcCoverImg: HTMLImageElement | null = null;

export function ensureWallpaperLoaded(force = false): void {
  const now = Date.now();
  if (wpFetching) return;
  if (!force && wpImg && now - wpLastPoll < 20_000) return;
  wpFetching = true;
  wpLastPoll = now;

  void getCurrentWallpaperDataUrl()
    .then((payload) => {
      if (!payload || !payload.dataUrl) return;
      if (payload.key === wpKey && wpImg) return;
      const img = new Image();
      img.onload = () => {
        const hadPrev = Boolean(wpKey && wpKey !== payload.key);
        wpKey = payload.key;
        wpImg = img;
        fgImgRef = null;
        if (hadPrev && onWpChangedCb) onWpChangedCb();
      };
      img.src = payload.dataUrl;
    })
    .finally(() => {
      wpFetching = false;
    });
}

/**
 * Polaroid image priority (NEVER uses blurry 96x96 SMTC thumbnails!):
 * 1. Crisp YouTube HD thumbnail (maxresdefault 1280x720 -> fallback hqdefault 480x360)
 * 2. High-res SMTC cover art (only if naturalWidth >= 260px, e.g. Spotify 640x640)
 * 3. Sharp Windows Desktop Wallpaper (or fallback scene)
 */
function getPolaroidImage(hdCoverUrl: string | null, coverDataUrl: string | null): DrawableBg {
  if (hdCoverUrl) {
    if (hdCoverUrl !== hdCoverKey) {
      hdCoverKey = hdCoverUrl;
      hdCoverImg = null;
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        // YouTube returns a 120x90 placeholder if maxresdefault doesn't exist -> fallback to hqdefault
        if (img.naturalWidth <= 160 && hdCoverUrl.includes("maxresdefault")) {
          const fb = new Image();
          fb.crossOrigin = "anonymous";
          fb.onload = () => {
            if (fb.naturalWidth >= 300) hdCoverImg = fb;
          };
          fb.src = hdCoverUrl.replace("maxresdefault", "hqdefault");
          return;
        }
        if (img.naturalWidth >= 260) hdCoverImg = img;
      };
      img.onerror = () => {
        if (hdCoverUrl.includes("maxresdefault")) {
          const fb = new Image();
          fb.crossOrigin = "anonymous";
          fb.onload = () => {
            if (fb.naturalWidth >= 300) hdCoverImg = fb;
          };
          fb.src = hdCoverUrl.replace("maxresdefault", "hqdefault");
        }
      };
      img.src = hdCoverUrl;
    }
    if (hdCoverImg && hdCoverImg.complete && hdCoverImg.naturalWidth >= 260) return hdCoverImg;
  }

  if (coverDataUrl) {
    if (coverDataUrl !== smtcCoverKey) {
      smtcCoverKey = coverDataUrl;
      smtcCoverImg = null;
      const img = new Image();
      img.onload = () => {
        // Reject tiny blurry Windows SMTC thumbnails (< 260px)
        if (img.naturalWidth >= 260 && img.naturalHeight >= 260) {
          smtcCoverImg = img;
        }
      };
      img.src = coverDataUrl;
    }
    if (smtcCoverImg && smtcCoverImg.complete && smtcCoverImg.naturalWidth >= 260) return smtcCoverImg;
  }

  return getActiveWallpaperBg();
}

function getVideoFrameImage(hdCoverUrl: string | null, coverDataUrl: string | null, t: number): DrawableBg | null {
  // Trigger async loading of YouTube HD thumb / high-res SMTC cover
  getPolaroidImage(hdCoverUrl, coverDataUrl);
  if (hdCoverImg && hdCoverImg.complete && hdCoverImg.naturalWidth >= 260) return hdCoverImg;
  if (smtcCoverImg && smtcCoverImg.complete && smtcCoverImg.naturalWidth >= 260) return smtcCoverImg;
  if (galleryImgs.length > 0) {
    const idx = Math.floor(Math.max(0, t) / 25) % galleryImgs.length;
    const pic = galleryImgs[idx] || galleryImgs[0];
    if (isDrawableReady(pic)) return pic;
  }
  if (isDrawableReady(wpImg)) return wpImg!;
  return null;
}

// ---------- Sky/Horizon Foreground Mask + Lazy MediaPipe SelfieSegmentation ----------
let fgKey = -1;
let fgImgRef: DrawableBg | null = null;
let fgCanvasCache: HTMLCanvasElement | null = null;

function skyFront(bg: DrawableBg, tol: number): HTMLCanvasElement | null {
  if (fgImgRef === bg && fgKey === tol) return fgCanvasCache;
  fgImgRef = bg;
  fgKey = tol;
  fgCanvasCache = null;

  const bw = bg instanceof HTMLImageElement ? bg.naturalWidth || bg.width : bg.width;
  const bh = bg instanceof HTMLImageElement ? bg.naturalHeight || bg.height : bg.height;
  const w = 480;
  const h = Math.max(1, Math.round((w * bh) / Math.max(1, bw)));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const x = c.getContext("2d", { willReadFrequently: true })!;
  x.filter = "blur(1px)";
  x.drawImage(bg, 0, 0, w, h);

  const d = x.getImageData(0, 0, w, h).data;
  const sky = new Uint8Array(w * h);
  const fg = new Uint8Array(w * h);

  const flood = (seeds: number[], mark: Uint8Array, ok: (p: number, n: number) => boolean) => {
    const q = seeds;
    for (const p of q) mark[p] = 1;
    while (q.length) {
      const p = q.pop()!;
      const cx = p % w;
      const neighbors = [cx > 0 ? p - 1 : -1, cx < w - 1 ? p + 1 : -1, p - w, p + w];
      for (const n of neighbors) {
        if (n >= 0 && n < w * h && !mark[n] && ok(p, n)) {
          mark[n] = 1;
          q.push(n);
        }
      }
    }
  };

  const diff = (a: number, b: number) =>
    Math.abs(d[a * 4] - d[b * 4]) +
    Math.abs(d[a * 4 + 1] - d[b * 4 + 1]) +
    Math.abs(d[a * 4 + 2] - d[b * 4 + 2]);

  // Sobel-like edge barrier prevents background flood from bleeding across sharp character silhouettes
  const edgeBarrier = Math.max(22, tol * 2.2);
  const edgeStrength = (idx: number) => {
    const cx = idx % w;
    const cy = (idx - cx) / w;
    if (cx <= 0 || cx >= w - 1 || cy <= 0 || cy >= h - 1) return 0;
    return diff(idx - 1, idx + 1) + diff(idx - w, idx + w);
  };

  // Complexity guard: measure high-detail edge density in the upper 45% background/clock zone.
  // Busy game screenshots, dense anime scenes, or cluttered wallpapers cannot be cleanly flood-filled
  // and would shred the theme -> skip cleanly instead of forcing a broken cutout!
  const upperRows = Math.max(2, Math.floor(h * 0.45));
  let upperEdges = 0;
  let upperSamples = 0;
  for (let y = 1; y < upperRows - 1; y += 2) {
    for (let xPos = 1; xPos < w - 1; xPos += 2) {
      upperSamples++;
      if (edgeStrength(y * w + xPos) > 54) upperEdges++;
    }
  }
  if (upperSamples > 0 && upperEdges / upperSamples > 0.24) {
    fgCanvasCache = null;
    return null;
  }

  // Seed from top edge + upper 55% of left/right edges for dark/neon anime & game wallpapers
  const bgSeeds: number[] = [];
  for (let i = 0; i < w; i++) bgSeeds.push(i);
  const sideMaxY = Math.floor(h * 0.55);
  for (let y = 1; y < sideMaxY; y++) {
    bgSeeds.push(y * w);
    bgSeeds.push(y * w + (w - 1));
  }

  flood(bgSeeds, sky, (p, n) => diff(p, n) < tol && edgeStrength(n) < edgeBarrier);
  flood(
    Array.from({ length: w }, (_, i) => (h - 1) * w + i).filter((p) => !sky[p]),
    fg,
    (_p, n) => !sky[n]
  );

  // Sanity & cleanliness guard: reject masks that are too large, cover the clock zone,
  // stick across the top border, or shatter into jagged fragments on detailed wallpapers.
  let fgCount = 0;
  let topFgCount = 0;
  let top5FgCount = 0;
  let perimeter = 0;
  const topLimit = Math.floor(h * 0.42) * w;
  const top5Limit = Math.max(1, Math.floor(h * 0.05)) * w;
  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let xPos = 0; xPos < w; xPos++) {
      const i = rowOff + xPos;
      if (fg[i]) {
        fgCount++;
        if (i < topLimit) topFgCount++;
        if (i < top5Limit) top5FgCount++;
        if (xPos + 1 < w && !fg[i + 1]) perimeter++;
        if (xPos > 0 && !fg[i - 1]) perimeter++;
        if (y + 1 < h && !fg[i + w]) perimeter++;
        if (y > 0 && !fg[i - w]) perimeter++;
      }
    }
  }
  const fgRatio = fgCount / (w * h);
  const topFgRatio = topFgCount / Math.max(1, topLimit);
  const top5FgRatio = top5FgCount / Math.max(1, top5Limit);
  const compactness = fgCount > 0 ? perimeter / Math.sqrt(fgCount) : 999;
  if (
    fgRatio < 0.04 ||
    fgRatio > 0.65 ||
    topFgRatio > 0.68 ||
    top5FgRatio > 0.3 ||
    compactness > 22
  ) {
    fgCanvasCache = null;
    return null;
  }

  const mask = x.createImageData(w, h);
  for (let i = 0; i < w * h; i++) mask.data[i * 4 + 3] = fg[i] * 255;
  x.putImageData(mask, 0, 0);

  const out = document.createElement("canvas");
  out.width = Math.min(1920, bw);
  out.height = Math.max(1, Math.round((out.width * bh) / Math.max(1, bw)));
  const o = out.getContext("2d")!;
  o.drawImage(bg, 0, 0, out.width, out.height);
  o.globalCompositeOperation = "destination-in";
  o.filter = "blur(1.2px)";
  o.drawImage(c, 0, 0, out.width, out.height);
  fgCanvasCache = out;
  return out;
}

const peopleCache = new WeakMap<DrawableBg, HTMLCanvasElement | null | "wait">();
const pendingAiJobs = new Map<string, DrawableBg>();
void safeListen<{ key?: string; ok?: boolean }>("depth:mask-ready", (p) => {
  if (!p?.key) return;
  const bg = pendingAiJobs.get(p.key);
  if (!bg) return;
  pendingAiJobs.delete(p.key);
  if (!p.ok) {
    peopleCache.set(bg, null);
    return;
  }
  void loadCachedMaskCanvas(p.key).then((c) => {
    peopleCache.set(bg, c);
    onWpChangedCb?.();
  });
});
let lastMediaPipeLoadFailed = false;
let mpScriptPromise: Promise<boolean> | null = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let mpSeg: any = null;
let mpDisposeTimer = 0;
let mpQueue: Promise<unknown> = Promise.resolve();

function scheduleDisposeMediaPipe(delayMs = 20_000): void {
  window.clearTimeout(mpDisposeTimer);
  mpDisposeTimer = window.setTimeout(() => {
    mpDisposeTimer = 0;
    if (mpSeg) {
      try {
        mpSeg.close?.();
      } catch {
        /* ignore close errors */
      }
      mpSeg = null;
    }
  }, delayMs);
}

function loadMediaPipeOnce(): Promise<boolean> {
  if (mpScriptPromise) return mpScriptPromise;
  mpScriptPromise = new Promise((resolve) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if ((window as any).SelfieSegmentation) {
      resolve(true);
      return;
    }
    const s = document.createElement("script");
    s.src = "https://cdn.jsdelivr.net/npm/@mediapipe/selfie_segmentation@0.1.1675465747/selfie_segmentation.js";
    s.crossOrigin = "anonymous";
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.head.appendChild(s);
  });
  return mpScriptPromise;
}

async function runPersonSeg(bg: DrawableBg): Promise<HTMLCanvasElement | null> {
  const ok = await loadMediaPipeOnce();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const Ctor = (window as any).SelfieSegmentation;
  if (!ok || !Ctor) {
    lastMediaPipeLoadFailed = true;
    return null;
  }
  lastMediaPipeLoadFailed = false;

  const bw = bg instanceof HTMLImageElement ? bg.naturalWidth || bg.width : bg.width;
  const bh = bg instanceof HTMLImageElement ? bg.naturalHeight || bg.height : bg.height;
  if (bw < 16 || bh < 16) return null;

  let resolveMask: ((m: CanvasImageSource) => void) | null = null;
  window.clearTimeout(mpDisposeTimer);
  if (!mpSeg) {
    mpSeg = new Ctor({
      locateFile: (f: string) =>
        `https://cdn.jsdelivr.net/npm/@mediapipe/selfie_segmentation@0.1.1675465747/${f}`,
    });
    mpSeg.setOptions({ modelSelection: 0 });
  }
  mpSeg.onResults((r: { segmentationMask: CanvasImageSource }) => {
    if (resolveMask) {
      const fn = resolveMask;
      resolveMask = null;
      fn(r.segmentationMask);
    }
  });

  const small = document.createElement("canvas");
  small.width = 512;
  small.height = Math.max(1, Math.round((512 * bh) / bw));
  small.getContext("2d")!.drawImage(bg, 0, 0, small.width, small.height);

  const mask = await new Promise<CanvasImageSource>((res, rej) => {
    resolveMask = res;
    mpSeg.send({ image: small }).catch(rej);
  });
  // Release temporary GPU backing texture immediately & auto-dispose MediaPipe after 20s idle
  small.width = 0;
  small.height = 0;
  scheduleDisposeMediaPipe(20_000);

  const probe = document.createElement("canvas");
  probe.width = 64;
  probe.height = 64;
  const px = probe.getContext("2d", { willReadFrequently: true })!;
  px.drawImage(mask, 0, 0, 64, 64);
  const a = px.getImageData(0, 0, 64, 64).data;
  const totalPx = 64 * 64;
  const topPxLimit = Math.floor(64 * 0.42) * 64;
  let solidHits = 0;
  let fuzzyHits = 0;
  let topHits = 0;
  for (let idx = 0; idx < totalPx; idx++) {
    const alpha = a[idx * 4 + 3];
    if (alpha > 200) {
      solidHits++;
      if (idx < topPxLimit) topHits++;
    } else if (alpha > 40) {
      fuzzyHits++;
      if (alpha > 128 && idx < topPxLimit) topHits++;
    }
  }
  const solidRatio = solidHits / totalPx;
  probe.width = 0;
  probe.height = 0;
  const topRatio = topHits / Math.max(1, topPxLimit);
  const fuzzyRatio = fuzzyHits / Math.max(1, solidHits + fuzzyHits);
  // Reject empty cutouts (<4%), full-screen false positives (>72% or >72% of clock zone),
  // or low-confidence noisy masks (>38% uncertain semi-transparent pixels on complex non-person scenes).
  if (solidRatio < 0.04 || solidRatio > 0.72 || topRatio > 0.72 || fuzzyRatio > 0.38) return null;

  const out = document.createElement("canvas");
  out.width = Math.min(1920, bw);
  out.height = Math.max(1, Math.round((out.width * bh) / bw));
  const o = out.getContext("2d")!;
  o.drawImage(bg, 0, 0, out.width, out.height);
  o.globalCompositeOperation = "destination-in";
  o.drawImage(mask, 0, 0, out.width, out.height);
  return out;
}

async function loadCachedMaskCanvas(cacheKey: string): Promise<HTMLCanvasElement | null> {
  if (!cacheKey) return null;
  const dataUrl = await loadDepthMaskCache(cacheKey);
  if (!dataUrl) return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth < 16 || img.naturalHeight < 16) {
        resolve(null);
        return;
      }
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext("2d")!.drawImage(img, 0, 0);
      resolve(c);
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

let imageDepthOverrides: Record<string, DesktopWidgetImageDepthOverride> = {};
let imageDepthOverridesSig = "";
let activeDepthAiMode: DesktopWidgetDepthAiMode = "fast";

export function setDepthAiMode(mode: DesktopWidgetDepthAiMode | undefined): void {
  const next: DesktopWidgetDepthAiMode =
    mode === "refined" || mode === "pro" ? mode : "fast";
  if (next === activeDepthAiMode) return;
  activeDepthAiMode = next;
  invalidateDepthMaskNow();
}

export function setImageDepthOverrides(
  map: Record<string, DesktopWidgetImageDepthOverride> | undefined
): void {
  const next = map || {};
  const sig = JSON.stringify(next);
  if (sig === imageDepthOverridesSig) return;
  imageDepthOverridesSig = sig;
  imageDepthOverrides = next;
  invalidateDepthMaskNow();
}

export function invalidateDepthMaskNow(): void {
  if (customBgImg) peopleCache.delete(customBgImg);
  if (wpImg) peopleCache.delete(wpImg);
  fgImgRef = null;
  fgKey = -1;
  fgCanvasCache = null;
  invalidateClassicDepthCache();
}

export function computeSkyMaskForStudio(bg: DrawableBg, tol: number): HTMLCanvasElement | null {
  fgImgRef = null;
  fgKey = -1;
  fgCanvasCache = null;
  return skyFront(bg, tol);
}

/**
 * Edge-Aware Alpha Refinement: snaps soft/coarse 256×256 MediaPipe boundary pixels
 * onto the true high-contrast contour of the original image (0 MB extra download, ~120ms).
 */
export function refineCutoutEdges(
  bg: DrawableBg,
  cutout: HTMLCanvasElement,
  edgeBias = 0
): HTMLCanvasElement {
  const w = Math.min(1280, cutout.width);
  const h = Math.max(1, Math.round((w * cutout.height) / Math.max(1, cutout.width)));

  const srcC = document.createElement("canvas");
  srcC.width = w;
  srcC.height = h;
  const sg = srcC.getContext("2d", { willReadFrequently: true })!;
  sg.drawImage(bg, 0, 0, w, h);
  const srcD = sg.getImageData(0, 0, w, h).data;

  const outC = document.createElement("canvas");
  outC.width = w;
  outC.height = h;
  const og = outC.getContext("2d", { willReadFrequently: true })!;
  og.drawImage(cutout, 0, 0, w, h);
  const maskImg = og.getImageData(0, 0, w, h);
  const md = maskImg.data;
  const alphaIn = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    alphaIn[i] = md[i * 4 + 3];
  }

  // Snap uncertain transition band [18..238] toward nearest local solid foreground vs background color
  const rad = 5;
  const alphaOut = new Uint8Array(alphaIn);
  const biasShift = Math.max(-0.35, Math.min(0.35, edgeBias * 0.06));
  for (let y = rad; y < h - rad; y++) {
    const row = y * w;
    for (let x = rad; x < w - rad; x++) {
      const idx = row + x;
      const a0 = alphaIn[idx];
      if (a0 <= 16 || a0 >= 240) continue;

      let fgR = 0, fgG = 0, fgB = 0, fgN = 0;
      let bgR = 0, bgG = 0, bgB = 0, bgN = 0;
      for (let dy = -rad; dy <= rad; dy += 2) {
        const r2 = (y + dy) * w;
        for (let dx = -rad; dx <= rad; dx += 2) {
          const n = r2 + (x + dx);
          const na = alphaIn[n];
          const p4 = n * 4;
          if (na >= 225) {
            fgR += srcD[p4];
            fgG += srcD[p4 + 1];
            fgB += srcD[p4 + 2];
            fgN++;
          } else if (na <= 25) {
            bgR += srcD[p4];
            bgG += srcD[p4 + 1];
            bgB += srcD[p4 + 2];
            bgN++;
          }
        }
      }
      if (fgN >= 2 && bgN >= 2) {
        fgR /= fgN; fgG /= fgN; fgB /= fgN;
        bgR /= bgN; bgG /= bgN; bgB /= bgN;
        const p4 = idx * 4;
        const r = srcD[p4], g = srcD[p4 + 1], b = srcD[p4 + 2];
        const dFg = Math.abs(r - fgR) + Math.abs(g - fgG) + Math.abs(b - fgB);
        const dBg = Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB);
        const denom = dFg + dBg + 1;
        const colorScore = dBg / denom; // closer to 1 => closer to fg
        const prior = a0 / 255;
        const blended = colorScore * 0.72 + prior * 0.28 + biasShift;
        // S-curve contrast sharpen around 0.5
        const sharp = Math.max(0, Math.min(1, (blended - 0.5) * 3.4 + 0.5));
        alphaOut[idx] = Math.round(sharp * 255);
      }
    }
  }

  // Write crisp RGB from original image + refined alpha
  for (let i = 0; i < w * h; i++) {
    const p4 = i * 4;
    md[p4] = srcD[p4];
    md[p4 + 1] = srcD[p4 + 1];
    md[p4 + 2] = srcD[p4 + 2];
    md[p4 + 3] = alphaOut[i];
  }
  og.putImageData(maskImg, 0, 0);
  return outC;
}

/**
 * Pro AI Segmentation (ISNet FP16 via @imgly/background-removal, lazy-loaded on demand):
 * Runs 100% locally on user's WebGPU/CPU hardware; handles anime, silhouettes, vehicles, objects & fine hair!
 */
let aiLowEndMode = false;

export function setDepthLowEndMode(lowEnd: boolean): void {
  aiLowEndMode = Boolean(lowEnd);
}

function isStrongAiHardware(): boolean {
  if (aiLowEndMode || typeof navigator === "undefined") return false;
  const hasWebGpu = "gpu" in navigator;
  const cores = navigator.hardwareConcurrency || 4;
  const memGb = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  return hasWebGpu && cores >= 8 && memGb >= 8;
}

export async function runProAiSeg(
  bg: DrawableBg,
  onProgress?: (label: string) => void,
  forLiveWidget = false
): Promise<HTMLCanvasElement | null> {
  const bw = bg instanceof HTMLImageElement ? bg.naturalWidth || bg.width : bg.width;
  const bh = bg instanceof HTMLImageElement ? bg.naturalHeight || bg.height : bg.height;
  if (bw < 16 || bh < 16) return null;

  onProgress?.("✨ Đang khởi tạo AI Siêu nét (ISNet)…");
  const mod = await import("@imgly/background-removal");

  // Auto hardware tiering:
  // - Strong PC (WebGPU + >=8 threads + >=8GB RAM + not Low-End Mode) or Depth Studio -> full 1280px + isnet_fp16
  // - Mid/Weak PC during live slideshow -> 768px + isnet_quint8 (3-4x faster, 50% less RAM, zero freeze)
  const useHighQuality = !forLiveWidget || isStrongAiHardware();
  const maxSide = useHighQuality ? 1280 : 768;
  const scale = Math.min(1, maxSide / Math.max(bw, bh));
  const tw = Math.max(16, Math.round(bw * scale));
  const th = Math.max(16, Math.round(bh * scale));
  const prep = document.createElement("canvas");
  prep.width = tw;
  prep.height = th;
  prep.getContext("2d")!.drawImage(bg, 0, 0, tw, th);

  const blob = await new Promise<Blob | null>((resolve) =>
    prep.toBlob((b) => resolve(b), "image/png")
  );
  prep.width = 0;
  prep.height = 0;
  if (!blob) return null;

  const hasWebGpu = typeof navigator !== "undefined" && "gpu" in navigator;
  const makeCfg = (device: "gpu" | "cpu", model: "isnet_quint8" | "isnet_fp16") => ({
    model,
    device,
    proxyToWorker: true,
    output: { format: "image/png" as const, quality: 0.92 },
    progress: (key: string, current: number, total: number) => {
      if (!onProgress) return;
      if (total > 0) {
        const pct = Math.min(100, Math.round((current / total) * 100));
        const stage = key.includes("fetch") ? "Đang tải model AI lần đầu" : "Đang quét chủ thể chi tiết";
        onProgress(`✨ ${stage} (${pct}%)…`);
      }
    },
  });

  let outBlob: Blob;
  const preferredModel = useHighQuality ? "isnet_fp16" : "isnet_quint8";
  try {
    outBlob = await mod.removeBackground(blob, makeCfg(hasWebGpu ? "gpu" : "cpu", preferredModel));
  } catch {
    // Fallback cleanly to CPU WASM (use fast quint8 on live slideshow so CPU fallback never stalls)
    onProgress?.("✨ Đang quét chủ thể bằng CPU (WASM)…");
    outBlob = await mod.removeBackground(
      blob,
      makeCfg("cpu", forLiveWidget ? "isnet_quint8" : "isnet_fp16")
    );
  }

  const url = URL.createObjectURL(outBlob);
  try {
    const img = await new Promise<HTMLImageElement | null>((resolve) => {
      const im = new Image();
      im.onload = () => resolve(im.naturalWidth > 0 ? im : null);
      im.onerror = () => resolve(null);
      im.src = url;
    });
    if (!img) return null;
    const out = document.createElement("canvas");
    out.width = Math.min(useHighQuality ? 1920 : 1280, bw);
    out.height = Math.max(1, Math.round((out.width * bh) / bw));
    out.getContext("2d")!.drawImage(img, 0, 0, out.width, out.height);
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function runAiSegByMode(
  bg: DrawableBg,
  mode: DesktopWidgetDepthAiMode,
  onProgress?: (label: string) => void,
  forLiveWidget = false
): Promise<HTMLCanvasElement | null> {
  if (mode === "pro") {
    return runProAiSeg(bg, onProgress, forLiveWidget);
  }
  onProgress?.(mode === "refined" ? "🎯 Đang chạy AI + Tinh viền sắc nét…" : "⚡ Đang chạy AI Nhanh (MediaPipe)…");
  const base = await runPersonSeg(bg);
  if (!base) return null;
  if (mode === "refined") {
    return refineCutoutEdges(bg, base);
  }
  return base;
}

export function runPersonSegForStudio(bg: DrawableBg): Promise<HTMLCanvasElement | null> {
  return runPersonSeg(bg);
}

function getForegroundLayer(bg: DrawableBg, tol: number): HTMLCanvasElement | null {
  const rawKey =
    bg === customBgImg && customBgKey
      ? customBgKey
      : bg === wpImg && wpKey
        ? wpKey
        : "";
  const override = rawKey ? imageDepthOverrides[rawKey] : undefined;

  if (override?.mode === "off") {
    reportDepthStatus("off", "Đã tắt Depth Effect riêng cho ảnh này (Depth Studio)");
    return null;
  }

  if (override?.mode === "sky") {
    const sky = skyFront(bg, override.tol ?? tol);
    if (sky) {
      reportDepthStatus("sky-ok", `Tách nền trời riêng (ngưỡng ${override.tol ?? tol} · Depth Studio)`);
      return sky;
    }
    reportDepthStatus("skipped-complex", "Ảnh không đủ tương phản nền trời ở ngưỡng đã chọn");
    return null;
  }

  if (!peopleCache.has(bg)) {
    peopleCache.set(bg, "wait");
    const manualKey = rawKey ? `manual:${rawKey}` : "";
    const modePrefix = activeDepthAiMode === "pro" ? "v3p" : activeDepthAiMode === "refined" ? "v3r" : "v3";
    const autoCacheKey = rawKey ? `${modePrefix}:${rawKey}` : "";
    const preferManualOnly = override?.mode === "manual";
    const runMode = activeDepthAiMode;
    mpQueue = mpQueue
      .then(async () => {
        if (manualKey) {
          const manualCanvas = await loadCachedMaskCanvas(manualKey);
          if (manualCanvas) return manualCanvas;
        }
        if (preferManualOnly) return null;
        if (autoCacheKey) {
          const cached = await loadCachedMaskCanvas(autoCacheKey);
          if (cached) return cached;
        }
        // Skip stale queued slide that is no longer displayed so rapid slide switches never pile up AI jobs!
        if (bg !== customBgImg && bg !== wpImg) {
          peopleCache.delete(bg);
          return null;
        }
        // Dispatch AI segmentation to disposable hidden `ai-worker` window (auto-destroys 8s after idle = 0 MB RAM!)
        if (autoCacheKey) {
          try {
            const bw = bg instanceof HTMLImageElement ? bg.naturalWidth || bg.width : bg.width;
            const bh = bg instanceof HTMLImageElement ? bg.naturalHeight || bg.height : bg.height;
            const sc = Math.min(1, 1280 / Math.max(1, bw, bh));
            const tmp = document.createElement("canvas");
            tmp.width = Math.max(16, Math.round(bw * sc));
            tmp.height = Math.max(16, Math.round(bh * sc));
            tmp.getContext("2d")!.drawImage(bg, 0, 0, tmp.width, tmp.height);
            const dataUrl = tmp.toDataURL("image/jpeg", 0.9);
            tmp.width = 0;
            tmp.height = 0;
            pendingAiJobs.set(autoCacheKey, bg);
            void requestAiDepthJob({
              key: autoCacheKey,
              dataUrl,
              mode: runMode,
              lowEnd: aiLowEndMode,
              forLiveWidget: true,
            });
            return "wait" as unknown as HTMLCanvasElement;
          } catch {
            return null;
          }
        }
        return null;
      })
      .then((c) => {
        if ((c as unknown) !== "wait") peopleCache.set(bg, c);
      })
      .catch(() => peopleCache.set(bg, null));
  }
  const p = peopleCache.get(bg);
  // While loading from disk cache (<15ms) or running AI, return null instead of flashing a rough sky mask
  if (p === "wait") {
    reportDepthStatus("loading", "Đang phân tích chủ thể (AI / Cache đĩa)…");
    return null;
  }
  if (p) {
    const modeLabel =
      override?.mode === "manual"
        ? "Đang dùng Mask chỉnh tay (Depth Studio)"
        : activeDepthAiMode === "pro"
          ? "AI Siêu nét (ISNet) tách chủ thể thành công (đã lưu cache đĩa)"
          : activeDepthAiMode === "refined"
            ? "AI Tinh viền tách chủ thể thành công (đã lưu cache đĩa)"
            : "AI Nhanh tách chủ thể thành công (đã lưu cache đĩa)";
    reportDepthStatus("ai-ok", modeLabel);
    return p;
  }
  const sky = skyFront(bg, override?.tol ?? tol);
  if (sky) {
    reportDepthStatus("sky-ok", "Đã tách chủ thể theo nền trời / chân trời");
    return sky;
  }
  if (lastMediaPipeLoadFailed) {
    reportDepthStatus("offline", "Không tải được AI (kiểm tra mạng) & ảnh không có nền phẳng");
  } else {
    reportDepthStatus("skipped-complex", "Đã tự bỏ qua vì ảnh quá chi tiết / phức tạp (tránh bể theme)");
  }
  return null;
}

// ---------- Drawing Helpers ----------
function drawText(
  g: CanvasRenderingContext2D,
  s: string,
  x: number,
  y: number,
  size: number,
  font: string,
  align: CanvasTextAlign = "center",
  color = "#ffffff",
  weight: number | string = 400
): void {
  g.font = `${weight} ${size}px '${font}', 'Be Vietnam Pro', system-ui, sans-serif`;
  g.textAlign = align;
  g.textBaseline = "middle";
  g.fillStyle = color;
  g.fillText(s, x, y);
}

/**
 * Draws track title with clean word-wrapping (up to 2 lines) and ellipsis truncation
 * so long YouTube titles never stretch awkwardly across the screen or overlap visualizers.
 */
function drawWrappedTrack(
  g: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  font: string,
  align: CanvasTextAlign,
  color: string,
  maxWidth: number,
  weight: number | string = 400,
  maxLines = 2
): void {
  if (!text) return;
  g.font = `${weight} ${size}px '${font}', 'Be Vietnam Pro', system-ui, sans-serif`;
  g.textAlign = align;
  g.textBaseline = "middle";
  g.fillStyle = color;

  const ellipsis = "…";
  const fitLine = (str: string): string => {
    if (g.measureText(str).width <= maxWidth) return str;
    let lo = 0;
    let hi = str.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (g.measureText(str.slice(0, mid).trimEnd() + ellipsis).width <= maxWidth) lo = mid;
      else hi = mid - 1;
    }
    return str.slice(0, Math.max(1, lo)).trimEnd() + ellipsis;
  };

  if (g.measureText(text).width <= maxWidth || maxLines <= 1) {
    g.fillText(fitLine(text), x, y);
    return;
  }

  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let cur = "";

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const cand = cur ? `${cur} ${word}` : word;
    if (g.measureText(cand).width <= maxWidth) {
      cur = cand;
    } else if (lines.length < maxLines - 1) {
      if (cur) lines.push(cur);
      cur = word;
    } else {
      const rest = cur ? `${cur} ${words.slice(i).join(" ")}` : words.slice(i).join(" ");
      lines.push(fitLine(rest));
      cur = "";
      break;
    }
  }
  if (cur) lines.push(fitLine(cur));

  const lineH = size * 1.28;
  const startY = y - ((lines.length - 1) * lineH) / 2;
  lines.forEach((ln, idx) => g.fillText(ln, x, startY + idx * lineH));
}

function roundBox(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  color: string | CanvasGradient
): void {
  g.fillStyle = color;
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
}

function drawRay(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  a: number,
  r1: number,
  r2: number
): void {
  g.beginPath();
  g.moveTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
  g.lineTo(x + Math.cos(a) * r2, y + Math.sin(a) * r2);
  g.stroke();
}

function fitCover(bg: DrawableBg, W: number, H: number, z = 1.0): [number, number, number, number] {
  const bw = bg instanceof HTMLImageElement ? bg.naturalWidth || bg.width : bg.width;
  const bh = bg instanceof HTMLImageElement ? bg.naturalHeight || bg.height : bg.height;
  const k = Math.max(W / Math.max(1, bw), H / Math.max(1, bh)) * z;
  const w = bw * k;
  const h = bh * k;
  return [(W - w) / 2, (H - h) / 2, w, h];
}

function drawOutline(g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color = "#ffffffb0"): void {
  g.font = `400 ${size}px 'Anton', sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineWidth = 2;
  g.strokeStyle = color;
  g.strokeText(s, x, y);
}

// Airport Split-Flap Digit Slots
const flipSlots: { c: string; p: string; at: number }[] = [];
function drawFlap(
  g: CanvasRenderingContext2D,
  i: number,
  ch: string,
  x: number,
  y: number,
  w: number,
  now: number
): void {
  const o = flipSlots[i] || (flipSlots[i] = { c: ch, p: ch, at: 0 });
  if (o.c !== ch) {
    o.p = o.c;
    o.c = ch;
    o.at = now;
  }
  const q = Math.min(1, (now - o.at) / 420);
  const h = w * 1.5;
  const half = (v: string, top: boolean, sy: number, shade: number) => {
    g.save();
    g.translate(x, y);
    g.scale(1, Math.max(0.001, sy));
    g.beginPath();
    g.rect(-w / 2, top ? -h / 2 : 0, w, h / 2);
    g.clip();
    roundBox(g, -w / 2, -h / 2, w, h, w * 0.1, top ? "#24222a" : "#1a191f");
    drawText(g, v, 0, h * 0.02, h * 0.72, "Oswald", "center", "#fff3e2", 600);
    if (shade > 0) roundBox(g, -w / 2, -h / 2, w, h, w * 0.1, `rgba(0,0,0,${shade})`);
    g.restore();
  };
  half(o.c, true, 1, 0);
  half(q < 1 ? o.p : o.c, false, 1, 0);
  if (q < 0.5) half(o.p, true, 1 - q * 2, q);
  else if (q < 1) half(o.c, false, q * 2 - 1, 1 - q);
  roundBox(g, x - w / 2, y - 1, w, 2, 0, "#000000");
}

// ---------- Main Renderer for all 7 New Clock & Music Layouts ----------
export function renderCanvasTheme(theme: CanvasThemeId, ctx: CanvasRenderContext): void {
  const {
    g,
    W,
    H,
    t,
    dt,
    now,
    playing,
    showMusic,
    solidBg,
    title,
    coverDataUrl,
    hdCoverUrl,
    scale,
    textScale,
    bassScale,
    barWidthScale,
    posOffX,
    posOffY,
    depthEffect,
    accentHex,
    inkColor,
    muteColor,
    musicInkColor,
    safeTop,
    safeBottom,
    depthTol,
    depthX,
    depthY,
  } = ctx;
  const dateCol = muteColor || inkColor;
  const trackCol = musicInkColor || inkColor;
  const hideBuiltinViz = Boolean(ctx.hideBuiltinViz);
  const Hfull = H;
  const effH = Math.max(320, H - safeTop - safeBottom);
  const U = Math.min(W, effH);
  const sc = Math.max(0.5, Math.min(1.5, scale || 1));
  const tsc = Math.max(0.7, Math.min(1.4, textScale || 1));
  const bsc = Math.max(0.4, Math.min(2.0, bassScale || 1));
  const wsc = Math.max(0.5, Math.min(2.0, barWidthScale || 1));
  const ox = (posOffX || 0) * W;
  const oy = (posOffY || 0) * effH;
  updateSpectrum(t, dt, playing);

  const d = new Date();
  const rawH = d.getHours();
  const dispH = ctx.clock24h === false ? (rawH % 12) || 12 : rawH;
  const hh = String(dispH).padStart(2, "0");
  const mmBase = String(d.getMinutes()).padStart(2, "0");
  const ssBase = String(d.getSeconds()).padStart(2, "0");
  const mm = ctx.showSeconds ? `${mmBase}:${ssBase}` : mmBase;
  const dateStr =
    ctx.showDate === false
      ? ""
      : ctx.dateFormat === "en"
        ? d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })
        : ctx.dateFormat === "short"
          ? `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`
          : d.toLocaleDateString("vi-VN", {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
            });
  const trackLabel = showMusic ? title : "";

  g.save();
  g.shadowBlur = 0;
  g.shadowColor = "transparent";
  g.globalAlpha = 1;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "high";

  // Global Depth Effect / Folder Image background layer for transparent canvas themes
  let overlayFront: HTMLCanvasElement | null = null;
  let overlayFit: [number, number, number, number] = [0, 0, W, Hfull];
  if (!videoBgActive && theme !== "depth" && theme !== "frame" && theme !== "film" && theme !== "ripple" && theme !== "collage") {
    const hasCustomImg = isDrawableReady(customBgImg);
    if (depthEffect || hasCustomImg) {
      const bg: DrawableBg = getActiveWallpaperBg();
      overlayFront = depthEffect ? getForegroundLayer(bg, depthTol) : null;
      overlayFit = fitCover(bg, W, Hfull, 1.0);
      g.drawImage(bg, overlayFit[0], overlayFit[1], overlayFit[2], overlayFit[3]);
    }
  }

  switch (theme) {
    case "depth": {
      const bg: DrawableBg = getActiveWallpaperBg();
      const front = !videoBgActive && depthEffect ? getForegroundLayer(bg, depthTol) : null;
      const [x, y, w, hhImg] = fitCover(bg, W, Hfull, 1.0);
      if (!videoBgActive) g.drawImage(bg, x, y, w, hhImg);

      const barCol = accentHex ? hexToRgba(accentHex, 0.28) : "rgba(255,255,255,0.18)";
      const size = Math.min(effH * 0.42, W * 0.33) * sc;
      const cx = W * depthX + ox;
      const cy = safeTop + effH * depthY + oy;
      g.shadowColor = "rgba(0,0,0,0.42)";
      g.shadowBlur = 30;
      drawText(g, `${hh}:${mm}`, cx, cy, size, "Anton", "center", inkColor);
      g.shadowBlur = 0;

      if (!hideBuiltinViz) {
        const waveBase = safeTop + effH * 0.9;
        const barW = Math.max(2, (W / N - 4) * wsc);
        for (let i = 0; i < N; i++) {
          const v = S[i] * effH * 0.26 * bsc;
          roundBox(g, (i * W) / N + 2, waveBase - v, barW, v + Hfull - waveBase, 4, barCol);
        }
      }

      if (front) {
        g.drawImage(front, x, y, w, hhImg);
        drawOutline(g, `${hh}:${mm}`, cx, cy, size, accentHex ? hexToRgba(accentHex, 0.72) : "#ffffffb0");
      }

      g.shadowColor = "rgba(0,0,0,0.55)";
      g.shadowBlur = 12;
      drawText(g, dateStr, cx, cy - size * 0.66, U * 0.032 * tsc, "Be Vietnam Pro", "center", dateCol);
      if (trackLabel) drawWrappedTrack(g, trackLabel, W / 2, safeTop + effH * 0.94, U * 0.022 * tsc, "Be Vietnam Pro", "center", trackCol, Math.min(620, W * 0.56));
      break;
    }

    case "frame": {
      const bg: DrawableBg = getActiveWallpaperBg();
      const videoCenterImg = videoBgActive ? getVideoFrameImage(hdCoverUrl, coverDataUrl, t) : null;
      const front = !videoBgActive && depthEffect ? getForegroundLayer(bg, depthTol) : null;
      const [x, y, w, hhImg] = fitCover(bg, W, Hfull, 1.0);
      if (!videoBgActive) {
        g.drawImage(bg, x, y, w, hhImg);
        if (solidBg) roundBox(g, 0, 0, W, Hfull, 0, "rgba(0,0,0,0.68)");
      } else if (solidBg) {
        roundBox(g, 0, 0, W, Hfull, 0, "rgba(0,0,0,0.34)");
      }

      const frameCol = accentHex || "#ffffff";
      const L = W * 0.12;
      const R = W * 0.88;
      const top = safeTop + effH * 0.24;
      const bot = safeTop + effH * 0.82;

      g.save();
      g.beginPath();
      g.roundRect(L, top, R - L, bot - top, 28);
      g.clip();
      if (!videoBgActive) {
        g.drawImage(bg, x, y, w, hhImg);
      } else if (videoCenterImg) {
        drawImageCoverRect(g, videoCenterImg, L, top, R - L, bot - top);
        roundBox(g, L, top, R - L, bot - top, 0, "rgba(0,0,0,0.22)");
      } else {
        roundBox(g, L, top, R - L, bot - top, 0, "rgba(10,14,24,0.52)");
      }
      const size = Math.min(effH * 0.3, W * 0.27) * sc;
      const cy = Math.min(bot - size / 2, Math.max(top + size / 2, safeTop + effH * depthY + oy));
      drawText(g, `${hh}:${mm}`, W * depthX + ox, cy, size, "Anton", "center", inkColor);
      g.restore();

      g.strokeStyle = frameCol;
      g.lineWidth = 3;
      g.beginPath();
      g.roundRect(L, top, R - L, bot - top, 28);
      g.stroke();

      if (front) {
        g.save();
        g.beginPath();
        g.rect(L, 0, R - L, bot);
        g.clip();
        const z = 1 + bass * 0.025 * bsc;
        g.drawImage(front, x - (w * (z - 1)) / 2, y - hhImg * (z - 1), w * z, hhImg * z);
        g.restore();
        drawOutline(g, `${hh}:${mm}`, W * depthX + ox, cy, size, hexToRgba(frameCol, 0.72));
      }

      g.shadowColor = "rgba(0,0,0,0.55)";
      g.shadowBlur = 10;
      drawText(g, dateStr, L, safeTop + effH * 0.18, U * 0.03 * tsc, "Be Vietnam Pro", "left", dateCol);
      g.shadowBlur = 0;

      if (!hideBuiltinViz) {
        for (let i = 0; i < N; i++) {
          const v = 3 + S[i] * effH * 0.085 * bsc;
          roundBox(g, L + (i * (R - L)) / N, safeTop + effH * 0.885 - v / 2, ((R - L) / N) * 0.55 * wsc, v, 4, frameCol);
        }
      }
      if (trackLabel) drawWrappedTrack(g, trackLabel, W / 2, safeTop + effH * 0.945, U * 0.021 * tsc, "Be Vietnam Pro", "center", trackCol, Math.min(620, W * 0.6));
      break;
    }

    case "flip": {
      if (solidBg) roundBox(g, 0, 0, W, Hfull, 0, "rgba(10,11,16,0.72)");
      const acc = accentHex || "#ff9a3c";
      const w = Math.min(W * 0.16, effH * 0.21) * sc;
      const cx = W / 2 + ox;
      const y = safeTop + effH * 0.4 + oy;
      const glow = g.createRadialGradient(cx, y, 0, cx, y, w * 3.6);
      glow.addColorStop(0, hexToRgba(acc, 0.18 + bass * 0.48 * bsc));
      glow.addColorStop(1, hexToRgba(acc, 0));
      roundBox(g, 0, 0, W, Hfull, 0, glow);

      const digits = hh + mm;
      [-2.17, -1.13, 1.13, 2.17].forEach((k, i) => drawFlap(g, i, digits[i], cx + k * w, y, w, now));
      [-0.25, 0.25].forEach((k) => {
        g.fillStyle = acc;
        g.beginPath();
        g.arc(cx, y + k * w, w * 0.06 * (1 + bass * bsc), 0, TAU);
        g.fill();
      });

      g.shadowColor = "rgba(0,0,0,0.65)";
      g.shadowBlur = 12;
      drawText(g, dateStr, cx, y - w * 1.05, U * 0.03 * tsc, "Oswald", "center", dateCol, 600);
      g.shadowBlur = 0;

      if (!hideBuiltinViz) {
        const eqY = safeTop + effH * 0.84;
        for (let i = 0; i < N; i++) {
          const b = S[(i * 29) % N] * effH * 0.15 * bsc;
          const x = (i * W) / N;
          roundBox(g, x, eqY - b, (W / N) * 0.7 * wsc, b, 3, acc);
          roundBox(g, x, eqY + 3, (W / N) * 0.7 * wsc, b * 0.36, 3, hexToRgba(acc, 0.24));
        }
      }
      if (overlayFront) g.drawImage(overlayFront, overlayFit[0], overlayFit[1], overlayFit[2], overlayFit[3]);
      if (trackLabel) {
        g.shadowColor = "rgba(0,0,0,0.75)";
        g.shadowBlur = 10;
        drawWrappedTrack(g, trackLabel, W / 2, safeTop + effH * 0.935, U * 0.022 * tsc, "Be Vietnam Pro", "center", trackCol, Math.min(620, W * 0.56));
      }
      break;
    }

    case "vertical": {
      if (solidBg) roundBox(g, 0, 0, W, Hfull, 0, "rgba(8,10,16,0.55)");
      const acc = accentHex || "#ffd23f";
      const z = Math.min(effH * 0.34, W * 0.38) * sc;
      const x = W * 0.075 + ox;
      const baseY = safeTop + effH * 0.28 + oy;
      g.shadowColor = "rgba(0,0,0,0.45)";
      g.shadowBlur = 16;
      drawText(g, hh, x, baseY, z, "Anton", "left", inkColor);
      drawText(g, mm, x, baseY + z * 1.02, z, "Anton", "left", acc);
      g.save();
      g.translate(x * 0.52, safeTop + effH * 0.48 + oy);
      g.rotate(-Math.PI / 2);
      drawText(g, dateStr, 0, 0, U * 0.024 * tsc, "Anton", "center", muteColor);
      g.restore();
      g.shadowBlur = 0;

      if (!hideBuiltinViz) {
        for (let i = 0; i < 40; i++) {
          const b = S[i] * W * 0.22 * bsc;
          roundBox(g, W - b, safeTop + effH * 0.08 + i * effH * 0.019, b, effH * 0.01 * wsc, 2, i % 5 ? inkColor : acc);
        }
      }
      if (overlayFront) g.drawImage(overlayFront, overlayFit[0], overlayFit[1], overlayFit[2], overlayFit[3]);
      if (trackLabel) {
        g.shadowColor = "rgba(0,0,0,0.65)";
        g.shadowBlur = 10;
        drawWrappedTrack(g, trackLabel, W - 26, safeTop + effH * 0.93, U * 0.023 * tsc, "Anton", "right", trackCol, Math.min(520, W * 0.42));
      }
      break;
    }

    case "dial": {
      if (solidBg) roundBox(g, 0, 0, W, Hfull, 0, "rgba(6,8,14,0.72)");
      const acc = accentHex || "#ff4d4d";
      const cy = safeTop + effH * 0.48 + oy;
      const R = Math.min(effH * 0.58, W * 0.52) * sc;
      const cx = -R * 0.12 + ox;
      const ms = d.getMilliseconds() / 1000;
      const ease = Math.min(1, ms * 4);
      const sm = d.getSeconds() - 1 + ease;

      roundBox(g, 0, cy - R * 0.072, W, R * 0.144, 0, hexToRgba(acc, 0.72 + bass * 0.25 * bsc));

      const drawRing = (n: number, val: number, rad: number, size: number, step: number, alpha: number) => {
        for (let i = 0; i < n; i++) {
          let a = ((i - val) * TAU) / n;
          a = Math.atan2(Math.sin(a), Math.cos(a));
          if (Math.abs(a) > 1.6) continue;
          if (i % step && Math.abs(a) > 0.02) continue;
          g.save();
          g.translate(cx, cy);
          g.rotate(a);
          const on = Math.abs(a) < TAU / n / 2;
          const fs = on ? size * 1.24 : size;
          // Optical vertical centering for Anton uppercase digits inside the horizontal highlight band
          drawText(
            g,
            String(i).padStart(2, "0"),
            rad,
            fs * 0.055,
            fs,
            "Anton",
            "center",
            on ? "#ffffff" : hexToRgba("#ffffff", alpha)
          );
          g.restore();
        }
      };

      drawRing(24, Number(hh), R * 0.45, R * 0.09, 1, 0.36);
      drawRing(60, Number(mm), R * 0.72, R * 0.075, 5, 0.4);
      drawRing(60, sm, R * 0.98, R * 0.055, 5, 0.3);

      if (!hideBuiltinViz) {
        g.strokeStyle = hexToRgba(acc, 0.55);
        g.lineWidth = 2 * wsc;
        g.beginPath();
        for (let i = 0; i < 72; i++) {
          const a = (i / 71 - 0.5) * 2.6;
          const r1 = R * 1.08;
          const r2 = R * (1.09 + (S[i] || 0) * 0.22 * bsc);
          g.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
          g.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
        }
        g.stroke();
      }

      if (overlayFront) g.drawImage(overlayFront, overlayFit[0], overlayFit[1], overlayFit[2], overlayFit[3]);
      g.shadowColor = "rgba(0,0,0,0.65)";
      g.shadowBlur = 12;
      drawText(g, dateStr, W - W * 0.05, safeTop + effH * 0.86, U * 0.03 * tsc, "Oswald", "right", dateCol);
      if (trackLabel) drawWrappedTrack(g, trackLabel, W - W * 0.05, safeTop + effH * 0.935, U * 0.022 * tsc, "Be Vietnam Pro", "right", trackCol, Math.min(480, W * 0.4));
      g.shadowBlur = 0;
      break;
    }

    case "hud": {
      if (solidBg) roundBox(g, 0, 0, W, Hfull, 0, "rgba(4,10,18,0.58)");
      const c = accentHex || "#7cf5ff";
      const r = U * 0.13 * sc;
      const x = r + W * 0.05 + ox;
      const y = safeTop + effH * 0.3 + oy;

      g.shadowColor = hexToRgba(c, 0.55);
      g.shadowBlur = 10;
      g.strokeStyle = c;
      g.lineWidth = 2 * wsc;
      g.beginPath();
      g.arc(x, y, r * 1.15, 0, TAU);
      g.stroke();

      g.lineWidth = 8 * wsc;
      g.beginPath();
      g.arc(x, y, r, -TAU / 4, -TAU / 4 + ((d.getSeconds() + d.getMilliseconds() / 1000) / 60) * TAU);
      g.stroke();

      drawText(g, `${hh}:${mm}`, x, y, r * 0.62, "Chakra Petch", "center", inkColor, 700);
      drawText(g, dateStr, x - r, y + r * 1.55, U * 0.022 * tsc, "Chakra Petch", "left", c, 300);
      g.shadowBlur = 0;

      const bands: [string, number][] = [
        ["BASS", bass * bsc],
        ["MID", S[30] * bsc],
        ["TREBLE", S[60] * bsc],
      ];
      bands.forEach(([name, val], i) => {
        const yy = y + r * 2 + i * U * 0.05 * sc;
        drawText(g, name, x - r, yy, U * 0.018 * tsc, "Chakra Petch", "left", inkColor, 700);
        for (let k = 0; k < 20; k++) {
          roundBox(g, x - r + U * 0.1 * sc + k * 9, yy - 6, 6 * Math.min(1.3, wsc), 12, 1, k < val * 24 ? c : "rgba(255,255,255,0.16)");
        }
      });

      if (!hideBuiltinViz) {
        const hudEqY = safeTop + effH * 0.89;
        for (let i = 0; i < 32; i++) {
          const segs = Math.min(26, Math.floor(S[i * 2] * 16 * bsc));
          for (let k = 0; k < segs; k++) {
            roundBox(g, W * 0.55 + i * W * 0.013, hudEqY - k * 9, W * 0.009 * wsc, 6, 1, c);
          }
        }
      }
      if (overlayFront) g.drawImage(overlayFront, overlayFit[0], overlayFit[1], overlayFit[2], overlayFit[3]);
      if (trackLabel) {
        g.shadowColor = "rgba(0,0,0,0.8)";
        g.shadowBlur = 8;
        drawWrappedTrack(g, trackLabel, W * 0.55, safeTop + effH * 0.935, U * 0.02 * tsc, "Chakra Petch", "left", trackCol, Math.min(520, W * 0.4), 700);
      }
      break;
    }

    case "polaroid": {
      ensureWallpaperLoaded();
      if (solidBg) roundBox(g, 0, 0, W, Hfull, 0, "rgba(10,12,18,0.58)");
      const bg = getPolaroidImage(hdCoverUrl, coverDataUrl);
      const bw = bg instanceof HTMLImageElement ? bg.naturalWidth || bg.width : bg.width;
      const bh = bg instanceof HTMLImageElement ? bg.naturalHeight || bg.height : bg.height;
      const w = Math.min(U * 0.56, W * 0.8) * sc;
      const ph = w * 1.18;
      const tapeCol = accentHex ? hexToRgba(accentHex, 0.78) : "#f3d98bbb";
      const barCol = accentHex ? hexToRgba(accentHex, 0.92) : "#ffffff";

      g.save();
      g.translate(W / 2 + ox, safeTop + effH * 0.47 + oy);
      g.rotate(-0.05 + bass * 0.03 * bsc);
      g.shadowColor = "rgba(0,0,0,0.48)";
      g.shadowBlur = 32;
      roundBox(g, -w / 2, -ph / 2, w, ph, 6, "#faf6ee");
      g.shadowBlur = 0;

      const side = Math.min(bw, bh);
      g.drawImage(bg, (bw - side) / 2, (bh - side) / 2, side, side, -w * 0.44, -ph / 2 + w * 0.06, w * 0.88, w * 0.82);

      if (!hideBuiltinViz) {
        for (let i = 0; i < 36; i++) {
          const b = 4 + S[i * 2] * w * 0.15 * bsc;
          roundBox(g, -w * 0.4 + i * w * 0.022, -ph / 2 + w * 0.82 - b, w * 0.012 * wsc, b, 3, barCol);
        }
      }
      drawText(g, `${hh}:${mm}`, 0, ph / 2 - w * 0.2, w * 0.15, "Dancing Script", "center", "#2b2a33", 700);
      drawText(g, dateStr, 0, ph / 2 - w * 0.075, w * 0.052 * tsc, "Dancing Script", "center", "#6a6470", 700);
      roundBox(g, -w * 0.14, -ph / 2 - 14, w * 0.28, 30, 0, tapeCol);
      g.restore();

      if (overlayFront) g.drawImage(overlayFront, overlayFit[0], overlayFit[1], overlayFit[2], overlayFit[3]);
      if (trackLabel) {
        g.shadowColor = "rgba(0,0,0,0.65)";
        g.shadowBlur = 12;
        drawWrappedTrack(g, trackLabel, W / 2, safeTop + effH * 0.935, U * 0.028 * tsc, "Dancing Script", "center", trackCol, Math.min(600, W * 0.56), 700);
      }
      break;
    }

    case "film": {
      // 1. Cuộn phim (Filmstrip): uses MULTIPLE folder images per frame when available,
      //    or crops 4 distinct cinematic panels from the active wallpaper!
      const u = Math.min(W, effH * 1.6) / 100;
      if (solidBg) {
        roundBox(g, 0, 0, W, Hfull, 0, videoBgActive ? "rgba(11,8,7,0.68)" : "#0b0807");
      }
      const filmCol = accentHex || "#ffb04a";
      const cream = inkColor || "#e9dcc0";
      const h = effH * 0.44 * sc;
      const y = safeTop + effH * 0.28 + oy;
      const w = h * 1.42;
      const gap = u * 2;
      const step = w + gap;
      const scrollSpeed = u * (playing ? 6.2 : 3.2);
      const off = (t * scrollSpeed) % step;
      const baseFrame = Math.floor((t * scrollSpeed) / step);
      const bgSingle = getActiveWallpaperBg();
      const bw = bgSingle instanceof HTMLImageElement ? bgSingle.naturalWidth || bgSingle.width : bgSingle.width;
      const bh = bgSingle instanceof HTMLImageElement ? bgSingle.naturalHeight || bgSingle.height : bgSingle.height;
      const hasMulti = galleryImgs.length > 1;

      for (let i = -1; i * step < W + w; i++) {
        const ax = i * step - off;
        const n = baseFrame + i;
        g.save();
        g.beginPath();
        g.roundRect(ax, y, w, h, 4);
        g.clip();
        if (hasMulti) {
          const pic = galleryImgs[((n % galleryImgs.length) + galleryImgs.length) % galleryImgs.length];
          drawImageCoverRect(g, pic, ax, y, w, h);
        } else {
          const sx = (((n % 4) + 4) % 4) * (bw * 0.11);
          g.drawImage(bgSingle, sx, bh * 0.1, bw * 0.62, bh * 0.8, ax, y, w, h);
        }
        g.restore();
      }

      // Film sprocket holes (top & bottom)
      g.fillStyle = "#e9dcc0";
      const holeStep = Math.max(18, u * 4);
      const holeOff = (t * scrollSpeed) % holeStep;
      for (let ax = -holeOff; ax < W + holeStep; ax += holeStep) {
        roundBox(g, ax, y - u * 4.2, u * 2, u * 2.5, 2, "#e9dcc0cc");
        roundBox(g, ax, y + h + u * 1.7, u * 2, u * 2.5, 2, "#e9dcc0cc");
      }

      // Amber equalizer bars under the filmstrip
      if (!hideBuiltinViz) {
        const eqY = Math.min(safeTop + effH * 0.88, y + h + u * 12.5);
        const bars = 48;
        const slotW = W / bars;
        for (let i = 0; i < bars; i++) {
          const v = S[Math.floor((i * N) / bars)] * bsc;
          const bhBar = v * u * 13 + 2;
          roundBox(g, i * slotW + 1, eqY - bhBar / 2, Math.max(2, (slotW - 3) * wsc), bhBar, 2, filmCol);
        }
      }

      drawText(g, `${hh}:${mm}`, u * 4 + ox, safeTop + effH * 0.13 + oy, u * 13.5 * sc, "Big Shoulders Display", "left", cream, 900);
      drawText(g, dateStr, W - u * 4 + ox, safeTop + effH * 0.13 + oy, u * 1.9 * tsc, "Be Vietnam Pro", "right", dateCol, 600);
      if (trackLabel) {
        drawWrappedTrack(g, trackLabel, W / 2, safeTop + effH * 0.945, u * 1.85 * tsc, "Be Vietnam Pro", "center", trackCol, Math.min(640, W * 0.62), 600);
      }
      break;
    }

    case "ripple": {
      // 2. Giọt nhạc (Water Ripple Drops): refractive concentric ripples spawned on bass beats
      const u = Math.min(W, effH * 1.6) / 100;
      const bg = getActiveWallpaperBg();
      const [bx, by, bwImg, bhImg] = fitCover(bg, W, Hfull, 1.0);
      if (!videoBgActive) {
        g.drawImage(bg, bx, by, bwImg, bhImg);
      }
      const front = !videoBgActive && depthEffect ? getForegroundLayer(bg, depthTol) : null;

      const beatHit = bass > 0.36;
      if ((beatHit && !rippleBeatWas) || Math.random() < (playing ? 0.032 : 0.012)) {
        rippleDrops.push({
          x: W * (0.12 + Math.random() * 0.76),
          y: safeTop + effH * (0.15 + Math.random() * 0.7),
          t,
          p: 0.4 + Math.min(1, bass * bsc),
        });
      }
      rippleBeatWas = beatHit;
      rippleDrops = rippleDrops.filter((o) => t - o.t < 1.85 && t >= o.t).slice(-5);

      const ringCol = accentHex || "#ffffff";
      for (const o of rippleDrops) {
        const age = t - o.t;
        const r = age * u * 14 + 4;
        const a = Math.max(0, 1 - age / 1.85);
        const z = 1 + 0.09 * a * o.p;
        for (let k = 0; k < 2; k++) {
          const rr = r - k * u * 2.1;
          if (rr < u) continue;
          const o2 = rr + u * 0.75;
          if (!videoBgActive) {
            g.save();
            g.beginPath();
            g.arc(o.x, o.y, o2, 0, TAU);
            g.arc(o.x, o.y, Math.max(1, rr - u * 0.75), 0, TAU, true);
            g.clip();
            // Refracted zoom of the background image inside the ripple ring
            g.translate(o.x, o.y);
            g.scale(z, z);
            g.translate(-o.x, -o.y);
            g.drawImage(bg, bx, by, bwImg, bhImg);
            g.restore();
          }
          g.strokeStyle = hexToRgba(ringCol, a * 0.48);
          g.lineWidth = Math.max(1, 1.4 * wsc);
          g.beginPath();
          g.arc(o.x, o.y, o2, 0, TAU);
          g.stroke();
        }
      }

      const cx = u * 5 + ox;
      const cy = safeTop + effH * 0.2 + oy;
      drawText(g, `${hh}:${mm}`, cx + 2, cy + 2, u * 14.5 * sc, "Big Shoulders Display", "left", "rgba(0,0,0,0.55)", 900);
      drawText(g, `${hh}:${mm}`, cx, cy, u * 14.5 * sc, "Big Shoulders Display", "left", inkColor, 900);
      g.shadowColor = "rgba(0,0,0,0.65)";
      g.shadowBlur = 10;
      drawText(g, dateStr, cx, cy + u * 9.5 * sc, u * 1.9 * tsc, "Be Vietnam Pro", "left", dateCol, 600);
      g.shadowBlur = 0;

      if (front) {
        g.drawImage(front, bx, by, bwImg, bhImg);
      }
      if (trackLabel) {
        g.shadowColor = "rgba(0,0,0,0.75)";
        g.shadowBlur = 12;
        drawWrappedTrack(g, trackLabel, W / 2, safeTop + effH * 0.935, u * 1.9 * tsc, "Be Vietnam Pro", "center", trackCol, Math.min(620, W * 0.58), 600);
      }
      break;
    }

    case "collage": {
      // 3. Chồng ảnh (Photo Stack / Collage): scatters Polaroid cards on beat using MULTIPLE
      //    folder images when available, or random crops of the active wallpaper!
      const u = Math.min(W, effH * 1.6) / 100;
      const bgSingle = getActiveWallpaperBg();
      const [bx, by, bwImg, bhImg] = fitCover(bgSingle, W, Hfull, 1.0);
      if (!videoBgActive) {
        g.drawImage(bgSingle, bx, by, bwImg, bhImg);
        if (solidBg) roundBox(g, 0, 0, W, Hfull, 0, "rgba(10,8,6,0.78)");
      } else if (solidBg) {
        roundBox(g, 0, 0, W, Hfull, 0, "rgba(10,8,6,0.45)");
      }

      if (collageLastCardAt > t) collageLastCardAt = 0;
      if (!collageCards.length || t - collageLastCardAt > 2.6 || (bass > 0.42 && t - collageLastCardAt > 0.85)) {
        collageLastCardAt = t;
        collageCards.push({
          t,
          x: 0.2 + Math.random() * 0.54,
          y: 0.28 + Math.random() * 0.4,
          r: Math.random() * 0.46 - 0.23,
          sx: Math.random() * 0.55,
          sy: Math.random() * 0.55,
          imgIdx: collageSeq++,
        });
        collageCards = collageCards.slice(-7);
      }

      const cardW = u * 29 * sc;
      const cardH = cardW * 0.72;
      const hasMulti = galleryImgs.length > 1;
      const bw = bgSingle instanceof HTMLImageElement ? bgSingle.naturalWidth || bgSingle.width : bgSingle.width;
      const bh = bgSingle instanceof HTMLImageElement ? bgSingle.naturalHeight || bgSingle.height : bgSingle.height;

      for (const o of collageCards) {
        const k = Math.min(1, Math.max(0, (t - o.t) * 5));
        const z = 1.38 - 0.38 * k;
        g.save();
        g.translate(o.x * W + ox * 0.5, safeTop + o.y * effH + oy * 0.5);
        g.rotate(o.r);
        g.scale(z, z);
        g.globalAlpha = k;
        g.shadowColor = "rgba(0,0,0,0.52)";
        g.shadowBlur = 18;
        roundBox(g, -cardW / 2 - u, -cardH / 2 - u, cardW + u * 2, cardH + u * 4.8, 4, "#f6f1e6");
        g.shadowBlur = 0;
        if (hasMulti) {
          const pic = galleryImgs[o.imgIdx % galleryImgs.length];
          drawImageCoverRect(g, pic, -cardW / 2, -cardH / 2, cardW, cardH);
        } else {
          g.drawImage(bgSingle, o.sx * bw, o.sy * bh, bw * 0.45, bh * 0.45, -cardW / 2, -cardH / 2, cardW, cardH);
        }
        g.restore();
      }
      g.globalAlpha = 1;

      if (!hideBuiltinViz) {
        const eqCol = accentHex || "#f6f1e6";
        const eqY = safeTop + effH * 0.85;
        const bars = 48;
        for (let i = 0; i < bars; i++) {
          const v = S[Math.floor((i * N) / bars)] * bsc;
          const bhBar = v * u * 8 + 2;
          roundBox(g, W / 2 + (i - bars / 2) * u * 1.18, eqY - bhBar / 2, Math.max(2, u * 0.58 * wsc), bhBar, 2, eqCol);
        }
      }

      g.shadowColor = "rgba(0,0,0,0.7)";
      g.shadowBlur = 14;
      drawText(g, `${hh}:${mm}`, W - u * 4 + ox, safeTop + u * 11 + oy, u * 13.5 * sc, "Big Shoulders Display", "right", inkColor, 900);
      drawText(g, dateStr, W - u * 4 + ox, safeTop + u * 20.5 + oy, u * 1.9 * tsc, "Be Vietnam Pro", "right", dateCol, 600);
      if (trackLabel) {
        drawWrappedTrack(g, trackLabel, W / 2, safeTop + effH * 0.935, u * 1.9 * tsc, "Be Vietnam Pro", "center", trackCol, Math.min(620, W * 0.58), 600);
      }
      break;
    }
  }

  g.restore();
}
