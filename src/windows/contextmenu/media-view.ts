import { esc, type MediaState, type WeatherForecastPayload } from "../../core/state";
import type { MediaQueuePayload, MediaSessionSummary } from "../../core/tauri-bridge";

export interface MediaHistoryEntry {
  title: string;
  artist: string;
  sourceApp: string;
  coverDataUrl: string | null;
}

export function fmtSec(s: number): string {
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${String(r).padStart(2, "0")}`;
}

export function buildWeatherPopupHtml(w: WeatherForecastPayload): string {
  return (
    `<div class="p2-wx-card">` +
    `<div class="p2-wx-top">` +
    `<div><div class="p2-wx-city">${esc(w.city)}</div><div class="p2-wx-temp">${w.temp}°C</div></div>` +
    `<div class="p2-wx-right"><div class="p2-wx-bigico">${w.icon}</div><div class="p2-wx-cond">${esc(w.condition)}</div><div class="p2-wx-hl">C:${w.high}°C  T:${w.low}°C</div></div>` +
    `</div>` +
    `<div class="p2-wx-sep"></div>` +
    `<div class="p2-wx-hours">` +
    w.hourly
      .slice(0, 6)
      .map(
        (h) =>
          `<div class="p2-wx-h"><span>${esc(h.label)}</span><b>${h.icon}</b><em>${h.temp}°C</em></div>`
      )
      .join("") +
    `</div></div>`
  );
}

export interface MediaPopupViewInput {
  mediaData: MediaState | null;
  mediaQueue: MediaQueuePayload | null;
  mediaSessions: MediaSessionSummary[];
  mediaQueueTab: "queue" | "history";
  mediaHistory: MediaHistoryEntry[];
}

export function buildMediaPopupHtml(input: MediaPopupViewInput): string {
  const { mediaData, mediaQueue, mediaSessions, mediaQueueTab, mediaHistory } = input;
  const m: MediaState = mediaData || {
    hasSession: false,
    title: "Chưa phát nhạc",
    artist: "Mở Video hoặc phát nhạc",
    sourceApp: "Media",
    playing: false,
    position: 0,
    duration: 0,
    coverDataUrl: null,
  };
  const dur = Math.max(1, m.duration || 0);
  const pct = m.duration > 0 ? Math.min(100, (m.position / dur) * 100) : 0;
  const art = m.coverDataUrl
    ? `<img class="p2-mc-art" src="${esc(m.coverDataUrl)}" alt="" />`
    : `<div class="p2-mc-art">🎵</div>`;

  const qItems = mediaQueue?.items || [];
  const hasQueue = qItems.length > 0 && typeof mediaQueue?.tabId === "number";
  const activeTab: "queue" | "history" = hasQueue ? mediaQueueTab : "history";

  let queueListHtml = "";
  if (activeTab === "queue" && hasQueue) {
    queueListHtml = qItems
      .map((item, i) => {
        const isCurrent =
          Boolean(item.active) ||
          (Boolean(m.title) &&
            item.title.toLowerCase().trim() === m.title.toLowerCase().trim());
        const thumb = item.thumb
          ? `<img class="p2-mc-qthumb" src="${esc(item.thumb)}" alt="" loading="lazy" />`
          : `<div class="p2-mc-qthumb">♪</div>`;
        return (
          `<button type="button" class="p2-mc-qitem${isCurrent ? " on" : ""}" data-mc-qidx="${i}">` +
          thumb +
          `<span class="p2-mc-qmeta">` +
          `<b title="${esc(item.title)}">${esc(item.title)}</b>` +
          `<small>${esc(item.artist || mediaQueue?.site || "")}</small>` +
          `</span>` +
          (item.duration
            ? `<span class="p2-mc-qdur">${esc(item.duration)}</span>`
            : isCurrent
              ? `<span class="p2-mc-qdur">▶</span>`
              : "") +
          `</button>`
        );
      })
      .join("");
  } else {
    const sessChips =
      mediaSessions.length > 1
        ? `<div class="p2-mc-sbar">` +
          mediaSessions
            .map(
              (s) =>
                `<button type="button" class="p2-mc-schip${s.active ? " on" : ""}" data-mc-sess="${esc(s.id)}" title="${esc(s.title || s.sourceApp)}">${s.playing ? "▶ " : ""}${esc(s.sourceApp)}</button>`
            )
            .join("") +
          `</div>`
        : "";
    const histRows =
      mediaHistory.length > 0
        ? mediaHistory
            .map((h) => {
              const isCurrent =
                Boolean(m.title) &&
                h.title.toLowerCase() === m.title.toLowerCase().trim();
              const thumb = h.coverDataUrl
                ? `<img class="p2-mc-qthumb" src="${esc(h.coverDataUrl)}" alt="" />`
                : `<div class="p2-mc-qthumb">♪</div>`;
              return (
                `<div class="p2-mc-qitem hist${isCurrent ? " on" : ""}">` +
                thumb +
                `<span class="p2-mc-qmeta">` +
                `<b title="${esc(h.title)}">${esc(h.title)}</b>` +
                `<small>${esc(h.artist || h.sourceApp)}</small>` +
                `</span>` +
                (isCurrent ? `<span class="p2-mc-qdur">Đang phát</span>` : "") +
                `</div>`
              );
            })
            .join("")
        : `<div class="p2-mc-qempty">Mở YouTube / Spotify hoặc cài Extension <b>antiSky Dock Bridge</b> để xem & chọn bài trong danh sách phát</div>`;
    queueListHtml = sessChips + histRows;
  }

  const headerTitle =
    activeTab === "queue" && hasQueue
      ? `${esc(mediaQueue?.site || "Danh sách phát")} · ${qItems.length}`
      : mediaSessions.length > 1
        ? `Nguồn phát (${mediaSessions.length}) & Vừa nghe`
        : `Vừa nghe gần đây${mediaHistory.length ? ` · ${mediaHistory.length}` : ""}`;

  const tabSwitcher = hasQueue
    ? `<div class="p2-mc-qtabs">` +
      `<button type="button" class="${activeTab === "queue" ? "on" : ""}" data-mc-qtab="queue">Danh sách</button>` +
      `<button type="button" class="${activeTab === "history" ? "on" : ""}" data-mc-qtab="history">Gần đây</button>` +
      `</div>`
    : "";

  return (
    `<div class="p2-mc-wrap">` +
    `<div class="p2-mc-queue">` +
    `<div class="p2-mc-qhead"><span>${headerTitle}</span>${tabSwitcher}</div>` +
    `<div class="p2-mc-qlist">${queueListHtml}</div>` +
    `</div>` +
    `<div class="p2-mc-card">` +
    `<div class="p2-mc-top">` +
    art +
    `<div class="p2-mc-info">` +
    `<div class="p2-mc-src">${esc(m.sourceApp || "Media")}</div>` +
    `<div class="p2-mc-title" title="${esc(m.title)}">${esc(m.title || "Now Playing")}</div>` +
    `<div class="p2-mc-artist">${esc(m.artist || "")}</div>` +
    `</div></div>` +
    `<div class="p2-mc-prog">` +
    `<div class="p2-mc-bar" data-mc-seek="1"><i id="p2-mc-pg" style="width:${pct.toFixed(1)}%"></i></div>` +
    `<div class="p2-mc-times"><span id="p2-mc-pos">${fmtSec(m.position)}</span><span>${m.duration > 0 ? fmtSec(m.duration) : "Live"}</span></div>` +
    `</div>` +
    `<div class="p2-mc-ctl">` +
    `<button type="button" data-mc-cmd="prev" title="Bài trước"><svg viewBox="0 0 24 24"><path d="M6 5h2v14H6zM20 5v14L9 12z"/></svg></button>` +
    `<button type="button" class="play" data-mc-cmd="toggle" title="Phát / Tạm dừng">${
      m.playing
        ? `<svg viewBox="0 0 24 24"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>`
        : `<svg viewBox="0 0 24 24"><path d="M7 4v16l13-8z"/></svg>`
    }</button>` +
    `<button type="button" data-mc-cmd="next" title="Bài sau"><svg viewBox="0 0 24 24"><path d="M16 5h2v14h-2zM4 5v14l11-7z"/></svg></button>` +
    `</div></div></div>`
  );
}
