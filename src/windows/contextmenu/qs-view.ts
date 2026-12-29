import { esc, type QuickTogglesState } from "../../core/state";
import type {
  MonitorBrightnessInfo,
  WifiNetworkInfo,
  WinNotificationItem,
} from "../../core/tauri-bridge";

function fmtNotifTime(tsMs: number): string {
  if (!tsMs) return "";
  const diffMin = Math.max(0, Math.floor((Date.now() - tsMs) / 60_000));
  if (diffMin < 1) return "Vừa xong";
  if (diffMin < 60) return `${diffMin}p trước`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `${diffH}g trước`;
  return `${Math.floor(diffH / 24)}n trước`;
}

export interface NotificationsPopupViewInput {
  items: WinNotificationItem[];
  dismissedIds: Set<string>;
  loading: boolean;
}

export function buildNotificationsPopupHtml(input: NotificationsPopupViewInput): string {
  const { items, dismissedIds, loading } = input;
  const visible = items.filter((n) => !dismissedIds.has(n.id));
  const listHtml = loading
    ? `<div class="p2-wifi-empty">⏳ Đang tải thông báo…</div>`
    : visible.length
      ? `<div class="p2-nf-list">` +
        visible
          .map(
            (n) =>
              `<div class="p2-nf-item"${n.link ? ` data-nf-link="${esc(n.link)}" style="cursor:pointer" title="Bấm để mở liên kết"` : ""}>` +
              `<div class="p2-nf-top">` +
              `<span class="p2-nf-app">${esc(n.app)}${n.link ? " ↗" : ""}</span>` +
              `<span class="p2-nf-time">${esc(fmtNotifTime(n.timestampMs))}</span>` +
              `<button type="button" class="p2-nf-del" data-nf-del="${esc(n.id)}" title="Ẩn thông báo">×</button>` +
              `</div>` +
              `<div class="p2-nf-title">${esc(n.title)}</div>` +
              (n.body ? `<div class="p2-nf-body">${esc(n.body)}</div>` : "") +
              `</div>`
          )
          .join("") +
        `</div>`
      : `<div class="p2-wifi-empty">Không có thông báo mới</div>`;

  return (
    `<div class="p2-qs-card p2-nf-card">` +
    `<div class="p2-qs-subhdr">` +
    `<b>🔔 Thông báo${visible.length ? ` <span class="p2-nf-cnt">${visible.length}</span>` : ""}</b>` +
    `<div class="p2-st-acts">` +
    `<button type="button" class="p2-st-chip" data-nf-refresh="1" title="Làm mới">↻</button>` +
    (visible.length
      ? `<button type="button" class="p2-st-chip" data-nf-clear="1" title="Xóa tất cả">Xóa hết</button>`
      : "") +
    `<button type="button" class="p2-st-chip" data-nf-win="1" title="Mở Trung tâm thông báo Windows">↗</button>` +
    `</div></div>` +
    listHtml +
    `</div>`
  );
}

export interface QuickSettingsPopupViewInput {
  subView: "main" | "wifi" | "brightness";
  wifiLoading: boolean;
  wifiNetworks: WifiNetworkInfo[];
  wifiPromptSsid: string | null;
  wifiStatusMsg: string;
  brMonitors: MonitorBrightnessInfo[];
  volume: number;
  muted: boolean;
  brightness: number;
  quickToggles: QuickTogglesState;
  online: boolean;
}

export function buildQuickSettingsPopupHtml(input: QuickSettingsPopupViewInput): string {
  const {
    subView,
    wifiLoading,
    wifiNetworks,
    wifiPromptSsid,
    wifiStatusMsg,
    brMonitors,
    volume,
    brightness,
    quickToggles,
    online,
  } = input;

  if (subView === "wifi") {
    const listHtml = wifiLoading
      ? `<div class="p2-wifi-empty">⏳ Đang quét mạng Wi-Fi xung quanh…</div>`
      : wifiNetworks.length
        ? `<div class="p2-wifi-list">` +
          wifiNetworks
            .map((w) => {
              const bars = w.signal >= 75 ? "▂▄▆█" : w.signal >= 45 ? "▂▄▆" : w.signal >= 20 ? "▂▄" : "▂";
              const isPrompt = wifiPromptSsid === w.ssid;
              return (
                `<div class="p2-wifi-item${w.connected ? " connected" : ""}">` +
                `<button type="button" class="p2-wifi-row" data-wifi-ssid="${esc(w.ssid)}" data-wifi-conn="${w.connected ? "1" : "0"}" data-wifi-saved="${w.saved ? "1" : "0"}" data-wifi-sec="${w.secured ? "1" : "0"}">` +
                `<span class="p2-wifi-sig" title="${w.signal}%">${bars}</span>` +
                `<span class="p2-wifi-name">${esc(w.ssid)}${w.connected ? `<small>Đã kết nối</small>` : w.saved ? `<small>Đã lưu · ${w.signal}%</small>` : `<small>${w.secured ? "🔒 " : ""}${w.signal}%</small>`}</span>` +
                `<span class="p2-wifi-act">${w.connected ? "Ngắt" : "Kết nối"}</span>` +
                `</button>` +
                (isPrompt
                  ? `<div class="p2-wifi-pw">` +
                    `<input type="password" id="p2-wifi-pwinp" placeholder="Nhập mật khẩu Wi-Fi…" autocomplete="off" />` +
                    `<button type="button" class="p2-st-chip on" data-wifi-pwgo="${esc(w.ssid)}">Kết nối</button>` +
                    `</div>`
                  : "") +
                `</div>`
              );
            })
            .join("") +
          `</div>`
        : `<div class="p2-wifi-empty">Không tìm thấy mạng Wi-Fi nào.<br/>Bật Wi-Fi (và bật <b>Location</b> trên Win 11 24H2) rồi bấm ↻ Quét lại.</div>`;

    return (
      `<div class="p2-qs-card">` +
      `<div class="p2-qs-subhdr">` +
      `<button type="button" class="p2-st-chip" data-qs-back="1">← Quay lại</button>` +
      `<b>Mạng Wi-Fi</b>` +
      `<div class="p2-st-acts">` +
      `<button type="button" class="p2-st-chip" data-wifi-scan="1" title="Quét lại">↻</button>` +
      `<button type="button" class="p2-st-chip" data-wifi-win="1" title="Mở Wi-Fi Windows">↗</button>` +
      `</div></div>` +
      (wifiStatusMsg ? `<div class="p2-wifi-msg">${esc(wifiStatusMsg)}</div>` : "") +
      listHtml +
      `</div>`
    );
  }

  if (subView === "brightness") {
    const monRows = brMonitors.length
      ? brMonitors
          .map(
            (m) =>
              `<div class="p2-br-mon-row">` +
              `<div class="p2-br-mon-top"><span>${esc(m.name)}</span><b data-br-val="${esc(m.id)}">${m.brightness}%</b></div>` +
              `<input type="range" class="p2-range" data-br-mon="${esc(m.id)}" min="15" max="100" value="${m.brightness}" style="--pct:${m.brightness}%" />` +
              `</div>`
          )
          .join("")
      : `<div class="p2-wifi-empty">Đang nhận diện màn hình…</div>`;

    return (
      `<div class="p2-qs-card">` +
      `<div class="p2-qs-subhdr">` +
      `<button type="button" class="p2-st-chip" data-qs-back="1">← Quay lại</button>` +
      `<b>Độ sáng từng màn hình</b>` +
      `<span></span>` +
      `</div>` +
      `<div class="p2-br-mon-list">${monRows}</div>` +
      `</div>`
    );
  }

  const muted = input.muted || volume === 0;
  const volSvg = muted
    ? `<svg viewBox="0 0 24 24"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`
    : `<svg viewBox="0 0 24 24"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>`;
  const sunSvg = `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`;

  const tiles = [
    {
      key: "wifi",
      label: "Wi-Fi",
      on: quickToggles.wifi || online,
      hasList: true,
      svg: `<svg viewBox="0 0 24 24"><path d="M5 12.55a11 11 0 0 1 14.08 0M1.42 9a16 16 0 0 1 21.16 0M8.53 16.11a6 6 0 0 1 6.95 0M12 20h.01"/></svg>`,
    },
    {
      key: "bluetooth",
      label: "Bluetooth",
      on: quickToggles.bluetooth,
      hasList: false,
      svg: `<svg viewBox="0 0 24 24"><polyline points="6.5 6.5 17.5 17.5 12 23 12 1 17.5 6.5 6.5 17.5"/></svg>`,
    },
    {
      key: "airplane",
      label: "Airplane",
      on: quickToggles.airplane,
      hasList: false,
      svg: `<svg viewBox="0 0 24 24"><path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/></svg>`,
    },
    {
      key: "battery",
      label: "Battery saver",
      on: quickToggles.batterySaver,
      hasList: false,
      svg: `<svg viewBox="0 0 24 24"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
    },
    {
      key: "nightlight",
      label: "Night light",
      on: quickToggles.nightLight,
      hasList: false,
      svg: `<svg viewBox="0 0 24 24"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`,
    },
    {
      key: "hotspot",
      label: "Hotspot",
      on: quickToggles.hotspot,
      hasList: false,
      svg: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="2"/><path d="M16.24 7.76a6 6 0 0 1 0 8.49M7.76 16.24a6 6 0 0 1 0-8.49M19.07 4.93a10 10 0 0 1 0 14.14M4.93 19.07a10 10 0 0 1 0-14.14"/></svg>`,
    },
  ];

  return (
    `<div class="p2-qs-card">` +
    `<div class="p2-qs-grid">` +
    tiles
      .map((t) =>
        t.hasList
          ? `<div class="p2-qs-split${t.on ? " on" : ""}">` +
            `<button type="button" class="p2-qs-tile p2-qs-main${t.on ? " on" : ""}" data-p2-qs="${t.key}">` +
            `<span class="p2-qs-ico">${t.svg}</span>` +
            `<span class="p2-qs-lbl">${t.label}</span>` +
            `</button>` +
            `<button type="button" class="p2-qs-arrow" data-qs-wifi-list="1" title="Chọn mạng Wi-Fi để kết nối">›</button>` +
            `</div>`
          : `<button type="button" class="p2-qs-tile${t.on ? " on" : ""}" data-p2-qs="${t.key}">` +
            `<span class="p2-qs-ico">${t.svg}</span>` +
            `<span class="p2-qs-lbl">${t.label}</span>` +
            `</button>`
      )
      .join("") +
    `</div>` +
    `<div class="p2-qs-sliders">` +
    `<div class="p2-slider-row">` +
    `<span class="p2-sico">${sunSvg}</span>` +
    `<input type="range" class="p2-range" id="ctx-br-r" min="15" max="100" value="${brightness}" style="--pct:${brightness}%" />` +
    `<span class="p2-sval" id="ctx-br-b">${brightness}%</span>` +
    (brMonitors.length >= 2
      ? `<button type="button" class="p2-sico p2-br-more" data-qs-br-list="1" title="Chỉnh độ sáng riêng từng màn hình">›</button>`
      : "") +
    `</div>` +
    `<div class="p2-slider-row p2-vol-slider-row">` +
    `<button type="button" class="p2-sico" data-vol-mute="1" title="Mute / Unmute">${volSvg}</button>` +
    `<input type="range" class="p2-range" id="ctx-vol-r" min="0" max="100" value="${volume}" style="--pct:${volume}%" />` +
    `<button type="button" class="p2-sico" data-qs="win-settings" title="Dock Settings">⚙️</button>` +
    `</div>` +
    `</div>` +
    `</div>`
  );
}
