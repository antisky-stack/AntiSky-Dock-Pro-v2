import { esc, type AudioOutputDevice } from "../../core/state";
import type { TrayIconEntry } from "../../core/tauri-bridge";

export interface VolumePopupViewInput {
  volume: number;
  muted: boolean;
  outputDevices: AudioOutputDevice[];
}

export function buildVolumePopupHtml(input: VolumePopupViewInput): string {
  const { volume, outputDevices } = input;
  const muted = input.muted || volume === 0;
  const volSvg = muted
    ? `<svg viewBox="0 0 24 24"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`
    : `<svg viewBox="0 0 24 24"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`;

  const devsHtml = outputDevices.length
    ? outputDevices
        .map(
          (dev) =>
            `<button type="button" class="p2-dev-row${dev.isDefault ? " active" : ""}" data-dev-id="${esc(dev.id)}" title="${esc(dev.name)}">` +
            `<i class="p2-dev-bar"></i>` +
            `<span class="p2-dev-ico">🔊</span>` +
            `<span class="p2-dev-name">${esc(dev.name)}</span>` +
            `</button>`
        )
        .join("")
    : `<div class="p2-dev-empty">Default Audio Output</div>`;

  return (
    `<div class="p2-vol-card">` +
    `<div class="p2-slider-row p2-vol-slider-row">` +
    `<button type="button" class="p2-sico" data-vol-mute="1" title="Mute / Unmute">${volSvg}</button>` +
    `<input type="range" class="p2-range" id="ctx-vol-r" min="0" max="100" value="${volume}" style="--pct:${volume}%" />` +
    `<span class="p2-sval" id="ctx-vol-b">${muted ? "0" : volume}</span>` +
    `</div>` +
    `<div class="p2-dev-lbl">Output device</div>` +
    `<div class="p2-dev-list">${devsHtml}</div>` +
    `<button type="button" class="p2-vol-more" data-sound-settings="1"><span>More sound settings</span><span>›</span></button>` +
    `</div>`
  );
}

export interface SystrayPopupViewInput {
  trayIcons: TrayIconEntry[];
  pinnedProcs: string[];
  pinEditMode: boolean;
}

export function buildSystrayPopupHtml(input: SystrayPopupViewInput): string {
  const { trayIcons, pinnedProcs, pinEditMode } = input;
  const gridHtml = trayIcons.length
    ? `<div class="p2-st-grid${pinEditMode ? " editing" : ""}">` +
      trayIcons
        .map((ic, i) => {
          const procKey = (ic.processName || ic.id).toLowerCase();
          const isPinned = pinnedProcs.includes(procKey);
          return (
            `<div class="p2-st-cell${isPinned && pinEditMode ? " pinned" : ""}">` +
            `<button type="button" class="p2-st-tile" data-st-i="${i}" data-st-pin-key="${esc(procKey)}" title="${esc(ic.tooltip || ic.processName)}">` +
            (ic.iconDataUrl
              ? `<img src="${ic.iconDataUrl}" alt="" />`
              : `<span>${esc((ic.processName || "A").slice(0, 2).toUpperCase())}</span>`) +
            `</button>` +
            (pinEditMode
              ? `<span class="p2-st-check${isPinned ? " on" : ""}">${isPinned ? "✓" : "+"}</span>`
              : "") +
            `</div>`
          );
        })
        .join("") +
      `</div>`
    : `<div class="st-empty">Chưa có icon nào.<br/>Bấm <b>↻</b> hoặc <b>↗ Gốc</b>.</div>`;

  return (
    `<div class="p2-st-card">` +
    `<div class="p2-st-hdr">` +
    `<span class="p2-st-title">Khay hệ thống <b class="p2-st-cnt">${trayIcons.length}</b></span>` +
    `<div class="p2-st-acts">` +
    `<button type="button" class="p2-st-chip${pinEditMode ? " on" : ""}" data-st-edit="1" title="Chọn icon ghim ra thanh Dock">${pinEditMode ? "✓ Xong" : "✎ Ghim"}</button>` +
    `<button type="button" class="p2-st-chip" data-st-ref="1" title="Quét lại">↻</button>` +
    `<button type="button" class="p2-st-chip" data-st-native="1" title="Mở khay Windows gốc">↗</button>` +
    `</div></div>` +
    gridHtml +
    `<div class="p2-st-foot" id="st-tip">${
      pinEditMode ? "Bấm vào icon để chọn / bỏ ghim ra thanh Dock" : "Trái: mở · Phải: menu ứng dụng"
    }</div>` +
    `</div>`
  );
}
