import { esc, type AntigravityQuotaPayload } from "../../core/state";

export const AGY_MANUAL_STORAGE_KEY = "antisky_agy_quota_manual_v1";

export interface AgyManualQuota {
  fiveHourPct: number;
  fiveHourResetAt: number; // unix ms, 0 if not set
  weeklyPct: number;
  weeklyResetAt: number; // unix ms, 0 if not set
  updatedAt: number;
}

export function loadManualAgyQuota(): AgyManualQuota | null {
  try {
    const raw = localStorage.getItem(AGY_MANUAL_STORAGE_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<AgyManualQuota>;
    if (typeof d.fiveHourPct !== "number" && typeof d.weeklyPct !== "number") return null;
    const now = Date.now();
    let fhPct = Math.max(0, Math.min(100, Math.round(d.fiveHourPct ?? 100)));
    let fhReset = typeof d.fiveHourResetAt === "number" ? d.fiveHourResetAt : 0;
    if (fhReset > 0 && fhReset <= now) {
      fhPct = 100;
      fhReset = 0;
    }
    let wkPct = Math.max(0, Math.min(100, Math.round(d.weeklyPct ?? 100)));
    let wkReset = typeof d.weeklyResetAt === "number" ? d.weeklyResetAt : 0;
    if (wkReset > 0 && wkReset <= now) {
      wkPct = 100;
      wkReset = 0;
    }
    return {
      fiveHourPct: fhPct,
      fiveHourResetAt: fhReset,
      weeklyPct: wkPct,
      weeklyResetAt: wkReset,
      updatedAt: typeof d.updatedAt === "number" ? d.updatedAt : now,
    };
  } catch {
    return null;
  }
}

export function saveManualAgyQuota(q: AgyManualQuota): void {
  try {
    localStorage.setItem(AGY_MANUAL_STORAGE_KEY, JSON.stringify(q));
  } catch {
    // ignore quota storage errors
  }
}

export function mergeWithManualQuota(live: AntigravityQuotaPayload | null): AntigravityQuotaPayload {
  if (live && live.available) {
    return { ...live, source: "agy-cli" };
  }
  const m = loadManualAgyQuota();
  if (m) {
    return {
      available: true,
      cliFound: Boolean(live?.cliFound),
      error: live?.error ?? null,
      fiveHourPct: m.fiveHourPct,
      fiveHourReset: m.fiveHourResetAt > 0 ? new Date(m.fiveHourResetAt).toISOString() : null,
      weeklyPct: m.weeklyPct,
      weeklyReset: m.weeklyResetAt > 0 ? new Date(m.weeklyResetAt).toISOString() : null,
      buckets: [],
      fetchedAt: m.updatedAt,
      source: "manual",
    };
  }
  return (
    live || {
      available: false,
      cliFound: false,
      error: "Chưa có dữ liệu hạn mức. Nhấn Làm mới hoặc nhập thủ công bên dưới.",
      fiveHourPct: null,
      fiveHourReset: null,
      weeklyPct: null,
      weeklyReset: null,
      buckets: [],
      fetchedAt: Date.now(),
    }
  );
}

export function parseResetMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms) || ms <= 86_400_000) return 0;
  return ms;
}

export function formatCountdownVi(iso: string | null | undefined, nowMs = Date.now()): string {
  const target = parseResetMs(iso);
  if (!target) return "Chưa kích hoạt (100%)";
  const diff = target - nowMs;
  if (diff <= 0) return "Đã hồi đầy";
  const totalMin = Math.ceil(diff / 60_000);
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days} ngày`);
  if (hours > 0) parts.push(`${hours} giờ`);
  if (mins > 0 || parts.length === 0) parts.push(`${mins} phút`);
  return parts.join(" ");
}

export function formatExactResetVi(iso: string | null | undefined): string {
  const target = parseResetMs(iso);
  if (!target) return "";
  const d = new Date(target);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) return `Hôm nay ${hh}:${mm}`;
  const dd = String(d.getDate()).padStart(2, "0");
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const dow = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"][d.getDay()];
  return `${dow} ${dd}/${mo} · ${hh}:${mm}`;
}

function pctToneClass(pct: number | null | undefined): string {
  if (typeof pct !== "number") return "tone-muted";
  if (pct <= 20) return "tone-low";
  if (pct <= 50) return "tone-mid";
  return "tone-ok";
}

function renderQuotaCard(
  title: string,
  subLabel: string,
  pct: number | null | undefined,
  resetIso: string | null | undefined,
  nowMs: number
): string {
  const hasVal = typeof pct === "number";
  const safePct = hasVal ? Math.max(0, Math.min(100, Math.round(pct))) : 0;
  const tone = pctToneClass(pct);
  const countdown = hasVal ? formatCountdownVi(resetIso, nowMs) : "Chưa đồng bộ";
  const exactAt = hasVal ? formatExactResetVi(resetIso) : "";
  return (
    `<div class="p2-agy-box ${tone}">` +
    `<div class="p2-agy-box-top">` +
    `<div><div class="p2-agy-box-title">${esc(title)}</div><div class="p2-agy-box-sub">${esc(subLabel)}</div></div>` +
    `<div class="p2-agy-pct">${hasVal ? `${safePct}%` : "—"}</div>` +
    `</div>` +
    `<div class="p2-agy-bar"><i style="width:${hasVal ? safePct : 0}%"></i></div>` +
    `<div class="p2-agy-meta">` +
    `<span class="p2-agy-cd">⏱ Hồi sau: <b>${esc(countdown)}</b></span>` +
    (exactAt ? `<span class="p2-agy-at">${esc(exactAt)}</span>` : "") +
    `</div>` +
    `</div>`
  );
}

export function buildAgyQuotaPopupHtml(
  raw: AntigravityQuotaPayload | null,
  loading: boolean,
  showManualForm: boolean
): string {
  const q = mergeWithManualQuota(raw);
  const nowMs = Date.now();
  const isLive = q.source === "agy-cli";
  const statusBadge = loading
    ? `<span class="p2-agy-badge sync">↻ Đang đồng bộ...</span>`
    : isLive
      ? `<span class="p2-agy-badge live">● agy CLI</span>`
      : q.source === "manual"
        ? `<span class="p2-agy-badge manual">● Đếm ngược thủ công</span>`
        : `<span class="p2-agy-badge warn">○ Chưa đồng bộ</span>`;

  const bucketsHtml =
    q.buckets && q.buckets.length > 0
      ? `<div class="p2-agy-sec-title">Chi tiết từng nhóm Model</div>` +
        `<div class="p2-agy-buckets">` +
        q.buckets
          .slice(0, 6)
          .map((b) => {
            const cd = formatCountdownVi(b.resetTime, nowMs);
            return (
              `<div class="p2-agy-brow">` +
              `<span class="p2-agy-bid" title="${esc(b.description)}">${esc(b.id)}</span>` +
              `<span class="p2-agy-bgrp">${esc(b.group || "")}</span>` +
              `<b class="${pctToneClass(b.remainingPct)}">${b.remainingPct}%</b>` +
              `<small>${esc(cd)}</small>` +
              `</div>`
            );
          })
          .join("") +
        `</div>`
      : "";

  const curFh = typeof q.fiveHourPct === "number" ? q.fiveHourPct : 100;
  const curWk = typeof q.weeklyPct === "number" ? q.weeklyPct : 100;
  const fhRemMin = Math.max(0, Math.round((parseResetMs(q.fiveHourReset) - nowMs) / 60_000));
  const fhH = Math.floor(fhRemMin / 60);
  const fhM = fhRemMin % 60;
  const wkRemH = Math.max(0, Math.round((parseResetMs(q.weeklyReset) - nowMs) / 3_600_000));
  const wkD = Math.floor(wkRemH / 24);
  const wkH = wkRemH % 24;

  const manualVisible = showManualForm || !q.available;
  const manualFormHtml = manualVisible
    ? `<div class="p2-agy-manual">` +
      `<div class="p2-agy-mhead"><span>Cập nhật thủ công (tự đếm ngược & tự hồi 100%)</span></div>` +
      `<div class="p2-agy-mgrid">` +
      `<label><span>5h còn (%)</span><input id="agy-in-5h" type="number" min="0" max="100" value="${curFh}" /></label>` +
      `<label><span>Hồi 5h (giờ)</span><input id="agy-in-5hh" type="number" min="0" max="5" value="${fhH}" /></label>` +
      `<label><span>Phút</span><input id="agy-in-5hm" type="number" min="0" max="59" value="${fhM}" /></label>` +
      `</div>` +
      `<div class="p2-agy-mgrid">` +
      `<label><span>Weekly (%)</span><input id="agy-in-wk" type="number" min="0" max="100" value="${curWk}" /></label>` +
      `<label><span>Hồi (ngày)</span><input id="agy-in-wkd" type="number" min="0" max="7" value="${wkD}" /></label>` +
      `<label><span>Giờ</span><input id="agy-in-wkh" type="number" min="0" max="23" value="${wkH}" /></label>` +
      `</div>` +
      `<div class="p2-agy-macts">` +
      `<button type="button" class="p2-agy-btn primary" data-agy-act="save-manual">Lưu & Đếm ngược</button>` +
      `<button type="button" class="p2-agy-btn" data-agy-act="reset-manual" title="Đặt lại 100%">Đặt 100%</button>` +
      `</div>` +
      `</div>`
    : "";

  const noteHtml = !isLive
    ? `<div class="p2-agy-note">` +
      `<span>${esc(q.error || "Cài agy CLI & chạy agy login để tự động đồng bộ hạn mức thực.")}</span>` +
      (!q.cliFound
        ? `<button type="button" class="p2-agy-btn" style="margin-top:6px;width:100%" data-agy-act="copy-install">📋 Copy lệnh cài agy CLI (PowerShell)</button>`
        : "") +
      `</div>`
    : "";

  return (
    `<div class="p2-agy-card">` +
    `<div class="p2-agy-hdr">` +
    `<div class="p2-agy-title"><span class="p2-agy-star">✦</span><b>Hạn mức Antigravity</b></div>` +
    `<div class="p2-agy-hacts">` +
    statusBadge +
    `<button type="button" class="p2-agy-ico-btn" data-agy-act="toggle-manual" title="Nhập / Chỉnh thủ công">✎</button>` +
    `<button type="button" class="p2-agy-ico-btn${loading ? " spin" : ""}" data-agy-act="refresh" title="Đồng bộ lại từ agy CLI">↻</button>` +
    `</div>` +
    `</div>` +
    `<div class="p2-agy-grid">` +
    renderQuotaCard("Chu kỳ 5 giờ", "5-Hour Rolling Window", q.fiveHourPct, q.fiveHourReset, nowMs) +
    renderQuotaCard("Chu kỳ Tuần", "Weekly Quota Limit", q.weeklyPct, q.weeklyReset, nowMs) +
    `</div>` +
    bucketsHtml +
    manualFormHtml +
    noteHtml +
    `</div>`
  );
}
