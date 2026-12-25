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
import { computeSkyMaskForStudio, runAiSegByMode } from "../desktopwidget/canvas-themes";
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
type BrushTool = "add" | "erase";

interface StudioContext {
  getSettings: () => DockSettings;
  patchSettings: (patch: Partial<DockSettings>) => void;
}

let modalEl: HTMLElement | null = null;
let ctxRef: StudioContext | null = null;
let studioTab: StudioMode = "depth";
let targetTheme: DesktopWidgetTheme = "depth";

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

function renderStageCanvas(): void {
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
    return;
  }

  // Draw original image
  g.drawImage(srcImg, 0, 0, w, h);

  if (previewView === "clock") {
    // Live styled clock preview reflecting the selected theme's font, color, accent & scale
    const S = ctxRef?.getSettings();
    const preset = S?.desktopWidgetThemePresets?.[targetTheme];
    const effClockColor = preset?.clockColor ?? S?.desktopWidgetClockColor ?? "auto";
    const effCustomInk = (preset?.clockCustomColor ?? S?.desktopWidgetClockCustomColor ?? "").trim();
    const effAccent = (preset?.accent ?? S?.desktopWidgetAccent ?? "").trim();
    const effScale = Math.max(0.5, Math.min(1.5, (preset?.scale ?? S?.desktopWidgetScale ?? 100) / 100));

    let fillCol = "rgba(255,255,255,0.94)";
    if (effCustomInk && effCustomInk.startsWith("#")) {
      fillCol = effCustomInk;
    } else if (effClockColor === "dark") {
      fillCol = "#0f172a";
    } else if (effClockColor === "light") {
      fillCol = "#eafcff";
    }

    const themeFont =
      targetTheme === "film" || targetTheme === "ripple" || targetTheme === "collage"
        ? '"Big Shoulders Display", "Anton", sans-serif'
        : targetTheme === "hud"
          ? '"Chakra Petch", sans-serif'
          : targetTheme === "vertical" || targetTheme === "polaroid"
            ? '"Oswald", sans-serif'
            : targetTheme === "depth" || targetTheme === "frame" || targetTheme === "flip" || targetTheme === "dial"
              ? '"Anton", "Segoe UI", sans-serif'
              : '"Outfit", "Segoe UI", sans-serif';

    g.save();
    g.textAlign = "center";
    g.textBaseline = "middle";
    const fontSize = Math.round(Math.min(w * 0.22, h * 0.36) * effScale);
    g.font = `900 ${fontSize}px ${themeFont}`;
    g.fillStyle = fillCol;
    g.shadowColor = effClockColor === "dark" ? "rgba(255,255,255,0.55)" : "rgba(0,0,0,0.48)";
    g.shadowBlur = 18;
    g.fillText("10:24", w * 0.5, h * 0.38);
    if (effAccent && effAccent !== "ink" && effAccent.startsWith("#")) {
      g.lineWidth = Math.max(1.5, fontSize * 0.02);
      g.strokeStyle = effAccent;
      g.shadowBlur = 0;
      g.strokeText("10:24", w * 0.5, h * 0.38);
    }
    g.restore();

    if (maskCanvas) {
      g.drawImage(maskCanvas, 0, 0, w, h);
    }
  } else if (previewView === "overlay" && maskCanvas) {
    // Tint foreground mask in translucent red so errors stand out immediately
    const tint = createSizedCanvas(w, h);
    const tg = tint.getContext("2d")!;
    tg.drawImage(maskCanvas, 0, 0, w, h);
    tg.globalCompositeOperation = "source-in";
    tg.fillStyle = "rgba(255, 64, 96, 0.58)";
    tg.fillRect(0, 0, w, h);
    g.drawImage(tint, 0, 0);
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
  const cur = getActiveItem();
  const isVideo = cur?.kind === "video";
  const ov = cur && !isVideo ? S.desktopWidgetImageDepth?.[cur.cacheKey] : undefined;
  const preset = S.desktopWidgetThemePresets?.[targetTheme] || {};
  const selSet = new Set((preset.selectedMedia || []).map((p) => p.toLowerCase()));
  const curPinnedToTheme = Boolean(cur && selSet.has(cur.path.toLowerCase()));
  const effClockColor = preset.clockColor ?? S.desktopWidgetClockColor ?? "auto";
  const effCustomInk = (preset.clockCustomColor ?? S.desktopWidgetClockCustomColor ?? "").trim();
  const effAccent = (preset.accent ?? S.desktopWidgetAccent ?? "").trim();
  const effScale = preset.scale ?? S.desktopWidgetScale ?? 100;
  const aiMode: DesktopWidgetDepthAiMode = S.desktopWidgetDepthAiMode || "fast";
  const clkStyle = getClockPreviewStyle(S);

  const modeBadge = isVideo
    ? "🎬 Video nền · Xem trước & Chọn đồng hồ"
    : ov?.mode === "off"
      ? "🚫 Đã tắt Depth cho ảnh này"
      : ov?.mode === "manual"
        ? "✏️ Mask chỉnh tay"
        : ov?.mode === "sky"
          ? `🏔️ Tách nền trời (tol=${ov.tol ?? skyTol})`
          : cur && cacheStatusMap.get(cur.cacheKey) === "ai"
            ? "✅ Đã có AI Cache"
            : "🤖 Tự động";

  const colorControlsHtml =
    `<div class="ds-grp">` +
    `<span class="ds-grp-lbl">MÀU CHỮ &amp; GIAO DIỆN · ${esc(THEME_LABELS[targetTheme].toUpperCase())}</span>` +
    `<div class="ds-tool-row">` +
    `<div class="sp-seg" title="Màu chữ đồng hồ cho mẫu ${esc(THEME_LABELS[targetTheme])}">` +
    `<button type="button" class="sb${!effCustomInk && effClockColor === "auto" ? " on" : ""}" data-ds-ink="auto">Tự động</button>` +
    `<button type="button" class="sb${!effCustomInk && effClockColor === "smart" ? " on" : ""}" data-ds-ink="smart">🌈 Đa vùng</button>` +
    `<button type="button" class="sb${!effCustomInk && effClockColor === "light" ? " on" : ""}" data-ds-ink="light">Sáng</button>` +
    `<button type="button" class="sb${!effCustomInk && effClockColor === "dark" ? " on" : ""}" data-ds-ink="dark">Tối</button>` +
    `</div>` +
    `<input type="color" class="ds-colpick" value="${effCustomInk && effCustomInk.startsWith("#") ? effCustomInk : "#eafcff"}" data-ds-ink-pick="1" title="Chọn màu chữ tùy chỉnh">` +
    `<div class="sp-seg" title="Màu nhấn / sóng nhạc">` +
    `<button type="button" class="sb${!effAccent ? " on" : ""}" data-ds-acc="">Nhấn mặc định</button>` +
    `<button type="button" class="sb${effAccent === "ink" ? " on" : ""}" data-ds-acc="ink">Theo chữ</button>` +
    `</div>` +
    `<input type="color" class="ds-colpick" value="${effAccent && effAccent.startsWith("#") ? effAccent : "#5eead4"}" data-ds-acc-pick="1" title="Chọn màu nhấn tùy chỉnh">` +
    `<label class="ds-slider">Cỡ <b id="ds-sc-v">${effScale}%</b><input type="range" min="50" max="150" step="5" value="${effScale}" data-ds-scale="1"></label>` +
    `</div>` +
    `</div>`;

  return (
    `<div class="ds-layout">` +
    `<aside class="ds-list">` +
    `<div class="ds-list-top">` +
    `<b>Ảnh &amp; Video (${items.length})</b>` +
    `<div class="ds-list-acts">` +
    `<button type="button" class="sb" data-ds-pick-dir="1" title="Chọn thư mục ảnh/video khác">📂</button>` +
    `<button type="button" class="sb" data-ds-scan="1" title="Quét trạng thái cache trên đĩa">⚡ Quét</button>` +
    `</div>` +
    `</div>` +
    `<div class="ds-thumbs">` +
    (items.length
      ? items
          .map((it, idx) => {
            const isVidItem = it.kind === "video";
            const iov = !isVidItem ? S.desktopWidgetImageDepth?.[it.cacheKey] : undefined;
            const cst = !isVidItem ? cacheStatusMap.get(it.cacheKey) : undefined;
            const isStar = selSet.has(it.path.toLowerCase());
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
              (isStar ? `<span class="ds-star" title="Đã gán riêng cho mẫu ${esc(THEME_LABELS[targetTheme])}">★</span>` : "") +
              `<small>${esc(it.name)}</small>` +
              `</button>`
            );
          })
          .join("")
      : `<div class="ds-empty">Chưa có ảnh/video nào.<br/>Bấm <b>📂</b> phía trên để chọn thư mục Ảnh+Video.</div>`) +
    `</div>` +
    `</aside>` +
    `<section class="ds-main">` +
    `<div class="ds-toolbar">` +
    (isVideo
      ? `<div class="ds-vid-badge">🎬 Chế độ xem trước Video · Mẫu: <b>${esc(THEME_LABELS[targetTheme])}</b></div>`
      : `<div class="sp-seg">` +
        `<button type="button" class="sb${previewView === "clock" ? " on" : ""}" data-ds-view="clock">🕒 Với đồng hồ</button>` +
        `<button type="button" class="sb${previewView === "overlay" ? " on" : ""}" data-ds-view="overlay">🔴 Phủ đỏ chỗ cắt</button>` +
        `<button type="button" class="sb${previewView === "cutout" ? " on" : ""}" data-ds-view="cutout">🏁 Chỉ chủ thể</button>` +
        `</div>`) +
    `<div class="ds-tb-right">` +
    (cur
      ? `<button type="button" class="sb${curPinnedToTheme ? " on" : ""}" data-ds-pin-img="1" title="Gán/bỏ gán file này vào bộ nền riêng của mẫu ${esc(THEME_LABELS[targetTheme])}">${curPinnedToTheme ? "★ Đã gán mẫu" : "☆ Gán cho mẫu"}</button>`
      : "") +
    `<span class="ds-status">${esc(busyText || modeBadge)}</span>` +
    `</div>` +
    `</div>` +
    `<div class="ds-stage">` +
    (cur
      ? isVideo
        ? `<div class="ds-vid-stage">` +
          `<video id="ds-stage-vid" src="${esc(cur.url)}" autoplay loop muted playsinline></video>` +
          `<div class="ds-vid-clock" id="ds-vid-clock" style="font-family:${esc(clkStyle.font)};color:${esc(clkStyle.fillCol)};transform:translate(-50%,-50%) scale(${clkStyle.scale.toFixed(2)});${clkStyle.accentCol ? `-webkit-text-stroke:2px ${esc(clkStyle.accentCol)};` : ""}text-shadow:0 6px 24px ${clkStyle.isDark ? "rgba(255,255,255,0.55)" : "rgba(0,0,0,0.55)"}">10:24</div>` +
          `</div>`
        : `<canvas id="ds-stage-cv"></canvas>`
      : `<div class="ds-empty">Chọn một ảnh hoặc video bên trái để xem trước, chỉnh đồng hồ &amp; tách nền.</div>`) +
    `</div>` +
    (cur
      ? isVideo
        ? `<div class="ds-tools">` +
          `<div class="ds-vid-note">🎬 Video nền không tách nền AI Depth — bạn vẫn có thể chọn bất kỳ 1 trong 16 mẫu đồng hồ ở trên, chỉnh màu chữ / màu nhấn / cỡ đồng hồ và bấm <b>☆ Gán cho mẫu</b> để dùng riêng video này cho mẫu đó.</div>` +
          colorControlsHtml +
          `</div>`
        : `<div class="ds-tools">` +
          `<div class="ds-grp">` +
          `<span class="ds-grp-lbl">CỌ CHỈNH TAY</span>` +
          `<div class="ds-tool-row">` +
          `<div class="sp-seg">` +
          `<button type="button" class="sb${brushTool === "add" ? " on" : ""}" data-ds-tool="add">🖌️ Tô (+)</button>` +
          `<button type="button" class="sb${brushTool === "erase" ? " on" : ""}" data-ds-tool="erase">🧹 Tẩy (-)</button>` +
          `</div>` +
          `<label class="ds-slider">Cỡ <b id="ds-bsz-v">${brushSize}px</b><input type="range" min="8" max="90" step="2" value="${brushSize}" data-ds-bsz="1"></label>` +
          `<button type="button" class="sb" data-ds-undo="1"${undoStack.length ? "" : " disabled"}>↩️ (${undoStack.length})</button>` +
          `<button type="button" class="sb" data-ds-clear-mask="1" title="Xóa trắng mask hiện tại">🗑️ Xóa</button>` +
          `<button type="button" class="sb on ds-save-btn" data-ds-save="1">💾 Lưu Mask${maskDirty ? " *" : ""}</button>` +
          `</div>` +
          `</div>` +
          `<div class="ds-grp">` +
          `<span class="ds-grp-lbl">TÁCH NỀN &amp; CẮT LẠI</span>` +
          `<div class="ds-tool-row">` +
          `<div class="sp-seg" title="Chọn chế độ AI cục bộ">` +
          `<button type="button" class="sb${aiMode === "fast" ? " on" : ""}" data-ds-aimode="fast">⚡ Nhanh</button>` +
          `<button type="button" class="sb${aiMode === "refined" ? " on" : ""}" data-ds-aimode="refined">🎯 Tinh viền</button>` +
          `<button type="button" class="sb${aiMode === "pro" ? " on" : ""}" data-ds-aimode="pro">✨ Siêu nét</button>` +
          `</div>` +
          `<button type="button" class="sb on" data-ds-recut-ai="1">🤖 Cắt lại AI</button>` +
          `<button type="button" class="sb" data-ds-recut-sky="1">🏔️ Cắt nền trời</button>` +
          `<label class="ds-slider">Ngưỡng <b id="ds-tol-v">${skyTol}</b><input type="range" min="3" max="60" step="1" value="${skyTol}" data-ds-tol="1"></label>` +
          `<button type="button" class="sb wn" data-ds-off="1">🚫 Tắt ảnh này</button>` +
          `<button type="button" class="sb" data-ds-auto="1">↺ Tự động</button>` +
          `</div>` +
          `</div>` +
          colorControlsHtml +
          `</div>`
      : "") +
    `</section>` +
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
  modalEl.innerHTML =
    `<div class="ds-backdrop" data-ds-close="1"></div>` +
    `<div class="ds-dialog">` +
    `<header class="ds-head">` +
    `<div class="ds-title"><span>✂️</span><b>Depth Studio</b></div>` +
    `<div class="ds-head-th">` +
    `<select class="ds-th-sel" data-ds-pl-th="1" title="Chọn mẫu đồng hồ để xem trước &amp; cấu hình riêng">` +
    (Object.keys(THEME_LABELS) as DesktopWidgetTheme[])
      .map((id) => {
        const p = S.desktopWidgetThemePresets?.[id];
        const hasPreset = Boolean(p && Object.keys(p).length > 0);
        return `<option value="${id}"${id === targetTheme ? " selected" : ""}>${esc(THEME_LABELS[id])}${hasPreset ? " ★" : ""}</option>`;
      })
      .join("") +
    `</select>` +
    `<button type="button" class="sb${isCurrentActive ? " on" : ""}" data-ds-apply-th="1" title="Chuyển Widget Desktop sang mẫu đang chọn">${isCurrentActive ? "✓ Đang dùng" : "▶ Dùng mẫu này"}</button>` +
    `</div>` +
    `<div class="sp-seg">` +
    `<button type="button" class="sb${studioTab === "depth" ? " on" : ""}" data-ds-tab="depth">✂️ Tách nền &amp; Màu chữ</button>` +
    `<button type="button" class="sb${studioTab === "playlist" ? " on" : ""}" data-ds-tab="playlist">🖼️ Bộ ảnh riêng</button>` +
    `</div>` +
    `<button type="button" class="set-x" data-ds-close="1" title="Đóng">✕</button>` +
    `</header>` +
    `<div class="ds-body">` +
    (studioTab === "depth" ? renderDepthTab(S) : renderPlaylistTab(S)) +
    `</div>` +
    `</div>`;

  if (studioTab === "depth" && srcImg) {
    window.requestAnimationFrame(() => renderStageCanvas());
  }
}

function bindModalEvents(el: HTMLElement): void {
  el.addEventListener("pointerdown", (e) => {
    const cv = (e.target as HTMLElement | null)?.closest<HTMLCanvasElement>("#ds-stage-cv");
    if (!cv || studioTab !== "depth" || !srcImg) return;
    e.preventDefault();
    pushUndo();
    isPainting = true;
    lastPt = null;
    cv.setPointerCapture(e.pointerId);
    paintBrushAt(e.clientX, e.clientY, true);
  });

  el.addEventListener("pointermove", (e) => {
    if (!isPainting) return;
    paintBrushAt(e.clientX, e.clientY, false);
  });

  const endPaint = () => {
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
      const vc = el.querySelector<HTMLElement>("#ds-vid-clock");
      if (vc) vc.style.transform = `translate(-50%,-50%) scale(${(sc / 100).toFixed(2)})`;
      renderStageCanvas();
      return;
    }
    if (inp.dataset.dsInkPick) {
      updateThemePreset(targetTheme, (prev) => ({ ...prev, clockCustomColor: inp.value }));
      if (ctxRef && (ctxRef.getSettings().desktopWidgetTheme || "aurora") === targetTheme) {
        ctxRef.patchSettings({ desktopWidgetClockCustomColor: inp.value });
      }
      const vc = el.querySelector<HTMLElement>("#ds-vid-clock");
      if (vc) vc.style.color = inp.value;
      renderStageCanvas();
      return;
    }
    if (inp.dataset.dsAccPick) {
      updateThemePreset(targetTheme, (prev) => ({ ...prev, accent: inp.value }));
      if (ctxRef && (ctxRef.getSettings().desktopWidgetTheme || "aurora") === targetTheme) {
        ctxRef.patchSettings({ desktopWidgetAccent: inp.value });
      }
      const vc = el.querySelector<HTMLElement>("#ds-vid-clock");
      if (vc) vc.style.webkitTextStroke = `2px ${inp.value}`;
      renderStageCanvas();
    }
  });

  el.addEventListener("change", (e) => {
    const sel = (e.target as HTMLElement | null)?.closest<HTMLSelectElement>("[data-ds-pl-th]");
    if (sel?.value) {
      targetTheme = sel.value as DesktopWidgetTheme;
      void loadFolderItems();
    }
  });

  el.addEventListener("click", (e) => {
    const t = (e.target as HTMLElement | null)?.closest<HTMLElement>(
      "[data-ds-close],[data-ds-tab],[data-ds-pick],[data-ds-pick-dir],[data-ds-apply-th],[data-ds-pin-img],[data-ds-clear-mask],[data-ds-ink],[data-ds-acc],[data-ds-view],[data-ds-tool],[data-ds-undo],[data-ds-save],[data-ds-aimode],[data-ds-recut-ai],[data-ds-recut-sky],[data-ds-off],[data-ds-auto],[data-ds-scan],[data-ds-pl-dir],[data-ds-pl-clrdir],[data-ds-pl-all],[data-ds-pl-reset],[data-ds-pl-toggle],[data-ds-pl-exc]"
    );
    if (!t || !ctxRef) return;

    if (t.dataset.dsClose) {
      closeDepthStudio();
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
      updateThemePreset(targetTheme, (prev) => {
        const list = prev.selectedMedia || [];
        const exists = list.some((x) => x.toLowerCase() === lower);
        const nextSel = exists ? list.filter((x) => x.toLowerCase() !== lower) : [...list, cur.path];
        return { ...prev, selectedMedia: nextSel };
      });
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
      void loadSelectedImageIntoStage();
      return;
    }
    if (t.dataset.dsView) {
      previewView = t.dataset.dsView as PreviewView;
      renderModal();
      return;
    }
    if (t.dataset.dsTool) {
      brushTool = t.dataset.dsTool === "erase" ? "erase" : "add";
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
