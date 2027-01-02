import "../../styles/tokens.css";
import "../../styles/popups.css";
import "../../styles/settings-pro.css";

import { getCurrentWindow } from "@tauri-apps/api/window";
import { resolveSettingsIcon, S_ICON } from "./icons";
import {
  applyThemeTokens,
  DEFAULT_CLOCK_MODULES,
  DEFAULT_RIGHT_ACTIONS,
  DEFAULT_SETTINGS,
  esc,
  INITIAL_SHORTCUTS,
  migrateSettings,
  normalizeRightActions,
  type DockAppEntry,
  type DockSettings,
  type InstalledAppEntry,
  type MacroType,
  type MonitorInfo,
  type RightActionId,
  type ShortcutItem,
} from "../../core/state";
import {
  areDesktopIconsVisible,
  checkGithubUpdate,
  executeMacro,
  exportBackup,
  focusWindowInput,
  getAutostart,
  getDiagnosticsReport,
  getDockApps,
  importBackup,
  installGithubUpdate,
  isRunningAsAdmin,
  isTauri,
  listInstalledApps,
  listMonitors,
  listWallpaperFolderMedia,
  loadAppState,
  openLogsFolder,
  pickWallpaperFolder,
  pinApp,
  pushNotification,
  quitDockApp,
  reclaimIdleMemory,
  restartAsAdmin,
  restoreSystemTaskbar,
  safeEmit,
  safeInvoke,
  safeListen,
  setAutostart,
  setClipboardText,
  startColorPicker,
  startScreenshotSnip,
  toggleDesktopIcons,
  toggleLauncherWindow,
  toggleSettingsWindow,
  unpinApp,
  type DiagnosticsReport,
  type UpdateCheckResult,
} from "../../core/tauri-bridge";
import { APP_VERSION, NAV_GROUPS, type SettingsTab } from "./ui-helpers";
import { showSettingsToast } from "./toast";
import { applyRangeSliderValue } from "./range-handler";
import { renderAppearanceTab } from "./tabs/appearance";
import { renderWidgetTab, type DepthStatusInfo } from "./tabs/widget";
import { renderHorizTab } from "./tabs/horiz";
import { renderSystemTab } from "./tabs/system";
import { renderShortcutsTab } from "./tabs/shortcuts";
import { renderAppsTab } from "./tabs/apps";
import { renderAiTab } from "./tabs/ai";
import { renderUpdateTab } from "./tabs/update";
import { closeDepthStudio, isDepthStudioOpen, openDepthStudio, THEME_LABELS } from "./depth-studio";
import {
  buildPatchForCustomTheme,
  closeWidgetStudio,
  isWidgetStudioOpen,
  openWidgetStudio,
} from "./widget-studio";
import { listUsableGeminiModels, pickPreferredGeminiModel, testGeminiModelConnection } from "./gemini-api";

const cd = document.querySelector<HTMLElement>("#cd")!;
let S: DockSettings = { ...DEFAULT_SETTINGS };

/** Keep Settings locked to Ocean-Slate dark tokens regardless of Dock theme or customCss. */
function applySettingsTheme(s: DockSettings): void {
  applyThemeTokens({ ...s, th: "dark-glass", customCss: "" });
}
let SC_LIST: ShortcutItem[] = [];
let monitors: MonitorInfo[] = [];
let installedApps: InstalledAppEntry[] = [];
let pinnedApps: DockAppEntry[] = [];
let appQuery = "";
let activeTab: SettingsTab = "pro2";
let autostartOn = false;
let runningAsAdmin = false;
let desktopIconsOn = true;
let showGeminiKey = false;
let geminiKeyDraft: string | null = null;
let geminiSysDraft: string | null = null;
let geminiModels: string[] = [];
let geminiLoadingModels = false;
let geminiTesting = false;
let geminiTestMsg = "";
let geminiTestOk: boolean | null = null;
let macroTypeSelected: MacroType = "app";
let recordingShortcutIdx = -1;

async function fetchGeminiModels(apiKey: string, silent = false): Promise<string[]> {
  const key = apiKey.trim();
  if (!key) return [];
  geminiLoadingModels = true;
  if (!silent) {
    geminiTestOk = null;
    geminiTestMsg = "⏳ Đang lấy danh sách model khả dụng từ Google Gemini…";
  }
  drawS();
  try {
    const usable = await listUsableGeminiModels(key);
    geminiModels = usable;
    geminiLoadingModels = false;
    if (usable.length) {
      S.geminiModel = pickPreferredGeminiModel(usable, S.geminiModel);
      S.geminiModelsList = usable;
      S.geminiApiKey = key;
      void safeEmit("settings:update", {
        geminiApiKey: key,
        geminiModel: S.geminiModel,
        geminiModelsList: usable,
      });
      if (!silent) {
        geminiTestOk = true;
        geminiTestMsg = `✅ Tìm thấy ${usable.length} model sử dụng được! Đã chọn: ${S.geminiModel}`;
      }
    } else if (!silent) {
      geminiTestOk = false;
      geminiTestMsg = "⚠️ API Key hợp lệ nhưng không tìm thấy model Gemini hỗ trợ chat.";
    }
    drawS();
    return usable;
  } catch (err) {
    geminiLoadingModels = false;
    if (!silent) {
      geminiTestOk = false;
      geminiTestMsg = `❌ Không lấy được danh sách model: ${err instanceof Error ? err.message : String(err)}`;
    }
    drawS();
    return [];
  }
}
let isInteractingInput = false;
let updateChecking = false;
let updateInstalling = false;
let updateProgressText = "⏳ Đang cài…";
let updateResult: UpdateCheckResult | null = null;
let updateError = "";
let diagReport: DiagnosticsReport | null = null;
let diagCopied = false;
let depthStatus: DepthStatusInfo | null = null;
let justUpdatedFrom: string | null = null;
let autoSwitchedToUpdateOnce = false;
let activeFolderId = "";
let folderDraftName = "";

async function refreshAutostart(): Promise<void> {
  const [val, adm, deskVis] = await Promise.all([
    getAutostart(),
    isRunningAsAdmin(),
    areDesktopIconsVisible(),
  ]);
  if (typeof val === "boolean") autostartOn = val;
  runningAsAdmin = Boolean(adm);
  desktopIconsOn = deskVis !== false;
  if (activeTab === "system") drawS();
}

function getFilteredApps(): InstalledAppEntry[] {
  const q = appQuery.trim().toLowerCase();
  return q
    ? installedApps
        .filter((a) => a.name.toLowerCase().includes(q))
        .sort((a, b) => {
          const as = a.name.toLowerCase().startsWith(q) ? 0 : 1;
          const bs = b.name.toLowerCase().startsWith(q) ? 0 : 1;
          return as - bs || a.name.localeCompare(b.name);
        })
    : installedApps.slice(0, 60);
}

async function refreshMonitors(): Promise<void> {
  const list = await listMonitors();
  if (list && list.length) {
    monitors = list;
    if (activeTab === "system" || activeTab === "widget") drawS();
  }
}

async function refreshInstalledApps(force = false): Promise<void> {
  const list = await listInstalledApps(force);
  if (list) {
    installedApps = list;
    renderAppPickerList();
  }
}

function findPinnedMatch(app: InstalledAppEntry): DockAppEntry | undefined {
  const pl = app.path.toLowerCase();
  const nl = app.name.trim().toLowerCase();
  return pinnedApps.find((p) => {
    if (!p.pinned) return false;
    if (p.path.toLowerCase() === pl || p.id.toLowerCase() === pl) return true;
    const pn = p.name.trim().toLowerCase();
    return Boolean(pn && nl && (pn === nl || nl.endsWith(` ${pn}`) || pn.endsWith(` ${nl}`)));
  });
}

async function refreshPinnedApps(): Promise<void> {
  const list = await getDockApps();
  if (list) {
    pinnedApps = list.filter((a) => a.pinned);
    if (activeTab === "apps") renderAppPickerList();
  }
}

function renderAppPickerList(): void {
  const grid = document.querySelector<HTMLElement>("#ap-grid");
  if (!grid) return;
  const filtered = getFilteredApps();
  const cnt = document.querySelector<HTMLElement>("#ap-cnt");
  const clr = document.querySelector<HTMLElement>("#ap-clr");
  if (cnt) cnt.textContent = installedApps.length ? `${filtered.length}` : "";
  if (clr) clr.style.display = appQuery ? "grid" : "none";
  if (!installedApps.length) {
    grid.innerHTML = '<div class="em">Đang tải danh sách ứng dụng Start Menu…</div>';
    return;
  }
  grid.innerHTML =
    filtered
      .map((a, idx) => {
        const pinned = Boolean(findPinnedMatch(a));
        return (
          `<button class="ap-item${pinned ? " pinned" : ""}" data-pin="${idx}" title="${esc(a.path)}${pinned ? " (Đã ghim trên Dock — bấm để bỏ ghim)" : ""}">${
            a.iconDataUrl ? `<img src="${a.iconDataUrl}" alt="" />` : "📦"
          }<span>${esc(a.name)}</span>${pinned ? `<span class="ap-pin-badge">📌 Đã ghim</span>` : ""}</button>`
        );
      })
      .join("") || '<div class="em">Không tìm thấy ứng dụng phù hợp</div>';
}

function renderTabBody(): string {
  switch (activeTab) {
    case "pro2":
      return renderAppearanceTab(S);
    case "widget":
      return renderWidgetTab(S, monitors, depthStatus);
    case "horiz":
      return renderHorizTab(S);
    case "ai":
      return renderAiTab({
        S,
        showGeminiKey,
        geminiKeyDraft,
        geminiSysDraft,
        geminiModels,
        geminiLoadingModels,
        geminiTesting,
        geminiTestMsg,
        geminiTestOk,
      });
    case "system":
      return renderSystemTab({
        S,
        monitors,
        autostartOn,
        runningAsAdmin,
        desktopIconsOn,
      });
    case "update":
      return renderUpdateTab({
        S,
        updateChecking,
        updateInstalling,
        updateProgressText,
        updateResult,
        updateError,
        justUpdatedFrom,
        diagReport,
        diagCopied,
      });
    case "shortcuts":
      return renderShortcutsTab(SC_LIST, macroTypeSelected, recordingShortcutIdx);
    case "apps":
      return renderAppsTab(S, activeFolderId, folderDraftName, appQuery);
  }
}

const SUB_PAL = ["#35d0ff", "#ffb454", "#4ee6a8", "#b69cff", "#ff7fa8", "#ffd84d", "#7ea8ff", "#ff8f70"];
const TAB_BASE_IDX: Record<SettingsTab, number> = {
  pro2: 0,
  horiz: 2,
  widget: 3,
  apps: 1,
  shortcuts: 4,
  ai: 6,
  system: 7,
  update: 5,
};

interface SubTabDef {
  label: string;
  ico: string;
  match: (el: HTMLElement, idx: number, text: string) => boolean;
}

const SUB_TABS: Record<SettingsTab, SubTabDef[]> = {
  pro2: [
    { label: "Chủ đề & nền", ico: "🎨", match: (_, __, t) => /kiểu thanh dock|chủ đề|nền thanh dock/i.test(t) },
    { label: "Kính & hiệu ứng", ico: "💧", match: (_, __, t) => /kính & hiệu ứng/i.test(t) },
    { label: "Dynamic Island", ico: "✨", match: (_, __, t) => /dynamic island/i.test(t) },
    { label: "CSS & theme", ico: "📝", match: (_, __, t) => /tùy biến nâng cao|custom css/i.test(t) },
  ],
  horiz: [
    { label: "Vị trí & icon", ico: "🧭", match: (_, __, t) => /vị trí|biểu tượng & hiệu ứng/i.test(t) },
    { label: "Nút góc phải", ico: "⚙️", match: (_, __, t) => /icon chức năng góc phải/i.test(t) },
  ],
  widget: [
    { label: "Đồng hồ", ico: "🕙", match: (el, idx, t) => idx === 0 || el.classList.contains("sp-lps") || /chọn bố cục|bố cục đồng hồ|bố cục đa ảnh|cấu hình riêng cho mẫu/i.test(t) },
    { label: "Hình nền", ico: "🖼️", match: (_, __, t) => /nền động thư mục|nguồn hình nền/i.test(t) },
    { label: "Tách chủ thể", ico: "✂️", match: (_, __, t) => /hiệu ứng chiều sâu|tách chủ thể/i.test(t) },
    { label: "Chữ & màu", ico: "🎨", match: (_, __, t) => /tùy chỉnh chi tiết|màu sắc & hiển thị|tinh chỉnh kích thước/i.test(t) },
    { label: "Studio & hiển thị", ico: "🧩", match: (_, __, t) => /widget studio|tùy chọn khác/i.test(t) },
  ],
  apps: [
    { label: "Ghim & đã quét", ico: "🔍", match: (el, _, t) => el.id === "ap-grid" || /ghim ứng dụng|thêm ứng dụng|ứng dụng & game đã quét|bấm vào ứng dụng/i.test(t) },
    { label: "Nhóm ứng dụng", ico: "📁", match: (el, _, t) => el.dataset.sub === "folders" || /thư mục ứng dụng|app stacks/i.test(t) },
  ],
  shortcuts: [
    { label: "Có sẵn", ico: "⌨️", match: (_, __, t) => /phím tắt hệ thống có sẵn/i.test(t) },
    { label: "Macro của bạn", ico: "⚡", match: (el, _, t) => el.classList.contains("sp-mcs") || /thêm phím macro|danh sách phím tắt/i.test(t) },
  ],
  ai: [
    { label: "Kết nối", ico: "🔑", match: (_, __, t) => /kết nối google gemini|ràng buộc & kiểm tra/i.test(t) },
    { label: "Cách dùng", ico: "⚡", match: (_, __, t) => /cách dùng nhanh/i.test(t) },
  ],
  system: [
    { label: "Taskbar & tiện ích", ico: "🖥️", match: (el, _, t) => el.classList.contains("sp-g2") || /taskbar|1-click/i.test(t) },
    { label: "Màn hình & khởi động", ico: "⚙️", match: (_, __, t) => /màn hình & khởi động/i.test(t) },
  ],
  update: [
    { label: "Cập nhật", ico: "🔄", match: (el, _, t) => el.classList.contains("sp-upd-banner") || /cập nhật phần mềm/i.test(t) },
    { label: "Sao lưu & chẩn đoán", ico: "🩺", match: (el, _, t) => el.classList.contains("sp-acds") || /sao lưu|giám sát vận hành/i.test(t) },
  ],
};

let activeSubTab = 0;
let settingsSearch = "";

const STAGE_BG: Record<string, string> = {
  night: "linear-gradient(150deg,#2b3a5c,#0c1220)",
  "dark-glass": "linear-gradient(150deg,#2c515a,#0b1318)",
  catppuccin: "linear-gradient(150deg,#6c5698,#1e1e2e)",
  frost: "linear-gradient(150deg,#c9e2ff,#2a78d8)",
  light: "linear-gradient(150deg,#dfe9ff,#6f87be)",
  graphite: "linear-gradient(150deg,#2b2f38,#9c6b3a)",
  aurora: "linear-gradient(150deg,#5b3fb5,#101a45)",
};

function renderLiveDockStage(): string {
  if (activeTab !== "pro2" && activeTab !== "horiz") return "";
  const isSplit = S.widthMode !== "full";
  const bg = STAGE_BG[S.th] || "radial-gradient(70% 120% at 20% 0,#5a3fd0aa,transparent),radial-gradient(70% 120% at 90% 100%,#0e8fd0aa,transparent),linear-gradient(160deg,#16213f,#0b1020)";
  const col = S.dockBgColor && /^#[0-9a-f]{6}$/i.test(S.dockBgColor) ? S.dockBgColor : "#0b3040";
  const alpha = S.backdropMode === "solid" ? 94 : Math.max(18, Math.min(96, S.dockOpacity ?? 56));
  const blurPx = S.backdropMode === "solid" ? 0 : Math.max(0, Math.min(40, S.blur ?? 24));
  const icSz = Math.round(Math.max(28, Math.min(54, (S.size || 46) * 0.85)));
  const icRad = Math.round((icSz * (S.iconRadius ?? 22)) / 100);
  return (
    `<div class="sp-stage" id="sp-stage" style="background:${bg}">` +
    (activeTab === "pro2"
      ? `<div class="sp-stage-pill" id="sp-stage-pill"${S.dynamicIsland ? "" : " hidden"}>✨ Đang phát · antiSky Dock Pro 2</div>`
      : "") +
    `<div class="sp-stage-dock${isSplit ? " split" : ""}" id="sp-stage-dock" style="background:color-mix(in srgb,${col} ${alpha}%,transparent);backdrop-filter:blur(${blurPx}px);--st-s:${icSz}px;--st-r:${icRad}px">` +
    `<span class="sp-st-ic" style="background:linear-gradient(145deg,#ffd166,#ef476f)">🌐</span>` +
    `<span class="sp-st-ic" style="background:linear-gradient(145deg,#4cc2ff,#1b6fd6)">💻</span>` +
    `<span class="sp-st-ic" style="background:linear-gradient(145deg,#ff7ab6,#d6246e)">🎵</span>` +
    `<span class="sp-st-ic" style="background:linear-gradient(145deg,#ff5a5f,#b3121f)">🎮</span>` +
    `<span class="sp-st-ic" style="background:linear-gradient(145deg,#ffb454,#f06a1a)">☁️</span>` +
    `<span class="sp-st-ic" style="background:linear-gradient(145deg,#2dd4bf,#0e7c86)">📁</span>` +
    `</div></div>`
  );
}

function updateLiveStage(): void {
  const dock = document.querySelector<HTMLElement>("#sp-stage-dock");
  const stage = document.querySelector<HTMLElement>("#sp-stage");
  const pill = document.querySelector<HTMLElement>("#sp-stage-pill");
  if (!dock || !stage) return;
  const col = S.dockBgColor && /^#[0-9a-f]{6}$/i.test(S.dockBgColor) ? S.dockBgColor : "#0b3040";
  const alpha = S.backdropMode === "solid" ? 94 : Math.max(18, Math.min(96, S.dockOpacity ?? 56));
  const blurPx = S.backdropMode === "solid" ? 0 : Math.max(0, Math.min(40, S.blur ?? 24));
  const icSz = Math.round(Math.max(28, Math.min(54, (S.size || 46) * 0.85)));
  const icRad = Math.round((icSz * (S.iconRadius ?? 22)) / 100);
  stage.style.background = STAGE_BG[S.th] || "linear-gradient(150deg,#123f55,#6d4c41)";
  dock.style.background = `color-mix(in srgb,${col} ${alpha}%,transparent)`;
  dock.style.backdropFilter = `blur(${blurPx}px)`;
  dock.style.setProperty("--st-s", `${icSz}px`);
  dock.style.setProperty("--st-r", `${icRad}px`);
  dock.classList.toggle("split", S.widthMode !== "full");
  if (pill) pill.hidden = !S.dynamicIsland;
}

function syncRangeFills(): void {
  document.querySelectorAll<HTMLInputElement>('input[type="range"]').forEach((inp) => {
    const min = Number(inp.min || 0);
    const max = Number(inp.max || 100);
    const val = Number(inp.value || 0);
    const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
    inp.style.setProperty("--p", `${Math.max(0, Math.min(100, pct))}%`);
  });
}

function applySubTabsAndFilter(bodyEl: HTMLElement): void {
  const q = settingsSearch.trim().toLowerCase();
  const subs = SUB_TABS[activeTab] || [];
  const children = Array.from(bodyEl.children).filter(
    (el): el is HTMLElement => el instanceof HTMLElement && !el.classList.contains("sp-ph") && el.id !== "sp-stage"
  );

  // If searching, reveal matching cards/rows across the current tab
  if (q) {
    const stageEl = bodyEl.querySelector<HTMLElement>("#sp-stage");
    if (stageEl) stageEl.hidden = true;
    for (const el of children) {
      const rows = Array.from(el.querySelectorAll<HTMLElement>(".sp-row"));
      if (rows.length) {
        let anyRow = false;
        const headText = (el.querySelector("h3")?.textContent || "").toLowerCase();
        for (const r of rows) {
          const hit = headText.includes(q) || (r.textContent || "").toLowerCase().includes(q);
          r.hidden = !hit;
          if (hit) anyRow = true;
        }
        el.hidden = !anyRow;
      } else {
        el.hidden = !(el.textContent || "").toLowerCase().includes(q);
      }
    }
    return;
  }

  // Normal sub-tab mode: unhide all rows and show only the blocks belonging to activeSubTab
  const safeSub = Math.min(activeSubTab, Math.max(0, subs.length - 1));
  const stageEl = bodyEl.querySelector<HTMLElement>("#sp-stage");
  if (stageEl) stageEl.hidden = safeSub !== 0;

  let lastMatchedSub = 0;
  children.forEach((el, idx) => {
    el.querySelectorAll<HTMLElement>(".sp-row").forEach((r) => {
      r.hidden = false;
    });
    const headText = (el.tagName === "H3" ? el.textContent : el.querySelector("h3")?.textContent || el.textContent?.slice(0, 80)) || "";
    let owner = subs.findIndex((s) => s.match(el, idx, headText));
    if (owner < 0) owner = lastMatchedSub;
    else lastMatchedSub = owner;
    // In Apps -> "Nhóm ứng dụng", reveal the app picker below when a folder is selected to add apps into it
    if (activeTab === "apps" && safeSub === 1 && activeFolderId && el.dataset.sub === "pin") {
      el.hidden = false;
    } else {
      el.hidden = owner !== safeSub;
    }
  });
}

function drawS(resetScroll = false): void {
  const prevScroll = resetScroll ? 0 : (cd.querySelector<HTMLElement>(".set-body")?.scrollTop ?? 0);
  const showUpdateBadge = Boolean(updateResult?.hasUpdate || justUpdatedFrom);
  const subs = SUB_TABS[activeTab] || [];
  const safeSub = Math.min(activeSubTab, Math.max(0, subs.length - 1));
  activeSubTab = safeSub;
  const accentCol = SUB_PAL[0];
  cd.style.setProperty("--ac", accentCol);

  const rawTabHtml = renderTabBody();
  const titleMatch = rawTabHtml.match(/<h1>([\s\S]*?)<\/h1>/i);
  const subMatch = rawTabHtml.match(/<p>([\s\S]*?)<\/p>/i);
  const pageTitle = titleMatch ? titleMatch[1] : "Cài đặt";
  const pageSub = subMatch ? subMatch[1] : "";

  cd.innerHTML =
    `<svg width="0" height="0" style="position:absolute;pointer-events:none" aria-hidden="true"><defs>` +
    `<linearGradient id="agGlow" x1="0%" y1="0%" x2="100%" y2="100%">` +
    `<stop offset="0%" stop-color="#b8f5ff"/>` +
    `<stop offset="52%" stop-color="#35d0ff"/>` +
    `<stop offset="100%" stop-color="#0284c7"/>` +
    `</linearGradient>` +
    `</defs></svg>` +
    `<div class="set-head" id="drag-head">` +
    `<span class="sp-logo" style="padding:0;overflow:hidden;background:transparent"><img src="/favicon.png" alt="antiSky" style="width:100%;height:100%;object-fit:contain;display:block" /></span>` +
    `<strong>Cài đặt antiSky Dock</strong><span class="sp-bdg">PRO</span>` +
    `<div class="sp-q-wrap"><input id="set-q" class="sp-q" type="search" placeholder="Tìm nhanh trong trang này: blur, video, phím…" value="${esc(settingsSearch)}" /></div>` +
    `<span class="sp-ver">v${esc(updateResult?.currentVersion || APP_VERSION)}</span>` +
    `<button type="button" class="set-x" data-x="1" title="Đóng (Esc)"><svg viewBox="0 0 24 24" style="pointer-events:none"><path d="M6 6l12 12M18 6L6 18"/></svg></button>` +
    `</div>` +
    `<div class="set-main">` +
    `<aside class="set-nav">` +
    NAV_GROUPS.map(
      (grp) =>
        `<div class="sp-nav-grp">${esc(grp.label)}</div>` +
        grp.tabs
          .map(
            ([id, ico, label]) =>
              `<button class="set-tab${activeTab === id ? " on" : ""}" data-tab="${id}" style="--c:${SUB_PAL[0]}"><span class="sp-ic" style="--c:${SUB_PAL[0]}">${ico}</span><span>${label}</span>${id === "update" && showUpdateBadge ? `<span class="sp-tab-dot" title="Có thông tin cập nhật mới"></span>` : ""}</button>`
          )
          .join("")
    ).join("") +
    `<button type="button" class="sp-doom-btn" data-doom="1" title="Đóng và tắt hoàn toàn antiSky Dock">${S_ICON.power}<span>Dr. Doom</span></button>` +
    `<div class="sp-ft">ⓘ Lưu tự động · Sáng lập:<br><b>AntiSky &amp; Tanaka</b></div>` +
    `</aside>` +
    `<div class="set-col">` +
    `<div class="sp-page-head">` +
    `<h1>${pageTitle}</h1>` +
    (pageSub ? `<p class="sp-sub">${pageSub}</p>` : "") +
    (subs.length > 1
      ? `<div class="sp-subtabs">${subs
          .map(
            (st, i) =>
              `<button type="button" class="sp-subtab${i === safeSub ? " on" : ""}" data-subtab="${i}" style="--c:${SUB_PAL[0]}"><span class="sp-sub-ic">${resolveSettingsIcon(st.ico)}</span><span>${esc(st.label)}</span></button>`
          )
          .join("")}</div>`
      : "") +
    `</div>` +
    `<div class="set-body">${renderLiveDockStage()}${rawTabHtml}</div>` +
    `</div>` +
    `</div>`;

  const nextBody = cd.querySelector<HTMLElement>(".set-body");
  if (nextBody) {
    applySubTabsAndFilter(nextBody);
    if (prevScroll > 0) {
      nextBody.scrollTop = prevScroll;
    }
  }
  syncRangeFills();

  if (activeTab === "apps") {
    renderAppPickerList();
    const fldInp = document.querySelector<HTMLInputElement>("#fld-name");
    if (fldInp) {
      fldInp.value = folderDraftName;
    }
  }
}

function closeSettingsNow(): void {
  void toggleSettingsWindow(false);
  if (isTauri()) {
    void getCurrentWindow().hide().catch(() => {});
  }
}

cd.addEventListener("mousedown", (e) => {
  const target = e.target as HTMLElement | null;
  if (e.button === 0 && target?.closest("[data-x]")) {
    e.preventDefault();
    e.stopPropagation();
    closeSettingsNow();
    return;
  }
  if (target?.closest("[data-x], #set-q, input, button")) {
    return;
  }
  if (target?.closest("#drag-head") && isTauri()) {
    void getCurrentWindow().startDragging();
  }
});

cd.addEventListener("click", (e) => {
  const target = e.target as HTMLElement | null;
  const textInp = target?.closest<HTMLElement>("input, textarea");
  if (textInp && !(textInp instanceof HTMLInputElement && (textInp.type === "range" || textInp.type === "color"))) {
    // Run AFTER mouseup/ReleaseCapture so Windows never reverts focus to outer HWND on mouse release!
    if (!document.hasFocus()) {
      void focusWindowInput("settings").then(() => {
        if (textInp.isConnected) textInp.focus({ preventScroll: true });
      });
    } else if (document.activeElement !== textInp) {
      textInp.focus({ preventScroll: true });
    }
    return;
  }
  if (target?.closest("[data-x]")) {
    e.preventDefault();
    e.stopPropagation();
    closeSettingsNow();
    return;
  }

  if (target?.closest("[data-doom]")) {
    e.preventDefault();
    e.stopPropagation();
    void quitDockApp();
    return;
  }

  if (target?.closest("[data-ap-clr]")) {
    appQuery = "";
    const inp = document.querySelector<HTMLInputElement>("#ap-q");
    if (inp) {
      inp.value = "";
      inp.focus();
    }
    renderAppPickerList();
    return;
  }

  const subBtn = target?.closest<HTMLElement>("[data-subtab]");
  if (subBtn?.dataset.subtab !== undefined) {
    activeSubTab = Number(subBtn.dataset.subtab) || 0;
    if (activeTab === "apps" && activeSubTab === 0) activeFolderId = "";
    settingsSearch = "";
    drawS(true);
    return;
  }

  const tabBtn = target?.closest<HTMLElement>("[data-tab]");
  if (tabBtn?.dataset.tab) {
    activeTab = tabBtn.dataset.tab as SettingsTab;
    activeSubTab = 0;
    settingsSearch = "";
    drawS(true);
    if (activeTab === "apps" && !installedApps.length) {
      void refreshInstalledApps();
    }
    return;
  }

  // Prevent mutating controls from emitting patches built on DEFAULT_SETTINGS before state hydrates
  if (!hasHydratedState) {
    return;
  }

  const mtypeBtn = target?.closest<HTMLElement>("[data-mtype]");
  if (mtypeBtn?.dataset.mtype) {
    macroTypeSelected = mtypeBtn.dataset.mtype as MacroType;
    const prevName = document.querySelector<HTMLInputElement>("#m-name")?.value || "";
    const prevVal = document.querySelector<HTMLInputElement>("#m-val")?.value || "";
    const prevKey = document.querySelector<HTMLInputElement>("#m-key")?.value || "";
    drawS();
    const nEl = document.querySelector<HTMLInputElement>("#m-name");
    const vEl = document.querySelector<HTMLInputElement>("#m-val");
    const kEl = document.querySelector<HTMLInputElement>("#m-key");
    if (nEl) nEl.value = prevName;
    if (vEl) vEl.value = prevVal;
    if (kEl) kEl.value = prevKey;
    return;
  }

  const t = target?.closest<HTMLElement>(
    "[data-l],[data-th],[data-pos],[data-wm],[data-mon],[data-ah],[data-t],[data-nt],[data-sc],[data-sv],[data-rtb],[data-pin],[data-add-custom-path],[data-apps-rescan],[data-sc-vis],[data-sc-del],[data-sc-edit],[data-sc-reset],[data-add-macro],[data-as],[data-admin],[data-doom],[data-prof],[data-lowend],[data-desk-ico],[data-pick],[data-gem-eye],[data-gem-fetch],[data-gem-mdl],[data-gem-test],[data-gem-save],[data-dw-th],[data-dw-pos],[data-dw-col],[data-dw-acc],[data-dw-depth-tg],[data-dw-aimode],[data-dw-fine-rst],[data-dw-refresh-wp],[data-dw-mm],[data-dw-pick-dir],[data-dw-clr-dir],[data-dw-vloop],[data-dw-vmute],[data-dw-next-slide],[data-dw-spause],[data-dw-fps],[data-dw-open-wstudio],[data-dw-custom-apply],[data-dw-custom-edit],[data-dw-custom-del],[data-dw-open-studio],[data-dw-open-playlist],[data-dw-preset-save],[data-dw-preset-clr],[data-dw-mod-tg],[data-dw-mod-val],[data-dock-col],[data-backdrop-mode],[data-ln],[data-snip],[data-exp],[data-imp],[data-ed-go],[data-ed-rst],[data-logs],[data-sreset],[data-upd-chk],[data-upd-go],[data-upd-open],[data-upd-ack],[data-css-save],[data-th-exp],[data-th-imp],[data-fld-add],[data-fld-sel],[data-fld-del],[data-mini-w],[data-mini-mv],[data-isl-test],[data-ra-tg],[data-ra-mv],[data-ra-rst],[data-diag-chk],[data-diag-copy],[data-ram-gc],[data-force-resync]"
  );
  if (!t) return;

  if (t.dataset.miniMv) {
    const [wid, dirStr] = t.dataset.miniMv.split(":");
    const dir = Number(dirStr);
    const cur: DockSettings["miniWidgets"] =
      Array.isArray(S.miniWidgets) && S.miniWidgets.length ? [...S.miniWidgets] : ["clk", "apps", "np"];
    if (!cur.includes("apps")) cur.splice(1, 0, "apps");
    const idx = cur.indexOf(wid as DockSettings["miniWidgets"][number]);
    const swapIdx = idx + dir;
    if (idx >= 0 && swapIdx >= 0 && swapIdx < cur.length) {
      [cur[idx], cur[swapIdx]] = [cur[swapIdx], cur[idx]];
      S.miniWidgets = cur;
      drawS();
      void safeEmit("settings:update", { miniWidgets: cur });
    }
    return;
  }

  if (t.dataset.raTg) {
    const id = t.dataset.raTg as RightActionId;
    const cur = normalizeRightActions(S.rightActions);
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    S.rightActions = next;
    drawS();
    void safeEmit("settings:update", { rightActions: next });
    return;
  }

  if (t.dataset.raMv) {
    const [rawId, rawDelta] = t.dataset.raMv.split(":");
    const id = rawId as RightActionId;
    const delta = Number(rawDelta);
    const cur = normalizeRightActions(S.rightActions);
    const idx = cur.indexOf(id);
    const targetIdx = idx + delta;
    if (idx >= 0 && targetIdx >= 0 && targetIdx < cur.length) {
      [cur[idx], cur[targetIdx]] = [cur[targetIdx], cur[idx]];
      S.rightActions = cur;
      drawS();
      void safeEmit("settings:update", { rightActions: cur });
    }
    return;
  }

  if (t.dataset.raRst) {
    S.rightActions = [...DEFAULT_RIGHT_ACTIONS];
    drawS();
    void safeEmit("settings:update", { rightActions: S.rightActions });
    return;
  }

  if (t.dataset.ramGc) {
    void reclaimIdleMemory().then((n) => {
      showSettingsToast(
        "🧹 Đã dọn RAM cửa sổ ẩn",
        n && n > 0 ? `Đã giải phóng ${n} cửa sổ WebView2 đang ngủ đông` : "Không có cửa sổ ẩn thừa cần giải phóng"
      );
      window.setTimeout(() => {
        void getDiagnosticsReport().then((rep) => {
          if (rep) {
            diagReport = rep;
            if (activeTab === "update") drawS();
          }
        });
      }, 250);
    });
    return;
  }

  if (t.dataset.diagChk) {
    diagCopied = false;
    void getDiagnosticsReport().then((rep) => {
      if (rep) {
        diagReport = rep;
        drawS();
        showSettingsToast("🩺 Đã hoàn tất chẩn đoán", `${rep.osLabel} · WorkArea ${rep.workareaReserved ? "OK" : "chưa giữ chỗ"}`);
      }
    });
    return;
  }

  if (t.dataset.diagCopy && diagReport) {
    const text = JSON.stringify(diagReport, null, 2);
    void setClipboardText(text);
    diagCopied = true;
    drawS();
    showSettingsToast("📋 Đã copy báo cáo chẩn đoán", "Dán trực tiếp vào khung chat khi cần hỗ trợ");
    window.setTimeout(() => {
      diagCopied = false;
      if (activeTab === "update") drawS();
    }, 2200);
    return;
  }

  if (t.dataset.islTest) {
    void safeEmit("island:alert", {
      id: `test_${Date.now()}`,
      title: "🔔 Còn 15 phút báo cáo HĐ 2082426",
      body: "Hạn dự kiến: 16:30 · Bấm để mở NASANI & tự điền form",
      urgency: "warn",
      actionLabel: "⚡ Mở NASANI",
      actionUrl: "https://projects.nasani.vn/ky-thuat/program/list/",
      durationSec: 12,
    });
    return;
  }

  if (t.dataset.miniW) {
    const wid = t.dataset.miniW as DockSettings["miniWidgets"][number];
    const cur: DockSettings["miniWidgets"] = Array.isArray(S.miniWidgets)
      ? [...S.miniWidgets]
      : ["clk", "apps", "np"];
    const next: DockSettings["miniWidgets"] = cur.includes(wid)
      ? cur.filter((id) => id !== wid)
      : [...cur, wid];
    S.miniWidgets = next;
    drawS();
    void safeEmit("settings:update", { miniWidgets: next });
    return;
  }

  if (t.dataset.cssSave) {
    const cssVal = document.querySelector<HTMLTextAreaElement>("#custom-css-inp")?.value || "";
    S.customCss = cssVal;
    applySettingsTheme(S);
    void safeEmit("settings:update", { customCss: cssVal });
    void pushNotification({ title: "🎨 Đã áp dụng Custom CSS", body: "Giao diện Dock đã cập nhật" }, S.pos);
    return;
  }

  if (t.dataset.thExp) {
    const themePack = {
      name: `antiSky-theme-${S.th}`,
      th: S.th,
      lg: S.lg,
      blur: S.blur,
      backdropMode: S.backdropMode || "live",
      dynamicWallpaperAccent: S.dynamicWallpaperAccent,
      adaptiveGlass: S.adaptiveGlass,
      customCss: S.customCss || "",
    };
    const blob = new Blob([JSON.stringify(themePack, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${themePack.name}.theme.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    void pushNotification({ title: "📤 Đã xuất gói Theme", body: `${themePack.name}.theme.json` }, S.pos);
    return;
  }

  if (t.dataset.thImp) {
    const fi = document.createElement("input");
    fi.type = "file";
    fi.accept = ".json";
    fi.onchange = () => {
      const f = fi.files?.[0];
      if (!f) return;
      void f.text().then((txt) => {
        try {
          const parsed = JSON.parse(txt) as Partial<DockSettings>;
          const patch: Partial<DockSettings> = {};
          if (parsed.th) patch.th = parsed.th;
          if (typeof parsed.lg === "boolean") patch.lg = parsed.lg;
          if (typeof parsed.blur === "number") patch.blur = parsed.blur;
          if (parsed.backdropMode === "live" || parsed.backdropMode === "wallpaper" || parsed.backdropMode === "solid")
            patch.backdropMode = parsed.backdropMode;
          if (typeof parsed.dynamicWallpaperAccent === "boolean")
            patch.dynamicWallpaperAccent = parsed.dynamicWallpaperAccent;
          if (typeof parsed.adaptiveGlass === "boolean") patch.adaptiveGlass = parsed.adaptiveGlass;
          if (typeof parsed.customCss === "string") patch.customCss = parsed.customCss;
          Object.assign(S, patch);
          applySettingsTheme(S);
          drawS();
          void safeEmit("settings:update", patch);
          void pushNotification({ title: "📥 Đã nhập gói Theme", body: f.name }, S.pos);
        } catch {
          void pushNotification({ title: "⚠️ Lỗi nhập Theme", body: "File JSON không hợp lệ" }, S.pos);
        }
      });
    };
    fi.click();
    return;
  }

  if (t.dataset.fldAdd) {
    const inp = document.querySelector<HTMLInputElement>("#fld-name");
    const name = (inp?.value || folderDraftName).trim();
    if (!name) {
      inp?.focus();
      void pushNotification({ title: "📁 Nhập tên thư mục", body: "Hãy gõ tên thư mục trước khi bấm Tạo" }, S.pos);
      return;
    }
    const nextFolders = [...(S.appFolders || [])];
    const id = `fld_${Date.now()}`;
    const showNames = document.querySelector<HTMLInputElement>("#fld-new-names")?.checked !== false;
    nextFolders.push({ id, name, showNames, apps: [] });
    S.appFolders = nextFolders;
    activeFolderId = id;
    folderDraftName = "";
    drawS();
    void safeEmit("settings:update", { appFolders: nextFolders });
    void pushNotification({ title: "📁 Đã tạo thư mục", body: `Bấm vào các ứng dụng bên dưới để thêm vào "${name}"` }, S.pos);
    return;
  }

  if (t.dataset.fldNames) {
    const fid = t.dataset.fldNames;
    const nextFolders = (S.appFolders || []).map((f) =>
      f.id === fid ? { ...f, showNames: f.showNames === false } : f
    );
    S.appFolders = nextFolders;
    drawS();
    void safeEmit("settings:update", { appFolders: nextFolders });
    return;
  }

  if (t.dataset.fldSel) {
    activeFolderId = activeFolderId === t.dataset.fldSel ? "" : t.dataset.fldSel;
    drawS();
    return;
  }

  if (t.dataset.fldDel) {
    const nextFolders = (S.appFolders || []).filter((f) => f.id !== t.dataset.fldDel);
    if (activeFolderId === t.dataset.fldDel) activeFolderId = "";
    S.appFolders = nextFolders;
    drawS();
    void safeEmit("settings:update", { appFolders: nextFolders });
    return;
  }

  if (t.dataset.updChk) {
    if (updateChecking) return;
    updateChecking = true;
    updateError = "";
    drawS();
    void checkGithubUpdate(S.githubRepo || "antisky-stack/AntiSky-Dock-Pro-v2")
      .then((res) => {
        updateChecking = false;
        if (res) {
          updateResult = res;
        } else {
          updateError = "Không thể kiểm tra cập nhật (hãy kiểm tra kết nối mạng hoặc repo GitHub).";
        }
        drawS();
      })
      .catch((err) => {
        updateChecking = false;
        updateError = String(err || "Lỗi kiểm tra cập nhật");
        drawS();
      });
    return;
  }

  if (t.dataset.updAck) {
    justUpdatedFrom = null;
    S.lastSeenVersion = APP_VERSION;
    void safeEmit("settings:update", { lastSeenVersion: APP_VERSION });
    drawS();
    return;
  }

  if (t.dataset.updGo && updateResult?.downloadUrl && updateResult?.assetName) {
    if (updateInstalling) return;
    updateInstalling = true;
    updateError = "";
    // Persist the incoming release notes into state.json before restarting so the post-update
    // changelog box displays them immediately on the next boot (even offline!)
    const incomingNotes = (updateResult.notes || "").trim();
    S.lastSeenVersion = APP_VERSION;
    if (incomingNotes) S.lastUpdateNotes = incomingNotes;
    void safeEmit("settings:update", {
      lastSeenVersion: APP_VERSION,
      ...(incomingNotes ? { lastUpdateNotes: incomingNotes } : {}),
    });
    drawS();
    void pushNotification(
      {
        title: "⬇️ Đang tải bản cập nhật",
        body: `Đang tải v${updateResult.latestVersion} từ GitHub, Dock sẽ tự khởi động lại…`,
      },
      S.pos
    );
    void safeEmit("dock:flush-state");
    void installGithubUpdate(updateResult.downloadUrl, updateResult.assetName).catch((err) => {
      updateInstalling = false;
      updateError = String(err || "Cập nhật thất bại");
      drawS();
    });
    return;
  }

  if (t.dataset.updOpen) {
    const url = updateResult?.releaseUrl || `https://github.com/${S.githubRepo || "antisky-stack/AntiSky-Dock-Pro-v2"}/releases`;
    void executeMacro("url", url);
    return;
  }

  if (t.dataset.logs) {
    void openLogsFolder();
    return;
  }

  if (t.dataset.forceResync) {
    void safeEmit("dock:force-resync");
    showSettingsToast("🔄 Đã gửi lệnh đồng bộ lại toàn bộ Dock, AppBar & Widget");
    return;
  }

  if (t.dataset.sreset) {
    void safeEmit("dock:safe-reset");
    return;
  }

  if (t.dataset.edGo) {
    void safeEmit("layout:edit");
    void toggleSettingsWindow(false);
    return;
  }

  if (t.dataset.edRst) {
    void safeEmit("layout:reset");
    return;
  }

  if (t.dataset.as) {
    const next = !autostartOn;
    void setAutostart(next).then((res) => {
      if (typeof res === "boolean") {
        autostartOn = res;
        drawS();
        void pushNotification(
          { title: "🚀 Khởi động cùng Windows", body: res ? "Đã bật tự khởi động" : "Đã tắt tự khởi động" },
          S.pos
        );
      }
    });
    return;
  }

  if (t.dataset.ln) {
    void toggleLauncherWindow(true);
    return;
  }

  if (t.dataset.snip) {
    void toggleSettingsWindow(false).then(() => {
      setTimeout(() => void startScreenshotSnip(), 120);
    });
    return;
  }

  if (t.dataset.pick) {
    void toggleSettingsWindow(false).then(() => {
      setTimeout(() => void startColorPicker(), 120);
    });
    return;
  }

  if (t.dataset.deskIco) {
    void toggleDesktopIcons().then((vis) => {
      desktopIconsOn = vis;
      S.hideDesktopIcons = !vis;
      void safeEmit("settings:update", { hideDesktopIcons: !vis });
      drawS();
      void safeEmit("island:alert", {
        id: `desk_${Date.now()}`,
        title: vis ? "🖥️ Đã hiện lại icon Desktop" : "🖥️ Đã ẩn icon Desktop",
        body: "Phím tắt nhanh: Alt+D · Tự giữ khi khởi động lại",
        urgency: "info",
      });
    });
    return;
  }

  if (t.dataset.lowend) {
    const next = !S.lowEndMode;
    const patch: Partial<DockSettings> = next
      ? { lowEndMode: true, ecoMode: true, audioVisualizer: false, lg: false }
      : { lowEndMode: false, ecoMode: false };
    Object.assign(S, patch);
    applySettingsTheme(S);
    drawS();
    void safeEmit("settings:update", patch);
    void safeEmit("island:alert", {
      id: `le_${Date.now()}`,
      title: next ? "⚡ Đã bật Tối ưu Máy Yếu" : "✨ Đã tắt Tối ưu Máy Yếu",
      body: next ? "Đã tắt WASAPI, hạ FPS & giảm tải GPU/RAM" : "Khôi phục hiệu ứng 60fps tiêu chuẩn",
      urgency: "info",
    });
    return;
  }

  if (t.dataset.prof) {
    const mode = t.dataset.prof as "work" | "game";
    const patch: Partial<DockSettings> =
      mode === "game"
        ? {
            activeProfile: "game",
            preGameDesktopWidget: S.activeProfile === "game" ? S.preGameDesktopWidget : Boolean(S.desktopWidget),
            preGameDynamicIsland: S.activeProfile === "game" ? S.preGameDynamicIsland : Boolean(S.dynamicIsland),
            preGameAudioVisualizer: S.activeProfile === "game" ? S.preGameAudioVisualizer : Boolean(S.audioVisualizer),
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
    Object.assign(S, patch);
    drawS();
    void safeEmit("settings:update", patch);
    void safeEmit("island:alert", {
      id: `prof_${Date.now()}`,
      title: mode === "game" ? "🎮 Đã bật chế độ Chơi game" : "💼 Đã bật chế độ Làm việc",
      body:
        mode === "game"
          ? "Đã tạm tắt Widget & hiệu ứng nền (Alt+G quay lại)"
          : "Đã khôi phục đầy đủ Widget Desktop & Dynamic Island",
      urgency: "info",
    });
    return;
  }

  if (t.dataset.gemEye) {
    const curInp = document.querySelector<HTMLInputElement>("#gem-key");
    if (curInp) geminiKeyDraft = curInp.value;
    const curSys = document.querySelector<HTMLTextAreaElement>("#gem-sys");
    if (curSys) geminiSysDraft = curSys.value;
    showGeminiKey = !showGeminiKey;
    drawS();
    return;
  }

  if (t.dataset.gemFetch) {
    const key = (document.querySelector<HTMLInputElement>("#gem-key")?.value ?? geminiKeyDraft ?? S.geminiApiKey ?? "").trim();
    geminiKeyDraft = key;
    if (!key) {
      geminiTestOk = false;
      geminiTestMsg = "❌ Vui lòng dán Gemini API Key trước khi tải danh sách model.";
      drawS();
      return;
    }
    void fetchGeminiModels(key, false);
    return;
  }

  if (t.dataset.gemMdl) {
    const chosen = t.dataset.gemMdl;
    S.geminiModel = chosen;
    drawS();
    void safeEmit("settings:update", { geminiModel: chosen });
    return;
  }

  if (t.dataset.gemTest) {
    const key = (document.querySelector<HTMLInputElement>("#gem-key")?.value ?? geminiKeyDraft ?? S.geminiApiKey ?? "").trim();
    geminiKeyDraft = key;
    const sysPrompt =
      (document.querySelector<HTMLTextAreaElement>("#gem-sys")?.value ?? geminiSysDraft ?? S.geminiSystemPrompt ?? "").trim() ||
      "Bạn là trợ lý AI trong antiSky Dock. LUÔN trả lời bằng tiếng Việt tự nhiên, ngắn gọn.";
    if (!key) {
      geminiTestOk = false;
      geminiTestMsg = "❌ Vui lòng dán Gemini API Key trước khi kiểm tra.";
      drawS();
      return;
    }
    void (async () => {
      let model = S.geminiModel || "";
      if (!model || !geminiModels.length) {
        const fetched = await fetchGeminiModels(key, true);
        if (fetched.length && (!model || !fetched.includes(model))) {
          model = S.geminiModel || fetched[0];
        }
      }
      if (!model) {
        geminiTestOk = false;
        geminiTestMsg = "❌ Không tìm thấy model khả dụng cho API Key này.";
        drawS();
        return;
      }
      geminiTesting = true;
      geminiTestOk = null;
      geminiTestMsg = `⏳ Đang kết nối thử model ${model}…`;
      drawS();
      try {
        const { reply, ms } = await testGeminiModelConnection(key, model, sysPrompt);
        geminiTesting = false;
        geminiTestOk = true;
        geminiTestMsg = `✅ Thành công (${ms}ms · ${model}): "${reply}"`;
        Object.assign(S, { geminiApiKey: key, geminiModel: model, geminiSystemPrompt: sysPrompt });
        void safeEmit("settings:update", {
          geminiApiKey: key,
          geminiModel: model,
          geminiModelsList: geminiModels.length ? geminiModels : S.geminiModelsList,
          geminiSystemPrompt: sysPrompt,
        });
        drawS();
        void safeEmit("island:alert", {
          id: `gemok_${Date.now()}`,
          title: `✅ Gemini ${model} đã sẵn sàng (${ms}ms)`,
          body: reply.slice(0, 72),
          urgency: "info",
        });
      } catch (err) {
        geminiTesting = false;
        geminiTestOk = false;
        geminiTestMsg = `❌ Kết nối thất bại (${model}): ${err instanceof Error ? err.message : String(err)}`;
        drawS();
      }
    })();
    return;
  }

  if (t.dataset.gemSave) {
    const key = (document.querySelector<HTMLInputElement>("#gem-key")?.value ?? geminiKeyDraft ?? S.geminiApiKey ?? "").trim();
    geminiKeyDraft = key;
    const model = S.geminiModel || (geminiModels[0] || S.geminiModelsList?.[0] || "");
    const sysPrompt =
      (document.querySelector<HTMLTextAreaElement>("#gem-sys")?.value ?? geminiSysDraft ?? S.geminiSystemPrompt ?? "").trim() ||
      "Bạn là trợ lý AI trong antiSky Dock. LUÔN trả lời bằng tiếng Việt tự nhiên, ngắn gọn, súc tích và đi thẳng vào trọng tâm.";
    geminiSysDraft = sysPrompt;
    const patch: Partial<DockSettings> = {
      geminiApiKey: key,
      geminiModel: model,
      geminiModelsList: geminiModels.length ? geminiModels : S.geminiModelsList,
      geminiSystemPrompt: sysPrompt,
    };
    Object.assign(S, patch);
    void safeEmit("settings:update", patch);
    if (key && !geminiModels.length) {
      void fetchGeminiModels(key, false);
    }
    void safeEmit("island:alert", {
      id: `gem_${Date.now()}`,
      title: "🤖 Đã lưu cấu hình Gemini AI",
      body: model ? `Model: ${model} · Bấm Alt+Space để chat ngay` : "Đang tải danh sách model…",
      urgency: "info",
    });
    return;
  }

  if (t.dataset.admin) {
    void restartAsAdmin().then((err) => {
      if (err) {
        void pushNotification({ title: "🔒 Nâng quyền Admin", body: err }, S.pos);
      }
    });
    return;
  }

  if (t.dataset.dwMm) {
    const mode = t.dataset.dwMm === "folder" ? "folder" : "wallpaper";
    S.desktopWidgetMediaMode = mode;
    drawS();
    void safeEmit("settings:update", { desktopWidgetMediaMode: mode });
    return;
  }
  if (t.dataset.dwPickDir !== undefined) {
    const monIdx = Number(t.dataset.dwPickDir) || 0;
    void pickWallpaperFolder().then(async (folder) => {
      if (!folder) return;
      const nextMap: Record<number, string> = { ...(S.desktopWidgetMediaFolders || {}), [monIdx]: folder };
      // Clear stale per-theme preset mediaFolder/selectedMedia across ALL themes so auto-rotate
      // or another theme's old preset NEVER hijacks the newly chosen folder!
      let nextPresets = S.desktopWidgetThemePresets;
      if (nextPresets) {
        const rebuilt: NonNullable<DockSettings["desktopWidgetThemePresets"]> = {};
        for (const [k, v] of Object.entries(nextPresets)) {
          if (!v) continue;
          const cleaned = { ...v };
          delete cleaned.mediaFolder;
          delete cleaned.selectedMedia;
          rebuilt[k as keyof typeof rebuilt] = cleaned;
        }
        nextPresets = rebuilt;
      }
      const patch: Partial<DockSettings> = {
        desktopWidget: true,
        desktopWidgetMediaMode: "folder",
        desktopWidgetMediaFolders: nextMap,
        ...(monIdx === 0 || !S.desktopWidgetMediaFolder ? { desktopWidgetMediaFolder: folder } : {}),
        ...(nextPresets ? { desktopWidgetThemePresets: nextPresets } : {}),
      };
      Object.assign(S, patch);
      drawS();
      void safeEmit("settings:update", patch);
      const found = await listWallpaperFolderMedia(folder);
      window.setTimeout(() => {
        void safeEmit("desktopwidget:wake", {});
        void safeEmit("desktopwidget:refresh-wallpaper", { folder, monIdx, forceFolderMode: true });
      }, 90);
      showSettingsToast(
        found.length > 0 ? `Đã tải ${found.length} ảnh/video từ thư mục mới` : "Thư mục chưa có ảnh/video hỗ trợ",
        folder.length > 44 ? `…${folder.slice(-42)}` : folder
      );
    });
    return;
  }
  if (t.dataset.dwClrDir !== undefined) {
    const monIdx = Number(t.dataset.dwClrDir) || 0;
    const nextMap: Record<number, string> = { ...(S.desktopWidgetMediaFolders || {}) };
    delete nextMap[monIdx];
    const patch: Partial<DockSettings> = {
      desktopWidgetMediaFolders: nextMap,
      ...(monIdx === 0 ? { desktopWidgetMediaFolder: "" } : {}),
    };
    Object.assign(S, patch);
    drawS();
    void safeEmit("settings:update", patch);
    return;
  }
  if (t.dataset.dwVloop !== undefined) {
    const v = Math.max(0, Math.min(10, Number(t.dataset.dwVloop) || 0));
    S.desktopWidgetVideoLoops = v;
    drawS();
    void safeEmit("settings:update", { desktopWidgetVideoLoops: v });
    return;
  }
  if (t.dataset.dwVmute) {
    const next = S.desktopWidgetVideoMuted === false;
    S.desktopWidgetVideoMuted = next;
    drawS();
    void safeEmit("settings:update", { desktopWidgetVideoMuted: next });
    return;
  }
  if (t.dataset.dwNextSlide) {
    const hasAnyFolder = Boolean(
      (S.desktopWidgetMediaFolder || "").trim() ||
        Object.values(S.desktopWidgetMediaFolders || {}).some((v) => Boolean(v && v.trim())) ||
        Object.values(S.desktopWidgetThemePresets || {}).some((p) => Boolean(p?.mediaFolder && p.mediaFolder.trim()))
    );
    if (S.desktopWidgetMediaMode === "folder" && !hasAnyFolder && !S.desktopWidgetAutoRotateTheme) {
      showSettingsToast(
        "📂 Chưa chọn thư mục Ảnh+Video",
        "Hãy bấm '📂 Chọn' ở mục Thư mục Màn 1 phía trên (hoặc bật Tự đổi mẫu đồng hồ)"
      );
      return;
    }
    void safeEmit("desktopwidget:wake", {});
    void safeEmit("desktopwidget:next-slide", {});
    showSettingsToast("⏭️ Đã chuyển sang ảnh / video tiếp theo", "Widget Desktop đang cập nhật nền mới");
    return;
  }
  if (t.dataset.dwSpause) {
    const next = S.desktopWidgetSmartPause === false;
    S.desktopWidgetSmartPause = next;
    drawS();
    void safeEmit("settings:update", { desktopWidgetSmartPause: next });
    return;
  }
  if (t.dataset.dwFps) {
    const fps: 30 | 60 = t.dataset.dwFps === "60" ? 60 : 30;
    S.desktopWidgetFpsCap = fps;
    drawS();
    void safeEmit("settings:update", { desktopWidgetFpsCap: fps });
    return;
  }
  if (t.dataset.dwAimode) {
    const mode =
      t.dataset.dwAimode === "pro"
        ? "pro"
        : t.dataset.dwAimode === "refined"
          ? "refined"
          : "fast";
    S.desktopWidgetDepthAiMode = mode;
    drawS();
    void safeEmit("settings:update", { desktopWidgetDepthAiMode: mode });
    void safeEmit("desktopwidget:depth-updated", { mode });
    return;
  }
  if (t.dataset.dwDepthTg) {
    const curDw = S.desktopWidgetTheme || "aurora";
    const curVal =
      S.desktopWidgetDepthEffect !== undefined
        ? Boolean(S.desktopWidgetDepthEffect)
        : curDw === "depth" || curDw === "frame";
    S.desktopWidgetDepthEffect = !curVal;
    drawS();
    void safeEmit("settings:update", { desktopWidgetDepthEffect: S.desktopWidgetDepthEffect });
    return;
  }
  if (t.dataset.dwFineRst) {
    const patch: Partial<DockSettings> = {
      desktopWidgetScale: 100,
      desktopWidgetTextScale: 100,
      desktopWidgetPosX: 0,
      desktopWidgetPosY: 0,
      desktopWidgetBassScale: 100,
      desktopWidgetBarWidth: 100,
      desktopWidgetOpacity: 100,
      desktopWidgetClockCustomColor: "",
    };
    Object.assign(S, patch);
    drawS();
    void safeEmit("settings:update", patch);
    return;
  }
  if (t.dataset.dwAcc !== undefined) {
    S.desktopWidgetAccent = t.dataset.dwAcc;
    drawS();
    void safeEmit("settings:update", { desktopWidgetAccent: S.desktopWidgetAccent });
    return;
  }
  if (t.dataset.dwRefreshWp) {
    void safeEmit("desktopwidget:wake", {});
    void safeEmit("desktopwidget:refresh-wallpaper", {});
    showSettingsToast("🔄 Đang quét lại nền & thư mục", "Đã gửi lệnh làm mới tới Widget Desktop");
    return;
  }
  if (t.dataset.dwOpenWstudio) {
    openWidgetStudio({
      getSettings: () => S,
      patchSettings: (patch) => {
        Object.assign(S, patch);
        drawS();
        void safeEmit("settings:update", patch);
      },
    });
    return;
  }
  if (t.dataset.dwCustomApply) {
    const target = (S.desktopWidgetCustomThemes || []).find((c) => c.id === t.dataset.dwCustomApply);
    if (target) {
      const patch = buildPatchForCustomTheme(S, target);
      Object.assign(S, patch);
      drawS();
      void safeEmit("settings:update", patch);
      showSettingsToast("⭐ Đã áp dụng Theme riêng", target.name);
    }
    return;
  }
  if (t.dataset.dwCustomEdit) {
    openWidgetStudio(
      {
        getSettings: () => S,
        patchSettings: (patch) => {
          Object.assign(S, patch);
          drawS();
          void safeEmit("settings:update", patch);
        },
      },
      "visualizer",
      t.dataset.dwCustomEdit
    );
    return;
  }
  if (t.dataset.dwCustomDel) {
    const id = t.dataset.dwCustomDel;
    const nextList = (S.desktopWidgetCustomThemes || []).filter((c) => c.id !== id);
    const patch: Partial<DockSettings> = {
      desktopWidgetCustomThemes: nextList,
      ...(S.desktopWidgetActiveCustomId === id ? { desktopWidgetActiveCustomId: "" } : {}),
    };
    Object.assign(S, patch);
    drawS();
    void safeEmit("settings:update", patch);
    return;
  }
  if (t.dataset.dwOpenStudio) {
    openDepthStudio(
      {
        getSettings: () => S,
        patchSettings: (patch) => {
          Object.assign(S, patch);
          drawS();
          void safeEmit("settings:update", patch);
        },
      },
      "depth",
      S.desktopWidgetTheme || "depth"
    );
    return;
  }
  if (t.dataset.dwOpenPlaylist) {
    openDepthStudio(
      {
        getSettings: () => S,
        patchSettings: (patch) => {
          Object.assign(S, patch);
          drawS();
          void safeEmit("settings:update", patch);
        },
      },
      "playlist",
      S.desktopWidgetTheme || "aurora"
    );
    return;
  }
  if (t.dataset.dwPresetSave) {
    const th = S.desktopWidgetTheme || "aurora";
    const existing = S.desktopWidgetThemePresets?.[th] || {};
    const curDepth =
      S.desktopWidgetDepthEffect !== undefined
        ? Boolean(S.desktopWidgetDepthEffect)
        : th === "depth" || th === "frame";
    const nextPresets = {
      ...(S.desktopWidgetThemePresets || {}),
      [th]: {
        ...existing,
        scale: S.desktopWidgetScale ?? 100,
        posX: S.desktopWidgetPosX ?? 0,
        posY: S.desktopWidgetPosY ?? 0,
        opacity: S.desktopWidgetOpacity ?? 100,
        clockColor: S.desktopWidgetClockColor || "auto",
        clockCustomColor: S.desktopWidgetClockCustomColor || "",
        accent: S.desktopWidgetAccent || "",
        depthEffect: curDepth,
        depthTol: S.desktopWidgetDepthTol ?? 8,
      },
    };
    S.desktopWidgetThemePresets = nextPresets;
    drawS();
    void safeEmit("settings:update", { desktopWidgetThemePresets: nextPresets });
    showSettingsToast("💾 Đã lưu cấu hình riêng", `Mẫu ${THEME_LABELS[th] || th}`);
    return;
  }
  if (t.dataset.dwPresetClr) {
    const th = S.desktopWidgetTheme || "aurora";
    const nextPresets = { ...(S.desktopWidgetThemePresets || {}) };
    delete nextPresets[th];
    S.desktopWidgetThemePresets = nextPresets;
    drawS();
    void safeEmit("settings:update", { desktopWidgetThemePresets: nextPresets });
    showSettingsToast("↺ Đã xóa cấu hình riêng", `Mẫu ${THEME_LABELS[th] || th} trở về dùng chung`);
    return;
  }
  if (t.dataset.dwTh) {
    const next = t.dataset.dwTh as NonNullable<DockSettings["desktopWidgetTheme"]>;
    const patch: Partial<DockSettings> = {
      desktopWidgetTheme: next,
      desktopWidgetActiveCustomId: "",
    };
    // When returning from a saved Custom Widget Studio theme back to one of the 16 built-in themes,
    // restore built-in visualizer & music style cleanly so the 16 original themes remain intact!
    if (S.desktopWidgetActiveCustomId) {
      patch.desktopWidgetModules = {
        ...DEFAULT_CLOCK_MODULES,
        ...(S.desktopWidgetModules || {}),
        visualizerStyle: "theme",
        musicStyle: "full",
      };
    }
    Object.assign(S, patch);
    drawS();
    void safeEmit("settings:update", patch);
    return;
  }

  if (t.dataset.dwPos) {
    const next = t.dataset.dwPos as NonNullable<DockSettings["desktopWidgetPos"]>;
    S.desktopWidgetPos = next;
    drawS();
    void safeEmit("settings:update", { desktopWidgetPos: next });
    return;
  }

  if (t.dataset.dwCol) {
    const next = t.dataset.dwCol as NonNullable<DockSettings["desktopWidgetClockColor"]>;
    S.desktopWidgetClockColor = next;
    S.desktopWidgetClockCustomColor = "";
    drawS();
    void safeEmit("settings:update", { desktopWidgetClockColor: next, desktopWidgetClockCustomColor: "" });
    return;
  }

  if (t.dataset.dwModTg) {
    const key = t.dataset.dwModTg as keyof typeof DEFAULT_CLOCK_MODULES;
    const cur = { ...DEFAULT_CLOCK_MODULES, ...(S.desktopWidgetModules || {}) };
    const next = { ...cur, [key]: !cur[key] };
    S.desktopWidgetModules = next;
    drawS();
    void safeEmit("settings:update", { desktopWidgetModules: next });
    return;
  }

  if (t.dataset.dwModVal) {
    const [k, v] = t.dataset.dwModVal.split(":");
    if (k && v) {
      const cur = { ...DEFAULT_CLOCK_MODULES, ...(S.desktopWidgetModules || {}) };
      const next = { ...cur, [k]: v };
      S.desktopWidgetModules = next;
      drawS();
      void safeEmit("settings:update", { desktopWidgetModules: next });
    }
    return;
  }

  if (t.dataset.dockCol !== undefined) {
    const next = t.dataset.dockCol;
    S.dockBgColor = next;
    applySettingsTheme(S);
    drawS();
    void safeEmit("settings:update", { dockBgColor: next });
    return;
  }

  if (t.dataset.backdropMode) {
    const next = t.dataset.backdropMode as NonNullable<DockSettings["backdropMode"]>;
    S.backdropMode = next;
    applySettingsTheme(S);
    drawS();
    void safeEmit("settings:update", { backdropMode: next });
    return;
  }

  if (t.dataset.exp) {
    void exportBackup().then((json) => {
      if (!json) return;
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `antisky-dock-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      void pushNotification({ title: "💾 Đã xuất sao lưu", body: "Đã tải xuống file cấu hình JSON" }, S.pos);
    });
    return;
  }

  if (t.dataset.imp) {
    const fi = document.createElement("input");
    fi.type = "file";
    fi.accept = ".json,application/json";
    fi.onchange = async () => {
      const f = fi.files?.[0];
      if (!f) return;
      const text = await f.text();
      await importBackup(text);
    };
    fi.click();
    return;
  }

  if (t.dataset.addMacro) {
    const name = document.querySelector<HTMLInputElement>("#m-name")?.value.trim() || "";
    const mType = macroTypeSelected;
    const val = document.querySelector<HTMLInputElement>("#m-val")?.value.trim() || "";
    const key = document.querySelector<HTMLInputElement>("#m-key")?.value.trim() || "—";
    if (!name || !val) {
      void pushNotification({ title: "⚠️ Thiếu thông tin", body: "Nhập tên nút và giá trị Macro" }, S.pos);
      return;
    }
    SC_LIST.push({
      label: name,
      combo: key,
      action: `macro:${Date.now()}`,
      hidden: false,
      macroType: mType,
      macroValue: val,
    });
    drawS();
    void safeEmit("shortcuts:update", SC_LIST);
    void pushNotification({ title: "⚡ Đã thêm Macro", body: name }, S.pos);
    return;
  }

  if (t.dataset.scEdit !== undefined) {
    const idx = Number(t.dataset.scEdit);
    recordingShortcutIdx = recordingShortcutIdx === idx ? -1 : idx;
    drawS();
    return;
  }

  if (t.dataset.scReset) {
    recordingShortcutIdx = -1;
    const customMacros = SC_LIST.filter((s) => Boolean(s.macroType));
    SC_LIST = [...INITIAL_SHORTCUTS.map((s) => ({ ...s })), ...customMacros];
    drawS();
    void safeEmit("shortcuts:update", SC_LIST);
    showSettingsToast("↺ Đã khôi phục phím tắt mặc định");
    return;
  }

  if (t.dataset.scVis !== undefined) {
    const idx = Number(t.dataset.scVis);
    if (SC_LIST[idx]) {
      SC_LIST[idx].hidden = !SC_LIST[idx].hidden;
      drawS();
      void safeEmit("shortcuts:update", SC_LIST);
    }
    return;
  }

  if (t.dataset.scDel !== undefined) {
    const idx = Number(t.dataset.scDel);
    if (SC_LIST[idx]) {
      SC_LIST.splice(idx, 1);
      drawS();
      void safeEmit("shortcuts:update", SC_LIST);
    }
    return;
  }

  if (t.dataset.pin !== undefined) {
    const filtered = getFilteredApps();
    const chosen = filtered[Number(t.dataset.pin)];
    if (chosen) {
      if (activeFolderId) {
        const nextFolders = (S.appFolders || []).map((f) => {
          if (f.id !== activeFolderId) return f;
          if (f.apps.some((a) => a.path.toLowerCase() === chosen.path.toLowerCase())) return f;
          return {
            ...f,
            apps: [
              ...f.apps,
              {
                id: chosen.path.toLowerCase(),
                name: chosen.name,
                path: chosen.path,
                iconDataUrl: chosen.iconDataUrl,
              },
            ],
          };
        });
        S.appFolders = nextFolders;
        drawS();
        void safeEmit("settings:update", { appFolders: nextFolders });
        void pushNotification({ title: "📁 Đã thêm vào thư mục", body: chosen.name }, S.pos);
        return;
      }
      const existing = findPinnedMatch(chosen);
      if (existing) {
        void unpinApp(existing.id).then((list) => {
          if (list) pinnedApps = list.filter((a) => a.pinned);
          renderAppPickerList();
        });
        void pushNotification({ title: "📌 Đã bỏ ghim khỏi Dock", body: chosen.name }, S.pos);
      } else {
        void pinApp(chosen.name, chosen.path).then((list) => {
          if (list) pinnedApps = list.filter((a) => a.pinned);
          renderAppPickerList();
        });
        void pushNotification({ title: "📌 Đã ghim lên Dock", body: chosen.name }, S.pos);
      }
    }
    return;
  }

  if (t.dataset.appsRescan) {
    installedApps = [];
    renderAppPickerList();
    void listInstalledApps(true).then((list) => {
      if (list) {
        installedApps = list;
        renderAppPickerList();
        if (S.appFolders?.length) {
          const byPath = new Map(list.map((i) => [i.path.toLowerCase(), i.iconDataUrl]));
          const nextFolders = S.appFolders.map((f) => ({
            ...f,
            apps: f.apps.map((a) => {
              const fresh = byPath.get(a.path.toLowerCase());
              return fresh ? { ...a, iconDataUrl: fresh } : a;
            }),
          }));
          S.appFolders = nextFolders;
          void safeEmit("settings:update", { appFolders: nextFolders });
        }
      }
    });
    return;
  }

  if (t.dataset.addCustomPath) {
    const raw = (document.querySelector<HTMLInputElement>("#custom-path-inp")?.value || "").trim().replace(/^"|"$/g, "");
    if (!raw) return;
    const parts = raw.split(/[\\/]/).filter(Boolean);
    const label = (parts[parts.length - 1] || raw).replace(/\.(exe|lnk|url)$/i, "");
    if (activeFolderId) {
      const nextFolders = (S.appFolders || []).map((f) => {
        if (f.id !== activeFolderId) return f;
        if (f.apps.some((a) => a.path.toLowerCase() === raw.toLowerCase())) return f;
        return {
          ...f,
          apps: [...f.apps, { id: raw.toLowerCase(), name: label, path: raw, iconDataUrl: null }],
        };
      });
      S.appFolders = nextFolders;
      drawS();
      void safeEmit("settings:update", { appFolders: nextFolders });
      void pushNotification({ title: "📁 Đã thêm vào nhóm", body: label }, S.pos);
    } else {
      void pinApp(label, raw);
      void pushNotification({ title: "📌 Đã ghim lên Dock", body: label }, S.pos);
    }
    return;
  }

  if (t.dataset.rtb) {
    void restoreSystemTaskbar();
    return;
  }
  if (t.dataset.sc !== undefined) {
    void safeEmit("scenes:apply", Number(t.dataset.sc));
    return;
  }
  if (t.dataset.sv) {
    void safeEmit("scenes:save");
    return;
  }
  if (t.dataset.nt) {
    void pushNotification({ title: "🔔 Thông báo thử", body: "Dock hoạt động bình thường" }, S.pos);
    return;
  }

  const patch: Partial<DockSettings> = {};
  if (t.dataset.l) {
    patch.layout = t.dataset.l as DockSettings["layout"];
    patch.col = false;
  }
  if (t.dataset.th) {
    patch.th = t.dataset.th as DockSettings["th"];
    // Clear any manual dockBgColor override so the chosen Theme palette is immediately visible
    patch.dockBgColor = "";
    // Auto-enable Liquid Glass sheen when choosing Dark Glass
    if (patch.th === "dark-glass") {
      patch.lg = true;
    }
  }
  if (t.dataset.pos) patch.pos = t.dataset.pos as DockSettings["pos"];
  if (t.dataset.wm) {
    patch.widthMode = t.dataset.wm as DockSettings["widthMode"];
    if (patch.widthMode !== "full" && S.pinnedBar) {
      patch.pinnedBar = false;
    }
  }
  if (t.dataset.mon !== undefined) patch.monitorIndex = Number(t.dataset.mon);
  if (t.dataset.ah) {
    patch.autoHideMode = t.dataset.ah as DockSettings["autoHideMode"];
    patch.auto = patch.autoHideMode !== "off";
  }
  if (t.dataset.t) {
    const key = t.dataset.t as keyof DockSettings;
    (patch as Record<string, unknown>)[key] = !S[key];
  }

  Object.assign(S, patch);
  applySettingsTheme(S);
  drawS();
  void safeEmit("settings:update", patch);
});

cd.addEventListener("input", (e) => {
  const inp = e.target as HTMLInputElement;
  if (inp.id === "set-q") {
    settingsSearch = inp.value;
    const bodyEl = cd.querySelector<HTMLElement>(".set-body");
    if (bodyEl) applySubTabsAndFilter(bodyEl);
    return;
  }
  if (inp.type === "range") {
    syncRangeFills();
  }
  if (inp.id === "dock-bg-col") {
    S.dockBgColor = inp.value;
    applySettingsTheme(S);
    updateLiveStage();
    void safeEmit("settings:update", { dockBgColor: inp.value });
    return;
  }
  if (inp.id === "gem-key") {
    geminiKeyDraft = inp.value;
    if (inp.value.trim().length >= 35 && !geminiLoadingModels && !geminiModels.length) {
      void fetchGeminiModels(inp.value.trim(), false);
    }
    return;
  }
  if (inp.id === "gem-sys") {
    geminiSysDraft = inp.value;
    return;
  }
  if (inp.id === "fld-name") {
    folderDraftName = inp.value;
    return;
  }
  if (inp.id === "ap-q") {
    appQuery = inp.value;
    renderAppPickerList();
    return;
  }
  if (inp.dataset.dwInkPick) {
    S.desktopWidgetClockCustomColor = inp.value;
    void safeEmit("settings:update", { desktopWidgetClockCustomColor: inp.value });
    return;
  }
  if (inp.dataset.dwAccPick) {
    S.desktopWidgetAccent = inp.value;
    void safeEmit("settings:update", { desktopWidgetAccent: inp.value });
    return;
  }
  const r = applyRangeSliderValue(S, inp.dataset.r, inp.value);
  if (!r) return;
  applySettingsTheme(S);
  updateLiveStage();
  void safeEmit("settings:update", { [r]: S[r] });
});

document.addEventListener("keydown", (e) => {
  if (recordingShortcutIdx >= 0 && activeTab === "shortcuts") {
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape") {
      recordingShortcutIdx = -1;
      drawS();
      return;
    }
    if (["Control", "Alt", "Shift", "Meta"].includes(e.key)) {
      return;
    }
    const parts: string[] = [];
    if (e.ctrlKey) parts.push("Ctrl");
    if (e.altKey) parts.push("Alt");
    if (e.shiftKey) parts.push("Shift");
    if (e.metaKey) parts.push("Win");
    if (parts.length === 0) {
      showSettingsToast("⚠️ Phím tắt toàn cục cần kèm Ctrl, Alt hoặc Shift");
      return;
    }
    const k = e.key === " " ? "Space" : e.key.length === 1 ? e.key.toUpperCase() : e.key;
    parts.push(k);
    const combo = parts.join("+");
    const target = SC_LIST[recordingShortcutIdx];
    if (target) {
      target.combo = combo;
      target.hidden = false;
      void safeEmit("shortcuts:update", SC_LIST);
      showSettingsToast(`✅ Đã đổi "${target.label}" → ${combo}`);
    }
    recordingShortcutIdx = -1;
    drawS();
    return;
  }
  if (e.key === "Enter" && (e.target as HTMLElement | null)?.id === "fld-name") {
    e.preventDefault();
    cd.querySelector<HTMLElement>("[data-fld-add]")?.click();
    return;
  }
  if (e.key === "Escape") {
    if (isWidgetStudioOpen()) {
      closeWidgetStudio();
      return;
    }
    if (isDepthStudioOpen()) {
      closeDepthStudio();
      return;
    }
    closeSettingsNow();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f" && activeTab === "apps") {
    e.preventDefault();
    const inp = document.querySelector<HTMLInputElement>("#ap-q");
    inp?.focus();
    inp?.select();
  }
});

cd.addEventListener(
  "pointerdown",
  (e) => {
    const el = (e.target as HTMLElement | null)?.closest<HTMLElement>("input, textarea, select");
    if (el) {
      isInteractingInput = true;
    }
  },
  { capture: true }
);

window.addEventListener("pointerup", () => {
  if (isInteractingInput) {
    window.setTimeout(() => {
      isInteractingInput = false;
    }, 180);
  }
});

let hasHydratedState = false;
let hasSyncedSettings = false;
let settingsReadySent = false;

function markSettingsReady(): void {
  if (settingsReadySent) return;
  settingsReadySent = true;
  window.requestAnimationFrame(() => void safeInvoke("show_settings_ready"));
}

const settingsSyncListenerReady = safeListen<DockSettings>("settings:sync", (next) => {
  hasHydratedState = true;
  hasSyncedSettings = true;
  const prevFoldersSig = JSON.stringify(S.appFolders || []);
  const nextFoldersSig = JSON.stringify(next.appFolders || []);
  S = { ...next };
  applySettingsTheme(S);
  // Detect first boot after a version update -> show "What's Fixed" banner in the Update tab!
  if (!S.lastSeenVersion) {
    S.lastSeenVersion = APP_VERSION;
    void safeEmit("settings:update", { lastSeenVersion: APP_VERSION });
  } else if (S.lastSeenVersion !== APP_VERSION) {
    justUpdatedFrom = S.lastSeenVersion;
    if (!autoSwitchedToUpdateOnce) {
      autoSwitchedToUpdateOnce = true;
      activeTab = "update";
    }
  }
  const activeTag = document.activeElement?.tagName;
  if (isInteractingInput || activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT") {
    markSettingsReady();
    return;
  }
  // Never tear down and rebuild the Apps tab DOM while user is on it unless appFolders actually changed
  if (activeTab === "apps" && prevFoldersSig === nextFoldersSig) {
    markSettingsReady();
    return;
  }
  drawS();
  markSettingsReady();
});

void safeListen<DockAppEntry[]>("apps:sync", (list) => {
  if (Array.isArray(list)) {
    pinnedApps = list.filter((a) => a.pinned);
    if (activeTab === "apps") renderAppPickerList();
  }
});

void safeListen<ShortcutItem[]>("shortcuts:sync", (list) => {
  SC_LIST = list;
  if (activeTab === "shortcuts") drawS();
});

void safeListen("settings:focus-shortcuts", () => {
  activeTab = "shortcuts";
  drawS();
  document.querySelector<HTMLInputElement>("#m-name")?.focus();
});

void safeListen("settings:focus-apps", () => {
  activeTab = "apps";
  drawS();
  void refreshPinnedApps();
  if (!installedApps.length) void refreshInstalledApps();
});

void safeListen<string>("update:progress", (stage) => {
  if (stage) {
    updateProgressText = stage;
    if (activeTab === "update") drawS();
  }
});

void safeListen<boolean>("desktop-icons:changed", (vis) => {
  if (typeof vis === "boolean") {
    desktopIconsOn = vis;
    S.hideDesktopIcons = !vis;
    if (activeTab === "system") drawS();
  }
});

void safeListen<{ title: string; body: string }>("notifications:push", (payload) => {
  if (!payload?.title) return;
  if (!S.dynamicIsland || S.dynamicIslandReportsOnly) {
    showSettingsToast(payload.title, payload.body || "");
  }
});

void safeListen<DepthStatusInfo>("desktopwidget:depth-status", (st) => {
  if (!st || !st.label) return;
  depthStatus = st;
  if (activeTab === "widget") drawS();
});

async function bootSettingsWindow(): Promise<void> {
  // 1. Hydrate directly from disk `state.json` FIRST so even after idle auto-destroy,
  //    Settings NEVER flashes or gets stuck on DEFAULT_SETTINGS (all switches OFF)!
  try {
    const persisted = await loadAppState();
    if (persisted?.settings && !hasSyncedSettings) {
      hasHydratedState = true;
      S = migrateSettings(persisted.settings);
      applySettingsTheme(S);
      if (Array.isArray(persisted.shortcuts)) {
        SC_LIST = persisted.shortcuts;
      }
      drawS();
      markSettingsReady();
    }
  } catch {
    // ignore and rely on live dock sync below
  }

  // 2. Wait until `settings:sync` listener is ACTUALLY registered before emitting `settings:request`
  //    (prevents race where Dock replies in <2ms before Tauri IPC finishes registering the listener!)
  await settingsSyncListenerReady;
  void safeEmit("settings:request");
  void safeEmit("desktopwidget:depth-status-request");

  // 3. Safety retries in case Dock was busy during first request; never flash DEFAULT_SETTINGS at 260ms
  window.setTimeout(() => {
    if (!hasSyncedSettings) void safeEmit("settings:request");
  }, 220);
  window.setTimeout(() => {
    if (!hasSyncedSettings) void safeEmit("settings:request");
  }, 650);
  window.setTimeout(() => {
    if (!hasSyncedSettings) void safeEmit("settings:request");
    markSettingsReady();
  }, 1100);
}

drawS();
void bootSettingsWindow();
void refreshMonitors();
void refreshAutostart();
void refreshPinnedApps();
