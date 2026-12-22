import "../../styles/tokens.css";
import "../../styles/popups.css";
import "../../styles/settings-pro.css";

import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  applyThemeTokens,
  DEFAULT_RIGHT_ACTIONS,
  DEFAULT_SETTINGS,
  esc,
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
  openLogsFolder,
  pinApp,
  pushNotification,
  quitDockApp,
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
import { APP_VERSION, NAV_TABS, TAB_COLORS, type SettingsTab } from "./ui-helpers";
import { renderAppearanceTab } from "./tabs/appearance";
import { renderWidgetTab } from "./tabs/widget";
import { renderHorizTab } from "./tabs/horiz";
import { renderSystemTab } from "./tabs/system";
import { renderShortcutsTab } from "./tabs/shortcuts";
import { renderAppsTab } from "./tabs/apps";

const cd = document.querySelector<HTMLElement>("#cd")!;
let S: DockSettings = { ...DEFAULT_SETTINGS };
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
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error?.message || `HTTP ${res.status}`);
    }
    const rawList: Array<{ name?: string; supportedGenerationMethods?: string[] }> = Array.isArray(data?.models)
      ? data.models
      : [];
    const usable = rawList
      .filter(
        (m) =>
          typeof m.name === "string" &&
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes("generateContent") &&
          m.name.toLowerCase().includes("gemini")
      )
      .map((m) => m.name!.replace(/^models\//, ""))
      .filter((id) => !id.includes("embedding") && !id.includes("aqa") && !id.includes("imagen"))
      .sort((a, b) => b.localeCompare(a));

    geminiModels = usable;
    geminiLoadingModels = false;
    if (usable.length) {
      if (!S.geminiModel || !usable.includes(S.geminiModel)) {
        const preferred =
          usable.find((id) => id.includes("flash-lite")) ||
          usable.find((id) => id.includes("flash")) ||
          usable[0];
        S.geminiModel = preferred;
      }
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
let toastTimer = 0;

function showSettingsToast(title: string, body = ""): void {
  let el = document.getElementById("sp-toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "sp-toast";
    el.style.cssText =
      "position:fixed;left:50%;bottom:18px;transform:translateX(-50%) translateY(8px);z-index:99999;" +
      "max-width:440px;padding:9px 16px;border-radius:14px;background:rgba(15,20,30,0.94);" +
      "border:1px solid rgba(143,216,255,0.35);color:#f4f7ff;font:500 12.5px/1.35 'Segoe UI',system-ui,sans-serif;" +
      "box-shadow:0 12px 32px rgba(0,0,0,0.55);opacity:0;pointer-events:none;transition:opacity .2s ease,transform .2s ease;";
    document.body.appendChild(el);
  }
  el.innerHTML = `<b style="display:block;color:#8fd8ff">${esc(title)}</b>${body ? `<span style="opacity:.85;font-size:11.5px">${esc(body)}</span>` : ""}`;
  requestAnimationFrame(() => {
    if (!el) return;
    el.style.opacity = "1";
    el.style.transform = "translateX(-50%) translateY(0)";
  });
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    if (!el) return;
    el.style.opacity = "0";
    el.style.transform = "translateX(-50%) translateY(8px)";
  }, 3400);
}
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
    if (activeTab === "system") drawS();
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
      return renderWidgetTab(S);
    case "horiz":
      return renderHorizTab(S);
    case "system":
      return renderSystemTab({
        S,
        monitors,
        autostartOn,
        runningAsAdmin,
        desktopIconsOn,
        showGeminiKey,
        geminiKeyDraft,
        geminiSysDraft,
        geminiModels,
        geminiLoadingModels,
        geminiTesting,
        geminiTestMsg,
        geminiTestOk,
        updateChecking,
        updateInstalling,
        updateProgressText,
        updateResult,
        updateError,
        diagReport,
        diagCopied,
      });
    case "shortcuts":
      return renderShortcutsTab(SC_LIST, macroTypeSelected);
    case "apps":
      return renderAppsTab(S, activeFolderId, folderDraftName, appQuery);
  }
}

function drawS(resetScroll = false): void {
  const visibleTabs = NAV_TABS;
  const prevScroll = resetScroll ? 0 : (cd.querySelector<HTMLElement>(".set-body")?.scrollTop ?? 0);
  cd.innerHTML =
    `<div class="set-head" id="drag-head">` +
    `<span class="sp-logo"><svg viewBox="0 0 24 24"><path d="M3 15h18v4H3zM7 9h10v3H7z"/></svg></span>` +
    `<strong>Cài đặt antiSky Dock</strong><span class="sp-bdg">PRO</span>` +
    `<span class="sp-ver">v${esc(updateResult?.currentVersion || APP_VERSION)}</span>` +
    `<button class="set-x" data-x="1" title="Đóng"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>` +
    `</div>` +
    `<div class="set-main">` +
    `<aside class="set-nav">` +
    visibleTabs
      .map(
        ([id, ico, label]) =>
          `<button class="set-tab${activeTab === id ? " on" : ""}" data-tab="${id}"><span class="sp-ic" style="--c:${TAB_COLORS[id]}">${ico}</span><span>${label}</span></button>`
      )
      .join("") +
    `<button type="button" class="sp-doom-btn" data-doom="1" title="Đóng và tắt hoàn toàn antiSky Dock">☠ Dr. Doom</button>` +
    `<div class="sp-ft">ⓘ Thay đổi được lưu tự động</div>` +
    `</aside>` +
    `<div class="set-body">${renderTabBody()}</div>` +
    `</div>`;

  const nextBody = cd.querySelector<HTMLElement>(".set-body");
  if (nextBody && prevScroll > 0) {
    nextBody.scrollTop = prevScroll;
  }

  if (activeTab === "apps") {
    renderAppPickerList();
    const fldInp = document.querySelector<HTMLInputElement>("#fld-name");
    if (fldInp) {
      fldInp.value = folderDraftName;
    }
  }
}

cd.addEventListener("mousedown", (e) => {
  const target = e.target as HTMLElement | null;
  if (target?.closest("#drag-head") && !target.closest("[data-x]") && isTauri()) {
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
    void toggleSettingsWindow(false);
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

  const tabBtn = target?.closest<HTMLElement>("[data-tab]");
  if (tabBtn?.dataset.tab) {
    activeTab = tabBtn.dataset.tab as SettingsTab;
    drawS(true);
    if (activeTab === "apps" && !installedApps.length) {
      void refreshInstalledApps();
    }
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
    "[data-l],[data-th],[data-pos],[data-wm],[data-mon],[data-ah],[data-t],[data-nt],[data-sc],[data-sv],[data-rtb],[data-pin],[data-add-custom-path],[data-apps-rescan],[data-sc-vis],[data-sc-del],[data-add-macro],[data-as],[data-admin],[data-doom],[data-prof],[data-lowend],[data-desk-ico],[data-pick],[data-gem-eye],[data-gem-fetch],[data-gem-mdl],[data-gem-test],[data-gem-save],[data-dw-th],[data-dw-pos],[data-dw-col],[data-dw-acc],[data-dw-depth-tg],[data-dw-fine-rst],[data-dw-refresh-wp],[data-dock-col],[data-ln],[data-snip],[data-exp],[data-imp],[data-ed-go],[data-ed-rst],[data-logs],[data-sreset],[data-upd-chk],[data-upd-go],[data-upd-open],[data-css-save],[data-th-exp],[data-th-imp],[data-fld-add],[data-fld-sel],[data-fld-del],[data-mini-w],[data-mini-mv],[data-isl-test],[data-ra-tg],[data-ra-mv],[data-ra-rst],[data-diag-chk],[data-diag-copy]"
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
      if (activeTab === "system") drawS();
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
    applyThemeTokens(S);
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
          if (typeof parsed.dynamicWallpaperAccent === "boolean")
            patch.dynamicWallpaperAccent = parsed.dynamicWallpaperAccent;
          if (typeof parsed.adaptiveGlass === "boolean") patch.adaptiveGlass = parsed.adaptiveGlass;
          if (typeof parsed.customCss === "string") patch.customCss = parsed.customCss;
          Object.assign(S, patch);
          applyThemeTokens(S);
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

  if (t.dataset.updGo && updateResult?.downloadUrl && updateResult?.assetName) {
    if (updateInstalling) return;
    updateInstalling = true;
    updateError = "";
    drawS();
    void pushNotification(
      {
        title: "⬇️ Đang tải bản cập nhật",
        body: `Đang tải v${updateResult.latestVersion} từ GitHub, Dock sẽ tự khởi động lại…`,
      },
      S.pos
    );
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
      drawS();
      void safeEmit("island:alert", {
        id: `desk_${Date.now()}`,
        title: vis ? "🖥️ Đã hiện lại icon Desktop" : "🖥️ Đã ẩn icon Desktop",
        body: "Phím tắt nhanh: Alt+D",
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
    applyThemeTokens(S);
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
      const t0 = performance.now();
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              system_instruction: { parts: [{ text: sysPrompt }] },
              contents: [{ role: "user", parts: [{ text: "Chào bạn, hãy xác nhận kết nối thành công trong 1 câu ngắn." }] }],
              generationConfig: { maxOutputTokens: 80, temperature: 0.3 },
            }),
          }
        );
        const data = await res.json().catch(() => ({}));
        const ms = Math.round(performance.now() - t0);
        if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
        const reply =
          data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || "").join("")?.trim() ||
          "Kết nối thành công!";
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

  if (t.dataset.doom) {
    void quitDockApp();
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
    void safeEmit("desktopwidget:refresh-wallpaper", {});
    return;
  }
  if (t.dataset.dwTh) {
    const next = t.dataset.dwTh as NonNullable<DockSettings["desktopWidgetTheme"]>;
    S.desktopWidgetTheme = next;
    drawS();
    void safeEmit("settings:update", { desktopWidgetTheme: next });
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

  if (t.dataset.dockCol !== undefined) {
    const next = t.dataset.dockCol;
    S.dockBgColor = next;
    applyThemeTokens(S);
    drawS();
    void safeEmit("settings:update", { dockBgColor: next });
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
  applyThemeTokens(S);
  drawS();
  void safeEmit("settings:update", patch);
});

cd.addEventListener("input", (e) => {
  const inp = e.target as HTMLInputElement;
  if (inp.id === "dock-bg-col") {
    S.dockBgColor = inp.value;
    applyThemeTokens(S);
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
  const r = inp.dataset.r as
    | "size"
    | "dockPad"
    | "iconPad"
    | "dockOffset"
    | "iconRadius"
    | "mag"
    | "blur"
    | "autoHideDelay"
    | "verticalWidth"
    | "rowHeight"
    | "dockOpacity"
    | "desktopWidgetScale"
    | "desktopWidgetTextScale"
    | "desktopWidgetPosX"
    | "desktopWidgetPosY"
    | "desktopWidgetBassScale"
    | "desktopWidgetBarWidth"
    | "desktopWidgetOpacity"
    | "desktopWidgetDepthTol"
    | "desktopWidgetDepthX"
    | "desktopWidgetDepthY"
    | undefined;
  if (!r) return;
  const val = Number(inp.value);
  S[r] = val;
  if (r === "size") {
    const l1 = document.querySelector("#l1");
    if (l1) l1.textContent = `${S.size}px`;
  } else if (r === "dockOpacity") {
    const l14 = document.querySelector("#l14");
    if (l14) l14.textContent = `${val}%`;
  } else if (r === "iconPad") {
    const l15 = document.querySelector("#l15");
    if (l15) l15.textContent = `${val}px`;
  } else if (r === "dockPad") {
    const l10 = document.querySelector("#l10");
    if (l10) l10.textContent = `${val}px`;
  } else if (r === "dockOffset") {
    const l11 = document.querySelector("#l11");
    if (l11) l11.textContent = `${val}px`;
  } else if (r === "iconRadius") {
    const l9 = document.querySelector("#l9");
    if (l9) l9.textContent = `${S.iconRadius}%`;
  } else if (r === "mag") {
    const l2 = document.querySelector("#l2");
    if (l2) l2.textContent = `${S.mag.toFixed(2)}x`;
  } else if (r === "blur") {
    const l3 = document.querySelector("#l3");
    if (l3) l3.textContent = `${S.blur}px`;
  } else if (r === "autoHideDelay") {
    const l4 = document.querySelector("#l4");
    if (l4) l4.textContent = `${S.autoHideDelay}s`;
  } else if (r === "verticalWidth") {
    const l7 = document.querySelector("#l7");
    if (l7) l7.textContent = `${S.verticalWidth}px`;
  } else if (r === "rowHeight") {
    const l8 = document.querySelector("#l8");
    if (l8) l8.textContent = `${S.rowHeight}px`;
  } else if (r === "desktopWidgetScale") {
    const l12 = document.querySelector("#l12");
    if (l12) l12.textContent = `${val}%`;
    const l14 = document.querySelector("#l14");
    if (l14) l14.textContent = `${val}%`;
  } else if (r === "desktopWidgetTextScale") {
    const l19 = document.querySelector("#l19");
    if (l19) l19.textContent = `${val}%`;
  } else if (r === "desktopWidgetPosX") {
    const l20 = document.querySelector("#l20");
    if (l20) l20.textContent = `${val}%`;
  } else if (r === "desktopWidgetPosY") {
    const l21 = document.querySelector("#l21");
    if (l21) l21.textContent = `${val}%`;
  } else if (r === "desktopWidgetBassScale") {
    const l22 = document.querySelector("#l22");
    if (l22) l22.textContent = `${val}%`;
  } else if (r === "desktopWidgetBarWidth") {
    const l23 = document.querySelector("#l23");
    if (l23) l23.textContent = `${val}%`;
  } else if (r === "desktopWidgetOpacity") {
    const l13 = document.querySelector("#l13");
    if (l13) l13.textContent = `${val}%`;
  } else if (r === "desktopWidgetDepthTol") {
    const l16 = document.querySelector("#l16");
    if (l16) l16.textContent = `${val}`;
  } else if (r === "desktopWidgetDepthX") {
    const l17 = document.querySelector("#l17");
    if (l17) l17.textContent = `${val}%`;
  } else if (r === "desktopWidgetDepthY") {
    const l18 = document.querySelector("#l18");
    if (l18) l18.textContent = `${val}%`;
  }
  applyThemeTokens(S);
  void safeEmit("settings:update", { [r]: val });
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.target as HTMLElement | null)?.id === "fld-name") {
    e.preventDefault();
    cd.querySelector<HTMLElement>("[data-fld-add]")?.click();
    return;
  }
  if (e.key === "Escape") {
    void toggleSettingsWindow(false);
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

void safeListen<DockSettings>("settings:sync", (next) => {
  const prevFoldersSig = JSON.stringify(S.appFolders || []);
  const nextFoldersSig = JSON.stringify(next.appFolders || []);
  S = { ...next };
  applyThemeTokens(S);
  const activeTag = document.activeElement?.tagName;
  if (isInteractingInput || activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT") {
    return;
  }
  // Never tear down and rebuild the Apps tab DOM while user is on it unless appFolders actually changed
  if (activeTab === "apps" && prevFoldersSig === nextFoldersSig) {
    return;
  }
  drawS();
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
    if (activeTab === "system") drawS();
  }
});

void safeListen<{ title: string; body: string }>("notifications:push", (payload) => {
  if (!payload?.title) return;
  if (!S.dynamicIsland || S.dynamicIslandReportsOnly) {
    showSettingsToast(payload.title, payload.body || "");
  }
});

drawS();
window.requestAnimationFrame(() => void safeInvoke("show_settings_ready"));
void refreshMonitors();
void refreshAutostart();
void refreshPinnedApps();
void safeEmit("settings:request");
