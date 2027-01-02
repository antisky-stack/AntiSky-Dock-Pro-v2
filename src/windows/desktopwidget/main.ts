import {
  DEFAULT_CLOCK_MODULES,
  type ClockModules,
  type DesktopWidgetTheme,
  type DockSettings,
  type MediaState,
  type TabItem,
} from "../../core/state";
import {
  getDesktopRegionColor,
  listWallpaperFolderMedia,
  listenAudioSpectrum,
  safeEmit,
  safeListen,
  syncDesktopWidget,
  type WallpaperMediaItem,
} from "../../core/tauri-bridge";
import {
  clearGalleryImages,
  downscaleImageForViewport,
  emitCurrentDepthStatus,
  ensureWallpaperLoaded,
  getLoadedWallpaperImage,
  invalidateClassicDepthCache,
  invalidateDepthMaskNow,
  isCanvasTheme,
  pushLiveSpectrum,
  renderCanvasTheme,
  renderClassicDepthLayers,
  setCustomBackgroundImage,
  setDepthAiMode,
  setDepthLowEndMode,
  setGalleryImages,
  setImageDepthOverrides,
  setOnWallpaperChanged,
  setVideoBackgroundActive,
} from "./canvas-themes";
import {
  buildAdaptiveHalo,
  extractVibrantColorsFromDataUrl,
  getElementSampleBox,
  hexToRgb,
  parseAnyColorToRgb,
  pickHarmoniousAdaptivePalette,
  sampleMediaRegionColor,
  type Rgb,
  type ZoneBox,
} from "./color-engine";
import {
  isCanvasOverlayMusicStyle,
  renderModularMusicBar,
  renderModularVisualizer,
} from "./module-renderers";

interface SysStatsPayload {
  cpu: number;
  cpuTemp?: number | null;
  ram: number;
  ramUsedGb?: number | null;
  ramTotalGb?: number | null;
  gpu?: number | null;
  temp?: number | null;
}

type ClassicWallTheme = "aurora" | "ring" | "corner" | "stack" | "ribbon" | "edge";
type WallTheme = DesktopWidgetTheme;
type WaveMode = "wave" | "ring" | "heart" | "hair" | "ribbon" | "vwave";

const THEME_MODE: Record<ClassicWallTheme, WaveMode> = {
  aurora: "wave",
  ring: "ring",
  corner: "heart",
  stack: "hair",
  ribbon: "ribbon",
  edge: "vwave",
};

const DAYS_VI = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];

const root = document.documentElement;
const bgVideoEl = document.getElementById("bg-video") as HTMLVideoElement;
const bgDepthCv = document.getElementById("bg-depth") as HTMLCanvasElement;
const fgDepthCv = document.getElementById("fg-depth") as HTMLCanvasElement;
const cv = document.getElementById("viz") as HTMLCanvasElement;
const g = cv.getContext("2d")!;
const hhEl = document.getElementById("hh")!;
const mmEl = document.getElementById("mm")!;
const ssEl = document.getElementById("ss");
const dtEl = document.getElementById("dt")!;
const trackEl = document.getElementById("track")!;
const plEl = document.getElementById("pl")!;
const tiEl = document.getElementById("ti")!;
const arEl = document.getElementById("ar")!;
const pgEl = document.getElementById("pg")!;
const cuEl = document.getElementById("cu")!;
const totEl = document.getElementById("tot")!;
const sysHudEl = document.getElementById("sys-hud")!;

let W = window.innerWidth;
let H = window.innerHeight;
// Cap DPR at 1.5 for the visualizer canvas to cut GPU/VRAM usage up to ~44% on 4K 200% displays
const D = Math.min(window.devicePixelRatio || 1, 1.5);

let theme: WallTheme = "aurora";
let mode: WaveMode = "wave";
// Rgb type imported from ./color-engine
let themeColA: Rgb = [94, 234, 212];
let themeColB: Rgb = [167, 139, 250];
let targetColA: Rgb = [94, 234, 212];
let targetColB: Rgb = [167, 139, 250];
let curColA: Rgb = [94, 234, 212];
let curColB: Rgb = [167, 139, 250];
let colA = "rgb(94,234,212)";
let colB = "rgb(167,139,250)";
let lastCoverKey = "";
let energy = 0.08;
let rawAudioLevel = 0;
let smoothAudioLevel = 0;
let lastSpectrumAt = 0;
let playing = false;
let showMusic = true;
let showSys = false;
let gameFullscreen = false;
let hasMaximizedWindow = false;
let workstationLocked = false;
let smartPauseEnabled = true;
let fpsCap: 30 | 60 = 30;
let autoRotateTheme = false;
let hasAutoRotatedOnce = false;
let clockModules: ClockModules = { ...DEFAULT_CLOCK_MODULES };
let lastSysStats: SysStatsPayload | null = null;
let themeRotateTimer = 0;
let currentOpacityPct = 100;
let hasShownFirstSlide = false;
let lastSyncedDefaultTheme: WallTheme | null = null;
let rafId = 0;

function normMediaPath(p: string): string {
  return (p || "").trim().replace(/\\/g, "/").toLowerCase();
}

function lookupMappedTheme(
  map: Record<string, WallTheme> | undefined,
  filePath: string | undefined
): WallTheme | undefined {
  if (!map || !filePath) return undefined;
  const target = normMediaPath(filePath);
  const direct = map[filePath.toLowerCase()] || map[target];
  if (direct && ALL_THEMES.includes(direct)) return direct;
  for (const [k, v] of Object.entries(map)) {
    if (normMediaPath(k) === target && ALL_THEMES.includes(v)) return v;
  }
  return undefined;
}

const ALL_THEMES: WallTheme[] = [
  "aurora",
  "ring",
  "corner",
  "stack",
  "ribbon",
  "edge",
  "depth",
  "frame",
  "flip",
  "vertical",
  "dial",
  "hud",
  "polaroid",
  "film",
  "ripple",
  "collage",
];

function renderCanvasOnceNow(): void {
  if (!isCanvasTheme(theme) || W <= 0 || H <= 0) return;
  const now = performance.now();
  lastFrameAt = now;
  t = now / 1000;
  try {
    renderCanvasTheme(theme, buildCanvasRenderCtx(now, 0.016));
    drawModularOverlays();
  } catch {
    // keep rAF loop alive
  }
}

function syncThemeAutoRotateTimer(): void {
  window.clearTimeout(themeRotateTimer);
  themeRotateTimer = 0;
  // When a multi-file folder slideshow is active, `showSlideAt()` drives theme rotation on every slide change.
  // When there is no folder, only 1 file, or static Windows wallpaper, rotate the clock on `slideIntervalSec`!
  const needsStandaloneTimer =
    autoRotateTheme &&
    !isOccludedPaused() &&
    (mediaMode !== "folder" || playlist.length <= 1);
  if (!needsStandaloneTimer) return;
  const waitMs = Math.max(5, slideIntervalSec) * 1000;
  themeRotateTimer = window.setTimeout(() => {
    themeRotateTimer = 0;
    if (!autoRotateTheme || isOccludedPaused()) return;
    if (mediaMode === "folder" && playlist.length > 1) return;
    rotateToNextTheme(false);
    syncThemeAutoRotateTimer();
  }, waitMs);
}

function rotateToNextTheme(force = false): void {
  if (!force && !autoRotateTheme) return;
  const curIdx = ALL_THEMES.indexOf(theme);
  let nextIdx: number;
  if (shuffleMode || force) {
    nextIdx = Math.floor(Math.random() * ALL_THEMES.length);
    if (nextIdx === curIdx) nextIdx = (curIdx + 1) % ALL_THEMES.length;
  } else {
    nextIdx = (curIdx + 1) % ALL_THEMES.length;
  }
  const nextTheme = ALL_THEMES[nextIdx];
  hasAutoRotatedOnce = true;
  applyEffectiveThemeParams(nextTheme, false);
  applyTheme(nextTheme, solidBgMode, currentOpacityPct);
  const isCanvas = isCanvasTheme(nextTheme);
  if (currentSlideKind === "video") {
    root.dataset.mediaImg = "0";
    root.dataset.depthClassic = "0";
  } else if (currentSlideKind === "image") {
    root.dataset.mediaImg = isCanvas ? "0" : "1";
    root.dataset.depthClassic = !isCanvas && widgetDepthEffect ? "1" : "0";
    if (!isCanvas && bgDepthCv && fgDepthCv) {
      renderClassicDepthLayers(bgDepthCv, fgDepthCv, W, H, depthTol, widgetDepthEffect);
    }
  }
  if (isCanvas) {
    renderCanvasOnceNow();
  }
}

setOnWallpaperChanged(() => {
  if (mediaMode === "wallpaper") {
    rotateToNextTheme();
    const wp = getLoadedWallpaperImage();
    if (wp) sampleAndApplyContrastFromSource(wp, true);
  }
});
let syncedVisibleOnce = false;
let lowEndMode = false;

// Per-monitor index (?mon=<idx>) for independent multi-monitor folder wallpapers
const urlMonParam = new URLSearchParams(window.location.search).get("mon");
const myMonitorIdx = urlMonParam !== null && !Number.isNaN(Number(urlMonParam)) ? Number(urlMonParam) : -1;
let resolvedMonIdx = myMonitorIdx >= 0 ? myMonitorIdx : 0;

// Folder Slideshow (Images + Videos) state
let latestSettings: DockSettings | null = null;
let mediaMode: "wallpaper" | "folder" = "wallpaper";
let activeFolderPath = "";
let activePlaylistSig = "";
let playlist: WallpaperMediaItem[] = [];
let playlistIdx = -1;
let videoLoopsTarget = 1; // 0 = infinite loop; >= 1 = switch to next slide after N loops
let videoLoopCount = 0;
let slideIntervalSec = 30;
let shuffleMode = false;
let videoMuted = true;
let slideRemainingMs = 0;
let slideStartedAt = 0;
let slideTimer = 0;
let preloadTimer = 0;
let preloadedNext: { path: string; img: HTMLImageElement } | null = null;
let currentSlideKind: "none" | "image" | "video" = "none";

function clearPreloadedNext(): void {
  window.clearTimeout(preloadTimer);
  preloadTimer = 0;
  if (preloadedNext) {
    preloadedNext.img.src = "";
    preloadedNext = null;
  }
}

function triggerSlideCrossfade(): void {
  for (const el of [bgDepthCv, fgDepthCv]) {
    if (!el) continue;
    el.style.transition = "none";
    el.style.opacity = "0.28";
    void el.offsetWidth;
    el.style.transition = "opacity 440ms cubic-bezier(0.22, 1, 0.36, 1)";
    el.style.opacity = "1";
  }
}

function schedulePreloadNextImage(nextIdx: number, delayMs: number): void {
  clearPreloadedNext();
  if (nextIdx < 0 || nextIdx >= playlist.length) return;
  const nextItem = playlist[nextIdx];
  if (!nextItem || nextItem.kind !== "image") return;
  const leadMs = Math.max(250, delayMs - 2000);
  preloadTimer = window.setTimeout(() => {
    preloadTimer = 0;
    if (mediaMode !== "folder" || isOccludedPaused()) return;
    const pre = new Image();
    pre.crossOrigin = "anonymous";
    pre.src = nextItem.url;
    void pre.decode?.().catch(() => {});
    preloadedNext = { path: nextItem.path, img: pre };
  }, leadMs);
}

let wakeOverrideUntil = 0;

function isOccludedPaused(): boolean {
  if (gameFullscreen || workstationLocked) return true;
  if (smartPauseEnabled && hasMaximizedWindow && Date.now() >= wakeOverrideUntil) return true;
  // Bypass WebView2's slow 5-10s CalculateNativeWinOcclusion delay right after Settings/maximized apps close
  if (document.hidden && Date.now() >= wakeOverrideUntil) return true;
  return false;
}

let videoResumeCheckTimer = 0;

function resumeBgVideoSafely(): void {
  if (!bgVideoEl || currentSlideKind !== "video" || !bgVideoEl.src || isOccludedPaused()) return;
  window.clearTimeout(videoResumeCheckTimer);
  const snapTime = bgVideoEl.currentTime;
  if (bgVideoEl.ended) {
    bgVideoEl.currentTime = 0;
  }
  void bgVideoEl.play().catch(() => {});
  // Self-heal WebView2 suspended hardware decoder after Alt+Tab / Smart Pause
  videoResumeCheckTimer = window.setTimeout(() => {
    videoResumeCheckTimer = 0;
    if (!bgVideoEl || currentSlideKind !== "video" || !bgVideoEl.src || isOccludedPaused()) return;
    const stuck =
      bgVideoEl.paused ||
      bgVideoEl.readyState < 2 ||
      (Math.abs(bgVideoEl.currentTime - snapTime) < 0.01 && !bgVideoEl.ended);
    if (stuck) {
      const savedT = bgVideoEl.currentTime;
      const curSrc = bgVideoEl.src;
      if (bgVideoEl.readyState < 2) {
        bgVideoEl.src = curSrc;
        bgVideoEl.load();
      } else {
        try {
          bgVideoEl.currentTime = savedT + 0.02;
        } catch {
          // ignore seek errors
        }
      }
      void bgVideoEl.play().catch(() => {});
    }
  }, 650);
}

if (bgVideoEl) {
  bgVideoEl.addEventListener("stalled", () => {
    if (!isOccludedPaused() && currentSlideKind === "video") {
      resumeBgVideoSafely();
    }
  });
}

function updatePauseState(): void {
  const paused = isOccludedPaused();
  if (paused) {
    window.clearTimeout(videoResumeCheckTimer);
    videoResumeCheckTimer = 0;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (currentSlideKind === "video" && bgVideoEl && !bgVideoEl.paused) {
      bgVideoEl.pause();
    }
    if (slideTimer) {
      window.clearTimeout(slideTimer);
      slideTimer = 0;
      const elapsed = Math.max(0, Date.now() - slideStartedAt);
      slideRemainingMs = Math.max(1000, slideRemainingMs - elapsed);
    }
    if (themeRotateTimer) {
      window.clearTimeout(themeRotateTimer);
      themeRotateTimer = 0;
    }
  } else {
    if (!rafId) {
      lastFrameAt = 0;
      tickClock();
      rafId = requestAnimationFrame(loop);
    }
    if (currentSlideKind === "video" && bgVideoEl && bgVideoEl.src) {
      resumeBgVideoSafely();
    }
    if (currentSlideKind === "image" && playlist.length > 1 && !slideTimer) {
      scheduleNextSlide(slideRemainingMs > 0 ? slideRemainingMs : slideIntervalSec * 1000);
    }
    syncThemeAutoRotateTimer();
  }
}

function stopFolderPlayback(): void {
  window.clearTimeout(slideTimer);
  slideTimer = 0;
  clearPreloadedNext();
  slideRemainingMs = 0;
  currentSlideKind = "none";
  setVideoBackgroundActive(false);
  setCustomBackgroundImage(null, "");
  clearGalleryImages();
  root.dataset.mediaImg = "0";
  if (bgVideoEl) {
    bgVideoEl.pause();
    bgVideoEl.classList.remove("on");
    bgVideoEl.removeAttribute("src");
    bgVideoEl.load();
  }
}

function scheduleNextSlide(delayMs: number): void {
  window.clearTimeout(slideTimer);
  if (playlist.length <= 1) return;
  slideRemainingMs = delayMs;
  slideStartedAt = Date.now();
  if (isOccludedPaused()) return;
  slideTimer = window.setTimeout(() => {
    slideTimer = 0;
    slideRemainingMs = 0;
    advanceSlide();
  }, delayMs);
}

function pickNextSlideIndex(): number {
  if (!playlist.length) return -1;
  if (playlist.length === 1) return 0;
  if (shuffleMode) {
    let next = Math.floor(Math.random() * playlist.length);
    if (next === playlistIdx) next = (playlistIdx + 1) % playlist.length;
    return next;
  }
  return (playlistIdx + 1) % playlist.length;
}

function showSlideAt(idx: number): void {
  if (idx < 0 || idx >= playlist.length) {
    stopFolderPlayback();
    return;
  }
  playlistIdx = idx;
  const item = playlist[idx];
  currentSlideKind = item.kind;
  window.clearTimeout(slideTimer);
  slideTimer = 0;
  slideRemainingMs = 0;

  // Per-file (image or video) clock theme assignment takes highest priority!
  const mappedTheme = lookupMappedTheme(latestSettings?.desktopWidgetMediaThemeMap, item.path);
  if (mappedTheme && ALL_THEMES.includes(mappedTheme)) {
    applyEffectiveThemeParams(mappedTheme, false);
    applyTheme(mappedTheme, solidBgMode, currentOpacityPct);
  } else if (hasShownFirstSlide) {
    if (autoRotateTheme) {
      rotateToNextTheme();
    } else if (latestSettings?.desktopWidgetTheme && ALL_THEMES.includes(latestSettings.desktopWidgetTheme) && theme !== latestSettings.desktopWidgetTheme) {
      const defTh = latestSettings.desktopWidgetTheme;
      applyEffectiveThemeParams(defTh, false);
      applyTheme(defTh, solidBgMode, currentOpacityPct);
    }
  }
  hasShownFirstSlide = true;

  if (item.kind === "video") {
    currentSlideKind = "video";
    videoLoopCount = 0;
    setCustomBackgroundImage(null, "");
    setVideoBackgroundActive(true);
    root.dataset.mediaImg = "0";
    root.dataset.depthClassic = "0";
    if (bgDepthCv) bgDepthCv.getContext("2d")?.clearRect(0, 0, W, H);
    if (fgDepthCv) fgDepthCv.getContext("2d")?.clearRect(0, 0, W, H);
    if (bgVideoEl) {
      bgVideoEl.muted = videoMuted;
      bgVideoEl.loop = videoLoopsTarget === 0 || playlist.length === 1;
      bgVideoEl.src = item.url;
      bgVideoEl.load();
      bgVideoEl.classList.add("on");
      if (!isOccludedPaused()) {
        void bgVideoEl.play().catch(() => {});
      }
    }
    void safeEmit("desktopwidget:depth-status", {
      state: "video",
      label: "Đang phát Video nền (Depth Effect tự áp dụng khi chuyển sang Ảnh)",
    });
    return;
  }

  // Image slide — reuses Depth Effect 2.0 disk mask cache automatically via `item.cacheKey`!
  currentSlideKind = "image";
  setVideoBackgroundActive(false);
  if (bgVideoEl) {
    bgVideoEl.pause();
    bgVideoEl.classList.remove("on");
    bgVideoEl.removeAttribute("src");
    // Flush Chromium's hardware video decoder buffers immediately so VRAM/RAM drops back to idle
    bgVideoEl.load();
  }
  const applyLoadedSlide = (rawImg: HTMLImageElement) => {
    if (mediaMode !== "folder" || playlist[playlistIdx]?.path !== item.path) return;
    const maxW = Math.min(2560, Math.max(1280, Math.round(W * D)));
    const maxH = Math.min(1440, Math.max(720, Math.round(H * D)));
    const optimized = downscaleImageForViewport(rawImg, maxW, maxH);
    setCustomBackgroundImage(optimized, item.cacheKey);
    // Sample text color synchronously (<0.3ms in-memory) on the EXACT frame the slide switches!
    sampleAndApplyContrastFromSource(optimized, true);
    root.dataset.mediaImg = isCanvasTheme(theme) ? "0" : "1";
    root.dataset.depthClassic = !isCanvasTheme(theme) && widgetDepthEffect ? "1" : "0";
    if (!isCanvasTheme(theme) && bgDepthCv && fgDepthCv) {
      renderClassicDepthLayers(bgDepthCv, fgDepthCv, W, H, depthTol, widgetDepthEffect);
      triggerSlideCrossfade();
    } else if (isCanvasTheme(theme)) {
      // Force 1 immediate paint so manual "⏭️ Chuyển tiếp" updates visibly even when Smart Pause is active
      renderCanvasOnceNow();
    }
    if (playlist.length > 1) {
      const waitMs = slideIntervalSec * 1000;
      scheduleNextSlide(waitMs);
      if (!shuffleMode) {
        schedulePreloadNextImage((playlistIdx + 1) % playlist.length, waitMs);
      }
    }
  };

  if (preloadedNext && preloadedNext.path === item.path && preloadedNext.img.complete && preloadedNext.img.naturalWidth > 0) {
    const ready = preloadedNext.img;
    preloadedNext = null;
    applyLoadedSlide(ready);
    return;
  }
  clearPreloadedNext();

  const img = new Image();
  img.crossOrigin = "anonymous";
  let settled = false;
  const loadWatchdog = window.setTimeout(() => {
    if (settled) return;
    settled = true;
    // Recover cleanly if a huge/corrupt image stalls decode so the slideshow never freezes
    if (mediaMode === "folder" && playlist[playlistIdx]?.path === item.path && playlist.length > 1) {
      scheduleNextSlide(1500);
    }
  }, 8000);
  img.onload = () => {
    void (img.decode ? img.decode().catch(() => {}) : Promise.resolve()).then(() => {
      if (settled) return;
      settled = true;
      window.clearTimeout(loadWatchdog);
      applyLoadedSlide(img);
    });
  };
  img.onerror = () => {
    if (settled) return;
    settled = true;
    window.clearTimeout(loadWatchdog);
    if (playlist.length > 1) scheduleNextSlide(1500);
  };
  img.src = item.url;
}

function advanceSlide(manual = false): void {
  if (mediaMode === "folder" && playlist.length > 1) {
    showSlideAt(pickNextSlideIndex());
    return;
  }
  // When no folder is chosen, only 1 file exists, or using static Windows wallpaper:
  // clicking "⏭️ Chuyển tiếp" rotates to another clock theme immediately if Auto-Rotate is enabled!
  if (manual && autoRotateTheme) {
    rotateToNextTheme(true);
    syncThemeAutoRotateTimer();
  }
}

if (bgVideoEl) {
  bgVideoEl.addEventListener("ended", () => {
    if (mediaMode !== "folder" || currentSlideKind !== "video") return;
    videoLoopCount += 1;
    if (videoLoopsTarget > 0 && playlist.length > 1 && videoLoopCount >= videoLoopsTarget) {
      advanceSlide();
    } else {
      bgVideoEl.currentTime = 0;
      if (!isOccludedPaused()) void bgVideoEl.play().catch(() => {});
    }
  });
  bgVideoEl.addEventListener("error", () => {
    if (mediaMode === "folder" && playlist.length > 1) {
      scheduleNextSlide(1000);
    }
  });
}

let galleryLoadGen = 0;

async function preloadFolderGallery(items: WallpaperMediaItem[]): Promise<void> {
  const gen = ++galleryLoadGen;
  const imageItems = items.filter((it) => it.kind === "image").slice(0, 12);
  if (imageItems.length === 0) {
    clearGalleryImages();
    return;
  }
  const loaded: Array<HTMLImageElement | HTMLCanvasElement> = [];
  const maxW = Math.min(960, Math.max(480, Math.round(W * 0.6)));
  const maxH = Math.min(540, Math.max(300, Math.round(H * 0.6)));
  for (const it of imageItems) {
    if (gen !== galleryLoadGen || mediaMode !== "folder") return;
    await new Promise<void>((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        if (gen !== galleryLoadGen || mediaMode !== "folder") {
          resolve();
          return;
        }
        loaded.push(downscaleImageForViewport(img, maxW, maxH));
        setGalleryImages([...loaded]);
        resolve();
      };
      img.onerror = () => resolve();
      img.src = it.url;
    });
  }
}

async function syncFolderPlaylist(
  folder: string,
  forceReload = false,
  selectedMedia?: string[],
  excludedMedia?: string[],
  onlyMappedPaths?: string[]
): Promise<void> {
  const clean = folder.trim();
  const selList = Array.isArray(selectedMedia) ? selectedMedia.map(normMediaPath) : [];
  const excList = Array.isArray(excludedMedia) ? excludedMedia.map(normMediaPath) : [];
  const mapList = Array.isArray(onlyMappedPaths) ? onlyMappedPaths.map(normMediaPath).sort() : [];
  const nextSig = `${clean}|sel:${selList.join(",")}|exc:${excList.join(",")}|map:${mapList.join(",")}`;
  if (mediaMode !== "folder" || !clean) {
    activeFolderPath = "";
    activePlaylistSig = "";
    playlist = [];
    playlistIdx = -1;
    stopFolderPlayback();
    return;
  }
  if (!forceReload && nextSig === activePlaylistSig && playlist.length > 0) return;
  activeFolderPath = clean;
  activePlaylistSig = nextSig;
  const rawItems = await listWallpaperFolderMedia(clean);
  if (mediaMode !== "folder" || activePlaylistSig !== nextSig) return;
  const excSet = new Set(excList);
  const nonExcluded = rawItems.filter((it) => !excSet.has(normMediaPath(it.path)));
  let items = nonExcluded;
  if (mapList.length > 0) {
    const mapSet = new Set(mapList);
    const mappedOnly = nonExcluded.filter((it) => mapSet.has(normMediaPath(it.path)));
    if (mappedOnly.length > 0) items = mappedOnly;
  } else if (selList.length > 0) {
    const selSet = new Set(selList);
    const filtered = nonExcluded.filter((it) => selSet.has(normMediaPath(it.path)));
    if (filtered.length > 0) items = filtered;
  }
  playlist = items;
  playlistIdx = -1;
  hasShownFirstSlide = false;
  if (!playlist.length) {
    stopFolderPlayback();
    return;
  }
  showSlideAt(shuffleMode ? Math.floor(Math.random() * playlist.length) : 0);
  void preloadFolderGallery(playlist);
  syncThemeAutoRotateTimer();
}

function resolveEffectiveFolderParams(targetTheme: WallTheme): {
  folder: string;
  selectedMedia?: string[];
  excludedMedia?: string[];
  onlyMappedPaths?: string[];
} {
  const s = latestSettings;
  if (!s) return { folder: "" };
  const preset = s.desktopWidgetThemePresets?.[targetTheme];
  const baseFolder =
    (s.desktopWidgetMediaFolders && s.desktopWidgetMediaFolders[resolvedMonIdx]) ||
    s.desktopWidgetMediaFolder ||
    "";
  const onlyMappedPaths = s.desktopWidgetOnlyMappedMedia
    ? Object.keys(s.desktopWidgetMediaThemeMap || {})
    : undefined;
  // When "Only Mapped Media ★" is enabled, always scan the base folder so no single-theme preset folder hijacks the list
  const effectiveFolder = onlyMappedPaths?.length
    ? baseFolder
    : (preset?.mediaFolder || "").trim() || baseFolder;
  return {
    folder: effectiveFolder,
    selectedMedia: onlyMappedPaths?.length ? undefined : preset?.selectedMedia,
    excludedMedia: s.desktopWidgetExcludedMedia,
    onlyMappedPaths,
  };
}

function applyEffectiveThemeParams(targetTheme: WallTheme, syncPlaylist = true): void {
  const s = latestSettings;
  if (!s) return;
  const preset = s.desktopWidgetThemePresets?.[targetTheme];
  currentOpacityPct = preset?.opacity ?? s.desktopWidgetOpacity ?? 100;
  clockColorMode = preset?.clockColor ?? s.desktopWidgetClockColor ?? "auto";
  widgetClockCustomColor = (preset?.clockCustomColor ?? s.desktopWidgetClockCustomColor ?? "").trim();
  widgetScale = Math.max(0.5, Math.min(1.5, (preset?.scale ?? s.desktopWidgetScale ?? 100) / 100));
  widgetTextScale = Math.max(0.7, Math.min(1.4, (s.desktopWidgetTextScale ?? 100) / 100));
  widgetBassScale = Math.max(0.4, Math.min(2.0, (s.desktopWidgetBassScale ?? 100) / 100));
  widgetBarWidthScale = Math.max(0.5, Math.min(2.0, (s.desktopWidgetBarWidth ?? 100) / 100));
  widgetPosOffX = Math.max(-0.4, Math.min(0.4, (preset?.posX ?? s.desktopWidgetPosX ?? 0) / 100));
  widgetPosOffY = Math.max(-0.35, Math.min(0.35, (preset?.posY ?? s.desktopWidgetPosY ?? 0) / 100));
  widgetDepthEffect =
    preset?.depthEffect !== undefined
      ? Boolean(preset.depthEffect)
      : s.desktopWidgetDepthEffect !== undefined
        ? Boolean(s.desktopWidgetDepthEffect)
        : targetTheme === "depth" || targetTheme === "frame";
  widgetAccent = (preset?.accent ?? s.desktopWidgetAccent ?? "").trim();
  depthTol = Math.max(3, Math.min(60, preset?.depthTol ?? s.desktopWidgetDepthTol ?? 8));

  root.style.setProperty("--dw-scale", String(widgetScale));
  root.style.setProperty("--dw-text-scale", String(widgetTextScale));
  root.style.setProperty("--dw-off-x", `${(widgetPosOffX * 100).toFixed(1)}vw`);
  root.style.setProperty("--dw-off-y", `${(widgetPosOffY * 100).toFixed(1)}vh`);

  if (syncPlaylist) {
    const fp = resolveEffectiveFolderParams(targetTheme);
    void syncFolderPlaylist(fp.folder, false, fp.selectedMedia, fp.excludedMedia, fp.onlyMappedPaths);
  }
}
let lastFrameAt = 0;
let clockColorMode: "auto" | "smart" | "light" | "dark" = "auto";
let solidBgMode = false;
let widgetScale = 1.0;
let widgetTextScale = 1.0;
let widgetBassScale = 1.0;
let widgetBarWidthScale = 1.0;
let widgetPosOffX = 0;
let widgetPosOffY = 0;
let widgetDepthEffect = false;
let widgetClockCustomColor = "";
let widgetAccent = "";
let safeTopPx = 0;
let safeBottomPx = 92;
let depthTol = 8;
let depthX = 0.5;
let depthY = 0.45;
let currentTrackTitle = "Chưa có nhạc đang phát";
let currentTrackRawTitle = "Chưa có nhạc đang phát";
let currentTrackArtist = "Mở YouTube hoặc Spotify để sóng nhạc chuyển động";
let currentTrackProgress = 0;
let currentTrackCurTime = "0:00";
let currentTrackTotTime = "0:00";
let currentCoverDataUrl: string | null = null;
let currentHdCoverUrl: string | null = null;
let cachedCoverUrl = "";
let cachedCoverImg: HTMLImageElement | null = null;
let latestSpectrumBars: number[] = [];
let browserTabs: TabItem[] = [];
let resolvedInkColor = "#eafcff";
let resolvedMuteColor = "rgba(215, 240, 248, 0.82)";
let resolvedAdaptiveAccent = "";
let resolvedMusicInkColor = "";
let resolvedMusicMuteColor = "";
let resolvedClockHaloColor = "";

window.addEventListener("contextmenu", (e) => e.preventDefault());
let lastContrast: "light-ink" | "dark-ink" = "light-ink";
let lastCssColorAt = 0;
let t = 0;

function resolveEffectiveAccent(): string {
  if (!widgetAccent) return "";
  if (widgetAccent === "ink") {
    if ((clockColorMode === "auto" || clockColorMode === "smart") && !widgetClockCustomColor && resolvedAdaptiveAccent) {
      return resolvedAdaptiveAccent;
    }
    return resolvedInkColor;
  }
  return widgetAccent;
}

function syncClassicWaveColors(): void {
  const eff = resolveEffectiveAccent();
  if (eff) {
    const rgb = parseAnyColorToRgb(eff);
    targetColA = [...rgb];
    targetColB = [
      Math.min(255, Math.round(rgb[0] * 0.85 + 40)),
      Math.min(255, Math.round(rgb[1] * 0.85 + 40)),
      Math.min(255, Math.round(rgb[2] * 0.85 + 40)),
    ];
  } else if (!lastCoverKey) {
    targetColA = [...themeColA];
    targetColB = [...themeColB];
  }
}

function extractTwoVibrantColors(dataUrl: string): void {
  extractVibrantColorsFromDataUrl(dataUrl, (colA, colB) => {
    targetColA = colA;
    targetColB = colB;
  });
}

function fit(): void {
  W = window.innerWidth;
  H = window.innerHeight;
  cv.width = Math.max(1, Math.round(W * D));
  cv.height = Math.max(1, Math.round(H * D));
  g.setTransform(D, 0, 0, D, 0, 0);
  if (bgDepthCv && fgDepthCv) {
    bgDepthCv.width = W;
    bgDepthCv.height = H;
    fgDepthCv.width = W;
    fgDepthCv.height = H;
    invalidateClassicDepthCache();
  }
}
window.addEventListener("resize", fit);
fit();

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

function tickClock(): void {
  const d = new Date();
  const rawH = d.getHours();
  const dispH = clockModules.clock24h ? rawH : (rawH % 12) || 12;
  hhEl.textContent = String(dispH).padStart(2, "0");
  mmEl.textContent = String(d.getMinutes()).padStart(2, "0");
  if (ssEl) {
    ssEl.textContent = clockModules.showSeconds ? `:${String(d.getSeconds()).padStart(2, "0")}` : "";
  }
  if (!clockModules.showDate) {
    dtEl.textContent = "";
  } else if (clockModules.dateFormat === "en") {
    dtEl.textContent = d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  } else if (clockModules.dateFormat === "short") {
    dtEl.textContent = `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`;
  } else {
    dtEl.textContent = `${DAYS_VI[d.getDay()]}, ${d.getDate()} tháng ${d.getMonth() + 1}`;
  }
}
tickClock();
window.setInterval(() => {
  if (!isOccludedPaused()) tickClock();
}, 1000);

function syncMusicVisibility(): void {
  const hideForIdle = clockModules.musicStyle === "auto-hide" && !playing;
  const hideForCustomOrOff =
    clockModules.musicStyle === "off" || isCanvasOverlayMusicStyle(clockModules.musicStyle);
  trackEl.classList.toggle("hidden", !showMusic || hideForIdle || hideForCustomOrOff);
}

function getModularCoverImg(): HTMLImageElement | null {
  const src = currentCoverDataUrl || "";
  if (src === cachedCoverUrl) return cachedCoverImg;
  cachedCoverUrl = src;
  if (!src) {
    cachedCoverImg = null;
    return null;
  }
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = src;
  cachedCoverImg = img;
  return img;
}

function drawModularOverlays(): void {
  const vizStyle = clockModules.visualizerStyle || "theme";
  if (vizStyle !== "theme" && vizStyle !== "off") {
    renderModularVisualizer(g, vizStyle, {
      W,
      H,
      t,
      energy,
      playing,
      bands: latestSpectrumBars,
      colA,
      colB,
      pos: clockModules.visualizerPos || "bottom",
      bassScale: widgetBassScale,
      barWidthScale: widgetBarWidthScale,
      safeTop: safeTopPx,
      safeBottom: safeBottomPx,
      lowEndMode,
    });
  }
  if (showMusic && isCanvasOverlayMusicStyle(clockModules.musicStyle)) {
    renderModularMusicBar(g, clockModules.musicStyle, {
      W,
      H,
      t,
      playing,
      title: currentTrackRawTitle,
      artist: currentTrackArtist,
      progress: currentTrackProgress,
      curTime: currentTrackCurTime,
      totTime: currentTrackTotTime,
      coverImg: getModularCoverImg(),
      colA,
      colB,
      inkColor: resolvedMusicInkColor || resolvedInkColor,
      muteColor: resolvedMusicMuteColor || resolvedMuteColor,
      pos: clockModules.musicPos || "bottom",
      textScale: widgetTextScale,
      safeTop: safeTopPx,
      safeBottom: safeBottomPx,
      lowEndMode,
    });
  }
}

function buildCanvasRenderCtx(now: number, dt: number) {
  const effectiveShowMusic =
    showMusic &&
    clockModules.musicStyle !== "off" &&
    !(clockModules.musicStyle === "auto-hide" && !playing) &&
    !isCanvasOverlayMusicStyle(clockModules.musicStyle);
  return {
    g,
    W,
    H,
    t: now / 1000,
    dt,
    now,
    playing,
    showMusic: effectiveShowMusic,
    solidBg: solidBgMode,
    title: currentTrackTitle,
    coverDataUrl: currentCoverDataUrl,
    hdCoverUrl: currentHdCoverUrl,
    scale: widgetScale,
    textScale: widgetTextScale,
    bassScale: widgetBassScale,
    barWidthScale: widgetBarWidthScale,
    posOffX: widgetPosOffX,
    posOffY: widgetPosOffY,
    depthEffect: theme === "depth" || theme === "frame" ? widgetDepthEffect !== false : widgetDepthEffect,
    accentHex: resolveEffectiveAccent(),
    inkColor: resolvedInkColor,
    muteColor: resolvedMuteColor,
    musicInkColor: resolvedMusicInkColor || resolvedInkColor,
    musicMuteColor: resolvedMusicMuteColor || resolvedMuteColor,
    clockHaloColor: resolvedClockHaloColor,
    safeTop: safeTopPx,
    safeBottom: safeBottomPx,
    depthTol,
    depthX,
    depthY,
    clock24h: clockModules.clock24h,
    showSeconds: clockModules.showSeconds,
    showDate: clockModules.showDate,
    dateFormat: clockModules.dateFormat,
    hideBuiltinViz: (clockModules.visualizerStyle || "theme") !== "theme",
  };
}

function applyTheme(next: WallTheme, solidBg: boolean, opacityPct: number): void {
  const prevTheme = theme;
  const prevSolidBg = solidBgMode;
  theme = next;
  solidBgMode = solidBg;
  const isCanvas = isCanvasTheme(next);
  const showClassicMediaImg = !isCanvas && mediaMode === "folder" && currentSlideKind === "image";
  const showClassicDepth = !isCanvas && widgetDepthEffect && currentSlideKind !== "video";
  root.dataset.theme = next;
  root.dataset.canvasMode = isCanvas ? "1" : "0";
  root.dataset.mediaImg = showClassicMediaImg ? "1" : "0";
  root.dataset.depthClassic = showClassicDepth ? "1" : "0";
  root.dataset.bg = solidBg ? "solid" : "transparent";
  root.style.setProperty("--dw-op", String(Math.max(0.4, Math.min(1, opacityPct / 100))));

  // Reset idle 2-FPS frame throttle & clear `#viz` immediately on theme OR solidBg toggle so
  // the old theme's dark backdrop NEVER lingers on canvas when turning off "Nền tối mờ của theme"!
  if (prevTheme !== next || prevSolidBg !== solidBg) {
    lastFrameAt = 0;
    g.clearRect(0, 0, W, H);
  }

  if (isCanvas) {
    if (
      next === "depth" ||
      next === "frame" ||
      next === "polaroid" ||
      next === "film" ||
      next === "ripple" ||
      next === "collage" ||
      widgetDepthEffect
    ) {
      ensureWallpaperLoaded();
    }
    if (!document.hidden && !gameFullscreen && W > 0 && H > 0) {
      const now = performance.now();
      lastFrameAt = now;
      t = now / 1000;
      g.clearRect(0, 0, W, H);
      try {
        renderCanvasTheme(next, buildCanvasRenderCtx(now, 0.016));
      } catch {
        // keep rAF loop alive
      }
    }
    return;
  }

  if ((showClassicDepth || showClassicMediaImg) && bgDepthCv && fgDepthCv) {
    renderClassicDepthLayers(bgDepthCv, fgDepthCv, W, H, depthTol, showClassicDepth);
  }

  mode = THEME_MODE[next] || "wave";
  const cs = getComputedStyle(root);
  themeColA = hexToRgb(cs.getPropertyValue("--a").trim() || "#5eead4");
  themeColB = hexToRgb(cs.getPropertyValue("--b").trim() || "#a78bfa");
  syncClassicWaveColors();
}

const env = (u: number) => Math.sin(Math.PI * u);
// Pure continuous C-infinity trigonometric wave (zero discrete bar jumps -> 100% silky 60fps!)
const sig = (u: number, k: number): number =>
  (Math.sin(u * 9 + t * 1.7 * k) * 0.5 +
    Math.sin(u * 23 - t * 2.3) * 0.3 +
    Math.sin(u * 41 + t * 3.1) * 0.2) *
  (0.42 + 0.58 * Math.abs(Math.sin(t * 0.9 + u * 3)));

function makeGrad(x0: number, y0: number, x1: number, y1: number): CanvasGradient {
  const l = g.createLinearGradient(x0, y0, x1, y1);
  l.addColorStop(0, colA);
  l.addColorStop(1, colB);
  return l;
}

function drawPath(n: number, fn: (u: number) => [number, number]): void {
  g.beginPath();
  for (let i = 0; i <= n; i++) {
    const p = fn(i / n);
    if (i) g.lineTo(p[0], p[1]);
    else g.moveTo(p[0], p[1]);
  }
  g.stroke();
}

const DRAW_MODES: Record<WaveMode, () => void> = {
  wave() {
    const y = H * 0.58;
    const A = H * 0.1 * energy;
    g.strokeStyle = makeGrad(0, 0, W, 0);
    drawPath(320, (u) => [u * W, y + sig(u, 1) * A * env(u)]);
  },
  ring() {
    const cx = W / 2;
    const cy = H * 0.48;
    const r = Math.min(W, H) * 0.31;
    const A = r * 0.14 * energy;
    g.strokeStyle = makeGrad(cx - r, cy, cx + r, cy);
    g.beginPath();
    for (let i = 0; i <= 260; i++) {
      const a = (i / 260) * 6.2832;
      const s =
        Math.sin(a * 6 + t * 1.5) * 0.5 +
        Math.sin(a * 13 - t * 2) * 0.3 +
        Math.sin(a * 23 + t * 3) * 0.2;
      const rr = r + s * A;
      const x = cx + Math.cos(a - 1.5708) * rr;
      const y = cy + Math.sin(a - 1.5708) * rr;
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.closePath();
    g.stroke();
  },
  heart() {
    const y = H * 0.88;
    g.strokeStyle = makeGrad(0, 0, W, 0);
    drawPath(480, (u) => {
      const s = sig(u * 1.6, 1);
      return [u * W, y - Math.pow(Math.abs(s), 3) * Math.sign(s) * H * 0.095 * energy];
    });
  },
  hair() {
    const x0 = W * 0.52;
    const x1 = W * 0.94;
    const cy = H * 0.45;
    g.lineWidth = 1.1;
    g.strokeStyle = makeGrad(x0, 0, x1, 0);
    g.beginPath();
    for (let x = x0; x <= x1; x += 7) {
      const u = (x - x0) / Math.max(1, x1 - x0);
      const h = (0.05 + Math.abs(sig(u, 1))) * H * 0.2 * energy * env(u) + 2;
      g.moveTo(x, cy - h);
      g.lineTo(x, cy + h);
    }
    g.stroke();
  },
  ribbon() {
    const y = H * 0.5;
    for (let k = 0; k < 3; k++) {
      g.globalAlpha = 1 - k * 0.3;
      g.strokeStyle = makeGrad(0, 0, W, 0);
      drawPath(320, (u) => [u * W, y + sig(u + k * 0.17, 1 + k * 0.2) * H * 0.13 * energy * env(u)]);
    }
    g.globalAlpha = 1;
  },
  vwave() {
    const x = W * 0.1;
    const A = W * 0.045 * energy;
    g.strokeStyle = makeGrad(0, 0, 0, H);
    drawPath(320, (u) => [x + sig(u, 1) * A * env(u), u * H]);
  },
};

function loop(ts: number): void {
  // True 0% GPU/CPU Smart Pause: completely stop scheduling rAF when hidden, fullscreen, locked, or occluded!
  if (isOccludedPaused()) {
    rafId = 0;
    return;
  }
  const isCanvas = isCanvasTheme(theme);
  const hasVisibleViz = (clockModules.visualizerStyle || "theme") !== "off";
  const isAnimatedCanvas =
    theme === "dial" ||
    theme === "film" ||
    theme === "ripple" ||
    theme === "collage" ||
    (playing && clockModules.musicStyle === "vinyl") ||
    (clockModules.visualizerStyle !== "theme" && hasVisibleViz);
  const idleNoMusic = !playing && energy <= 0.12 && !isAnimatedCanvas;
  // Keep idle breathing visualizer wave smooth (30 FPS / ~20 FPS lowEnd) instead of choppy 2-11 FPS;
  // drop to 2 FPS only when visualizer is OFF (static clock)!
  const targetMinMs = lowEndMode
    ? !hasVisibleViz && idleNoMusic
      ? 500
      : 48
    : isCanvas
      ? !hasVisibleViz && idleNoMusic
        ? 500
        : fpsCap === 30
          ? 33
          : 16
      : !hasVisibleViz && idleNoMusic
        ? 500
        : fpsCap === 30
          ? 33
          : 16;
  if (targetMinMs > 0 && ts - lastFrameAt < targetMinMs) {
    rafId = requestAnimationFrame(loop);
    return;
  }
  const dt = Math.min(0.05, Math.max(0.008, lastFrameAt > 0 ? (ts - lastFrameAt) / 1000 : 0.016));
  lastFrameAt = ts;
  t = ts / 1000;

  const hasFreshAudio = Date.now() - lastSpectrumAt < 1000;
  const rawTarget = hasFreshAudio ? rawAudioLevel : 0;
  smoothAudioLevel += (rawTarget - smoothAudioLevel) * 0.08;
  const targetEnergy = (playing ? Math.min(1.35, 0.85 + smoothAudioLevel * 0.55) : 0.08) * widgetBassScale;
  energy += (targetEnergy - energy) * 0.05;

  // Smooth RGB color morphing toward YouTube thumbnail dominant colors (or theme default)
  for (let i = 0; i < 3; i++) {
    curColA[i] += (targetColA[i] - curColA[i]) * 0.045;
    curColB[i] += (targetColB[i] - curColB[i]) * 0.045;
  }
  colA = `rgb(${Math.round(curColA[0])},${Math.round(curColA[1])},${Math.round(curColA[2])})`;
  colB = `rgb(${Math.round(curColB[0])},${Math.round(curColB[1])},${Math.round(curColB[2])})`;
  if (ts - lastCssColorAt > 100) {
    lastCssColorAt = ts;
    root.style.setProperty("--wave-a", colA);
    root.style.setProperty("--wave-b", colB);
  }

  if (isCanvasTheme(theme)) {
    g.clearRect(0, 0, W, H);
    try {
      renderCanvasTheme(theme, buildCanvasRenderCtx(ts, dt));
      drawModularOverlays();
    } catch {
      // never let a single frame render error kill the rAF loop
    }
    rafId = requestAnimationFrame(loop);
    return;
  }

  if (
    (widgetDepthEffect || (mediaMode === "folder" && currentSlideKind === "image")) &&
    bgDepthCv &&
    fgDepthCv &&
    Math.floor(t * 2) !== Math.floor((t - dt) * 2)
  ) {
    renderClassicDepthLayers(bgDepthCv, fgDepthCv, W, H, depthTol, widgetDepthEffect);
  }

  g.clearRect(0, 0, W, H);
  const vizStyle = clockModules.visualizerStyle || "theme";
  if (vizStyle === "theme") {
    g.lineWidth = 1.45 * widgetBarWidthScale;
    g.lineCap = "round";
    g.lineJoin = "round";
    g.shadowBlur = lowEndMode || (theme === "corner" && root.dataset.bg === "solid") ? 0 : 10;
    g.shadowColor = colA;
    DRAW_MODES[mode]();
  }
  drawModularOverlays();
  rafId = requestAnimationFrame(loop);
}

let receivedSettingsSync = false;

const settingsSyncReady = safeListen<DockSettings>("settings:sync", (s) => {
  const wasInitialized = receivedSettingsSync;
  receivedSettingsSync = true;
  const raw = s.desktopWidgetTheme as string | undefined;
  const valid: WallTheme =
    raw === "aurora" ||
    raw === "ring" ||
    raw === "corner" ||
    raw === "stack" ||
    raw === "ribbon" ||
    raw === "edge" ||
    raw === "depth" ||
    raw === "frame" ||
    raw === "flip" ||
    raw === "vertical" ||
    raw === "dial" ||
    raw === "hud" ||
    raw === "polaroid" ||
    raw === "film" ||
    raw === "ripple" ||
    raw === "collage"
      ? raw
      : "aurora";
  latestSettings = s;
  setDepthAiMode(s.desktopWidgetDepthAiMode);
  setDepthLowEndMode(Boolean(s.lowEndMode));
  setImageDepthOverrides(s.desktopWidgetImageDepth);
  showMusic = s.desktopWidgetShowMusic !== false;
  showSys = Boolean(s.desktopWidgetShowSys);
  clockModules = { ...DEFAULT_CLOCK_MODULES, ...(s.desktopWidgetModules || {}) };
  root.dataset.hideClock = clockModules.showClock ? "0" : "1";
  root.dataset.hideDate = clockModules.showDate ? "0" : "1";
  root.dataset.musicStyle = clockModules.musicStyle;
  root.dataset.osdPos = clockModules.osdPosition;
  tickClock();
  renderSysHudNow();
  lowEndMode = Boolean(s.lowEndMode);
  smartPauseEnabled = s.desktopWidgetSmartPause !== false;
  fpsCap = s.desktopWidgetFpsCap === 60 ? 60 : 30;
  const prevAutoRotate = autoRotateTheme;
  autoRotateTheme = Boolean(s.desktopWidgetAutoRotateTheme);
  if (!autoRotateTheme) {
    hasAutoRotatedOnce = false;
  }
  resolvedMonIdx = myMonitorIdx >= 0 ? myMonitorIdx : s.monitorIndex || 0;
  mediaMode = s.desktopWidgetMediaMode === "folder" ? "folder" : "wallpaper";
  videoLoopsTarget = Math.max(0, Math.min(10, Math.round(s.desktopWidgetVideoLoops ?? 1)));
  slideIntervalSec = Math.max(5, Math.min(300, Math.round(s.desktopWidgetSlideSec ?? 30)));
  shuffleMode = Boolean(s.desktopWidgetShuffle);
  videoMuted = s.desktopWidgetVideoMuted !== false;
  if (bgVideoEl) {
    bgVideoEl.muted = videoMuted;
    bgVideoEl.loop = videoLoopsTarget === 0 || playlist.length === 1;
  }
  const userChangedDefaultTheme = lastSyncedDefaultTheme !== null && lastSyncedDefaultTheme !== valid;
  if (userChangedDefaultTheme) {
    hasAutoRotatedOnce = false;
  }
  lastSyncedDefaultTheme = valid;
  const activeSlide = mediaMode === "folder" && playlistIdx >= 0 ? playlist[playlistIdx] : undefined;
  const activeSlideMapped = activeSlide ? lookupMappedTheme(s.desktopWidgetMediaThemeMap, activeSlide.path) : undefined;
  // Never clobber an active slide's ★ mapped theme (or auto-rotated theme) back to the default theme on unrelated settings:sync!
  const effectiveTheme: WallTheme =
    !userChangedDefaultTheme && activeSlideMapped
      ? activeSlideMapped
      : !userChangedDefaultTheme && autoRotateTheme && (hasAutoRotatedOnce || (mediaMode === "folder" && hasShownFirstSlide))
        ? theme
        : valid;

  applyEffectiveThemeParams(effectiveTheme);
  updatePauseState();

  // Avoid Dock overlap: reserve clean padding above bottom dock (or below top dock)
  const avoidDock = s.desktopWidgetAvoidDock !== false;
  const dockClearance = (s.size || 40) + (s.dockPad ?? 10) * 2 + (s.dockOffset ?? 10) + 28;
  safeBottomPx = avoidDock && (s.pos === "bottom" || !s.pos) ? dockClearance : 0;
  safeTopPx = avoidDock && s.pos === "top" ? dockClearance : 0;
  root.style.setProperty("--dw-safe-bottom", `${safeBottomPx}px`);
  root.style.setProperty("--dw-safe-top", `${safeTopPx}px`);
  depthX = Math.max(0.1, Math.min(0.9, (s.desktopWidgetDepthX ?? 50) / 100));
  depthY = Math.max(0.15, Math.min(0.8, (s.desktopWidgetDepthY ?? 45) / 100));
  syncMusicVisibility();
  sysHudEl.classList.toggle("on", showSys);
  applyTheme(effectiveTheme, Boolean(s.desktopWidgetThemeBg), currentOpacityPct);
  if (wasInitialized && !prevAutoRotate && autoRotateTheme) {
    // Give instant visual feedback when user toggles ON "Tự đổi mẫu đồng hồ"
    rotateToNextTheme(true);
  }
  syncThemeAutoRotateTimer();
  if (s.desktopWidget && !s.off && !syncedVisibleOnce) {
    syncedVisibleOnce = true;
    void syncDesktopWidget(
      true,
      s.desktopWidgetPos || "center",
      false,
      Boolean(s.desktopWidgetAllMonitors)
    );
  } else if (!s.desktopWidget || s.off) {
    syncedVisibleOnce = false;
  }
  if (widgetClockCustomColor && widgetClockCustomColor.startsWith("#")) {
    clearMultiZoneVars();
    resolvedInkColor = widgetClockCustomColor;
    resolvedMuteColor = widgetClockCustomColor;
    root.style.setProperty("--ink", widgetClockCustomColor);
    root.style.setProperty("--mute", widgetClockCustomColor);
    syncClassicWaveColors();
  } else if (clockColorMode === "light") {
    clearMultiZoneVars();
    lastContrast = "light-ink";
    root.dataset.contrast = "light-ink";
    resolvedInkColor = "#eafcff";
    resolvedMuteColor = "rgba(215, 240, 248, 0.82)";
    root.style.removeProperty("--ink");
    root.style.removeProperty("--mute");
    syncClassicWaveColors();
  } else if (clockColorMode === "dark") {
    clearMultiZoneVars();
    lastContrast = "dark-ink";
    root.dataset.contrast = "dark-ink";
    resolvedInkColor = "#0f172a";
    resolvedMuteColor = "rgba(15, 23, 42, 0.74)";
    root.style.removeProperty("--ink");
    root.style.removeProperty("--mute");
    syncClassicWaveColors();
  } else {
    void refreshWallpaperContrast();
  }
});

function resolveYouTubeHdCover(title: string): string | null {
  if (!browserTabs.length) return null;
  const ytTabs = browserTabs
    .map((tab) => ({
      tab,
      id: (tab.url.match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([\w-]{11})/) || [])[1] ?? null,
    }))
    .filter((x): x is { tab: TabItem; id: string } => Boolean(x.id));
  if (!ytTabs.length) return null;
  const lower = (title || "").toLowerCase().trim();
  const matched =
    (lower ? ytTabs.find((x) => x.tab.title.toLowerCase().includes(lower.slice(0, 18))) : undefined) ||
    ytTabs.find((x) => x.tab.active) ||
    ytTabs[0];
  return matched ? `https://i.ytimg.com/vi/${matched.id}/maxresdefault.jpg` : null;
}

void safeListen<TabItem[]>("tabs:sync", (list) => {
  if (Array.isArray(list)) {
    browserTabs = list;
    if (playing) currentHdCoverUrl = resolveYouTubeHdCover(currentTrackTitle);
  }
});

void safeListen<{ tabs?: TabItem[] }>("browser:tabs", (p) => {
  if (Array.isArray(p?.tabs)) {
    browserTabs = p.tabs;
    if (playing) currentHdCoverUrl = resolveYouTubeHdCover(currentTrackTitle);
  }
});

void safeListen<MediaState>("media:sync", (m) => {
  playing = Boolean(m?.hasSession && m?.playing);
  syncMusicVisibility();
  plEl.textContent = playing ? "❚❚" : "▶";
  if (m?.hasSession && m.title) {
    currentTrackTitle = m.artist ? `${m.title} — ${m.artist}` : m.title;
    currentTrackRawTitle = m.title;
    currentTrackArtist = m.artist || "Đang phát";
    currentCoverDataUrl = m.coverDataUrl || null;
    currentHdCoverUrl = resolveYouTubeHdCover(m.title);
    tiEl.textContent = m.title;
    arEl.textContent = m.artist || "Đang phát";
    const dur = Math.max(0, m.duration || 0);
    const pos = Math.max(0, m.position || 0);
    currentTrackProgress = dur > 0 ? Math.min(1, pos / dur) : playing ? 0.45 : 0;
    currentTrackCurTime = fmtTime(pos);
    currentTrackTotTime = dur > 0 ? fmtTime(dur) : "LIVE";
    pgEl.style.width = dur > 0 ? `${Math.min(100, (pos / dur) * 100).toFixed(1)}%` : playing ? "45%" : "0%";
    cuEl.textContent = currentTrackCurTime;
    totEl.textContent = currentTrackTotTime;
    if (!widgetAccent) {
      if (m.coverDataUrl && m.coverDataUrl !== lastCoverKey) {
        lastCoverKey = m.coverDataUrl;
        extractTwoVibrantColors(m.coverDataUrl);
      } else if (!m.coverDataUrl && lastCoverKey) {
        lastCoverKey = "";
        targetColA = [...themeColA];
        targetColB = [...themeColB];
      }
    }
  } else {
    currentTrackTitle = "Chưa có nhạc đang phát";
    currentTrackRawTitle = "Chưa có nhạc đang phát";
    currentTrackArtist = "Mở YouTube hoặc Spotify để sóng nhạc chuyển động";
    currentTrackProgress = 0;
    currentTrackCurTime = "0:00";
    currentTrackTotTime = "0:00";
    currentCoverDataUrl = null;
    currentHdCoverUrl = null;
    tiEl.textContent = "Chưa có nhạc đang phát";
    arEl.textContent = "Mở YouTube hoặc Spotify để sóng nhạc chuyển động";
    pgEl.style.width = "0%";
    cuEl.textContent = "0:00";
    totEl.textContent = "0:00";
    if (lastCoverKey) {
      lastCoverKey = "";
      targetColA = [...themeColA];
      targetColB = [...themeColB];
    }
  }
});

void listenAudioSpectrum((bars) => {
  lastSpectrumAt = Date.now();
  latestSpectrumBars = bars;
  pushLiveSpectrum(bars);
  // `listenAudioSpectrum` guarantees normalized [0.0..1.0] floats
  const avg = bars.reduce((s, v) => s + v, 0) / bars.length;
  rawAudioLevel = Math.min(1, avg * 1.45);
});

void safeListen<{ folder?: string; monIdx?: number; forceFolderMode?: boolean }>("desktopwidget:refresh-wallpaper", (payload) => {
  wakeOverrideUntil = Date.now() + 8_000;
  updatePauseState();
  ensureWallpaperLoaded(true);
  const overrideFolder =
    payload?.folder && (payload.monIdx === undefined || payload.monIdx === resolvedMonIdx)
      ? payload.folder.trim()
      : "";
  if (payload?.forceFolderMode || overrideFolder) {
    mediaMode = "folder";
  }
  if (mediaMode === "folder") {
    const fp = resolveEffectiveFolderParams(theme);
    const targetFolder = overrideFolder || fp.folder || activeFolderPath;
    if (targetFolder) {
      void syncFolderPlaylist(targetFolder, true, overrideFolder ? undefined : fp.selectedMedia, fp.excludedMedia, fp.onlyMappedPaths);
    }
  }
  window.setTimeout(() => void refreshWallpaperContrast(), 300);
});

void safeListen("system:wallpaper-changed", () => {
  ensureWallpaperLoaded(true);
  window.setTimeout(() => void refreshWallpaperContrast(), 350);
});

void safeListen("desktopwidget:next-slide", () => {
  wakeOverrideUntil = Date.now() + 8_000;
  updatePauseState();
  if (mediaMode === "folder" && playlist.length === 0) {
    const fp = resolveEffectiveFolderParams(theme);
    const targetFolder = fp.folder || activeFolderPath;
    if (targetFolder) {
      void syncFolderPlaylist(targetFolder, true, fp.selectedMedia, fp.excludedMedia, fp.onlyMappedPaths);
      return;
    }
  }
  advanceSlide(true);
});

void safeListen("desktopwidget:depth-status-request", () => {
  if (currentSlideKind === "video") {
    void safeEmit("desktopwidget:depth-status", {
      state: "video",
      label: "Đang phát Video nền (Depth Effect tự áp dụng khi chuyển sang Ảnh)",
    });
    return;
  }
  emitCurrentDepthStatus();
});

void safeListen("desktopwidget:depth-updated", () => {
  invalidateDepthMaskNow();
  if (!isCanvasTheme(theme) && bgDepthCv && fgDepthCv && currentSlideKind !== "video") {
    renderClassicDepthLayers(bgDepthCv, fgDepthCv, W, H, depthTol, widgetDepthEffect);
  }
});

function renderSysHudNow(): void {
  const st = lastSysStats;
  if (!showSys || !st) return;
  const tempCls = (t: number) => (t >= 85 ? "hot" : t >= 70 ? "warm" : "cool");
  const cpuTempHtml =
    typeof st.cpuTemp === "number"
      ? `<em class="osd-temp ${tempCls(st.cpuTemp)}">${st.cpuTemp}°C</em>`
      : "";
  const cpuRowHtml = clockModules.osdShowCpu
    ? `<div class="osd-row">` +
      `<span class="osd-tag cpu">CPU</span>` +
      `<div class="osd-bar"><i class="cpu" style="width:${Math.min(100, st.cpu)}%"></i></div>` +
      `<b class="osd-val">${st.cpu}%</b>${cpuTempHtml}` +
      `</div>`
    : "";
  const gpuRowHtml =
    clockModules.osdShowGpu && (typeof st.gpu === "number" || typeof st.temp === "number")
      ? `<div class="osd-row">` +
        `<span class="osd-tag gpu">GPU</span>` +
        `<div class="osd-bar"><i class="gpu" style="width:${Math.min(100, st.gpu ?? 0)}%"></i></div>` +
        `<b class="osd-val">${typeof st.gpu === "number" ? `${st.gpu}%` : "--"}</b>` +
        (typeof st.temp === "number" ? `<em class="osd-temp ${tempCls(st.temp)}">${st.temp}°C</em>` : "") +
        `</div>`
      : "";
  const ramGb =
    typeof st.ramUsedGb === "number" && typeof st.ramTotalGb === "number"
      ? `<em class="osd-sub">${st.ramUsedGb.toFixed(1)}/${st.ramTotalGb.toFixed(0)}G</em>`
      : "";
  const ramRowHtml = clockModules.osdShowRam
    ? `<div class="osd-row">` +
      `<span class="osd-tag ram">RAM</span>` +
      `<div class="osd-bar"><i class="ram" style="width:${Math.min(100, st.ram)}%"></i></div>` +
      `<b class="osd-val">${st.ram}%</b>${ramGb}` +
      `</div>`
    : "";
  const body = `${cpuRowHtml}${gpuRowHtml}${ramRowHtml}`;
  sysHudEl.innerHTML = body ? `<div class="osd-card">${body}</div>` : "";
}

void safeListen<SysStatsPayload>("sysinfo:sync", (st) => {
  if (!st) return;
  lastSysStats = st;
  renderSysHudNow();
});

void safeListen<boolean>("dock:fullscreen-state", (fs) => {
  const next = Boolean(fs);
  if (gameFullscreen && !next) wakeOverrideUntil = Date.now() + 12_000;
  gameFullscreen = next;
  updatePauseState();
});

void safeListen<boolean>("dock:maximized-state", (mx) => {
  const next = Boolean(mx);
  if (hasMaximizedWindow && !next) wakeOverrideUntil = Date.now() + 12_000;
  hasMaximizedWindow = next;
  updatePauseState();
});

void safeListen("desktopwidget:wake", () => {
  wakeOverrideUntil = Date.now() + 12_000;
  updatePauseState();
});

void safeListen<boolean>("dock:lock-state", (lk) => {
  workstationLocked = Boolean(lk);
  updatePauseState();
});

document.addEventListener("visibilitychange", () => {
  updatePauseState();
});

function getClockSampleBox(): ZoneBox {
  return getElementSampleBox(document.querySelector<HTMLElement>(".clock"), {
    rx: 0.22,
    ry: 0.16,
    rw: 0.56,
    rh: 0.24,
  });
}

function clearMultiZoneVars(): void {
  for (const v of [
    "--ink-clock",
    "--ink-date",
    "--ink-music",
    "--mute-music",
    "--ink-sys",
    "--halo-clock",
    "--halo-date",
    "--halo-music",
    "--halo-sys",
  ]) {
    root.style.removeProperty(v);
  }
  resolvedAdaptiveAccent = "";
  resolvedMusicInkColor = "";
  resolvedMusicMuteColor = "";
  resolvedClockHaloColor = "";
}

/** Returns accurate per-theme sample regions for Clock, Date, and Music Track (works for both Classic & all 10 Canvas themes). */
function getThemeZoneBoxes(): { clkBox: ZoneBox; dateBox: ZoneBox; musicBox: ZoneBox; sysBox: ZoneBox } {
  const sysBox = getElementSampleBox(sysHudEl, { rx: 0.72, ry: 0.02, rw: 0.25, rh: 0.06 });
  if (!isCanvasTheme(theme)) {
    const clkBox = getClockSampleBox();
    const dateBox = getElementSampleBox(document.querySelector<HTMLElement>(".clock small"), {
      rx: clkBox.rx,
      ry: Math.min(0.88, clkBox.ry + clkBox.rh + 0.02),
      rw: clkBox.rw,
      rh: 0.08,
    });
    const musicBox = getElementSampleBox(document.querySelector<HTMLElement>(".track"), {
      rx: 0.22,
      ry: 0.84,
      rw: 0.56,
      rh: 0.12,
    });
    return { clkBox, dateBox, musicBox, sysBox };
  }

  // Exact bottom strip where Canvas themes render track titles (safeTop + effH * 0.93..0.95)
  let musicBox: ZoneBox = { rx: 0.22, ry: 0.86, rw: 0.56, rh: 0.10 };
  let clkBox: ZoneBox = { rx: 0.25, ry: 0.26, rw: 0.50, rh: 0.28 };
  let dateBox: ZoneBox = { rx: 0.25, ry: 0.14, rw: 0.50, rh: 0.10 };

  switch (theme) {
    case "depth":
    case "frame":
      clkBox = { rx: Math.max(0.05, depthX - 0.22), ry: Math.max(0.08, depthY - 0.14), rw: 0.44, rh: 0.28 };
      dateBox = theme === "frame" ? { rx: 0.10, ry: 0.12, rw: 0.36, rh: 0.10 } : { rx: 0.25, ry: 0.12, rw: 0.50, rh: 0.10 };
      break;
    case "vertical":
      clkBox = { rx: 0.04, ry: 0.16, rw: 0.26, rh: 0.56 };
      dateBox = { rx: 0.01, ry: 0.26, rw: 0.08, rh: 0.44 };
      musicBox = { rx: 0.54, ry: 0.86, rw: 0.44, rh: 0.10 };
      break;
    case "dial":
      clkBox = { rx: 0.02, ry: 0.34, rw: 0.42, rh: 0.28 };
      dateBox = { rx: 0.58, ry: 0.78, rw: 0.38, rh: 0.09 };
      musicBox = { rx: 0.56, ry: 0.87, rw: 0.40, rh: 0.09 };
      break;
    case "hud":
      clkBox = { rx: 0.04, ry: 0.18, rw: 0.28, rh: 0.28 };
      dateBox = { rx: 0.04, ry: 0.46, rw: 0.28, rh: 0.10 };
      musicBox = { rx: 0.52, ry: 0.86, rw: 0.44, rh: 0.10 };
      break;
    case "film":
      clkBox = { rx: 0.03, ry: 0.04, rw: 0.32, rh: 0.18 };
      dateBox = { rx: 0.60, ry: 0.06, rw: 0.36, rh: 0.12 };
      break;
    case "ripple":
      clkBox = { rx: 0.03, ry: 0.08, rw: 0.34, rh: 0.22 };
      dateBox = { rx: 0.03, ry: 0.30, rw: 0.36, rh: 0.10 };
      break;
    case "collage":
      clkBox = { rx: 0.62, ry: 0.04, rw: 0.34, rh: 0.18 };
      dateBox = { rx: 0.58, ry: 0.22, rw: 0.38, rh: 0.10 };
      break;
    default:
      break;
  }
  return { clkBox, dateBox, musicBox, sysBox };
}

function applyContrastSample(
  sample: { r: number; g: number; b: number; lum: number; stdDev?: number },
  isDiscreteChange = false
): void {
  if ((clockColorMode !== "auto" && clockColorMode !== "smart") || widgetClockCustomColor) return;
  clearMultiZoneVars();
  if (isDiscreteChange) {
    // Discrete slide / wallpaper change: switch immediately without sticky mid-tone lag
    lastContrast = sample.lum > 138 ? "dark-ink" : "light-ink";
  } else if (lastContrast === "light-ink" && sample.lum > 150) {
    lastContrast = "dark-ink";
  } else if (lastContrast === "dark-ink" && sample.lum < 124) {
    lastContrast = "light-ink";
  }
  root.dataset.contrast = lastContrast;
  const palette = pickHarmoniousAdaptivePalette([sample.r, sample.g, sample.b], lastContrast === "light-ink");
  resolvedInkColor = palette.ink;
  resolvedMuteColor = palette.mute;
  resolvedAdaptiveAccent = palette.accent;
  root.style.setProperty("--ink", palette.ink);
  root.style.setProperty("--mute", palette.mute);
  syncClassicWaveColors();
}

function sampleAndApplyContrastFromSource(
  source: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement | null,
  isDiscreteChange = true
): boolean {
  if (!source) return false;
  // Notify Dock of bottom-edge luminance for Smart Wallpaper Auto-Match (even if clock color is manual!)
  if (isDiscreteChange && latestSettings?.autoThemeByWallpaper) {
    const ry = latestSettings.pos === "top" ? 0.01 : 0.85;
    const dockSample = sampleMediaRegionColor(source, 0.15, ry, 0.7, 0.14, W, H);
    if (dockSample) {
      void safeEmit("desktopwidget:bg-luminance", Math.round(dockSample.lum));
    }
  }
  if (
    (clockColorMode !== "auto" && clockColorMode !== "smart") ||
    widgetClockCustomColor ||
    root.dataset.bg === "solid"
  ) {
    return false;
  }

  if (clockColorMode === "smart") {
    const { clkBox, dateBox, musicBox, sysBox } = getThemeZoneBoxes();

    const sClk = sampleMediaRegionColor(source, clkBox.rx, clkBox.ry, clkBox.rw, clkBox.rh, W, H);
    if (!sClk) return false;
    const sDate = sampleMediaRegionColor(source, dateBox.rx, dateBox.ry, dateBox.rw, dateBox.rh, W, H) || sClk;
    const sMusic = sampleMediaRegionColor(source, musicBox.rx, musicBox.ry, musicBox.rw, musicBox.rh, W, H) || sClk;
    const sSys = sampleMediaRegionColor(source, sysBox.rx, sysBox.ry, sysBox.rw, sysBox.rh, W, H) || sClk;

    const clkDarkBg = sClk.lum <= 138;
    const dateDarkBg = sDate.lum <= 138;
    const musicDarkBg = sMusic.lum <= 138;
    const sysDarkBg = sSys.lum <= 138;

    const pClk = pickHarmoniousAdaptivePalette([sClk.r, sClk.g, sClk.b], clkDarkBg);
    const pDate = pickHarmoniousAdaptivePalette([sDate.r, sDate.g, sDate.b], dateDarkBg);
    const pMusic = pickHarmoniousAdaptivePalette([sMusic.r, sMusic.g, sMusic.b], musicDarkBg);
    const pSys = pickHarmoniousAdaptivePalette([sSys.r, sSys.g, sSys.b], sysDarkBg);

    lastContrast = clkDarkBg ? "light-ink" : "dark-ink";
    root.dataset.contrast = lastContrast;
    resolvedInkColor = pClk.ink;
    resolvedMuteColor = pDate.ink;
    resolvedAdaptiveAccent = pClk.accent;
    resolvedMusicInkColor = pMusic.ink;
    resolvedMusicMuteColor = pMusic.mute;
    resolvedClockHaloColor =
      sClk.stdDev > 36 ? (clkDarkBg ? "rgba(0,0,0,0.85)" : "rgba(255,255,255,0.88)") : "";

    root.style.setProperty("--ink", pClk.ink);
    root.style.setProperty("--mute", pDate.ink);
    root.style.setProperty("--ink-clock", pClk.ink);
    root.style.setProperty("--ink-date", pDate.ink);
    root.style.setProperty("--ink-music", pMusic.ink);
    root.style.setProperty("--mute-music", pMusic.mute);
    root.style.setProperty("--ink-sys", pSys.ink);

    root.style.setProperty("--halo-clock", buildAdaptiveHalo(clkDarkBg, sClk.stdDev));
    root.style.setProperty("--halo-date", buildAdaptiveHalo(dateDarkBg, sDate.stdDev));
    root.style.setProperty("--halo-music", buildAdaptiveHalo(musicDarkBg, sMusic.stdDev));
    root.style.setProperty("--halo-sys", buildAdaptiveHalo(sysDarkBg, sSys.stdDev));
    syncClassicWaveColors();
    return true;
  }

  const { clkBox } = getThemeZoneBoxes();
  const sample = sampleMediaRegionColor(source, clkBox.rx, clkBox.ry, clkBox.rw, clkBox.rh, W, H);
  if (!sample) return false;
  applyContrastSample(sample, isDiscreteChange);
  return true;
}

if (bgVideoEl) {
  bgVideoEl.addEventListener("loadeddata", () => {
    if (mediaMode === "folder" && currentSlideKind === "video" && bgVideoEl) {
      sampleAndApplyContrastFromSource(bgVideoEl, true);
    }
  });
  window.setInterval(() => {
    if (
      mediaMode === "folder" &&
      currentSlideKind === "video" &&
      bgVideoEl &&
      bgVideoEl.readyState >= 2 &&
      !bgVideoEl.paused &&
      !isOccludedPaused()
    ) {
      sampleAndApplyContrastFromSource(bgVideoEl, false);
    }
  }, 3500);
}

async function refreshWallpaperContrast(): Promise<void> {
  if ((clockColorMode !== "auto" && clockColorMode !== "smart") || widgetClockCustomColor) {
    clearMultiZoneVars();
    return;
  }
  if (document.hidden || gameFullscreen || hasMaximizedWindow || root.dataset.bg === "solid") return;

  // 1. Instant <0.5ms in-memory sampling from active slide / video / loaded wallpaper (0 IPC!)
  if (mediaMode === "folder" && currentSlideKind === "video" && bgVideoEl && bgVideoEl.readyState >= 2) {
    if (sampleAndApplyContrastFromSource(bgVideoEl, false)) return;
  }
  const loadedBg = getLoadedWallpaperImage();
  if (loadedBg && sampleAndApplyContrastFromSource(loadedBg, true)) {
    return;
  }

  // 2. Fallback: per-monitor GDI screen sample only if image not loaded in memory yet
  const { rx, ry, rw, rh } = getClockSampleBox();
  const sample = await getDesktopRegionColor(rx, ry, rw, rh, resolvedMonIdx);
  applyContrastSample(sample, false);
}

applyTheme("aurora", false, 100);
rafId = requestAnimationFrame(loop);
void settingsSyncReady.then(() => {
  void safeEmit("settings:request");
  for (const delay of [450, 1200, 2600]) {
    window.setTimeout(() => {
      if (!receivedSettingsSync) void safeEmit("settings:request");
    }, delay);
  }
});
window.setTimeout(() => void refreshWallpaperContrast(), 800);
// Zero idle GDI polling: contrast now updates event-driven on wallpaper/slide/theme change.
// Only check wallpaper hash periodically if user explicitly turned on Auto-Rotate Theme.
window.setInterval(() => {
  if (autoRotateTheme && mediaMode === "wallpaper" && !isOccludedPaused()) {
    ensureWallpaperLoaded();
  }
}, 6500);
