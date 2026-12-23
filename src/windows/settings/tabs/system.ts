import { esc, type DockSettings, type MonitorInfo } from "../../../core/state";
import type { DiagnosticsReport, UpdateCheckResult } from "../../../core/tauri-bridge";
import { APP_VERSION, spRow, spTg } from "../ui-helpers";

export interface SystemTabContext {
  S: DockSettings;
  monitors: MonitorInfo[];
  autostartOn: boolean;
  runningAsAdmin: boolean;
  desktopIconsOn: boolean;
  showGeminiKey: boolean;
  geminiKeyDraft: string | null;
  geminiSysDraft: string | null;
  geminiModels: string[];
  geminiLoadingModels: boolean;
  geminiTesting: boolean;
  geminiTestMsg: string;
  geminiTestOk: boolean | null;
  updateChecking: boolean;
  updateInstalling: boolean;
  updateProgressText: string;
  updateResult: UpdateCheckResult | null;
  updateError: string;
  diagReport: DiagnosticsReport | null;
  diagCopied: boolean;
}

export function renderSystemTab(ctx: SystemTabContext): string {
  const {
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
  } = ctx;
  const modelsList = geminiModels.length ? geminiModels : S.geminiModelsList || [];

  return (
    `<div class="sp-ph"><span class="sp-ic" style="--c:#ffb454">🖥️</span><div><h1>Game & Hệ thống</h1><p>Taskbar, tiện ích nhanh, Gemini AI, khởi động, cập nhật & sao lưu</p></div></div>` +
    `<div class="sp-g2"><section class="sp-card"><h3>Thanh Taskbar Windows</h3>` +
    spTg(S, "replaceTaskbar", "🖥️", "#4cc2ff", "Thay thế hoàn toàn", "Ẩn Taskbar + giữ chỗ AppBar") +
    spTg(S, "autoHideFullscreen", "🎮", "#4ade80", "Tự ẩn dock khi chơi game / xem phim") +
    spRow("🛡️", "#ff7070", "Phím cứu hộ", `<kbd>Ctrl+Alt+Shift+T</kbd>`, `<button class="sb" data-rtb="1">↻ Khôi phục Taskbar</button>`) +
    `</section>` +
    `<section class="sp-card"><h3>1-Click & tiện ích nhanh</h3><div class="sp-qts">` +
    `<div class="sp-qt w"><div class="sp-qh"><span class="sp-ic" style="--c:#ffb454">⚡</span><kbd>Alt+G</kbd></div><b>Chuyển nhanh Profile</b><small>Tự động đổi khi vào game</small><div class="sp-qb"><div class="sp-seg"><button class="sb${(S.activeProfile || "work") === "work" ? " on" : ""}" data-prof="work">💼 Làm việc</button><button class="sb${S.activeProfile === "game" ? " on" : ""}" data-prof="game">🎮 Chơi game</button></div></div></div>` +
    `<div class="sp-qt"><div class="sp-qh"><span class="sp-ic" style="--c:#4cc2ff">🖥️</span><kbd>Alt+D</kbd></div><b>Icon ngoài Desktop</b><div class="sp-qb"><button class="sb${!desktopIconsOn ? " on" : ""}" data-desk-ico="1">${desktopIconsOn ? "🙈 Ẩn icon" : "👁️ Hiện lại"}</button></div></div>` +
    `<div class="sp-qt"><div class="sp-qh"><span class="sp-ic" style="--c:#2dd4bf">📸</span><kbd>Alt+S</kbd></div><b>Chụp màn hình</b><small>Kiểu Lightshot</small><div class="sp-qb"><button class="sb" data-snip="1">Chụp ngay</button></div></div>` +
    `<div class="sp-qt"><div class="sp-qh"><span class="sp-ic" style="--c:#ff7ab6">🎨</span><kbd>Alt+P</kbd></div><b>Chấm mã màu</b><small>Lấy màu bất kỳ</small><div class="sp-qb"><button class="sb" data-pick="1">Chấm màu</button></div></div>` +
    `<div class="sp-qt"><div class="sp-qh"><span class="sp-ic" style="--c:#b794ff">🔍</span><kbd>Alt+Space</kbd></div><b>Tìm / Dịch / Chat AI</b><div class="sp-qb"><button class="sb" data-ln="1">Mở thử</button></div></div>` +
    `</div></section></div>` +
    `<section class="sp-card"><h3>🤖 Gemini AI trong Alt+Space (Hỏi đáp & Dịch nhanh)</h3>` +
    spRow(
      "🔑",
      "#ffb454",
      "Gemini API Key",
      "Dùng cho hỏi đáp và dịch nhanh",
      `<div class="rw-acts" style="gap:6px">` +
        `<input id="gem-key" class="sp-in" style="width:210px;font-family:monospace" type="${showGeminiKey ? "text" : "password"}" placeholder="Dán API Key (AIzaSy…)" value="${esc(geminiKeyDraft ?? S.geminiApiKey ?? "")}" />` +
        `<button class="sb" data-gem-eye="1" title="Hiện/Ẩn Key">${showGeminiKey ? "🙈" : "👁️"}</button>` +
        `<button class="sb" data-gem-fetch="1"${geminiLoadingModels ? " disabled" : ""}>${geminiLoadingModels ? "⏳" : "🔄 Tải model"}</button>` +
        `</div>`
    ) +
    `<div style="display:flex;justify-content:space-between;padding:4px 18px 0;font-size:12px;color:#8b95a7"><span>Model đang chọn: <b style="color:#8fd8ff">${esc(S.geminiModel || "Chưa chọn")}</b></span><span>${modelsList.length > 0 ? `${modelsList.length} model khả dụng` : "Dán Key rồi bấm 🔄 Tải model"}</span></div>` +
    `<div class="sp-chipbox">` +
    (modelsList.length > 0
      ? modelsList
          .map(
            (m) =>
              `<button type="button" class="sb${S.geminiModel === m ? " on" : ""}" data-gem-mdl="${esc(m)}" style="font-size:11.5px;padding:4px 10px">${esc(m)}</button>`
          )
          .join("")
      : `<span class="th" style="font-size:11.5px">Chưa tải danh sách model — dán API Key để tự động quét model dùng được.</span>`) +
    `</div>` +
    `<div style="padding:2px 18px 0;font-size:12px;color:#8b95a7">Ràng buộc hệ thống (ép trả lời tiếng Việt)</div>` +
    `<textarea id="gem-sys" class="sp-in sp-ta" rows="2">${esc(geminiSysDraft ?? S.geminiSystemPrompt ?? "Bạn là trợ lý AI trong antiSky Dock. LUÔN trả lời bằng tiếng Việt tự nhiên, ngắn gọn, súc tích và đi thẳng vào trọng tâm.")}</textarea>` +
    `<div class="sp-acts" style="justify-content:space-between;align-items:center"><span class="th" style="font-size:11.5px">Gõ <b>? câu hỏi</b> hoặc bấm <b>🤖 Chat AI</b> trong Alt+Space</span><div class="rw-acts"><button class="sb" data-gem-test="1"${geminiTesting ? " disabled" : ""}>${geminiTesting ? "⏳ Đang test…" : "🔌 Kiểm tra API"}</button><button class="sb on" data-gem-save="1">💾 Lưu Gemini</button></div></div>` +
    (geminiTestMsg
      ? `<div style="margin:0 18px 12px;padding:8px 12px;border-radius:10px;font-size:12px;background:${geminiTestOk ? "rgba(34,197,94,0.14)" : "rgba(239,68,68,0.14)"};border:1px solid ${geminiTestOk ? "rgba(34,197,94,0.35)" : "rgba(239,68,68,0.35)"};color:${geminiTestOk ? "#86efac" : "#fca5a5"}">${esc(geminiTestMsg)}</div>`
      : "") +
    `</section>` +
    `<section class="sp-card sp-two"><h3>Màn hình & Khởi động</h3>` +
    spRow(
      "🖥️",
      "#4cc2ff",
      "Màn hình hiển thị",
      "",
      monitors.length > 0
        ? `<div class="sp-seg">${monitors.map((m) => `<button class="sb${S.monitorIndex === m.index ? " on" : ""}" data-mon="${m.index}">${m.isPrimary ? `Màn ${m.index + 1} (Chính)` : `Màn ${m.index + 1}`}</button>`).join("")}</div>`
        : `<span class="th">Màn chính</span>`
    ) +
    spRow("⚡", "#4ade80", "Khởi động cùng Windows", "", `<button type="button" class="tgl${autostartOn ? " on" : ""}" data-as="1" role="switch" aria-checked="${autostartOn}"><i></i></button>`) +
    spRow(
      "🛡️",
      "#ffb454",
      "Chạy với quyền Quản trị (Admin)",
      runningAsAdmin ? "Đang chạy quyền Admin" : "Hiện đang chạy quyền thường",
      runningAsAdmin ? `<span class="val-pill">Admin</span>` : `<button class="sb wn" data-admin="1">Khởi động lại Admin</button>`
    ) +
    spTg(S, "ecoMode", "🍃", "#ff7ab6", "Chế độ Hiệu năng / Tập trung", "Giảm tần suất quét nền") +
    spRow(
      "⚡",
      "#ff7070",
      "Chế độ Tối ưu máy yếu",
      "Tắt WASAPI, hạ FPS hiệu ứng, tiết kiệm RAM/GPU",
      `<button type="button" class="tgl${S.lowEndMode ? " on" : ""}" data-lowend="1" role="switch" aria-checked="${Boolean(S.lowEndMode)}"><i></i></button>`
    ) +
    `</section>` +
    `<h3 class="sp-sec">Cập nhật, sao lưu & chẩn đoán</h3><div class="sp-acds">` +
    `<div class="sp-acd"><span class="sp-ic" style="--c:#2dd4bf">🔄</span><div><b>Cập nhật phần mềm</b><small>v${esc(updateResult?.currentVersion || APP_VERSION)} · ${esc(S.githubRepo || "antisky-stack/AntiSky-Dock-Pro-v2")}</small></div>` +
    (updateError ? `<small style="color:#ff8f8f">${esc(updateError)}</small>` : "") +
    (updateResult ? `<small style="color:#8fd8ff">${updateResult.hasUpdate ? "🎉 " : "✅ "}${esc(updateResult.message)}</small>` : "") +
    `<div class="sp-ab"><button class="sb${updateChecking ? "" : " on"}" data-upd-chk="1"${updateChecking ? " disabled" : ""}>${updateChecking ? "⏳ Đang kiểm tra…" : "🔍 Kiểm tra"}</button>` +
    (updateResult?.hasUpdate && updateResult.downloadUrl && updateResult.assetName
      ? `<button class="sb on" data-upd-go="1"${updateInstalling ? " disabled" : ""}>${updateInstalling ? esc(updateProgressText) : "⬇️ Cập nhật"}</button>`
      : "") +
    `<button class="sb" data-upd-open="1">🌐 Release</button></div></div>` +
    `<div class="sp-acd"><span class="sp-ic" style="--c:#b794ff">💾</span><div><b>Sao lưu cấu hình</b><small>Xuất / nhập toàn bộ cài đặt (JSON)</small></div><div class="sp-ab"><button class="sb" data-exp="1">📤 Xuất file</button><button class="sb" data-imp="1">📥 Nhập file</button></div></div>` +
    `<div class="sp-acd"><span class="sp-ic" style="--c:#ffb454">📂</span><div><b>Nhật ký & đặt lại</b><small>Xem log lỗi hoặc đặt lại an toàn</small></div><div class="sp-ab"><button class="sb" data-logs="1">📂 Log</button><button class="sb" data-sreset="1">🛡️ Reset</button></div></div>` +
    `<div class="sp-acd"><span class="sp-ic" style="--c:#ff7ab6">🔔</span><div><b>Kiểm tra thông báo</b><small>Gửi thử một thông báo lên Dynamic Island</small></div><div class="sp-ab"><button class="sb" data-nt="1">🔔 Gửi thử</button></div></div>` +
    `</div>` +
    `<section class="sp-card" style="margin-top:14px"><h3>🩺 Giám sát vận hành & Chẩn đoán nhanh (Win 10 / Win 11)</h3>` +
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
