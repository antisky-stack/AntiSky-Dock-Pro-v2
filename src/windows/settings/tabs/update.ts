import { esc, type DockSettings } from "../../../core/state";
import type { DiagnosticsReport, UpdateCheckResult } from "../../../core/tauri-bridge";
import { btnIc, S_ICON } from "../icons";
import { APP_VERSION, CURRENT_RELEASE_HIGHLIGHTS, spRow, spTg } from "../ui-helpers";

export interface UpdateTabContext {
  S: DockSettings;
  updateChecking: boolean;
  updateInstalling: boolean;
  updateProgressText: string;
  updateResult: UpdateCheckResult | null;
  updateError: string;
  justUpdatedFrom: string | null;
  diagReport: DiagnosticsReport | null;
  diagCopied: boolean;
}

function formatInlineMd(text: string): string {
  return esc(text)
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/`([^`]+)`/g, "<code>$1</code>");
}

function formatChangelogLines(raw: string): string {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("---"));
  if (!lines.length) {
    return `<div class="sp-cl-empty">Không có ghi chú phát hành chi tiết cho bản này.</div>`;
  }
  return lines
    .slice(0, 48)
    .map((line) => {
      const clean = line.replace(/^#{1,4}\s*/, "").replace(/^[-*•]\s*/, "");
      if (line.startsWith("#")) {
        return `<div class="sp-cl-h">${formatInlineMd(clean)}</div>`;
      }
      if (/^[-*•]\s*/.test(line)) {
        return `<div class="sp-cl-li"><span>•</span><span>${formatInlineMd(clean)}</span></div>`;
      }
      return `<div class="sp-cl-p">${formatInlineMd(clean)}</div>`;
    })
    .join("");
}

export function renderUpdateTab(ctx: UpdateTabContext): string {
  const {
    S,
    updateChecking,
    updateInstalling,
    updateProgressText,
    updateResult,
    updateError,
    justUpdatedFrom,
    diagReport,
    diagCopied,
  } = ctx;

  const curVer = updateResult?.currentVersion || APP_VERSION;
  const hasNewUpdate = Boolean(updateResult?.hasUpdate);
  const changelogTitle = hasNewUpdate
    ? `✨ Có gì mới ở bản v${esc(updateResult!.latestVersion)}`
    : `📋 Nội dung đã fix & nâng cấp ở bản v${esc(curVer)}`;
  const changelogRaw = hasNewUpdate
    ? updateResult?.notes?.trim() || "Bản cập nhật mới sẵn sàng trên GitHub Releases."
    : CURRENT_RELEASE_HIGHLIGHTS;

  return (
    `<div class="sp-ph"><span class="sp-ic" style="--c:#2dd4bf">🔄</span><div><h1>Cập nhật & Bảo trì</h1><p>Cập nhật 1 chạm từ GitHub, ghi chú bản sửa lỗi, sao lưu & chẩn đoán hệ thống</p></div></div>` +
    (justUpdatedFrom
      ? `<div class="sp-upd-banner">` +
        `<div class="sp-upd-bh"><span>🎉 <b>Đã cập nhật thành công từ v${esc(justUpdatedFrom)} → v${esc(curVer)}</b></span><button type="button" class="sb on" data-upd-ack="1">✓ Đã hiểu</button></div>` +
        `<div class="sp-upd-bs">Xem chi tiết các lỗi đã được khắc phục ở ô ghi chú ngay bên dưới.</div>` +
        `</div>`
      : "") +
    `<section class="sp-card"><h3>Cập nhật phần mềm</h3>` +
    spRow(
      "📦",
      "#2dd4bf",
      `Phiên bản hiện tại: v${esc(curVer)}`,
      `Sáng lập: AntiSky & Tanaka · Kho: ${esc(S.githubRepo || "antisky-stack/AntiSky-Dock-Pro-v2")}`,
      `<div class="rw-acts">` +
        `<button class="sb${updateChecking ? "" : " on"}" data-upd-chk="1"${updateChecking ? " disabled" : ""}>${updateChecking ? "Đang kiểm tra…" : `${btnIc("search")}<span>Kiểm tra</span>`}</button>` +
        (hasNewUpdate && updateResult?.downloadUrl && updateResult?.assetName
          ? `<button class="sb on" data-upd-go="1"${updateInstalling ? " disabled" : ""}>${updateInstalling ? esc(updateProgressText) : `${btnIc("refresh")}<span>Cập nhật v${esc(updateResult.latestVersion)}</span>`}</button>`
          : "") +
        `<button class="sb" data-upd-open="1">${btnIc("globe")}<span>GitHub</span></button>` +
        `</div>`
    ) +
    (updateError
      ? `<div style="margin:0 18px 8px;padding:8px 12px;border-radius:10px;font-size:12px;background:rgba(239,68,68,0.14);border:1px solid rgba(239,68,68,0.35);color:#fca5a5">⚠️ ${esc(updateError)}</div>`
      : "") +
    (updateResult
      ? `<div style="margin:0 18px 8px;padding:8px 12px;border-radius:10px;font-size:12px;background:${hasNewUpdate ? "rgba(76,194,255,0.14)" : "rgba(34,197,94,0.12)"};border:1px solid ${hasNewUpdate ? "rgba(76,194,255,0.34)" : "rgba(34,197,94,0.3)"};color:${hasNewUpdate ? "#8fd8ff" : "#86efac"}">${hasNewUpdate ? "🎉 " : "✅ "}${esc(updateResult.message)}${updateResult.publishedAt ? ` · ${esc(updateResult.publishedAt.slice(0, 10))}` : ""}</div>`
      : "") +
    spTg(S, "autoCheckUpdate", "🔔", "#4cc2ff", "Tự động kiểm tra cập nhật khi mở máy", "Thông báo nhẹ khi có bản phát hành mới trên GitHub") +
    `<div class="sp-changelog">` +
    `<div class="sp-cl-head"><b>${changelogTitle}</b>${hasNewUpdate ? `<span class="val-pill">MỚI</span>` : `<span class="val-pill">v${esc(curVer)}</span>`}</div>` +
    `<div class="sp-cl-body">${formatChangelogLines(changelogRaw)}</div>` +
    `</div>` +
    `</section>` +
    `<h3 class="sp-sec">Sao lưu, Nhật ký & Kiểm tra</h3><div class="sp-acds">` +
    `<div class="sp-acd"><span class="sp-ic" style="--c:#b794ff">${S_ICON.save}</span><div><b>Sao lưu cấu hình</b><small>Xuất / nhập toàn bộ cài đặt (JSON)</small></div><div class="sp-ab"><button class="sb" data-exp="1">${btnIc("save")}<span>Xuất file</span></button><button class="sb" data-imp="1">${btnIc("folder")}<span>Nhập file</span></button></div></div>` +
    `<div class="sp-acd"><span class="sp-ic" style="--c:#ffb454">${S_ICON.folder}</span><div><b>Nhật ký & đặt lại</b><small>Xem log lỗi hoặc đặt lại an toàn</small></div><div class="sp-ab"><button class="sb" data-logs="1">${btnIc("folder")}<span>Log</span></button><button class="sb" data-sreset="1">${btnIc("shield")}<span>Reset</span></button></div></div>` +
    `<div class="sp-acd"><span class="sp-ic" style="--c:#ff7ab6">${S_ICON.bell}</span><div><b>Kiểm tra thông báo</b><small>Gửi thử một thông báo lên Dynamic Island</small></div><div class="sp-ab"><button class="sb" data-nt="1">${btnIc("bell")}<span>Gửi thử</span></button></div></div>` +
    `</div>` +
    `<section class="sp-card" style="margin-top:14px"><h3>Giám sát vận hành & Chẩn đoán nhanh (Win 10 / Win 11)</h3>` +
    (diagReport
      ? `<div style="padding:4px 18px 10px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 14px;font-size:12px;color:#cbd5e1">` +
        `<div>HĐH: <b style="color:#8fd8ff">${esc(diagReport.osLabel)}</b> · v${esc(diagReport.appVersion)}${diagReport.runningAsAdmin ? " (Admin)" : ""}</div>` +
        `<div>Màn hình: <b>${esc(diagReport.monitorSummary)}</b></div>` +
        `<div>AppBar / WorkArea: <b style="color:${!diagReport.replaceTaskbarEnabled || diagReport.workareaReserved ? "#86efac" : "#fca5a5"}">${diagReport.replaceTaskbarEnabled ? (diagReport.workareaReserved ? "✅ Đã giữ chỗ chuẩn" : "⚠️ Chưa giữ chỗ") : "Đang tắt"}</b> · Self-heal: <b>${diagReport.selfHealCount}</b></div>` +
        `<div>Taskbar Windows: <b>${diagReport.taskbarHidden ? "Đã ẩn" : "Đang hiện"}</b> · AppBar=${diagReport.appbarRegistered ? "ON" : "OFF"}</div>` +
        `<div>RAM tiến trình lõi: <b style="color:#86efac">${diagReport.processRamMb} MB</b> · Nguồn: <b>${esc(diagReport.powerSummary)}</b></div>` +
        `<div>Thiết bị WASAPI: <b style="color:#c4b5fd">${esc(diagReport.audioVizDevice)}</b></div>` +
        `<div>Mô-đun: <b>WASAPI=${diagReport.audioVizOn ? "ON" : "OFF"} · Island=${diagReport.dynamicIslandOn ? "ON" : "OFF"} · Widget=${diagReport.desktopWidgetOn ? "ON" : "OFF"}</b></div>` +
        `<div>WorkArea: <code style="font-size:11px;color:#94a3b8">${esc(diagReport.workareaSummary)}</code></div>` +
        `<div style="grid-column:1/-1;color:#94a3b8">Cửa sổ WebView2: <code style="font-size:11px">${esc(diagReport.activeWindows.join(", "))}</code></div>` +
        `</div>`
      : `<div style="padding:4px 18px 10px;font-size:12px;color:#8b95a7">Bấm "🩺 Chẩn đoán ngay" để xem RAM thực tế, thiết bị WASAPI, số lần tự hồi phục AppBar, nguồn điện và danh sách cửa sổ WebView2.</div>`) +
    `<div class="sp-acts" style="justify-content:flex-end">` +
    `<button class="sb" data-force-resync="1">🔄 Đồng bộ lại ngay</button>` +
    `<button class="sb" data-ram-gc="1">🧹 Dọn RAM ngay</button>` +
    `<button class="sb on" data-diag-chk="1">🩺 Chẩn đoán ngay</button>` +
    (diagReport ? `<button class="sb" data-diag-copy="1">${diagCopied ? "✅ Đã copy!" : "📋 Copy báo cáo"}</button>` : "") +
    `</div></section>`
  );
}
