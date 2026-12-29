import "../../styles/tokens.css";
import "../../styles/island.css";

import {
  applyThemeTokens,
  DEFAULT_SETTINGS,
  esc,
  pad,
  type DockSettings,
  type MediaState,
  type TabItem,
} from "../../core/state";
import {
  copyFilesToClipboard,
  executeMacro,
  getBluetoothBatteries,
  getMediaState,
  inspectShelfFiles,
  listenAudioSpectrum,
  mediaControl,
  revealInExplorer,
  safeEmit,
  safeListen,
  setDynamicIsland,
  startFileDrag,
  type BluetoothBatteryItem,
  type ShelfFileInfo,
} from "../../core/tauri-bridge";
import { fetchSyncedLyrics, getActiveLyricLine, type LyricLine } from "../../core/lyrics";

interface IslandAlert {
  id: string;
  title: string;
  body: string;
  urgency?: "info" | "warn" | "urgent";
  actionLabel?: string | null;
  actionUrl?: string | null;
  durationSec?: number;
}

const ICONS = {
  p: '<svg viewBox="0 0 24 24"><path d="M6 5h2v14H6zM20 5v14L9 12z"/></svg>',
  n: '<svg viewBox="0 0 24 24"><path d="M16 5h2v14h-2zM4 5v14l11-7z"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M7 4v16l13-8z"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>',
};

// 8 lively animated cute SVG expressions that continuously cycle
const FACES: Array<{ name: string; svg: string }> = [
  {
    name: "Vui vẻ",
    svg: `<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15" fill="var(--acc)" opacity=".2"/><circle cx="18" cy="18" r="14" fill="none" stroke="var(--acc)" stroke-width="2"/><path d="M11 16q2-3 4 0M21 16q2-3 4 0" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/><circle cx="10.5" cy="20" r="2" fill="#ff9aa2" opacity=".75"/><circle cx="25.5" cy="20" r="2" fill="#ff9aa2" opacity=".75"/><path d="M14 21.5q4 4 8 0" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/></svg>`,
  },
  {
    name: "Nháy mắt",
    svg: `<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15" fill="#ffb454" opacity=".2"/><circle cx="18" cy="18" r="14" fill="none" stroke="#ffb454" stroke-width="2"/><circle cx="13" cy="15.5" r="2.1" fill="#fff"/><path d="M20.5 15.5q2.5-2.6 4.5 0" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/><path d="M14 22q4 3.5 8 0" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/></svg>`,
  },
  {
    name: "Mèo dễ thương",
    svg: `<svg viewBox="0 0 36 36"><path d="M8 15L10 6l6 5M28 15L26 6l-6 5" fill="none" stroke="#cba6f7" stroke-width="2" stroke-linejoin="round"/><circle cx="18" cy="19" r="12.5" fill="#cba6f7" opacity=".2"/><circle cx="18" cy="19" r="12" fill="none" stroke="#cba6f7" stroke-width="2"/><circle cx="13.5" cy="17.5" r="1.8" fill="#fff"/><circle cx="22.5" cy="17.5" r="1.8" fill="#fff"/><path d="M14.5 22q1.8 2 3.5 0q1.7 2 3.5 0" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round"/></svg>`,
  },
  {
    name: "Mắt sao lấp lánh",
    svg: `<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15" fill="#6ee7f5" opacity=".2"/><circle cx="18" cy="18" r="14" fill="none" stroke="#6ee7f5" stroke-width="2"/><path d="M13 12.5l1 2.2 2.2 1-2.2 1-1 2.2-1-2.2-2.2-1 2.2-1zM23 12.5l1 2.2 2.2 1-2.2 1-1 2.2-1-2.2-2.2-1 2.2-1z" fill="#fff"/><path d="M14 23q4 3 8 0" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round"/></svg>`,
  },
  {
    name: "Chill nhạc",
    svg: `<svg viewBox="0 0 36 36"><path d="M7 19a11 11 0 0 1 22 0" fill="none" stroke="var(--acc)" stroke-width="2.4" stroke-linecap="round"/><rect x="5" y="16" width="4.5" height="9" rx="2.2" fill="var(--acc)"/><rect x="26.5" y="16" width="4.5" height="9" rx="2.2" fill="var(--acc)"/><circle cx="14" cy="19" r="1.8" fill="#fff"/><circle cx="22" cy="19" r="1.8" fill="#fff"/><path d="M15 24q3 2.5 6 0" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>`,
  },
  {
    name: "Tim bay",
    svg: `<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15" fill="#ff7eb6" opacity=".22"/><circle cx="18" cy="18" r="14" fill="none" stroke="#ff7eb6" stroke-width="2"/><path d="M13 17.5c-2.2-1.8-2.2-4.2 0-4.2 1 0 1.6.7 1.6.7s.6-.7 1.6-.7c2.2 0 2.2 2.4 0 4.2l-1.6 1.5z" fill="#ff9aa2" transform="translate(-1.6 0)"/><path d="M23 17.5c-2.2-1.8-2.2-4.2 0-4.2 1 0 1.6.7 1.6.7s.6-.7 1.6-.7c2.2 0 2.2 2.4 0 4.2l-1.6 1.5z" fill="#ff9aa2" transform="translate(-1.6 0)"/><path d="M14.5 22.5q3.5 3.2 7 0" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round"/></svg>`,
  },
  {
    name: "Hớn hở",
    svg: `<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15" fill="#5ce1e6" opacity=".2"/><circle cx="18" cy="18" r="14" fill="none" stroke="#5ce1e6" stroke-width="2"/><circle cx="13" cy="15" r="2" fill="#fff"/><circle cx="23" cy="15" r="2" fill="#fff"/><path d="M13 20.5q5 6.5 10 0Z" fill="#fff"/></svg>`,
  },
  {
    name: "Thư giãn",
    svg: `<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15" fill="#a78bfa" opacity=".2"/><circle cx="18" cy="18" r="14" fill="none" stroke="#a78bfa" stroke-width="2"/><path d="M10.5 17h5M20.5 17h5" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/><path d="M15 22.5q3 2.2 6 0" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/><text x="24" y="12" fill="#a78bfa" font-size="8" font-weight="700">z</text></svg>`,
  },
];

function extractYtId(url: string): string | null {
  return (url.match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([\w-]{11})/) || [])[1] ?? null;
}

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

const wrap = document.querySelector<HTMLElement>("#isl-wrap")!;
const pill = document.querySelector<HTMLElement>("#isl-pill")!;

let settings: DockSettings = { ...DEFAULT_SETTINGS };
let media: MediaState | null = null;
let tabs: TabItem[] = [];
let expanded = false;
let isHovered = false;
let faceIdx = 0;
let faceJustChanged = false;
let privacyInUse: { mic: string[]; cam: string[] } = { mic: [], cam: [] };
let leaveTimer = 0;
let autoHideTimer = 0;
let alertDismissTimer = 0;
interface ShelfItem {
  id: string;
  name: string;
  path: string;
  ext?: string;
  sizeBytes?: number;
  sizeLabel?: string;
  isDir?: boolean;
  kind?: ShelfFileInfo["kind"];
  iconDataUrl?: string | null;
}

const SHELF_STORAGE_KEY = "antisky_island_shelf_v1";

function saveShelfToStorage(): void {
  try {
    const paths = shelfItems.map((x) => x.path);
    window.localStorage.setItem(SHELF_STORAGE_KEY, JSON.stringify(paths));
  } catch {
    // ignore quota errors
  }
}

function shelfFallbackIcon(kind?: ShelfFileInfo["kind"]): string {
  switch (kind) {
    case "folder":
      return "📁";
    case "image":
      return "🖼️";
    case "video":
      return "🎬";
    case "audio":
      return "🎵";
    case "archive":
      return "🗜️";
    case "doc":
      return "📝";
    default:
      return "📄";
  }
}

async function hydrateShelfPaths(paths: string[], prepend: boolean): Promise<void> {
  const clean = paths.filter((p) => typeof p === "string" && p.trim().length > 0);
  if (!clean.length) return;
  const infos = (await inspectShelfFiles(clean)) || [];
  const infoMap = new Map<string, ShelfFileInfo>();
  for (const inf of infos) {
    if (inf.exists) infoMap.set(inf.path.toLowerCase(), inf);
  }
  const ordered = prepend ? [...clean].reverse() : clean;
  for (const p of ordered) {
    const key = p.toLowerCase();
    const inf = infoMap.get(key);
    if (infos.length > 0 && !inf) continue; // skip missing files on reload
    const existing = shelfItems.find((x) => x.path.toLowerCase() === key);
    if (existing) {
      if (inf) {
        existing.name = inf.name;
        existing.ext = inf.ext;
        existing.sizeBytes = inf.sizeBytes;
        existing.sizeLabel = inf.sizeLabel;
        existing.isDir = inf.isDir;
        existing.kind = inf.kind;
        existing.iconDataUrl = inf.iconDataUrl ?? null;
      }
      continue;
    }
    const item: ShelfItem = {
      id: `sh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: inf?.name || p.split(/[\\/]/).pop() || p,
      path: p,
      ext: inf?.ext,
      sizeBytes: inf?.sizeBytes,
      sizeLabel: inf?.sizeLabel,
      isDir: inf?.isDir,
      kind: inf?.kind,
      iconDataUrl: inf?.iconDataUrl ?? null,
    };
    if (prepend) shelfItems.unshift(item);
    else shelfItems.push(item);
  }
  shelfItems = shelfItems.slice(0, 10);
  saveShelfToStorage();
  render();
}

interface TimerState {
  label: string;
  totalSec: number;
  remSec: number;
  running: boolean;
}

let activeAlert: IslandAlert | null = null;
const alertQueue: IslandAlert[] = [];
const recentAlertMap = new Map<string, number>();
const ALERT_DEDUP_MS = 10_000;
const MAX_ALERT_QUEUE = 4;
let shelfItems: ShelfItem[] = [];
let isDragHovering = false;
let dragOutActive = false;
let timerState: TimerState | null = null;
let liveHud:
  | { kind: "volume" | "brightness"; value: number; muted?: boolean }
  | { kind: "lockkey"; key: "CAPS" | "NUM"; on: boolean }
  | { kind: "bt"; name: string; battery: number }
  | null = null;
let liveHudTimer = 0;
let lastAudioHudSig = "";
let btDevices: BluetoothBatteryItem[] = [];
let lastBtNames = new Set<string>();
let activeLyricLines: LyricLine[] = [];
let activeLyricTrackKey = "";
let lastLyricShown = "";
let mediaSyncedAt = 0;
let mediaBasePos = 0;

function showTimedIslandHud(nextHud: NonNullable<typeof liveHud>, durationMs = 1800): void {
  if (!settings.dynamicIsland || settings.dynamicIslandReportsOnly) return;
  if (activeAlert || isDragHovering) return;
  liveHud = nextHud;
  window.clearTimeout(liveHudTimer);
  if (settings.dynamicIslandAutoHide) {
    void setDynamicIsland(true, expanded, true);
  }
  render();
  liveHudTimer = window.setTimeout(() => {
    liveHud = null;
    render();
    if (!isHovered && !expanded && settings.dynamicIslandAutoHide && !activeAlert) {
      scheduleAutoHide(450);
    }
  }, durationMs);
}

function showLiveHud(kind: "volume" | "brightness", value: number, muted = false): void {
  showTimedIslandHud({ kind, value: Math.max(0, Math.min(100, Math.round(value))), muted }, 1800);
}

function resolveCurrentLyric(): string {
  if (settings.liveLyrics === false || !media?.hasSession || !media.playing || !activeLyricLines.length) {
    return "";
  }
  const elapsed = mediaSyncedAt > 0 ? Math.max(0, (Date.now() - mediaSyncedAt) / 1000) : 0;
  return getActiveLyricLine(activeLyricLines, mediaBasePos + elapsed).current;
}

function syncLyricsForMedia(m: MediaState | null): void {
  if (settings.liveLyrics === false || !m?.hasSession || !m.title) {
    activeLyricLines = [];
    activeLyricTrackKey = "";
    lastLyricShown = "";
    return;
  }
  const key = `${m.title}|${m.artist || ""}`;
  if (key === activeLyricTrackKey) return;
  activeLyricTrackKey = key;
  activeLyricLines = [];
  lastLyricShown = "";
  void fetchSyncedLyrics(m.title, m.artist || "", m.duration).then((res) => {
    if (activeLyricTrackKey !== key) return;
    activeLyricLines = res?.synced || [];
    if (activeLyricLines.length && !activeAlert && !isDragHovering) {
      render();
    }
  });
}

function isReportAlert(alert: IslandAlert): boolean {
  return Boolean(
    alert.actionUrl?.includes("nasani.vn") ||
      alert.urgency === "warn" ||
      alert.urgency === "urgent"
  );
}

function isDuplicateAlert(alert: IslandAlert): boolean {
  const now = Date.now();
  for (const [k, ts] of recentAlertMap.entries()) {
    if (now - ts > ALERT_DEDUP_MS) recentAlertMap.delete(k);
  }
  const sig = `${(alert.title || "").trim()}|${(alert.body || "").trim()}`.toLowerCase();
  const prevBySig = recentAlertMap.get(sig);
  if (prevBySig && now - prevBySig < ALERT_DEDUP_MS) return true;
  if (alert.id) {
    const prevById = recentAlertMap.get(`id:${alert.id}`);
    if (prevById && now - prevById < ALERT_DEDUP_MS) return true;
    recentAlertMap.set(`id:${alert.id}`, now);
  }
  recentAlertMap.set(sig, now);
  return false;
}

function enqueueAlert(alert: IslandAlert): void {
  if (!settings.dynamicIsland) return;
  if (settings.dynamicIslandReportsOnly && !isReportAlert(alert)) return;
  if (isDuplicateAlert(alert)) return;

  if (activeAlert) {
    // Urgent alerts preempt non-urgent alerts; otherwise queue cleanly (max 4)
    if (alert.urgency === "urgent" && activeAlert.urgency !== "urgent") {
      showTransientAlert(alert);
      return;
    }
    if (alertQueue.length < MAX_ALERT_QUEUE) {
      alertQueue.push(alert);
    }
    return;
  }
  showTransientAlert(alert);
}

function clearAlertTimers(): void {
  window.clearTimeout(alertDismissTimer);
  window.clearTimeout(alertExpandTimer);
  window.clearTimeout(alertCloseTimer);
  window.clearTimeout(alertShrinkHitTimer);
}

function finishAlertToCompactAndClose(): void {
  clearAlertTimers();
  if (!activeAlert) return;

  // Bước 3a: Thu nhỏ mượt từ thẻ mở rộng về thanh nhỏ (Compact Pill)
  expanded = false;
  render();

  // Chờ CSS transition thu gọn xong (380ms) rồi mới thu nhỏ vùng Win32 SetWindowRgn về 218×40
  alertShrinkHitTimer = window.setTimeout(() => {
    if (isHovered || expanded) return;
    void setDynamicIsland(true, false, true);

    // Bước 3b: Giữ thanh nhỏ 340ms rồi đóng gọn hoặc phát thông báo kế tiếp trong hàng đợi
    alertCloseTimer = window.setTimeout(() => {
      if (isHovered || expanded) return;
      const next = alertQueue.shift();
      if (next) {
        showTransientAlert(next);
        return;
      }
      if (!settings.dynamicIsland || isIslandHiddenWhenIdle()) {
        pill.classList.add("isl-out");
        alertExpandTimer = window.setTimeout(() => {
          activeAlert = null;
          pill.classList.remove("isl-out");
          void setDynamicIsland(Boolean(settings.dynamicIsland), false, false);
          render();
        }, 240);
      } else {
        activeAlert = null;
        render();
      }
    }, 340);
  }, 380);
}

function dismissAlertImmediately(): void {
  clearAlertTimers();
  const next = alertQueue.shift();
  if (next) {
    showTransientAlert(next);
    return;
  }
  activeAlert = null;
  expanded = false;
  void setDynamicIsland(Boolean(settings.dynamicIsland), false, !isIslandHiddenWhenIdle());
  render();
}

function isIslandHiddenWhenIdle(): boolean {
  if (shelfItems.length > 0 || timerState || isDragHovering) return false;
  return Boolean(settings.dynamicIslandAutoHide || settings.dynamicIslandReportsOnly);
}

function scheduleAutoHide(ms: number): void {
  window.clearTimeout(autoHideTimer);
  if (!settings.dynamicIsland || !isIslandHiddenWhenIdle()) return;
  autoHideTimer = window.setTimeout(() => {
    if (isHovered || activeAlert) {
      scheduleAutoHide(2500);
      return;
    }
    expanded = false;
    activeAlert = null;
    void setDynamicIsland(true, false, false);
    render();
  }, ms);
}

let alertExpandTimer = 0;
let alertCloseTimer = 0;
let alertShrinkHitTimer = 0;

function showTransientAlert(alert: IslandAlert): void {
  activeAlert = alert;
  window.clearTimeout(leaveTimer);
  window.clearTimeout(autoHideTimer);
  clearAlertTimers();
  pill.classList.remove("closing");

  // Bước 1: Hiện dạng thanh nhỏ gọn (Compact Pill 214×38)
  expanded = false;
  pill.classList.add("isl-out");
  void setDynamicIsland(true, false, true);
  render();
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      pill.classList.remove("isl-out");
    });
  });

  // Bước 2: Sau 450ms, mở rộng vùng Win32 SetWindowRgn TRƯỚC rồi morph mượt sang thẻ thông báo đầy đủ
  alertExpandTimer = window.setTimeout(() => {
    if (!activeAlert || activeAlert.id !== alert.id) return;
    void setDynamicIsland(true, true, true);
    expanded = true;
    render();
  }, 450);

  // Bước 3: Hết thời gian hiển thị → thu về thanh nhỏ → đóng mượt
  const durMs = Math.max(3, Math.min(45, alert.durationSec || 4)) * 1000;
  alertDismissTimer = window.setTimeout(() => {
    if (isHovered) return;
    finishAlertToCompactAndClose();
  }, durMs + 450);
}

function resolveCover(m: MediaState): { src: string | null; fallback: string } {
  const ytTabs = tabs
    .map((t) => ({ tab: t, id: extractYtId(t.url) }))
    .filter((x): x is { tab: TabItem; id: string } => Boolean(x.id));
  if (ytTabs.length) {
    const titleLower = (m.title || "").toLowerCase().trim();
    const matched =
      (titleLower
        ? ytTabs.find((x) => x.tab.title.toLowerCase().includes(titleLower.slice(0, 18)))
        : undefined) || ytTabs.find((x) => x.tab.active);
    if (matched) {
      return {
        src: `https://i.ytimg.com/vi/${matched.id}/hqdefault.jpg`,
        fallback: m.coverDataUrl || "",
      };
    }
  }
  return { src: m.coverDataUrl || null, fallback: "" };
}

function updateProgressDom(): void {
  if (!media?.hasSession) return;
  const fill = pill.querySelector<HTMLElement>("#isl-fill");
  const curEl = pill.querySelector<HTMLElement>("#isl-cur");
  if (!fill || !curEl) return;
  const dur = Math.max(1, media.duration);
  const pos = Math.min(dur, media.position);
  fill.style.width = `${(pos / dur) * 100}%`;
  curEl.textContent = fmt(pos);
}

function render(): void {
  const hasMedia = Boolean(media?.hasSession);
  const isPlaying = Boolean(media?.hasSession && media.playing);
  const face = FACES[faceIdx % FACES.length];
  const popCls = faceJustChanged ? " pop" : "";
  faceJustChanged = false;

  pill.classList.toggle("expanded", expanded);
  pill.classList.toggle("drop-active", isDragHovering);
  pill.classList.toggle("playing", isPlaying && !activeAlert);
  pill.classList.toggle("alert-warn", activeAlert?.urgency === "warn");
  pill.classList.toggle("alert-urgent", activeAlert?.urgency === "urgent");

  pill.classList.toggle("alert-mode", Boolean(activeAlert));
  if (isDragHovering) {
    pill.innerHTML =
      `<div class="isl-compact">` +
      `<span style="font-size:15px">🧲</span>` +
      `<div class="isl-mid"><span class="isl-title-sm">Thả file vào ngăn kéo Island</span></div>` +
      `</div>`;
    return;
  }
  if (activeAlert) {
    const icon =
      activeAlert.urgency === "urgent" ? "🚨" : activeAlert.urgency === "warn" ? "⏰" : "✨";
    if (!expanded) {
      // Stage 1 & Stage 3: sleek single-line compact pill (zero text overlap!)
      pill.innerHTML =
        `<div class="isl-compact">` +
        `<span style="font-size:14px;flex:none">${icon}</span>` +
        `<div class="isl-mid"><span class="isl-title-sm">${esc(activeAlert.title)}</span></div>` +
        `</div>`;
      return;
    }
    pill.innerHTML =
      `<div class="isl-alert">` +
      `<div class="isl-alert-ico">${icon}</div>` +
      `<div class="isl-alert-meta">` +
      `<b title="${esc(activeAlert.title)}">${esc(activeAlert.title)}</b>` +
      `<span title="${esc(activeAlert.body)}">${esc(activeAlert.body)}</span>` +
      `</div>` +
      `<div class="isl-alert-right">` +
      (activeAlert.actionUrl
        ? `<button type="button" class="isl-act-btn" data-alert-go="1">${esc(activeAlert.actionLabel || "Mở")}</button>`
        : "") +
      `<button type="button" class="isl-act-x" data-alert-x="1" title="Đóng">✕</button>` +
      `</div>` +
      `</div>`;
    return;
  }

  const now = new Date();
  const timeStr = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const timeFull = `${timeStr}:${pad(now.getSeconds())}`;
  const dateStr = now.toLocaleDateString("vi-VN", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  if (!expanded) {
    if (liveHud) {
      if (liveHud.kind === "lockkey") {
        const label = liveHud.key === "CAPS" ? "CapsLock" : "NumLock";
        const ico = liveHud.key === "CAPS" ? "🅰️" : "🔢";
        pill.innerHTML =
          `<div class="isl-compact isl-hud-pill">` +
          `<span class="isl-hud-ico">${ico}</span>` +
          `<div class="isl-mid"><span class="isl-title-sm">${label}</span></div>` +
          `<span class="isl-lock-badge${liveHud.on ? " on" : ""}">${liveHud.on ? "BẬT" : "TẮT"}</span>` +
          `</div>`;
        return;
      }
      if (liveHud.kind === "bt") {
        const low = liveHud.battery <= 20;
        pill.innerHTML =
          `<div class="isl-compact isl-hud-pill">` +
          `<span class="isl-hud-ico">🎧</span>` +
          `<div class="isl-mid"><span class="isl-title-sm">${esc(liveHud.name)}</span></div>` +
          `<span class="isl-bt-badge${low ? " low" : ""}">🔋 ${liveHud.battery}%</span>` +
          `</div>`;
        return;
      }
      const ico =
        liveHud.kind === "brightness"
          ? "☀️"
          : liveHud.muted || liveHud.value === 0
            ? "🔇"
            : liveHud.value < 45
              ? "🔉"
              : "🔊";
      const pct = liveHud.muted ? 0 : liveHud.value;
      pill.innerHTML =
        `<div class="isl-compact isl-hud-pill">` +
        `<span class="isl-hud-ico">${ico}</span>` +
        `<div class="isl-hud-bar"><i class="isl-hud-fill${liveHud.kind === "brightness" ? " sun" : ""}" style="width:${pct}%"></i></div>` +
        `<span class="isl-hud-val">${liveHud.muted ? "Tắt" : `${pct}%`}</span>` +
        `</div>`;
      return;
    }
    if (timerState) {
      pill.innerHTML =
        `<div class="isl-compact">` +
        `<span style="font-size:14px">⏱️</span>` +
        `<div class="isl-mid"><span class="isl-title-sm">${esc(timerState.label)}</span></div>` +
        `<span class="isl-timer-badge">${fmt(timerState.remSec)}</span>` +
        `</div>`;
      return;
    }
    if (shelfItems.length > 0 && !hasMedia) {
      const lead = shelfItems[0];
      const leadThumb = lead?.iconDataUrl
        ? `<div class="isl-mini-cv"><img src="${esc(lead.iconDataUrl)}" alt="" /></div>`
        : `<span style="font-size:14px">${shelfFallbackIcon(lead?.kind)}</span>`;
      pill.innerHTML =
        `<div class="isl-compact">` +
        leadThumb +
        `<div class="isl-mid"><span class="isl-title-sm">Ngăn kéo · ${shelfItems.length} file</span></div>` +
        `<span style="font-size:10.5px;color:var(--acc);font-weight:700">Kéo / Copy</span>` +
        `</div>`;
      return;
    }
    const hasMic = privacyInUse.mic.length > 0;
    const hasCam = privacyInUse.cam.length > 0;
    const privacyDotsHtml =
      hasMic || hasCam
        ? `<span class="isl-priv-dots" title="${esc(
            [
              hasCam ? `Camera: ${privacyInUse.cam.join(", ")}` : "",
              hasMic ? `Mic: ${privacyInUse.mic.join(", ")}` : "",
            ]
              .filter(Boolean)
              .join(" · ")
          )}">` +
          (hasCam ? `<i class="isl-dot-cam"></i>` : "") +
          (hasMic ? `<i class="isl-dot-mic"></i>` : "") +
          `</span>`
        : "";
    if (hasMedia && media) {
      const { src, fallback } = resolveCover(media);
      const cvHtml = src
        ? `<div class="isl-mini-cv"><img id="isl-img" src="${esc(src)}" alt="" /></div>`
        : `<div class="isl-face${popCls}" data-face="1" title="${esc(face.name)}">${face.svg}</div>`;
      const lyricNow = resolveCurrentLyric();
      const compactTitle = lyricNow ? `♪ ${lyricNow}` : media.title || "Đang phát";
      pill.innerHTML =
        `<div class="isl-compact">` +
        cvHtml +
        `<div class="isl-mid"><span class="isl-title-sm${lyricNow ? " lyric" : ""}" id="isl-compact-txt">${esc(compactTitle)}</span></div>` +
        privacyDotsHtml +
        `<div class="isl-wave${isPlaying ? "" : " paused"}"><i></i><i></i><i></i><i></i><i></i></div>` +
        `</div>`;
      const img = pill.querySelector<HTMLImageElement>("#isl-img");
      if (img && fallback) {
        img.onerror = () => {
          img.onerror = null;
          img.src = fallback;
        };
      }
    } else if (hasMic || hasCam) {
      const who = [...privacyInUse.cam, ...privacyInUse.mic][0] || "Ứng dụng";
      const lbl = hasCam && hasMic ? `Cam & Mic · ${who}` : hasCam ? `Camera · ${who}` : `Mic · ${who}`;
      pill.innerHTML =
        `<div class="isl-compact">` +
        privacyDotsHtml +
        `<div class="isl-mid"><span class="isl-title-sm">${esc(lbl)}</span></div>` +
        `<span class="isl-time-sm" style="font-size:11px;opacity:.7">${timeStr}</span>` +
        `</div>`;
    } else {
      const btBadgeHtml =
        settings.islandBtBatteryHud !== false && btDevices.length > 0
          ? `<span class="isl-bt-badge${btDevices[0].battery <= 20 ? " low" : ""}" title="${esc(btDevices.map((b) => `${b.name}: ${b.battery}%`).join(" · "))}">🎧 ${btDevices[0].battery}%</span>`
          : `<div class="isl-wave paused"><i></i><i></i><i></i></div>`;
      pill.innerHTML =
        `<div class="isl-compact">` +
        `<div class="isl-face${popCls}" data-face="1" title="${esc(face.name)}">${face.svg}</div>` +
        `<div class="isl-mid"><span class="isl-time-sm">${timeStr}</span></div>` +
        btBadgeHtml +
        `</div>`;
    }
    return;
  }

  // Expanded view
  if (shelfItems.length > 0 && !timerState) {
    pill.innerHTML =
      `<div class="isl-shelf-wrap">` +
      `<div class="isl-shelf-hd">` +
      `<b>📎 Ngăn kéo (${shelfItems.length})</b>` +
      `<div class="isl-shelf-hd-acts">` +
      `<button type="button" class="isl-shelf-mini accent" data-shelf-drag-all="1" title="Giữ & kéo nút này ra Zalo, Explorer, Chrome... để thả tất cả file">🧲 Kéo hết</button>` +
      `<button type="button" class="isl-shelf-mini" data-shelf-cp-all="1" title="Copy toàn bộ file thật (Ctrl+V dán thẳng file)">📋 Copy file</button>` +
      `<button type="button" class="isl-shelf-mini" data-shelf-clear="1" title="Xóa hết ngăn kéo">✕</button>` +
      `</div></div>` +
      `<div class="isl-shelf-list">` +
      shelfItems
        .map((it) => {
          const thumbHtml = it.iconDataUrl
            ? `<img class="isl-shelf-thumb${it.kind === "image" ? " photo" : ""}" src="${esc(it.iconDataUrl)}" alt="" draggable="false" />`
            : `<span class="isl-shelf-ico">${shelfFallbackIcon(it.kind)}</span>`;
          const sub = it.sizeLabel ? `<span>${esc(it.sizeLabel)}</span>` : "";
          return (
            `<div class="isl-shelf-item" data-shelf-drag="${esc(it.id)}" title="Giữ & kéo để thả file ra app khác · Bấm tên để mở&#10;${esc(it.path)}">` +
            thumbHtml +
            `<div class="isl-shelf-meta" data-shelf-open="${esc(it.id)}">` +
            `<b class="isl-shelf-name">${esc(it.name)}</b>` +
            sub +
            `</div>` +
            `<div class="isl-shelf-acts">` +
            `<button type="button" class="isl-shelf-mini" data-shelf-cp="${esc(it.id)}" title="Copy file thật (Ctrl+V vào Zalo, Explorer, Discord...)">📋</button>` +
            `<button type="button" class="isl-shelf-mini" data-shelf-reveal="${esc(it.id)}" title="Mở vị trí trong Explorer">📂</button>` +
            `<button type="button" class="isl-shelf-mini" data-shelf-rm="${esc(it.id)}" title="Bỏ khỏi ngăn kéo">✕</button>` +
            `</div>` +
            `</div>`
          );
        })
        .join("") +
      `</div></div>`;
    return;
  }

  if (timerState) {
    const pct = timerState.totalSec > 0 ? ((timerState.totalSec - timerState.remSec) / timerState.totalSec) * 100 : 0;
    pill.innerHTML =
      `<div class="isl-shelf-wrap">` +
      `<div class="isl-shelf-hd"><b>⏱️ ${esc(timerState.label)}</b><span class="isl-timer-badge" style="font-size:14px">${fmt(timerState.remSec)}</span></div>` +
      `<div class="isl-track"><i class="isl-fill" style="width:${Math.max(0, Math.min(100, pct)).toFixed(1)}%"></i></div>` +
      `<div class="isl-pomo-row">` +
      `<button type="button" class="isl-pomo-pill" data-pomo-tg="1">${timerState.running ? "⏸ Tạm dừng" : "▶ Tiếp tục"}</button>` +
      `<button type="button" class="isl-pomo-pill" data-pomo-add="5">+5p</button>` +
      `<button type="button" class="isl-pomo-pill" data-pomo-stop="1">✕ Hủy</button>` +
      `</div></div>`;
    return;
  }

  if (hasMedia && media) {
    const { src, fallback } = resolveCover(media);
    const durText = media.duration > 0 ? fmt(media.duration) : "Live";
    pill.innerHTML =
      `<div class="isl-exp">` +
      `<div class="isl-cv-lg">${src ? `<img id="isl-img" src="${esc(src)}" alt="" />` : ""}</div>` +
      `<div class="isl-info">` +
      `<div class="isl-top">` +
      `<div class="isl-meta"><b>${esc(media.title || "Đang phát")}</b><span id="isl-exp-sub">${esc(resolveCurrentLyric() ? `♪ ${resolveCurrentLyric()}` : media.artist || "Windows Media")}</span></div>` +
      `<div class="isl-face${popCls}" data-face="1" title="${esc(face.name)} (bấm để đổi)">${face.svg}</div>` +
      `</div>` +
      `<div class="isl-top row2">` +
      `<div class="isl-ctrls">` +
      `<button type="button" class="isl-btn" data-m="prev" title="Bài trước">${ICONS.p}</button>` +
      `<button type="button" class="isl-btn pp" data-m="toggle" title="Phát / Tạm dừng">${isPlaying ? ICONS.pause : ICONS.play}</button>` +
      `<button type="button" class="isl-btn" data-m="next" title="Bài sau">${ICONS.n}</button>` +
      `</div>` +
      `<div class="isl-wave${isPlaying ? "" : " paused"}"><i></i><i></i><i></i><i></i><i></i></div>` +
      `</div>` +
      `<div class="isl-bar">` +
      `<span id="isl-cur">${fmt(media.position)}</span>` +
      `<div class="isl-track" data-seek="1"><i class="isl-fill" id="isl-fill"></i></div>` +
      `<span>${durText}</span>` +
      `</div>` +
      `</div></div>`;
    const img = pill.querySelector<HTMLImageElement>("#isl-img");
    if (img && fallback) {
      img.onerror = () => {
        img.onerror = null;
        img.src = fallback;
      };
    }
    updateProgressDom();
  } else {
    pill.innerHTML =
      `<div class="isl-exp">` +
      `<div class="isl-face lg${popCls}" data-face="1" title="Bấm để đổi biểu cảm">${face.svg}</div>` +
      `<div class="isl-idle-meta">` +
      `<div class="isl-idle-time">${timeFull}</div>` +
      `<div class="isl-idle-date">${esc(dateStr)}</div>` +
      `<div class="isl-idle-hint">✨ ${esc(face.name)} · Kéo file lên đây để giữ tạm</div>` +
      `<div class="isl-pomo-row"><button type="button" class="isl-pomo-pill" data-pomo-start="25">⏱️ Pomodoro 25p</button><button type="button" class="isl-pomo-pill" data-pomo-start="10">⏱️ 10p</button></div>` +
      `</div></div>`;
  }
}

wrap.addEventListener("mouseenter", () => {
  isHovered = true;
  window.clearTimeout(leaveTimer);
  window.clearTimeout(autoHideTimer);
  if (activeAlert) clearAlertTimers();
  pill.classList.remove("closing");
  if (!expanded) {
    expanded = true;
    void setDynamicIsland(true, true, true);
    render();
  }
});

wrap.addEventListener("mouseleave", () => {
  isHovered = false;
  if (dragOutActive) return;
  window.clearTimeout(leaveTimer);
  if (activeAlert) {
    clearAlertTimers();
    alertDismissTimer = window.setTimeout(() => {
      if (isHovered) return;
      finishAlertToCompactAndClose();
    }, 1800);
    return;
  }
  leaveTimer = window.setTimeout(() => {
    if (expanded) {
      pill.classList.add("closing");
      window.setTimeout(() => {
        if (!pill.classList.contains("closing")) return;
        pill.classList.remove("closing");
        expanded = false;
        void setDynamicIsland(true, false, !isIslandHiddenWhenIdle());
        render();
      }, 140);
    } else if (isIslandHiddenWhenIdle()) {
      void setDynamicIsland(true, false, false);
    }
  }, isIslandHiddenWhenIdle() ? 700 : 220);
});

pill.addEventListener("click", (e) => {
  const target = e.target as HTMLElement | null;
  if (!target) return;

  if (target.closest("[data-alert-go]") && activeAlert?.actionUrl) {
    const url = activeAlert.actionUrl;
    void executeMacro("url", url);
    dismissAlertImmediately();
    return;
  }

  if (target.closest("[data-alert-x]")) {
    dismissAlertImmediately();
    return;
  }

  const pomoStart = target.closest<HTMLElement>("[data-pomo-start]");
  if (pomoStart?.dataset.pomoStart) {
    const mins = Math.max(1, Number(pomoStart.dataset.pomoStart) || 25);
    timerState = { label: `Pomodoro ${mins}p`, totalSec: mins * 60, remSec: mins * 60, running: true };
    void setDynamicIsland(true, expanded, true);
    render();
    return;
  }

  if (target.closest("[data-pomo-tg]") && timerState) {
    timerState.running = !timerState.running;
    render();
    return;
  }

  const pomoAdd = target.closest<HTMLElement>("[data-pomo-add]");
  if (pomoAdd?.dataset.pomoAdd && timerState) {
    const addSec = (Number(pomoAdd.dataset.pomoAdd) || 5) * 60;
    timerState.totalSec += addSec;
    timerState.remSec += addSec;
    render();
    return;
  }

  if (target.closest("[data-pomo-stop]")) {
    timerState = null;
    render();
    return;
  }

  if (target.closest("[data-shelf-clear]")) {
    shelfItems = [];
    saveShelfToStorage();
    if (isIslandHiddenWhenIdle()) {
      expanded = false;
      void setDynamicIsland(true, false, false);
    }
    render();
    return;
  }

  if (target.closest("[data-shelf-cp-all]")) {
    const allPaths = shelfItems.map((x) => x.path);
    void copyFilesToClipboard(allPaths).then((cnt) => {
      showTransientAlert({
        id: `sh_cp_all_${Date.now()}`,
        title: `📋 Đã copy ${cnt ?? allPaths.length} file thật`,
        body: "Nhấn Ctrl+V vào Explorer, Zalo, Discord, Chrome...",
        urgency: "info",
        durationSec: 3,
      });
    });
    return;
  }

  const shelfReveal = target.closest<HTMLElement>("[data-shelf-reveal]");
  if (shelfReveal?.dataset.shelfReveal) {
    const item = shelfItems.find((x) => x.id === shelfReveal.dataset.shelfReveal);
    if (item) void revealInExplorer(item.path);
    return;
  }

  const shelfOpen = target.closest<HTMLElement>("[data-shelf-open]");
  if (shelfOpen?.dataset.shelfOpen) {
    if (suppressNextShelfClick) {
      suppressNextShelfClick = false;
      return;
    }
    const item = shelfItems.find((x) => x.id === shelfOpen.dataset.shelfOpen);
    if (item) void executeMacro("app", item.path);
    return;
  }

  const shelfCp = target.closest<HTMLElement>("[data-shelf-cp]");
  if (shelfCp?.dataset.shelfCp) {
    const item = shelfItems.find((x) => x.id === shelfCp.dataset.shelfCp);
    if (item) {
      void copyFilesToClipboard([item.path]).then(() => {
        showTransientAlert({
          id: `sh_cp_${Date.now()}`,
          title: "📋 Đã copy file thật",
          body: `${item.name} · Ctrl+V dán thẳng vào app khác`,
          urgency: "info",
          durationSec: 3,
        });
      });
    }
    return;
  }

  const shelfRm = target.closest<HTMLElement>("[data-shelf-rm]");
  if (shelfRm?.dataset.shelfRm) {
    shelfItems = shelfItems.filter((x) => x.id !== shelfRm.dataset.shelfRm);
    saveShelfToStorage();
    if (shelfItems.length === 0 && isIslandHiddenWhenIdle()) {
      expanded = false;
      void setDynamicIsland(true, false, false);
    }
    render();
    return;
  }

  if (target.closest("[data-face]")) {
    faceIdx = (faceIdx + 1) % FACES.length;
    faceJustChanged = true;
    render();
    return;
  }

  const mBtn = target.closest<HTMLElement>("[data-m]");
  if (mBtn?.dataset.m) {
    const cmd = mBtn.dataset.m as "toggle" | "next" | "prev";
    void mediaControl(cmd);
    return;
  }

  const seekEl = target.closest<HTMLElement>("[data-seek]");
  if (seekEl && media?.hasSession && media.duration > 0) {
    const r = seekEl.getBoundingClientRect();
    const sec = Math.max(
      0,
      Math.min(media.duration, Math.round(((e.clientX - r.left) / r.width) * media.duration))
    );
    media.position = sec;
    updateProgressDom();
    void mediaControl("seek", sec);
  }
});

// Continuously cycle animated face icon every 5.5 seconds (never re-render over an active alert!)
window.setInterval(() => {
  faceIdx = (faceIdx + 1) % FACES.length;
  if (activeAlert || isDragHovering) return;
  faceJustChanged = true;
  render();
}, 5500);

// Live 1-second tick for clock, Pomodoro timer & media progress
window.setInterval(() => {
  if (timerState && timerState.running) {
    timerState.remSec = Math.max(0, timerState.remSec - 1);
    if (timerState.remSec === 0) {
      const doneLabel = timerState.label;
      timerState = null;
      enqueueAlert({
        id: `pomo_done_${Date.now()}`,
        title: `⏱️ Hết giờ ${doneLabel}!`,
        body: "Nghỉ mắt 5 phút và uống nước nhé",
        urgency: "warn",
        durationSec: 8,
      });
      return;
    }
    if (!activeAlert) render();
    return;
  }
  if (activeAlert || isDragHovering) return;
  if (media?.hasSession) {
    if (media.playing && (media.duration === 0 || media.position < media.duration)) {
      media.position++;
      updateProgressDom();
    }
  } else {
    render();
  }
}, 1000);

void safeListen("island:file-drag-over", () => {
  if (!isDragHovering) {
    isDragHovering = true;
    void setDynamicIsland(true, true, true);
    render();
  }
});

void safeListen("island:file-drag-leave", () => {
  if (isDragHovering) {
    isDragHovering = false;
    if (isIslandHiddenWhenIdle()) {
      expanded = false;
      void setDynamicIsland(true, false, false);
    } else if (!expanded) {
      void setDynamicIsland(true, false, true);
    }
    render();
  }
});

void safeListen<{ paths?: string[] }>("island:file-drop", (payload) => {
  isDragHovering = false;
  const paths = Array.isArray(payload?.paths) ? payload.paths : [];
  if (!paths.length) {
    render();
    return;
  }
  expanded = true;
  void setDynamicIsland(true, true, true);
  void hydrateShelfPaths(paths, true);
});

// Native Windows OLE Drag-Out: grab any file card (or "Kéo hết") and drag straight out of Island
// into Explorer, Desktop, Zalo, Telegram, Chrome, Discord, Photoshop, etc.
let suppressNextShelfClick = false;
let pendingDragPaths: string[] | null = null;
let pendingDragStart = { x: 0, y: 0 };

pill.addEventListener("mousedown", (e) => {
  if (e.button !== 0 || dragOutActive) return;
  const target = e.target as HTMLElement | null;
  if (!target) return;

  if (target.closest("[data-shelf-drag-all]")) {
    if (!shelfItems.length) return;
    pendingDragPaths = shelfItems.map((x) => x.path);
    pendingDragStart = { x: e.clientX, y: e.clientY };
    return;
  }

  // Don't hijack mini action buttons (copy / reveal / remove)
  if (target.closest("button")) return;
  const card = target.closest<HTMLElement>("[data-shelf-drag]");
  if (card?.dataset.shelfDrag) {
    const item = shelfItems.find((x) => x.id === card.dataset.shelfDrag);
    if (item) {
      pendingDragPaths = [item.path];
      pendingDragStart = { x: e.clientX, y: e.clientY };
    }
  }
});

window.addEventListener("mousemove", (e) => {
  if (!pendingDragPaths || dragOutActive) return;
  const dist = Math.hypot(e.clientX - pendingDragStart.x, e.clientY - pendingDragStart.y);
  if (dist < 6) return;
  const paths = pendingDragPaths;
  pendingDragPaths = null;
  dragOutActive = true;
  suppressNextShelfClick = true;
  void startFileDrag(paths).finally(() => {
    dragOutActive = false;
    window.setTimeout(() => {
      suppressNextShelfClick = false;
    }, 120);
    if (!isHovered && expanded) {
      expanded = false;
      void setDynamicIsland(true, false, !isIslandHiddenWhenIdle());
      render();
    }
  });
});

window.addEventListener("mouseup", () => {
  pendingDragPaths = null;
});

// Re-hydrate persisted shelf items on Island startup
try {
  const savedRaw = window.localStorage.getItem(SHELF_STORAGE_KEY);
  if (savedRaw) {
    const savedPaths = JSON.parse(savedRaw);
    if (Array.isArray(savedPaths) && savedPaths.length > 0) {
      void hydrateShelfPaths(savedPaths, false);
    }
  }
} catch {
  // ignore corrupted storage
}

void safeListen<{ action?: "start" | "toggle" | "stop"; minutes?: number; label?: string }>(
  "island:timer",
  (payload) => {
    if (payload?.action === "stop") {
      timerState = null;
      render();
      return;
    }
    if (payload?.action === "toggle" && timerState) {
      timerState.running = !timerState.running;
      render();
      return;
    }
    const mins = Math.max(1, Math.min(180, Math.round(Number(payload?.minutes) || 25)));
    timerState = {
      label: payload?.label || `Pomodoro ${mins}p`,
      totalSec: mins * 60,
      remSec: mins * 60,
      running: true,
    };
    void setDynamicIsland(true, false, true);
    render();
  }
);

let receivedSettingsSync = false;

const settingsSyncReady = safeListen<DockSettings>("settings:sync", (next) => {
  receivedSettingsSync = true;
  settings = { ...next };
  applyThemeTokens(settings);
  if (!settings.dynamicIsland && expanded) {
    expanded = false;
    activeAlert = null;
  }
});

void safeListen<IslandAlert>("island:alert", (alert) => {
  if (!alert?.title) return;
  if (alert.actionUrl?.includes("nasani.vn") && settings.nasaniReportAlerts === false) return;
  enqueueAlert(alert);
});

void safeListen<{ title: string; body: string }>("notifications:push", (payload) => {
  if (!payload?.title) return;
  enqueueAlert({
    id: `notif_${Date.now()}`,
    title: payload.title,
    body: payload.body || "",
    urgency: "info",
    durationSec: 4,
  });
});

void safeListen<MediaState>("media:sync", (next) => {
  const prevTrack = media ? `${media.hasSession}|${media.title}|${media.artist}` : "";
  const nextTrack = `${next.hasSession}|${next.title}|${next.artist}`;
  const prevKey = media ? `${prevTrack}|${media.playing}|${media.coverDataUrl?.length || 0}` : "";
  const nextKey = `${nextTrack}|${next.playing}|${next.coverDataUrl?.length || 0}`;
  media = next;
  mediaSyncedAt = Date.now();
  mediaBasePos = next.position || 0;
  syncLyricsForMedia(next);
  if (prevKey !== nextKey) {
    if (!activeAlert && !isDragHovering) {
      render();
      if (prevTrack && prevTrack !== nextTrack && next.hasSession) {
        if (settings.dynamicIsland && settings.dynamicIslandAutoHide && !settings.dynamicIslandReportsOnly) {
          void setDynamicIsland(true, expanded, true);
          scheduleAutoHide(5500);
        }
        pill.classList.remove("track-in");
        void pill.offsetWidth;
        pill.classList.add("track-in");
        window.setTimeout(() => pill.classList.remove("track-in"), 360);
      }
    }
  } else if (!activeAlert && !isDragHovering) {
    updateProgressDom();
  }
});

void safeListen<boolean>("dock:fullscreen-state", (fs) => {
  if (!fs) {
    void safeListen<{ key?: "CAPS" | "NUM"; on?: boolean }>("island:lock-key", (p) => {
  if (settings.islandLockKeysHud === false) return;
  if (p?.key === "CAPS" || p?.key === "NUM") {
    showTimedIslandHud({ kind: "lockkey", key: p.key, on: Boolean(p.on) }, 1600);
  }
});

void safeListen<BluetoothBatteryItem[]>("island:bt-battery", (list) => {
  if (!Array.isArray(list)) return;
  const prevNames = lastBtNames;
  btDevices = list;
  lastBtNames = new Set(list.map((d) => d.name));
  if (settings.islandBtBatteryHud === false) return;
  const newlyConnected = list.find((d) => !prevNames.has(d.name));
  const lowDev = list.find((d) => d.battery <= 20);
  if (newlyConnected && prevNames.size > 0) {
    showTimedIslandHud({ kind: "bt", name: newlyConnected.name, battery: newlyConnected.battery }, 3200);
  } else if (lowDev && !activeAlert && !isDragHovering && !liveHud) {
    render();
  } else if (!activeAlert && !isDragHovering && !liveHud) {
    render();
  }
});

// Lightweight 400ms lyric line updater (only touches textContent when line actually changes; 0% CPU when paused)
window.setInterval(() => {
  if (!media?.hasSession || !media.playing || !activeLyricLines.length || activeAlert || liveHud) return;
  const line = resolveCurrentLyric();
  if (line === lastLyricShown) return;
  lastLyricShown = line;
  const compactEl = pill.querySelector<HTMLElement>("#isl-compact-txt");
  if (compactEl) {
    compactEl.textContent = line ? `♪ ${line}` : media.title || "Đang phát";
    compactEl.classList.toggle("lyric", Boolean(line));
  }
  const expSub = pill.querySelector<HTMLElement>("#isl-exp-sub");
  if (expSub) {
    expSub.textContent = line ? `♪ ${line}` : media.artist || "Windows Media";
  }
}, 400);

void getBluetoothBatteries().then((list) => {
  if (Array.isArray(list) && list.length) {
    btDevices = list;
    lastBtNames = new Set(list.map((d) => d.name));
    if (!activeAlert && !isDragHovering) render();
  }
});

void getMediaState().then((m) => {
      if (m) {
        media = m;
        if (!activeAlert && !isDragHovering) render();
      }
    });
  }
});

void safeListen<TabItem[]>("tabs:sync", (next) => {
  tabs = next;
  if (media?.hasSession && !activeAlert && !isDragHovering) render();
});

void safeListen<{ volume?: number; muted?: boolean }>("audio:sync", (st) => {
  if (typeof st?.volume !== "number") return;
  const sig = `${Math.round(st.volume)}|${Boolean(st.muted)}`;
  if (!lastAudioHudSig) {
    lastAudioHudSig = sig;
    return;
  }
  if (sig !== lastAudioHudSig) {
    lastAudioHudSig = sig;
    showLiveHud("volume", st.volume, Boolean(st.muted));
  }
});

void safeListen<number>("brightness:sync", (pct) => {
  if (typeof pct === "number") {
    showLiveHud("brightness", pct, false);
  }
});

void safeListen<{ mic?: string[]; cam?: string[] }>("privacy:in-use", (p) => {
  privacyInUse = {
    mic: Array.isArray(p?.mic) ? p.mic : [],
    cam: Array.isArray(p?.cam) ? p.cam : [],
  };
  if (!activeAlert && !isDragHovering) {
    render();
    const active = privacyInUse.mic.length > 0 || privacyInUse.cam.length > 0;
    if (active && settings.dynamicIsland && settings.dynamicIslandAutoHide && !settings.dynamicIslandReportsOnly) {
      void setDynamicIsland(true, expanded, true);
      scheduleAutoHide(5000);
    }
  }
});

void listenAudioSpectrum((bands) => {
  const eq = pill.querySelector<HTMLElement>(".isl-wave");
  if (!eq) return;
  const bars = eq.querySelectorAll<HTMLElement>("i");
  if (!bars.length) return;
  const peak = bands.reduce((m, v) => (v > m ? v : m), 0);
  if (peak <= 0.02) {
    eq.classList.remove("live-viz");
    bars.forEach((b) => (b.style.height = ""));
    return;
  }
  eq.classList.add("live-viz");
  bars.forEach((b, i) => {
    const idx = Math.min(bands.length - 1, Math.floor((i * bands.length) / bars.length));
    const px = Math.max(3, Math.round((bands[idx] || 0) * 16));
    b.style.height = `${px}px`;
  });
});

void safeListen<{ key?: "CAPS" | "NUM"; on?: boolean }>("island:lock-key", (p) => {
  if (settings.islandLockKeysHud === false) return;
  if (p?.key === "CAPS" || p?.key === "NUM") {
    showTimedIslandHud({ kind: "lockkey", key: p.key, on: Boolean(p.on) }, 1600);
  }
});

void safeListen<BluetoothBatteryItem[]>("island:bt-battery", (list) => {
  if (!Array.isArray(list)) return;
  const prevNames = lastBtNames;
  btDevices = list;
  lastBtNames = new Set(list.map((d) => d.name));
  if (settings.islandBtBatteryHud === false) return;
  const newlyConnected = list.find((d) => !prevNames.has(d.name));
  const lowDev = list.find((d) => d.battery <= 20);
  if (newlyConnected && prevNames.size > 0) {
    showTimedIslandHud({ kind: "bt", name: newlyConnected.name, battery: newlyConnected.battery }, 3200);
  } else if (lowDev && !activeAlert && !isDragHovering && !liveHud) {
    render();
  } else if (!activeAlert && !isDragHovering && !liveHud) {
    render();
  }
});

// Lightweight 400ms lyric line updater (only touches textContent when line actually changes; 0% CPU when paused)
window.setInterval(() => {
  if (!media?.hasSession || !media.playing || !activeLyricLines.length || activeAlert || liveHud) return;
  const line = resolveCurrentLyric();
  if (line === lastLyricShown) return;
  lastLyricShown = line;
  const compactEl = pill.querySelector<HTMLElement>("#isl-compact-txt");
  if (compactEl) {
    compactEl.textContent = line ? `♪ ${line}` : media.title || "Đang phát";
    compactEl.classList.toggle("lyric", Boolean(line));
  }
  const expSub = pill.querySelector<HTMLElement>("#isl-exp-sub");
  if (expSub) {
    expSub.textContent = line ? `♪ ${line}` : media.artist || "Windows Media";
  }
}, 400);

void getBluetoothBatteries().then((list) => {
  if (Array.isArray(list) && list.length) {
    btDevices = list;
    lastBtNames = new Set(list.map((d) => d.name));
    if (!activeAlert && !isDragHovering) render();
  }
});

void getMediaState().then((m) => {
  if (m) {
    media = m;
    render();
  }
});

void settingsSyncReady.then(() => {
  void safeEmit("settings:request");
  for (const delay of [450, 1200, 2600]) {
    window.setTimeout(() => {
      if (!receivedSettingsSync) void safeEmit("settings:request");
    }, delay);
  }
});
render();
