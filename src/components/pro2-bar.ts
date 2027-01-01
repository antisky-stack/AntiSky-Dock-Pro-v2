import {
  esc,
  normalizeRightActions,
  type AntigravityQuotaPayload,
  type AudioState,
  type DockAppEntry,
  type MediaState,
  type RightActionId,
  type SystemStatus,
  type TabItem,
  type WeatherForecastPayload,
} from "../core/state";
import { SpringValue } from "../core/spring";
import type { AppStore } from "../core/store";
import {
  activateApp,
  broadcastSettings,
  cycleOpenWindows,
  getAntigravityQuota,
  getAudioState,
  hideTabPreview,
  invokeSystrayIcon,
  isTauri,
  listSystrayIconsInline,
  mediaControl,
  minimizeAppWindow,
  openNotificationCenter,
  openRecycleBin,
  openTaskManager,
  pushNotification,
  reorderPinnedApps,
  safeEmit,
  safeInvoke,
  safeListen,
  setDockHitRegions,
  setMasterVolume,
  showAppContextPopup,
  showFolderPopupWindow,
  showMediaPopupWindow,
  showMultiWindowPreview,
  showNotificationsPopupWindow,
  showQuickSettingsPopupWindow,
  showSystrayPopupWindow,
  showVolumePopupWindow,
  showAgyQuotaPopupWindow,
  showWeatherPopupWindow,
  showWindowPreview,
  switchInputLanguage,
  toggleCalendarWindow,
  toggleSettingsWindow,
  toggleShowDesktopSmart,
  type TrayIconEntry,
} from "../core/tauri-bridge";
import { formatCountdownVi, mergeWithManualQuota } from "../windows/contextmenu/agy-view";

function wmoToEn(code: number): [string, string] {
  if (code === 0) return ["☀️", "clear"];
  if (code <= 2) return ["⛅", "partly cloudy"];
  if (code === 3) return ["☁️", "cloudy"];
  if (code <= 48) return ["🌫️", "foggy"];
  if (code <= 67) return ["🌦️", "rainy"];
  if (code <= 82) return ["🌧️", "showers"];
  return ["⛈️", "storm"];
}

const MEDIA_SVG = {
  prev: '<svg viewBox="0 0 24 24"><path d="M6 5h2v14H6zM20 5v14L9 12z"/></svg>',
  next: '<svg viewBox="0 0 24 24"><path d="M16 5h2v14h-2zM4 5v14l11-7z"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M7 4v16l13-8z"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>',
};

const TRASH_SVG =
  '<svg viewBox="0 0 36 36" style="filter:drop-shadow(0 3px 6px rgba(0,0,0,0.4))">' +
  '<defs><linearGradient id="trG" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#8ec5fc"/><stop offset="100%" stop-color="#3b5268"/></linearGradient></defs>' +
  '<rect x="6" y="7" width="24" height="24" rx="7" fill="rgba(255,255,255,0.12)" stroke="rgba(255,255,255,0.28)" stroke-width="1"/>' +
  '<path d="M12 13h12M15 13v-1.5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1V13M13.5 13l.8 12.2a1.4 1.4 0 0 0 1.4 1.3h4.6a1.4 1.4 0 0 0 1.4-1.3L22.5 13" fill="url(#trG)" fill-opacity="0.35" stroke="#d8e6f8" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>' +
  '<path d="M16.5 16.5v6.5M19.5 16.5v6.5" stroke="#d8e6f8" stroke-width="1.3" stroke-linecap="round"/></svg>';

const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const RIGHT_ACTION_HTML: Record<RightActionId, string> = {
  notif:
    `<button type="button" class="pro2-icon-btn" data-p2="notif" title="Thông báo Windows">` +
    `<svg viewBox="0 0 24 24"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg></button>`,
  qs:
    `<button type="button" class="pro2-icon-btn" data-p2="qs" title="Quick Settings">` +
    `<svg viewBox="0 0 24 24"><line x1="4" y1="8" x2="20" y2="8"/><circle cx="9" cy="8" r="2.2" fill="currentColor"/><line x1="4" y1="16" x2="20" y2="16"/><circle cx="15" cy="16" r="2.2" fill="currentColor"/></svg></button>`,
  taskmgr:
    `<button type="button" class="pro2-icon-btn" data-p2="taskmgr" title="Task Manager">` +
    `<svg viewBox="0 0 24 24"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg></button>`,
  settings:
    `<button type="button" class="pro2-icon-btn" data-p2="settings" title="antiSky dock pro 2 Settings">` +
    `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg></button>`,
};

export class Pro2Bar {
  private apps: DockAppEntry[] = [];
  private media: MediaState | null = null;
  private tabs: TabItem[] = [];
  private status: SystemStatus = { online: true, layout: "VIE" };
  private audio: AudioState = { volume: 50, muted: false };
  private brightness = 100;
  private trayIcons: TrayIconEntry[] = [];
  private weather: WeatherForecastPayload = {
    city: "TP. Hồ Chí Minh",
    temp: 31,
    condition: "partly cloudy",
    icon: "⛅",
    high: 33,
    low: 25,
    humidity: 72,
    wind: 11,
    hourly: [
      { label: "Today", icon: "⛅", temp: 31 },
      { label: "13", icon: "⛅", temp: 32 },
      { label: "14", icon: "⛅", temp: 33 },
      { label: "15", icon: "🌦️", temp: 31 },
      { label: "16", icon: "🌦️", temp: 29 },
      { label: "17", icon: "☁️", temp: 28 },
    ],
  };

  private leftPill!: HTMLElement;
  private centerPill!: HTMLElement;
  private rightPill!: HTMLElement;
  private tipEl!: HTMLElement;
  private clockTimeEl!: HTMLElement;
  private clockDateEl!: HTMLElement;
  private volBtn!: HTMLElement;
  private trayInlineEl!: HTMLElement;
  private rightActionsEl!: HTMLElement;
  private rightActionsSep!: HTMLElement;
  private lastRightActionsSig = "";
  private sysStats: { cpu: number; ram: number } | null = null;
  private lastLeftWxOn = true;
  private lastLeftSysOn = false;
  private agyQuota: AntigravityQuotaPayload | null = null;
  private lastLeftAgyOn = false;
  private magRaf = 0;
  private iconSprings = new WeakMap<
    HTMLElement,
    { scale: SpringValue; lift: SpringValue; margin: SpringValue }
  >();
  private springRaf = 0;
  private springLastTs = 0;
  private hitRegionTimer = 0;
  private lastHitSig = "";
  private isCenterHovered = false;
  private pinnedHoverX: number | null = null;
  private shrinkRgnTimer = 0;
  private activePreviewIdx: number | null = null;
  private morphingUntil = 0;
  private morphTimer = 0;
  private centerHoverWatchdog = 0;
  private previewTimer = 0;
  private previewHideTimer = 0;
  private previewHovered = false;
  private previewHwnd: number | null = null;
  private openPopupKey: string | null = null;
  private lastClosedPopup: { key: string; at: number } | null = null;
  private multiCycle = new Map<
    string,
    { order: number[]; phase: "open" | "close"; idx: number; lastAt: number }
  >();
  private lastWheelSwitchAt = 0;
  private wheelIdxByApp = new Map<string, number>();
  private dragReorder: {
    pointerId: number;
    fromIdx: number;
    startX: number;
    active: boolean;
  } | null = null;
  private suppressAppClick = false;
  private flashingHwnds = new Set<number>();
  private launchingAppIds = new Set<string>();

  constructor(
    private readonly root: HTMLElement,
    private readonly store: AppStore,
    private readonly onAppActivated: () => void
  ) {
    this.mount();
    this.bindEvents();
    void this.fetchWeather();
    void this.refreshInlineTray();
    window.setInterval(() => this.updateClock(), 1000);
    window.setInterval(() => {
      if (!this.store.settings.off) void this.refreshInlineTray();
    }, 30_000);
    window.setInterval(() => {
      if (!this.store.settings.off && this.store.settings.dockShowAgyQuota) {
        void this.refreshAgyQuota();
      }
    }, 300_000);
    window.setInterval(() => {
      if (!this.store.settings.off && this.store.settings.dockShowAgyQuota) {
        this.renderLeftPill();
      }
    }, 60_000);
    void safeListen<AntigravityQuotaPayload>("agy:quota-updated", (q) => {
      if (q) {
        this.agyQuota = q;
        this.renderLeftPill();
      }
    });
    void safeListen<string[]>("systray:pins-changed", () => void this.refreshInlineTray());
    void safeListen("systray:changed", () => void this.refreshInlineTray());
    void safeListen<TabItem[]>("tabs:sync", (list) => {
      if (Array.isArray(list)) {
        this.tabs = list;
        if (this.media?.hasSession) this.renderLeftPill();
      }
    });
    void safeListen<{ tabs?: TabItem[] }>("browser:tabs", (p) => {
      if (Array.isArray(p.tabs)) {
        this.tabs = p.tabs;
        if (this.media?.hasSession) this.renderLeftPill();
      }
    });
    void safeListen<boolean>("preview:hovered", (hovered) => {
      this.previewHovered = Boolean(hovered);
      if (this.previewHovered) {
        window.clearTimeout(this.previewHideTimer);
      } else {
        this.scheduleHidePreview(160);
      }
    });
    void safeListen<{ label: string; open: boolean }>("popup:visibility", ({ label, open }) => {
      if (!open && label === "preview") {
        this.previewHwnd = null;
        this.previewHovered = false;
        this.setPreviewHighlight(null);
        if (!this.centerPill.matches(":hover") && !this.isHoverHeldByOverlay()) {
          this.resetCenterHover(true);
        }
        return;
      }
      if (!open && this.openPopupKey) {
        if (
          (label === "calendar" && this.openPopupKey === "cal") ||
          (label === "contextmenu" && this.openPopupKey !== "cal")
        ) {
          this.lastClosedPopup = { key: this.openPopupKey, at: Date.now() };
          this.openPopupKey = null;
          this.setPreviewHighlight(null);
          if (!this.centerPill.matches(":hover") && !this.isHoverHeldByOverlay()) {
            this.resetCenterHover(true);
          }
        }
      }
    });
    void safeListen("window:switched", () => {
      this.resetCenterHover();
    });
    void safeListen<number>("app:flash", (hwnd) => {
      if (typeof hwnd === "number" && hwnd !== 0 && !this.flashingHwnds.has(hwnd)) {
        this.flashingHwnds.add(hwnd);
        this.renderCenterPill();
      }
    });
    void safeListen<number>("app:flash-clear", (hwnd) => {
      if (typeof hwnd === "number" && this.flashingHwnds.delete(hwnd)) {
        this.renderCenterPill();
      }
    });
    window.addEventListener("blur", () => {
      this.resetCenterHover();
    });
    document.addEventListener("mouseleave", () => {
      this.resetCenterHover();
    });
    void safeListen("dock:toggle-video-card", () => {
      const r = this.leftPill.getBoundingClientRect();
      const ax = Math.round(r.left + r.width / 2);
      const ay = Math.round(r.top);
      void broadcastSettings(this.store.settings);
      const payload = {
        ...(this.media || {
          hasSession: false,
          title: "Video Player",
          artist: "Alt+V để ẩn/hiện",
          sourceApp: "Video",
          playing: false,
          position: 0,
          duration: 0,
          coverDataUrl: null,
        }),
        openVideo: true,
      };
      void showMediaPopupWindow(payload as MediaState, ax, ay, this.store.settings.pos);
    });
  }

  private mount(): void {
    this.root.innerHTML =
      `<div class="pro2-pill pro2-left" id="p2-left"></div>` +
      `<div class="pro2-center-wrap"><div class="pro2-pill pro2-center" id="p2-center"></div></div>` +
      `<div class="pro2-pill pro2-right" id="p2-right">` +
      `<button type="button" class="pro2-icon-btn" data-p2="tray" title="System Tray">` +
      `<svg viewBox="0 0 24 24"><polyline points="6 15 12 9 18 15"/></svg></button>` +
      `<div class="pro2-tray-inline" id="p2-tray-inline"></div>` +
      `<button type="button" class="pro2-icon-btn" id="p2-vol" data-p2="vol" title="Volume & Output Device">` +
      `<svg viewBox="0 0 24 24"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg></button>` +
      `<span class="pro2-sep"></span>` +
      `<button type="button" class="pro2-clock-btn" data-p2="cal" title="Calendar & Lunar Date">` +
      `<span class="pro2-clock-time" id="p2-time">18:01</span>` +
      `<span class="pro2-clock-date" id="p2-date">Fri 18/12/2026</span></button>` +
      `<span class="pro2-sep" id="p2-actions-sep"></span>` +
      `<div id="p2-actions" style="display:contents"></div>` +
      `</div>`;

    this.tipEl = document.createElement("div");
    this.tipEl.className = "pro2-dock-tip";
    document.body.appendChild(this.tipEl);

    this.leftPill = this.root.querySelector("#p2-left")!;
    this.centerPill = this.root.querySelector("#p2-center")!;
    this.rightPill = this.root.querySelector("#p2-right")!;
    this.clockTimeEl = this.root.querySelector("#p2-time")!;
    this.clockDateEl = this.root.querySelector("#p2-date")!;
    this.volBtn = this.root.querySelector("#p2-vol")!;
    this.trayInlineEl = this.root.querySelector("#p2-tray-inline")!;
    this.rightActionsEl = this.root.querySelector("#p2-actions")!;
    this.rightActionsSep = this.root.querySelector("#p2-actions-sep")!;

    this.renderLeftPill();
    this.renderCenterPill();
    this.renderRightActions();
    this.updateClock();
    this.scheduleHitRegionsSync();
    window.addEventListener("resize", () => {
      this.lastHitSig = "";
      this.scheduleHitRegionsSync();
    });
    void safeListen("dock:resync-hit-regions", () => {
      this.lastHitSig = "";
      this.syncHitRegionsNow();
    });
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(() => {
        this.lastHitSig = "";
        this.scheduleHitRegionsSync();
      });
      ro.observe(this.root);
      ro.observe(this.rightPill);
    }
    // Release transparent headroom ONLY when pointer is genuinely outside #p2-center and well above
    // the lifted/magnified icons (never while hovering an icon or sliding horizontally across lifted icons!).
    document.addEventListener("pointermove", (e) => {
      if (!this.isCenterHovered) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("#p2-center")) return;
      const cr = this.centerPill.getBoundingClientRect();
      const iconPx = Math.max(32, Math.min(60, this.store.settings.size || 42));
      const mag = Math.max(1.0, Math.min(1.85, this.store.settings.mag || 1.54));
      const liftedClearance = Math.ceil(iconPx * (mag - 1) + 28);
      const isTopEdge = this.store.settings.pos === "top";
      const inTransparentHeadroom = isTopEdge
        ? e.clientY > cr.bottom + liftedClearance
        : e.clientY < cr.top - liftedClearance;
      const outsideHoriz = e.clientX < cr.left - 24 || e.clientX > cr.right + 24;
      if (inTransparentHeadroom || outsideHoriz) {
        this.resetCenterHover(true);
      }
    });
    document.addEventListener("pointerdown", (e) => {
      const target = e.target as HTMLElement | null;
      if (
        !target?.closest("#p2-left, #p2-center, #p2-right") &&
        (this.isCenterHovered || this.isHoverHeldByOverlay())
      ) {
        this.resetCenterHover(true);
      }
    });
  }

  private isHoverHeldByOverlay(): boolean {
    return (
      this.previewHwnd !== null ||
      Boolean(this.openPopupKey && this.openPopupKey.startsWith("folder:"))
    );
  }

  private setPreviewHighlight(appIdx: number | null, folderId?: string): void {
    this.activePreviewIdx = appIdx;
    this.centerPill.querySelectorAll<HTMLElement>(".pro2-preview-active").forEach((el) => {
      el.classList.remove("pro2-preview-active");
    });
    if (appIdx !== null) {
      this.centerPill
        .querySelector<HTMLElement>(`[data-app-idx="${appIdx}"]`)
        ?.classList.add("pro2-preview-active");
    } else if (folderId) {
      this.centerPill
        .querySelector<HTMLElement>(`[data-folder-id="${CSS.escape(folderId)}"]`)
        ?.classList.add("pro2-preview-active");
    }
  }

  private resetCenterHover(force = false): void {
    window.clearTimeout(this.centerHoverWatchdog);
    window.clearTimeout(this.shrinkRgnTimer);
    window.cancelAnimationFrame(this.magRaf);
    if (!force && this.isHoverHeldByOverlay() && this.pinnedHoverX !== null) {
      // Keep the hovered icon lifted cleanly above the Dock while user interacts with Live Preview / Folder
      this.tipEl.classList.remove("show");
      this.applyMagnification(this.pinnedHoverX, true);
      this.isCenterHovered = false;
      this.syncHitRegionsNow();
      return;
    }
    this.pinnedHoverX = null;
    this.applyMagnification(null);
    if (!this.isCenterHovered) {
      this.syncHitRegionsNow();
      return;
    }
    if (force) {
      this.isCenterHovered = false;
      this.syncHitRegionsNow();
    } else {
      this.shrinkRgnTimer = window.setTimeout(() => {
        this.shrinkRgnTimer = 0;
        if (!this.centerPill.matches(":hover") && !this.isHoverHeldByOverlay()) {
          this.isCenterHovered = false;
          this.syncHitRegionsNow();
        }
      }, 125);
    }
  }

  private bumpCenterHoverWatchdog(): void {
    window.clearTimeout(this.centerHoverWatchdog);
    this.centerHoverWatchdog = window.setTimeout(() => {
      if (this.isCenterHovered && !this.centerPill.matches(":hover")) {
        this.resetCenterHover();
      }
    }, 1500);
  }

  public scheduleHitRegionsSync(): void {
    if (!isTauri()) return;
    window.clearTimeout(this.hitRegionTimer);
    const delay = Date.now() < this.morphingUntil ? Math.max(80, this.morphingUntil - Date.now() + 16) : 80;
    this.hitRegionTimer = window.setTimeout(() => this.syncHitRegionsNow(), delay);
  }

  /**
   * GPU-accelerated FLIP Spring Morph between Full-Width Maximized Taskbar and Floating Home Dock.
   * Keeps Win32 `SetWindowRgn` safely open during the morph so corners never clip mid-flight,
   * then tightens hit-regions cleanly once the animation settles.
   */
  public animateMaximizedMorph(toMaximized: boolean, skipAnim = false): void {
    const shell = document.querySelector<HTMLElement>("#shell");
    if (!shell) return;
    const currentlyMax = shell.classList.contains("pro2-maximized");
    if (currentlyMax === toMaximized) return;

    const isUnified = this.root.classList.contains("pro2-unified");
    const targets: HTMLElement[] = isUnified
      ? [this.root]
      : [this.leftPill, this.centerPill, this.rightPill];

    if (skipAnim) {
      window.clearTimeout(this.morphTimer);
      this.morphingUntil = 0;
      for (const el of targets) {
        el.getAnimations().forEach((a) => a.cancel());
      }
      shell.classList.toggle("pro2-maximized", toMaximized);
      this.lastHitSig = "";
      this.syncHitRegionsNow();
      return;
    }

    // 1. FIRST: measure current visual rects (canceling any prior morph first for smooth reversal)
    const firstRects = targets.map((el) => {
      const r = el.getBoundingClientRect();
      el.getAnimations().forEach((a) => a.cancel());
      return r;
    });

    // 2. LAST: commit target layout state
    shell.classList.toggle("pro2-maximized", toMaximized);
    const lastRects = targets.map((el) => el.getBoundingClientRect());

    const duration = toMaximized ? 260 : 380;
    const easing = toMaximized
      ? "cubic-bezier(0.22, 1, 0.36, 1)"
      : "cubic-bezier(0.16, 1, 0.3, 1)";

    // Keep Win32 hit-region tightly covering only the morph envelope (never higher than the resting pill)
    if (isTauri()) {
      const vw = Math.ceil(window.innerWidth);
      const vh = Math.ceil(window.innerHeight);
      const isTopEdge = this.store.settings.pos === "top";
      this.morphingUntil = Date.now() + duration + 30;
      if (isTopEdge) {
        const maxBottom = Math.max(
          ...firstRects.map((r) => r.bottom),
          ...lastRects.map((r) => r.bottom)
        );
        const envH = Math.min(vh, Math.max(48, Math.ceil(maxBottom + 6)));
        this.lastHitSig = `MORPH-T:${vw}x${vh}:${envH}`;
        void setDockHitRegions([{ x: 0, y: 0, w: vw, h: envH, r: 0 }]);
      } else {
        const minTop = Math.min(
          ...firstRects.map((r) => r.top),
          ...lastRects.map((r) => r.top)
        );
        const envTop = Math.max(0, Math.floor(minTop - 4));
        const envH = Math.max(48, vh - envTop);
        this.lastHitSig = `MORPH-B:${vw}x${vh}:${envTop}`;
        void setDockHitRegions([{ x: 0, y: envTop, w: vw, h: envH, r: 0 }]);
      }
    }

    // 3. INVERT & PLAY on GPU compositor thread
    for (let i = 0; i < targets.length; i++) {
      const el = targets[i];
      const f = firstRects[i];
      const l = lastRects[i];
      if (!f || !l || f.width < 10 || l.width < 10 || f.height < 10 || l.height < 10) continue;
      const dx = f.left + f.width / 2 - (l.left + l.width / 2);
      const dy = f.bottom - l.bottom;
      const sx = Math.max(0.72, Math.min(1.38, f.width / l.width));
      const sy = Math.max(0.72, Math.min(1.38, f.height / l.height));
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) {
        continue;
      }
      el.animate(
        [
          {
            transformOrigin: "center bottom",
            transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`,
            opacity: toMaximized ? 0.96 : 0.92,
          },
          {
            transformOrigin: "center bottom",
            transform: "translate3d(0, 0, 0) scale(1, 1)",
            opacity: 1,
          },
        ],
        { duration, easing, fill: "none" }
      );
    }

    // Subtle micro-spring on Dock app icons when expanding back from compact 36px maximized bar
    if (!toMaximized) {
      const icons = this.centerPill.querySelectorAll<HTMLElement>(".pro2-app-item");
      icons.forEach((ico) => {
        if (ico.style.transform) return;
        ico.animate(
          [
            { transform: "scale(0.86)", opacity: 0.94 },
            { transform: "scale(1)", opacity: 1 },
          ],
          { duration: 340, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "none" }
        );
      });
    }

    window.clearTimeout(this.morphTimer);
    this.morphTimer = window.setTimeout(() => {
      this.morphingUntil = 0;
      this.lastHitSig = "";
      this.syncHitRegionsNow();
    }, duration + 35);
  }

  private getAnchorTop(pill: HTMLElement): number {
    const shell = document.querySelector<HTMLElement>("#shell");
    const target =
      shell?.classList.contains("pro2-maximized") || this.root.classList.contains("pro2-unified")
        ? this.root
        : pill;
    return Math.round(target.getBoundingClientRect().top);
  }

  public renderRightActions(raw?: RightActionId[]): void {
    const list = normalizeRightActions(raw ?? this.store.settings.rightActions);
    const sig = list.join(",");
    if (sig === this.lastRightActionsSig) return;
    this.lastRightActionsSig = sig;
    this.rightActionsEl.innerHTML = list.map((id) => RIGHT_ACTION_HTML[id]).join("");
    this.rightActionsSep.style.display = list.length > 0 ? "" : "none";
    this.lastHitSig = "";
    this.scheduleHitRegionsSync();
  }

  public setUnified(unified: boolean): void {
    const changed = this.root.classList.toggle("pro2-unified", unified);
    if (changed) {
      this.lastHitSig = "";
      this.scheduleHitRegionsSync();
    }
  }

  public syncHitRegionsNow(): void {
    if (!isTauri()) return;
    if (Date.now() < this.morphingUntil) return;
    const shell = document.querySelector<HTMLElement>("#shell");
    if (!shell?.classList.contains("pro2-active")) return;

    // When maximized, clamp Win32 SetWindowRgn STRICTLY to the visible 48px bar (both bottom & top edges)
    // so 100% of the transparent headroom above/below the bar is OS-level click-through to maximized apps!
    if (shell.classList.contains("pro2-maximized")) {
      const isTopEdge = this.store.settings.pos === "top";
      const br = this.root.getBoundingClientRect();
      const barH = Math.max(44, Math.min(56, Math.round(br.height || 48)));
      const rect = isTopEdge
        ? {
            x: 0,
            y: 0,
            w: Math.ceil(window.innerWidth),
            h: barH,
            r: 0,
          }
        : {
            x: 0,
            y: Math.max(0, Math.floor(window.innerHeight - barH)),
            w: Math.ceil(window.innerWidth),
            h: barH + 4,
            r: 0,
          };
      const sig = `MAX:${isTopEdge ? "T" : "B"}:${rect.y},${rect.w},${rect.h}@${Math.round(window.innerWidth)}`;
      if (sig === this.lastHitSig) return;
      this.lastHitSig = sig;
      void setDockHitRegions([rect], window.innerWidth);
      return;
    }

    const isTopEdge = this.store.settings.pos === "top";
    const iconPx = Math.max(32, Math.min(60, this.store.settings.size || 42));
    const mag = Math.max(1.0, Math.min(1.85, this.store.settings.mag || 1.54));
    // Full headroom for magnified icon + -15px lift + tooltip ONLY while actively hovered on centerPill;
    // when cursor leaves, icons spring back inside the pill and SetWindowRgn stays strictly tight!
    const hoverHeadroom = Math.ceil(iconPx * (mag - 1) + 64);

    if (this.root.classList.contains("pro2-unified")) {
      const br = this.root.getBoundingClientRect();
      if (br.width < 10) return;
      const lr = this.leftPill.getBoundingClientRect();
      const cr = this.centerPill.getBoundingClientRect();
      const rr = this.rightPill.getBoundingClientRect();
      const leftEdge = Math.min(br.left, lr.width > 0 ? lr.left : br.left);
      const rightEdge = Math.max(br.right, rr.width > 0 ? rr.right : br.right, cr.width > 0 ? cr.right : br.right);
      // +8px soft shadow padding prevents SetWindowRgn from hard-clipping outer ambient glass shadow
      const pad = 8;
      const capsuleTop = Math.max(0, Math.floor(br.top - pad));
      const capsuleLeft = Math.max(0, Math.floor(leftEdge - pad));
      const capsuleRight = Math.min(Math.ceil(window.innerWidth), Math.ceil(rightEdge + pad));
      const capsuleRect = {
        x: capsuleLeft,
        y: capsuleTop,
        w: Math.max(10, capsuleRight - capsuleLeft),
        h: Math.ceil(br.bottom - capsuleTop + pad + 4),
        r: 28,
      };
      const rects = [capsuleRect];
      const needHeadroom = this.isCenterHovered || this.isHoverHeldByOverlay();
      if (needHeadroom) {
        if (cr.width >= 10) {
          const sidePad = this.isCenterHovered ? 48 : 18;
          if (isTopEdge) {
            const topY = Math.max(0, Math.floor(cr.top - 4));
            const botY = Math.min(Math.ceil(window.innerHeight), Math.ceil(cr.bottom + hoverHeadroom));
            rects.push({
              x: Math.max(0, Math.floor(cr.left - sidePad)),
              y: topY,
              w: Math.ceil(cr.width + sidePad * 2),
              h: Math.max(40, botY - topY),
              r: 18,
            });
          } else {
            // FIXES_LOG #9 invariant: never cap topY below full top headroom when hovered
            const topY = this.isCenterHovered ? 0 : Math.max(0, Math.floor(cr.top - hoverHeadroom));
            rects.push({
              x: Math.max(0, Math.floor(cr.left - sidePad)),
              y: topY,
              w: Math.ceil(cr.width + sidePad * 2),
              h: Math.ceil(cr.bottom - topY + 8),
              r: 18,
            });
          }
        }
      }
      const sig = `UNI:${rects.map((r) => `${r.x},${r.y},${r.w},${r.h}`).join("|")}@${Math.round(window.innerWidth)}`;
      if (sig === this.lastHitSig) return;
      this.lastHitSig = sig;
      void setDockHitRegions(rects, window.innerWidth);
      return;
    }

    const lr = this.leftPill.getBoundingClientRect();
    const cr = this.centerPill.getBoundingClientRect();
    const rr = this.rightPill.getBoundingClientRect();
    if (cr.width < 10) return;

    const shadowPad = 8;
    const heldByOverlay = this.isHoverHeldByOverlay();
    const extraHead = this.isCenterHovered || heldByOverlay ? hoverHeadroom : 0;
    const centerTop = isTopEdge
      ? Math.max(0, Math.floor(cr.top - shadowPad))
      : this.isCenterHovered
        ? 0
        : Math.max(0, Math.floor(cr.top - Math.max(shadowPad, extraHead)));
    const centerBottom = isTopEdge
      ? Math.min(Math.ceil(window.innerHeight), Math.ceil(cr.bottom + Math.max(shadowPad, extraHead)))
      : Math.ceil(cr.bottom + shadowPad + 4);
    const centerSidePad = this.isCenterHovered ? 48 : heldByOverlay ? 18 : shadowPad;

    const rects = [
      {
        x: Math.max(0, Math.floor(lr.left - shadowPad)),
        y: Math.max(0, Math.floor(lr.top - shadowPad)),
        w: Math.ceil(lr.width + shadowPad * 2),
        h: Math.ceil(lr.height + shadowPad * 2 + 4),
        r: 24,
      },
      {
        x: Math.max(0, Math.floor(cr.left - centerSidePad)),
        y: centerTop,
        w: Math.ceil(cr.width + centerSidePad * 2),
        h: Math.max(40, centerBottom - centerTop),
        r: 22,
      },
      {
        x: Math.max(0, Math.floor(rr.left - shadowPad)),
        y: Math.max(0, Math.floor(rr.top - shadowPad)),
        w: Math.ceil(rr.width + shadowPad * 2),
        h: Math.ceil(rr.height + shadowPad * 2 + 4),
        r: 24,
      },
    ];
    const sig = `${rects.map((r) => `${r.x},${r.y},${r.w},${r.h}`).join("|")}@${Math.round(window.innerWidth)}`;
    if (sig === this.lastHitSig) return;
    this.lastHitSig = sig;
    void setDockHitRegions(rects, window.innerWidth);
  }

  private resolveMediaCover(m: MediaState): { src: string | null; fallback: string } {
    if (this.tabs.length) {
      const ytTabs = this.tabs
        .map((t) => ({
          tab: t,
          id: (t.url.match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([\w-]{11})/) || [])[1] ?? null,
        }))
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
    }
    return { src: m.coverDataUrl || null, fallback: "" };
  }

  public setApps(apps: DockAppEntry[]): void {
    this.apps = apps;
    this.renderCenterPill();
  }

  public setMedia(media: MediaState | null): void {
    this.media = media;
    this.renderLeftPill();
  }

  public setSystemStatus(status: SystemStatus): void {
    this.status = status;
  }

  public setSysStats(cpu: number, ram: number): void {
    const nextCpu = Math.max(0, Math.min(100, Math.round(cpu)));
    const nextRam = Math.max(0, Math.min(100, Math.round(ram)));
    if (this.sysStats && this.sysStats.cpu === nextCpu && this.sysStats.ram === nextRam) return;
    this.sysStats = { cpu: nextCpu, ram: nextRam };
    if (this.store.settings.dockShowSys) {
      const cpuEl = this.leftPill.querySelector<HTMLElement>("#p2-sys-cpu");
      const ramEl = this.leftPill.querySelector<HTMLElement>("#p2-sys-ram");
      if (cpuEl && ramEl) {
        cpuEl.textContent = `${nextCpu}%`;
        ramEl.textContent = `${nextRam}%`;
      } else {
        this.renderLeftPill();
      }
    }
  }

  public refreshLeftPill(): void {
    const wantWx = this.store.settings.dockShowWeather !== false;
    const wantSys = Boolean(this.store.settings.dockShowSys);
    const wantAgy = Boolean(this.store.settings.dockShowAgyQuota);
    const agyTurnedOn = wantAgy && !this.lastLeftAgyOn;
    if (
      wantWx !== this.lastLeftWxOn ||
      wantSys !== this.lastLeftSysOn ||
      wantAgy !== this.lastLeftAgyOn
    ) {
      this.lastLeftWxOn = wantWx;
      this.lastLeftSysOn = wantSys;
      this.lastLeftAgyOn = wantAgy;
      this.renderLeftPill();
      if (agyTurnedOn) {
        void this.refreshAgyQuota();
      }
    }
  }

  private async refreshAgyQuota(): Promise<void> {
    if (!isTauri()) return;
    const live = await getAntigravityQuota();
    this.agyQuota = mergeWithManualQuota(live);
    if (this.store.settings.dockShowAgyQuota) {
      this.renderLeftPill();
    }
  }

  public setAudio(audio: AudioState, brightness?: number): void {
    this.audio = audio;
    if (typeof brightness === "number") this.brightness = brightness;
    this.volBtn.title = audio.muted ? "Muted" : `Volume ${audio.volume}%`;
    this.volBtn.innerHTML =
      audio.muted || audio.volume === 0
        ? `<svg viewBox="0 0 24 24"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`
        : audio.volume < 45
          ? `<svg viewBox="0 0 24 24"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>`
          : `<svg viewBox="0 0 24 24"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`;
  }

  public updateClock(): void {
    if (this.store.settings.off || document.hidden) return;
    const n = new Date();
    const hh = String(n.getHours()).padStart(2, "0");
    const mm = String(n.getMinutes()).padStart(2, "0");
    const dd = String(n.getDate()).padStart(2, "0");
    const mo = String(n.getMonth() + 1).padStart(2, "0");
    const yy = n.getFullYear();
    const nextTime = `${hh}:${mm}`;
    const nextDate = `${DAY_SHORT[n.getDay()]} ${dd}/${mo}/${yy}`;
    if (this.clockTimeEl.textContent !== nextTime) {
      this.clockTimeEl.textContent = nextTime;
    }
    if (this.clockDateEl.textContent !== nextDate) {
      this.clockDateEl.textContent = nextDate;
    }
  }

  private async refreshInlineTray(): Promise<void> {
    if (!isTauri()) return;
    const list = await listSystrayIconsInline();
    if (!list) return;
    let pinned: string[] = [];
    try {
      const raw = localStorage.getItem("antisky_pro2_pinned_tray_v1");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) pinned = parsed.map((s) => String(s).toLowerCase());
      }
    } catch {
      // ignore
    }
    if (pinned.length > 0) {
      const matched = list.filter((ic) => pinned.includes((ic.processName || ic.id).toLowerCase()));
      this.trayIcons = matched.length > 0 ? matched.slice(0, 6) : list.slice(0, 3);
    } else {
      this.trayIcons = list.slice(0, 3);
    }
    this.trayInlineEl.innerHTML = this.trayIcons
      .map(
        (ic, i) =>
          `<button type="button" class="pro2-tray-ico" data-tray-idx="${i}" title="${esc(ic.tooltip || ic.processName)}">` +
          (ic.iconDataUrl
            ? `<img src="${ic.iconDataUrl}" alt="" />`
            : `<span style="font-size:10px;font-weight:700">${esc((ic.processName || "A").slice(0, 2))}</span>`) +
          `</button>`
      )
      .join("");
    this.scheduleHitRegionsSync();
  }

  private async fetchWeather(): Promise<void> {
    const cacheKey = "antisky_pro2_wx_hcm_v2";
    try {
      const raw = localStorage.getItem(cacheKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { ts: number; data: WeatherForecastPayload };
        if (Date.now() - parsed.ts < 8 * 60 * 60_000 && parsed.data) {
          this.weather = parsed.data;
          this.renderLeftPill();
          return;
        }
      }
      // Fixed Ho Chi Minh City (TP. Hồ Chí Minh) coordinates
      const url =
        "https://api.open-meteo.com/v1/forecast?latitude=10.8231&longitude=106.6297&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&hourly=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min&timezone=Asia%2FHo_Chi_Minh&forecast_days=1";
      const res = await fetch(url);
      if (!res.ok) return;
      const d = await res.json();
      const cur = d.current;
      const [icon, condition] = wmoToEn(cur.weather_code ?? 2);
      const nowH = new Date().getHours();
      const hourly: Array<{ label: string; icon: string; temp: number }> = [
        { label: "Today", icon, temp: Math.round(cur.temperature_2m) },
      ];
      for (let step = 1; step <= 5; step++) {
        const h = Math.min(23, nowH + step);
        const [hi] = wmoToEn(d.hourly?.weather_code?.[h] ?? 2);
        const ht = Math.round(d.hourly?.temperature_2m?.[h] ?? cur.temperature_2m);
        hourly.push({ label: String(h), icon: hi, temp: ht });
      }
      this.weather = {
        city: "TP. Hồ Chí Minh",
        temp: Math.round(cur.temperature_2m),
        condition,
        icon,
        high: Math.round(d.daily?.temperature_2m_max?.[0] ?? cur.temperature_2m),
        low: Math.round(d.daily?.temperature_2m_min?.[0] ?? cur.temperature_2m - 4),
        humidity: Math.round(cur.relative_humidity_2m ?? 70),
        wind: Math.round(cur.wind_speed_10m ?? 10),
        hourly,
      };
      localStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), data: this.weather }));
      this.renderLeftPill();
    } catch {
      // Keep graceful default offline
    }
  }

  private renderLeftPill(): void {
    const wantWx = this.store.settings.dockShowWeather !== false;
    const wantSys = Boolean(this.store.settings.dockShowSys);
    const wantAgy = Boolean(this.store.settings.dockShowAgyQuota);
    this.lastLeftWxOn = wantWx;
    this.lastLeftSysOn = wantSys;
    this.lastLeftAgyOn = wantAgy;

    const parts: string[] = [];

    if (wantWx) {
      const cloudSvg =
        `<svg class="pro2-wx-svg" viewBox="0 0 24 24" width="16" height="16" fill="currentColor">` +
        `<path d="M18.5 18H7a4.5 4.5 0 0 1-.5-8.97A5.5 5.5 0 0 1 17.2 7.6 4.2 4.2 0 0 1 18.5 18Z"/></svg>`;
      parts.push(
        `<button type="button" class="pro2-wx-btn" data-p2="weather" title="${esc(this.weather.city)} · ${this.weather.temp}°C ${esc(this.weather.condition)}">` +
          `${cloudSvg}` +
          `<span>${this.weather.temp}°C</span>` +
          `</button>`
      );
    }

    if (wantSys) {
      parts.push(
        `<button type="button" class="pro2-sys-btn" data-p2="taskmgr" title="CPU / RAM · Bấm để mở Task Manager">` +
          `<span>CPU <b id="p2-sys-cpu">${this.sysStats ? `${this.sysStats.cpu}%` : "—"}</b></span>` +
          `<span>RAM <b id="p2-sys-ram">${this.sysStats ? `${this.sysStats.ram}%` : "—"}</b></span>` +
          `</button>`
      );
    }

    if (wantAgy) {
      const merged = mergeWithManualQuota(this.agyQuota);
      const fh = merged.fiveHourPct;
      const wk = merged.weeklyPct;
      const tone = (v: number | null | undefined) =>
        typeof v !== "number" ? "muted" : v <= 20 ? "low" : v <= 50 ? "mid" : "";
      const fhText = typeof fh === "number" ? `${fh}%` : "—";
      const wkText = typeof wk === "number" ? `${wk}%` : "—";
      const tip =
        `Antigravity · 5h: ${fhText} (${formatCountdownVi(merged.fiveHourReset)}) · Weekly: ${wkText} (${formatCountdownVi(merged.weeklyReset)}) · Bấm xem chi tiết`;
      parts.push(
        `<button type="button" class="pro2-agy-pill-btn" data-p2="agy-quota" title="${esc(tip)}">` +
          `<span class="pro2-agy-ic">✦</span>` +
          `<span>5h <b class="${tone(fh)}">${fhText}</b></span>` +
          `<span>W <b class="${tone(wk)}">${wkText}</b></span>` +
          `</button>`
      );
    }

    const hasMedia = Boolean(this.media?.hasSession);
    if (hasMedia && this.media) {
      const m = this.media;
      const { src: coverSrc, fallback: coverFallback } = this.resolveMediaCover(m);
      const artHtml = coverSrc
        ? `<img class="pro2-media-art" src="${esc(coverSrc)}"${coverFallback ? ` onerror="this.onerror=null;this.src='${esc(coverFallback)}'"` : ""} alt="" />`
        : `<div class="pro2-media-art"></div>`;
      parts.push(
        `<div class="pro2-media-mini">` +
          `<button type="button" class="pro2-media-info" data-p2="media" title="${esc(m.title)} — ${esc(m.artist)}">` +
          artHtml +
          `<div class="pro2-media-txt"><b>${esc(m.title || "Now Playing")}</b><span>${esc(m.artist || m.sourceApp || "Media")}</span></div>` +
          `</button>` +
          `<div class="pro2-media-ctl">` +
          `<button type="button" class="pro2-mbtn" data-p2-media="prev" title="Previous">${MEDIA_SVG.prev}</button>` +
          `<button type="button" class="pro2-mbtn" data-p2-media="toggle" title="Play / Pause">${m.playing ? MEDIA_SVG.pause : MEDIA_SVG.play}</button>` +
          `<button type="button" class="pro2-mbtn" data-p2-media="next" title="Next">${MEDIA_SVG.next}</button>` +
          `</div></div>`
      );
    }

    if (parts.length === 0) {
      this.leftPill.innerHTML = "";
      this.leftPill.style.visibility = "hidden";
      this.leftPill.style.pointerEvents = "none";
    } else {
      this.leftPill.style.visibility = "";
      this.leftPill.style.pointerEvents = "";
      this.leftPill.innerHTML = parts.join(`<span class="pro2-sep"></span>`);
    }
    this.scheduleHitRegionsSync();
  }

  private isAppFlashing(app: DockAppEntry): boolean {
    if (!app.running || app.active || this.flashingHwnds.size === 0) return false;
    if (app.hwnd && this.flashingHwnds.has(app.hwnd)) return true;
    return Boolean(app.windows?.some((w) => this.flashingHwnds.has(w.hwnd)));
  }

  private getAppUnreadCount(app: DockAppEntry): number {
    if (!app.running) return 0;
    let best = 0;
    const titles: string[] = [];
    if (Array.isArray(app.windows)) {
      for (const w of app.windows) {
        if (w.title) titles.push(w.title);
      }
    }
    if (app.name) titles.push(app.name);
    for (const raw of titles) {
      const m = raw.match(/^\s*(?:[•·*]\s*)?[([ ]?\((\d{1,3})\+?\)\s+\S|^\s*\[(\d{1,3})\+?\]\s+\S/);
      const numStr = m?.[1] || m?.[2];
      if (numStr) {
        const n = Number(numStr);
        if (Number.isFinite(n) && n > 0 && n <= 999) {
          best = Math.max(best, n);
        }
      }
    }
    return best;
  }

  private renderCenterPill(): void {
    // Prune stale flashing HWNDs for apps that are now active or closed
    if (this.flashingHwnds.size > 0) {
      const liveInactive = new Set<number>();
      for (const a of this.apps) {
        if (!a.running || a.active) continue;
        if (a.hwnd) liveInactive.add(a.hwnd);
        for (const w of a.windows || []) liveInactive.add(w.hwnd);
      }
      for (const h of [...this.flashingHwnds]) {
        if (!liveInactive.has(h)) this.flashingHwnds.delete(h);
      }
    }
    for (const id of [...this.launchingAppIds]) {
      const a = this.apps.find((x) => x.id === id);
      if (a?.running) this.launchingAppIds.delete(id);
    }

    const folders = this.store.settings.appFolders || [];
    const groupedPaths = new Set<string>();
    for (const f of folders) {
      for (const fa of f.apps || []) {
        if (fa.path) groupedPaths.add(fa.path.toLowerCase());
      }
    }

    const visibleApps = this.apps.filter((a) => !groupedPaths.has((a.path || "").toLowerCase()));
    const itemsHtml = visibleApps
      .map((app) => {
        const origIdx = this.apps.indexOf(app);
        const ico = app.iconDataUrl
          ? `<img src="${app.iconDataUrl}" alt="" />`
          : `<div class="pro2-app-fallback">${esc((app.name || "A").slice(0, 2).toUpperCase())}</div>`;
        const dot = app.running ? `<i class="pro2-app-dot"></i>` : "";
        const unread = this.getAppUnreadCount(app);
        const unreadBadge =
          unread > 0
            ? `<span class="pro2-unread-badge" title="${unread} thông báo chưa đọc">${unread > 99 ? "99+" : unread}</span>`
            : "";
        const winBadge =
          unread === 0 && app.windowCount > 1
            ? `<span class="pro2-win-cnt" title="${app.windowCount} cửa sổ đang mở">${app.windowCount}</span>`
            : "";
        const isAttn = this.isAppFlashing(app);
        const isLaunching = this.launchingAppIds.has(app.id);
        return (
          `<button type="button" class="pro2-app-item${app.active ? " active" : ""}${isAttn ? " pro2-attn" : ""}${isLaunching ? " pro2-launching" : ""}" data-app-idx="${origIdx}" data-tip="${esc(app.name)}">` +
          ico +
          unreadBadge +
          winBadge +
          dot +
          `</button>`
        );
      })
      .join("");

    const foldersHtml = folders
      .filter((f) => f.apps && f.apps.length > 0)
      .map((f) => {
        const miniIcons = f.apps
          .slice(0, 4)
          .map((fa) => {
            const live = this.apps.find((a) => a.path.toLowerCase() === fa.path.toLowerCase());
            const src = live?.iconDataUrl || fa.iconDataUrl;
            return src ? `<img src="${src}" alt="" />` : `<span></span>`;
          })
          .join("");
        const anyRunning = f.apps.some((fa) =>
          this.apps.some((a) => a.path.toLowerCase() === fa.path.toLowerCase() && a.running)
        );
        const anyAttn = f.apps.some((fa) =>
          this.apps.some((a) => a.path.toLowerCase() === fa.path.toLowerCase() && this.isAppFlashing(a))
        );
        return (
          `<button type="button" class="pro2-app-item${anyAttn ? " pro2-attn" : ""}" data-folder-id="${esc(f.id)}" data-tip="${esc(f.name)}">` +
          `<div class="pro2-folder-grid" style="${f.color ? `border-color:${esc(f.color)}66` : ""}">${miniIcons}</div>` +
          (anyRunning ? `<i class="pro2-app-dot"></i>` : "") +
          `</button>`
        );
      })
      .join("");

    this.centerPill.innerHTML =
      itemsHtml +
      foldersHtml +
      `<span class="pro2-sep"></span>` +
      `<button type="button" class="pro2-app-item pro2-trash-btn" data-p2="trash" data-tip="Recycle Bin">${TRASH_SVG}</button>`;
    if (this.isHoverHeldByOverlay() && this.pinnedHoverX !== null) {
      this.applyMagnification(this.pinnedHoverX, true);
    }
    if (this.activePreviewIdx !== null) {
      this.setPreviewHighlight(this.activePreviewIdx);
    }
    this.scheduleHitRegionsSync();
  }

  private getIconSpring(el: HTMLElement): { scale: SpringValue; lift: SpringValue; margin: SpringValue } {
    let sp = this.iconSprings.get(el);
    if (!sp) {
      sp = {
        scale: new SpringValue(1),
        lift: new SpringValue(0),
        margin: new SpringValue(0),
      };
      this.iconSprings.set(el, sp);
    }
    return sp;
  }

  private startIconSpringLoop(): void {
    if (this.springRaf) return;
    this.springLastTs = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.springLastTs) / 1000));
      this.springLastTs = now;
      const items = Array.from(this.centerPill.querySelectorAll<HTMLElement>(".pro2-app-item"));
      let anyActive = false;
      for (const el of items) {
        const sp = this.iconSprings.get(el);
        if (!sp) continue;
        const a1 = sp.scale.step(dt);
        const a2 = sp.lift.step(dt);
        const a3 = sp.margin.step(dt);
        if (a1 || a2 || a3) {
          anyActive = true;
          el.style.transition = "none";
          el.style.transform = `translate3d(0, ${sp.lift.value.toFixed(2)}px, 0) scale(${sp.scale.value.toFixed(4)})`;
          el.style.margin = sp.margin.value > 0.25 ? `0 ${sp.margin.value.toFixed(1)}px` : "";
        } else if (sp.scale.target === 1 && sp.lift.target === 0 && sp.margin.target === 0) {
          el.style.transform = "";
          el.style.margin = "";
          el.style.transition = "";
        } else {
          el.style.transition = "none";
          el.style.transform = `translate3d(0, ${sp.lift.target.toFixed(2)}px, 0) scale(${sp.scale.target.toFixed(4)})`;
          el.style.margin = sp.margin.target > 0.25 ? `0 ${sp.margin.target.toFixed(1)}px` : "";
        }
      }
      if (anyActive) {
        this.springRaf = window.requestAnimationFrame(step);
      } else {
        this.springRaf = 0;
      }
    };
    this.springRaf = window.requestAnimationFrame(step);
  }

  private applyMagnification(clientX: number | null, hideTip = false): void {
    const items = Array.from(this.centerPill.querySelectorAll<HTMLElement>(".pro2-app-item"));
    const useSpring = !this.store.settings.lowEndMode;

    if (clientX === null) {
      if (!useSpring) {
        if (this.springRaf) {
          window.cancelAnimationFrame(this.springRaf);
          this.springRaf = 0;
        }
        for (const el of items) {
          el.style.transform = "";
          el.style.margin = "";
          el.style.transition = "";
        }
      } else {
        let needsSpring = false;
        for (const el of items) {
          const sp = this.iconSprings.get(el);
          if (sp) {
            sp.scale.target = 1;
            sp.lift.target = 0;
            sp.margin.target = 0;
            needsSpring = true;
          } else {
            el.style.transform = "";
            el.style.margin = "";
          }
        }
        if (needsSpring) this.startIconSpringLoop();
      }
      this.tipEl.classList.remove("show");
      return;
    }

    const shell = document.querySelector<HTMLElement>("#shell");
    const isMax = Boolean(shell?.classList.contains("pro2-maximized"));
    let closest: HTMLElement | null = null;
    let minDist = Infinity;
    const radius = isMax ? 70 : 120;
    const maxScale = isMax ? 1.12 : Math.max(1.0, Math.min(1.85, this.store.settings.mag || 1.54));

    for (const el of items) {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const dist = Math.abs(clientX - cx);
      if (dist < minDist) {
        minDist = dist;
        closest = el;
      }
      let targetScale = 1;
      let targetLift = 0;
      let targetMargin = 0;
      if (dist < radius) {
        const ratio = Math.cos((dist / radius) * (Math.PI / 2));
        targetScale = 1 + (maxScale - 1) * ratio * ratio;
        // Keep maximized bar icons 100% flush inside the 48px bar (zero lift -> zero clipping on any DPI)
        targetLift = isMax ? 0 : -15 * ratio * ratio;
        targetMargin = isMax ? 0 : Math.round((targetScale - 1) * 14);
      }
      if (!useSpring) {
        if (targetScale > 1.001) {
          el.style.transform = `translateY(${targetLift.toFixed(1)}px) scale(${targetScale.toFixed(3)})`;
          el.style.margin = targetMargin ? `0 ${targetMargin}px` : "";
        } else {
          el.style.transform = "";
          el.style.margin = "";
        }
      } else {
        const sp = this.getIconSpring(el);
        sp.scale.target = targetScale;
        sp.lift.target = targetLift;
        sp.margin.target = targetMargin;
      }
    }

    if (useSpring && items.length) {
      this.startIconSpringLoop();
    }

    if (!hideTip && closest && minDist < 42) {
      const label = closest.dataset.tip || "";
      if (label) {
        const r = closest.getBoundingClientRect();
        this.tipEl.textContent = label;
        this.tipEl.style.left = `${Math.round(r.left + r.width / 2)}px`;
        this.tipEl.style.top = `${Math.max(4, Math.round(r.top - 32))}px`;
        this.tipEl.classList.add("show");
      }
    } else {
      this.tipEl.classList.remove("show");
    }
  }

  private closeActivePopup(): void {
    if (!this.openPopupKey) return;
    this.lastClosedPopup = { key: this.openPopupKey, at: Date.now() };
    this.openPopupKey = null;
    this.setPreviewHighlight(null);
    void safeInvoke("hide_window", { label: "contextmenu" });
    if (!this.centerPill.matches(":hover") && !this.isHoverHeldByOverlay()) {
      this.resetCenterHover(true);
    }
  }

  private shouldToggleClose(key: string): boolean {
    if (this.openPopupKey === key) {
      this.closeActivePopup();
      return true;
    }
    if (this.lastClosedPopup?.key === key && Date.now() - this.lastClosedPopup.at < 380) {
      this.lastClosedPopup = null;
      return true;
    }
    return false;
  }

  private scheduleHidePreview(delayMs = 340): void {
    window.clearTimeout(this.previewTimer);
    window.clearTimeout(this.previewHideTimer);
    if (this.previewHwnd === null) return;
    this.previewHideTimer = window.setTimeout(() => {
      if (this.previewHovered) return;
      this.previewHwnd = null;
      this.setPreviewHighlight(null);
      void hideTabPreview();
      if (!this.centerPill.matches(":hover") && !this.isHoverHeldByOverlay()) {
        this.resetCenterHover(true);
      }
    }, delayMs);
  }

  private bindEvents(): void {
    // Center Pill Magnification + dynamic hit-region headroom
    this.centerPill.addEventListener("pointerenter", () => {
      window.clearTimeout(this.shrinkRgnTimer);
      if (!this.isCenterHovered) {
        this.isCenterHovered = true;
        this.syncHitRegionsNow();
      }
      this.bumpCenterHoverWatchdog();
    });
    this.centerPill.addEventListener("pointermove", (e) => {
      if (this.dragReorder?.active) return;
      window.clearTimeout(this.shrinkRgnTimer);
      if (!this.isCenterHovered) {
        this.isCenterHovered = true;
        this.syncHitRegionsNow();
      }
      this.bumpCenterHoverWatchdog();
      const x = e.clientX;
      window.cancelAnimationFrame(this.magRaf);
      this.magRaf = window.requestAnimationFrame(() => this.applyMagnification(x));
    });
    this.centerPill.addEventListener("pointerleave", () => {
      this.resetCenterHover();
      // Give 340ms grace so the user can move cursor UP onto the Live Preview cards without it vanishing!
      this.scheduleHidePreview(340);
    });

    // Live DWM Window Preview on hover for ALL running apps (click multi-window app to pick window)
    this.centerPill.addEventListener("mouseover", (e) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-app-idx]");
      window.clearTimeout(this.previewTimer);
      if (!btn) {
        this.scheduleHidePreview(380);
        return;
      }
      const app = this.apps[Number(btn.dataset.appIdx)];
      if (!app?.running || !app.hwnd) {
        this.scheduleHidePreview(380);
        return;
      }
      window.clearTimeout(this.previewHideTimer);
      const wins = app.windows || [];
      const targetHwnd = app.hwnd;
      if (this.previewHwnd === targetHwnd) return;
      const delay = this.previewHwnd !== null ? 70 : 320;
      this.previewTimer = window.setTimeout(() => {
        const r = btn.getBoundingClientRect();
        const centerX = Math.round(r.left + r.width / 2);
        this.previewHwnd = targetHwnd;
        this.pinnedHoverX = centerX;
        this.setPreviewHighlight(Number(btn.dataset.appIdx));
        this.syncHitRegionsNow();
        this.tipEl.classList.remove("show");
        if (wins.length > 1) {
          const stableWins = [...wins].sort((a, b) => a.hwnd - b.hwnd).slice(0, 4);
          void showMultiWindowPreview(
            stableWins,
            centerX,
            Math.round(r.top),
            this.store.settings.pos
          );
        } else {
          void showWindowPreview(
            targetHwnd,
            app.title || app.name,
            centerX,
            Math.round(r.top),
            this.store.settings.pos
          );
        }
      }, delay);
    });

    // Mouse wheel over multi-window app icon rapidly cycles through its windows/tabs
    this.centerPill.addEventListener(
      "wheel",
      (e) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-app-idx]");
        if (!btn) return;
        const app = this.apps[Number(btn.dataset.appIdx)];
        const wins = app?.windows || [];
        if (!app || wins.length <= 1) return;
        e.preventDefault();
        const now = Date.now();
        if (now - this.lastWheelSwitchAt < 150) return;
        this.lastWheelSwitchAt = now;

        const sorted = [...wins].sort((a, b) => a.hwnd - b.hwnd);
        let curIdx = sorted.findIndex((w) => w.active);
        if (curIdx < 0) {
          const saved = this.wheelIdxByApp.get(app.id);
          curIdx = typeof saved === "number" && saved < sorted.length ? saved : 0;
        }
        const step = e.deltaY > 0 ? 1 : -1;
        const nextIdx = (curIdx + step + sorted.length) % sorted.length;
        const nextWin = sorted[nextIdx];
        this.wheelIdxByApp.set(app.id, nextIdx);
        this.apps = this.apps.map((a) =>
          a.id === app.id
            ? {
                ...a,
                hwnd: nextWin.hwnd,
                windows: sorted.map((w, i) => ({ ...w, active: i === nextIdx })),
              }
            : a
        );
        void activateApp(nextWin.hwnd, app.path, true).then((err) => {
          if (err && err.includes("UIPI_ADMIN")) {
            void pushNotification(
              {
                title: `🔒 ${app.name} cần quyền Admin`,
                body: "Ứng dụng này đang chạy quyền Admin nên Windows chặn bật từ Dock thường — hãy bật 'Khởi động lại Admin' trong Cài đặt → Hệ thống & Game.",
              },
              this.store.settings.pos
            );
          }
        });
        if (this.previewHwnd !== null) {
          const r = btn.getBoundingClientRect();
          this.previewHwnd = nextWin.hwnd;
          void showMultiWindowPreview(
            sorted.slice(0, 4).map((w) => ({ ...w, active: w.hwnd === nextWin.hwnd })),
            Math.round(r.left + r.width / 2),
            Math.round(r.top),
            this.store.settings.pos
          );
        }
      },
      { passive: false }
    );

    // Middle-click on any Dock app icon opens a brand-new instance (just like Windows Taskbar!)
    this.centerPill.addEventListener("mousedown", (e) => {
      if (e.button === 1 && (e.target as HTMLElement | null)?.closest("[data-app-idx]")) {
        e.preventDefault();
      }
    });
    this.centerPill.addEventListener("auxclick", (e) => {
      if (e.button !== 1) return;
      const target = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-app-idx]");
      if (!target) return;
      const app = this.apps[Number(target.dataset.appIdx)];
      if (!app?.path) return;
      e.preventDefault();
      this.launchingAppIds.add(app.id);
      target.classList.add("pro2-launching");
      window.setTimeout(() => {
        this.launchingAppIds.delete(app.id);
        target.classList.remove("pro2-launching");
      }, 650);
      void activateApp(null, app.path);
    });

    // Smart Show Desktop / Restore Last App on clicking empty Dock bar space:
    // - Inside an app/browser -> click empty Dock space -> Show Desktop (0 flash)
    // - On Desktop -> click empty Dock space -> Restore the app(s) you just came from!
    this.root.addEventListener("click", (e) => {
      if (e.button !== 0 || this.suppressAppClick) return;
      const target = e.target as HTMLElement | null;
      if (
        !target ||
        target.closest(
          "button, a, input, [data-app-idx], [data-folder-id], [data-p2], [data-p2-media], [data-tray-idx]"
        )
      ) {
        return;
      }
      if (this.openPopupKey) {
        this.closeActivePopup();
        return;
      }
      void toggleShowDesktopSmart(Boolean(this.store.settings.showDesktopDockMonitorOnly));
    });

    // Scroll wheel on empty Dock bar space cycles through open windows like Alt+Tab!
    this.root.addEventListener(
      "wheel",
      (e) => {
        if (!isTauri()) return;
        const target = e.target as HTMLElement | null;
        if (
          !target ||
          target.closest(
            "#p2-vol, [data-app-idx], [data-folder-id], [data-p2], [data-p2-media], [data-tray-idx]"
          )
        ) {
          return;
        }
        e.preventDefault();
        const now = Date.now();
        if (now - this.lastWheelSwitchAt < 180) return;
        this.lastWheelSwitchAt = now;
        void cycleOpenWindows(e.deltaY > 0 ? 1 : -1);
      },
      { passive: false }
    );

    // Center Pill App & Folder Clicks & Right-Click Context Menu
    this.centerPill.addEventListener("click", (e) => {
      if (this.suppressAppClick) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(
        "[data-app-idx], [data-folder-id], [data-p2]"
      );
      if (!target) return;
      if (target.dataset.p2 === "trash") {
        void openRecycleBin();
        return;
      }
      if (target.dataset.folderId) {
        const fKey = `folder:${target.dataset.folderId}`;
        if (this.shouldToggleClose(fKey)) {
          this.resetCenterHover(true);
          return;
        }
        if (this.openPopupKey) this.closeActivePopup();
        const folder = (this.store.settings.appFolders || []).find(
          (f) => f.id === target.dataset.folderId
        );
        if (folder) {
          const r = target.getBoundingClientRect();
          const centerX = Math.round(r.left + r.width / 2);
          this.openPopupKey = fKey;
          this.pinnedHoverX = centerX;
          this.setPreviewHighlight(null, folder.id);
          this.applyMagnification(centerX, true);
          this.syncHitRegionsNow();
          const enriched = {
            ...folder,
            mode: "view",
            apps: folder.apps.map((fa) => {
              const live = this.apps.find((a) => a.path.toLowerCase() === fa.path.toLowerCase());
              return {
                ...fa,
                iconDataUrl: live?.iconDataUrl || fa.iconDataUrl || null,
                hwnd: live?.hwnd ?? fa.hwnd ?? null,
                running: live?.running ?? false,
                active: live?.active ?? false,
              };
            }),
          };
          void broadcastSettings(this.store.settings);
          void showFolderPopupWindow(
            enriched,
            centerX,
            this.getAnchorTop(this.centerPill),
            this.store.settings.pos
          );
        }
        return;
      }
      const idx = Number(target.dataset.appIdx);
      const app = this.apps[idx];
      if (!app) return;
      window.clearTimeout(this.previewTimer);
      window.clearTimeout(this.previewHideTimer);
      if (this.previewHwnd !== null) {
        this.previewHwnd = null;
        void hideTabPreview();
      }
      // Left-click: single-window toggles/activates; multi-window cycles open sequentially then minimize sequentially!
      const wins = app.windows || [];
      if (wins.length > 1) {
        const sorted = [...wins].sort((a, b) => a.hwnd - b.hwnd);
        const now = Date.now();
        let entry = this.multiCycle.get(app.id);
        const sameSet =
          entry &&
          entry.order.length === sorted.length &&
          sorted.every((w) => entry!.order.includes(w.hwnd));
        if (!entry || !sameSet || now - entry.lastAt > 8000) {
          const activeWin = sorted.find((w) => w.active);
          if (activeWin) {
            const order = [activeWin.hwnd, ...sorted.filter((w) => w.hwnd !== activeWin.hwnd).map((w) => w.hwnd)];
            entry = { order, phase: "open", idx: 1, lastAt: now };
          } else {
            entry = { order: sorted.map((w) => w.hwnd), phase: "open", idx: 0, lastAt: now };
          }
        }
        if (entry.phase === "open") {
          void activateApp(entry.order[entry.idx], app.path, true).then((err) => {
            if (err && err.includes("UIPI_ADMIN")) {
              void pushNotification(
                {
                  title: `🔒 ${app.name} cần quyền Admin`,
                  body: "Ứng dụng này đang chạy quyền Admin nên Windows chặn bật từ Dock thường — hãy bật 'Khởi động lại Admin' trong Cài đặt → Hệ thống & Game.",
                },
                this.store.settings.pos
              );
            }
          });
          entry.idx += 1;
          if (entry.idx >= entry.order.length) {
            entry.phase = "close";
            entry.idx = entry.order.length - 1;
          }
        } else {
          void minimizeAppWindow(entry.order[entry.idx]);
          entry.idx -= 1;
          if (entry.idx < 0) {
            entry.phase = "open";
            entry.idx = 0;
          }
        }
        entry.lastAt = now;
        this.multiCycle.set(app.id, entry);
      } else {
        if (!app.running) {
          this.launchingAppIds.add(app.id);
          target.classList.add("pro2-launching");
          window.setTimeout(() => {
            this.launchingAppIds.delete(app.id);
            target.classList.remove("pro2-launching");
          }, 1450);
        } else if (app.hwnd && this.flashingHwnds.delete(app.hwnd)) {
          target.classList.remove("pro2-attn");
        }
        void activateApp(app.hwnd, app.path, false).then((err) => {
          if (err && err.includes("UIPI_ADMIN")) {
            void pushNotification(
              {
                title: `🔒 ${app.name} cần quyền Admin`,
                body: "Ứng dụng này đang chạy quyền Admin nên Windows chặn bật từ Dock thường — hãy bật 'Khởi động lại Admin' trong Cài đặt → Game & Hệ thống (app mới mở từ Dock vẫn chạy quyền thường).",
              },
              this.store.settings.pos
            );
          }
        });
      }
      this.resetCenterHover(true);
      this.onAppActivated();
    });

    this.centerPill.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      const folderBtn = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-folder-id]");
      if (folderBtn?.dataset.folderId) {
        const folder = (this.store.settings.appFolders || []).find(
          (f) => f.id === folderBtn.dataset.folderId
        );
        if (folder) {
          const enriched = {
            ...folder,
            mode: "edit",
            apps: folder.apps.map((fa) => {
              const live = this.apps.find((a) => a.path.toLowerCase() === fa.path.toLowerCase());
              return {
                ...fa,
                iconDataUrl: live?.iconDataUrl || fa.iconDataUrl || null,
                hwnd: live?.hwnd ?? fa.hwnd ?? null,
                running: live?.running ?? false,
                active: live?.active ?? false,
              };
            }),
          };
          const r = folderBtn.getBoundingClientRect();
          void broadcastSettings(this.store.settings);
          void showFolderPopupWindow(
            enriched,
            Math.round(r.left + r.width / 2),
            this.getAnchorTop(this.centerPill),
            this.store.settings.pos
          );
        }
        return;
      }
      const target = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-app-idx]");
      if (!target) {
        void toggleSettingsWindow(true);
        return;
      }
      const idx = Number(target.dataset.appIdx);
      const app = this.apps[idx];
      if (!app) return;
      const r = target.getBoundingClientRect();
      void broadcastSettings(this.store.settings);
      void showAppContextPopup(app, Math.round(r.left + r.width / 2), Math.round(r.top), this.store.settings.pos);
    });

    // Drag-to-reorder app icons directly on Center Pill
    this.centerPill.addEventListener("pointerdown", (e) => {
      if (this.openPopupKey && !(e.target as HTMLElement | null)?.closest("[data-folder-id]")) {
        this.closeActivePopup();
      }
      if (e.button !== 0) return;
      const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-app-idx]");
      if (!btn || btn.dataset.appIdx === undefined) return;
      this.dragReorder = {
        pointerId: e.pointerId,
        fromIdx: Number(btn.dataset.appIdx),
        startX: e.clientX,
        active: false,
      };
    });

    window.addEventListener("pointermove", (e) => {
      const dr = this.dragReorder;
      if (!dr || e.pointerId !== dr.pointerId) return;
      if (!dr.active) {
        if (Math.abs(e.clientX - dr.startX) < 8) return;
        dr.active = true;
        this.suppressAppClick = true;
      }
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-app-idx]");
      if (!el || el.dataset.appIdx === undefined) return;
      const toIdx = Number(el.dataset.appIdx);
      if (toIdx === dr.fromIdx || !this.apps[dr.fromIdx] || !this.apps[toIdx]) return;
      const [moved] = this.apps.splice(dr.fromIdx, 1);
      this.apps.splice(toIdx, 0, moved);
      dr.fromIdx = toIdx;
      this.renderCenterPill();
    });

    const finishDrag = (e: PointerEvent) => {
      const dr = this.dragReorder;
      if (!dr || e.pointerId !== dr.pointerId) return;
      const wasActive = dr.active;
      this.dragReorder = null;
      if (wasActive) {
        const pinnedIds = this.apps.filter((a) => a.pinned).map((a) => a.id);
        if (pinnedIds.length > 0) {
          void reorderPinnedApps(pinnedIds);
        }
        window.setTimeout(() => {
          this.suppressAppClick = false;
        }, 120);
      }
    };
    window.addEventListener("pointerup", finishDrag);
    window.addEventListener("pointercancel", finishDrag);

    // Left Pill Clicks (Weather & Media — click same button again to toggle closed!)
    this.leftPill.addEventListener("click", (e) => {
      const mediaBtn = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-p2-media]");
      if (mediaBtn) {
        const cmd = mediaBtn.dataset.p2Media as "toggle" | "next" | "prev";
        void mediaControl(cmd);
        return;
      }
      const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-p2]");
      if (!btn) {
        this.closeActivePopup();
        return;
      }
      const key = btn.dataset.p2 || "";
      if (this.shouldToggleClose(key)) return;
      if (this.openPopupKey) this.closeActivePopup();
      const br = btn.getBoundingClientRect();
      const ax = Math.round(br.left + br.width / 2);
      const ay = this.getAnchorTop(this.leftPill);
      void broadcastSettings(this.store.settings);
      if (key === "weather") {
        this.openPopupKey = "weather";
        void showWeatherPopupWindow(this.weather, ax, ay, this.store.settings.pos);
      } else if (key === "agy-quota") {
        this.openPopupKey = "agy-quota";
        const payload = mergeWithManualQuota(this.agyQuota);
        void showAgyQuotaPopupWindow(payload, ax, ay, this.store.settings.pos);
      } else if (key === "taskmgr") {
        void openTaskManager();
      } else if (key === "video") {
        void safeInvoke("toggle_video_player", { open: null, payload: null });
      } else if (key === "media" && this.media) {
        this.openPopupKey = "media";
        const resolved = this.resolveMediaCover(this.media);
        const mediaPayload = resolved.src
          ? { ...this.media, coverDataUrl: resolved.src }
          : this.media;
        void showMediaPopupWindow(mediaPayload, ax, ay, this.store.settings.pos);
      }
    });

    // Right Pill Clicks (Tray, Lang, Volume, Calendar, Quick Settings, Settings — toggle on re-click!)
    this.rightPill.addEventListener("click", (e) => {
      const trayIco = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-tray-idx]");
      if (trayIco) {
        this.closeActivePopup();
        const ic = this.trayIcons[Number(trayIco.dataset.trayIdx)];
        if (ic) {
          void invokeSystrayIcon(ic.hwnd, ic.uid, ic.callbackMsg, ic.version, "left").then((err) => {
            if (err) {
              void pushNotification(
                {
                  title: "🔒 Cần quyền Admin",
                  body: "App này đang chạy quyền Admin — hãy bật 'Khởi động lại với quyền Admin' trong Cài đặt → Game & Hệ thống (hoặc bấm ↗ khay gốc).",
                },
                this.store.settings.pos
              );
            }
          });
        }
        return;
      }
      const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-p2]");
      if (!btn) {
        this.closeActivePopup();
        return;
      }
      const key = btn.dataset.p2 || "";
      if (["tray", "vol", "cal", "qs", "notif"].includes(key) && this.shouldToggleClose(key)) {
        return;
      }
      if (this.openPopupKey) this.closeActivePopup();
      const r = btn.getBoundingClientRect();
      const ax = Math.round(r.left + r.width / 2);
      const ay = this.getAnchorTop(this.rightPill);
      const pos = this.store.settings.pos;
      void broadcastSettings(this.store.settings);

      switch (key) {
        case "tray":
          this.openPopupKey = "tray";
          void showSystrayPopupWindow(ax, ay, pos);
          break;
        case "lang":
          void switchInputLanguage();
          break;
        case "vol":
          this.openPopupKey = "vol";
          void showVolumePopupWindow(
            this.audio.volume,
            this.audio.muted,
            this.brightness,
            ax,
            ay,
            pos
          );
          break;
        case "cal": {
          this.openPopupKey = "cal";
          void safeEmit("calendar:state", this.store.calendar);
          void toggleCalendarWindow(ax, pos, true, ay);
          break;
        }
        case "qs":
          this.openPopupKey = "qs";
          void showQuickSettingsPopupWindow(
            {
              online: this.status.online,
              layout: this.status.layout || "VIE",
              volume: this.audio.volume,
              muted: this.audio.muted,
              brightness: this.brightness,
              ecoMode: Boolean(this.store.settings.ecoMode),
              dynamicIsland: Boolean(this.store.settings.dynamicIsland),
            },
            ax,
            ay,
            pos
          );
          break;
        case "taskmgr":
          void openTaskManager();
          break;
        case "noti":
          void pushNotification(
            { title: "antiSky dock pro 2", body: "Không có thông báo mới · Nhấn Alt+V mở Video" },
            pos
          );
          break;
        case "settings":
          void toggleSettingsWindow();
          break;
        case "notif":
          this.openPopupKey = "notif";
          void showNotificationsPopupWindow(ax, ay, pos);
          break;
      }
    });

    // Right-click inline tray icon -> native tray context menu; right-click right pill -> settings
    this.rightPill.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      const trayIco = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-tray-idx]");
      if (trayIco) {
        const ic = this.trayIcons[Number(trayIco.dataset.trayIdx)];
        if (ic) {
          void invokeSystrayIcon(ic.hwnd, ic.uid, ic.callbackMsg, ic.version, "right").then((err) => {
            if (err) {
              void pushNotification(
                {
                  title: "🔒 Cần quyền Admin",
                  body: "App này đang chạy quyền Admin — hãy bật 'Khởi động lại với quyền Admin' trong Cài đặt → Game & Hệ thống (hoặc bấm ↗ khay gốc).",
                },
                this.store.settings.pos
              );
            }
          });
        }
        return;
      }
      void toggleSettingsWindow(true);
    });

    // Scroll wheel on Volume icon adjusts master volume ±5%
    this.volBtn.addEventListener(
      "wheel",
      (e) => {
        if (!isTauri()) return;
        e.preventDefault();
        const delta = e.deltaY < 0 ? 5 : -5;
        void getAudioState().then((st) => {
          const cur = st ? st.volume : this.audio.volume;
          const next = Math.max(0, Math.min(100, cur + delta));
          this.setAudio({ volume: next, muted: next === 0 });
          void setMasterVolume(next);
        });
      },
      { passive: false }
    );
  }
}
