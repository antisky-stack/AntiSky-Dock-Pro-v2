import { type DockSettings, type MonitorInfo } from "../../../core/state";
import { spRow, spTg } from "../ui-helpers";

export interface SystemTabContext {
  S: DockSettings;
  monitors: MonitorInfo[];
  autostartOn: boolean;
  runningAsAdmin: boolean;
  desktopIconsOn: boolean;
}

export function renderSystemTab(ctx: SystemTabContext): string {
  const { S, monitors, autostartOn, runningAsAdmin, desktopIconsOn } = ctx;

  return (
    `<div class="sp-ph"><span class="sp-ic" style="--c:#ffb454">🖥️</span><div><h1>Hệ thống & Game</h1><p>Taskbar Windows, chế độ Chơi game, tiện ích nhanh, màn hình & khởi động</p></div></div>` +
    `<section class="sp-card"><h3>Thanh Taskbar Windows</h3>` +
    spTg(S, "replaceTaskbar", "🖥️", "#4cc2ff", "Thay thế hoàn toàn", "Ẩn Taskbar + giữ chỗ AppBar") +
    spTg(S, "autoHideFullscreen", "🎮", "#4ade80", "Tự ẩn dock khi chơi game / xem phim") +
    spTg(
      S,
      "showDesktopDockMonitorOnly",
      "🖥️",
      "#38bdf8",
      "Bấm khoảng trống Dock chỉ thu màn hình chứa Dock",
      "Khi dùng 2 màn hình, giữ nguyên cửa sổ đang mở ở màn hình phụ"
    ) +
    spRow("🛡️", "#ff7070", "Phím cứu hộ", `<kbd>Ctrl+Alt+Shift+T</kbd>`, `<button class="sb" data-rtb="1">↻ Khôi phục Taskbar</button>`) +
    `</section>` +
    `<section class="sp-card"><h3>1-Click & tiện ích nhanh</h3><div class="sp-qts sp-qts-4">` +
    `<div class="sp-qt w"><div class="sp-qts-prof-meta"><span class="sp-ic" style="--c:#ffb454">⚡</span><div><b>Chuyển nhanh Profile <kbd>Alt+G</kbd></b><small>Tự động đổi khi vào game</small></div></div><div class="sp-qb"><div class="sp-seg"><button class="sb${(S.activeProfile || "work") === "work" ? " on" : ""}" data-prof="work">💼 Làm việc</button><button class="sb${S.activeProfile === "game" ? " on" : ""}" data-prof="game">🎮 Chơi game</button></div></div></div>` +
    `<div class="sp-qt"><div class="sp-qh"><span class="sp-ic" style="--c:#4cc2ff">🖥️</span><kbd>Alt+D</kbd></div><b>Icon ngoài Desktop</b><small>Ẩn / hiện nhanh</small><div class="sp-qb"><button class="sb${!desktopIconsOn ? " on" : ""}" data-desk-ico="1">${desktopIconsOn ? "🙈 Ẩn icon" : "👁️ Hiện lại"}</button></div></div>` +
    `<div class="sp-qt"><div class="sp-qh"><span class="sp-ic" style="--c:#2dd4bf">📸</span><kbd>Alt+S</kbd></div><b>Chụp màn hình</b><small>Kiểu Lightshot</small><div class="sp-qb"><button class="sb" data-snip="1">Chụp ngay</button></div></div>` +
    `<div class="sp-qt"><div class="sp-qh"><span class="sp-ic" style="--c:#ff7ab6">🎨</span><kbd>Alt+P</kbd></div><b>Chấm mã màu</b><small>Lấy màu bất kỳ</small><div class="sp-qb"><button class="sb" data-pick="1">Chấm màu</button></div></div>` +
    `<div class="sp-qt"><div class="sp-qh"><span class="sp-ic" style="--c:#b794ff">🔍</span><kbd>Alt+Space</kbd></div><b>Tìm / Dịch / Chat AI</b><small>Spotlight nhanh</small><div class="sp-qb"><button class="sb" data-ln="1">Mở thử</button></div></div>` +
    `</div></section>` +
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
      runningAsAdmin ? "Đang chạy quyền Admin (app mở từ Dock vẫn chạy quyền thường)" : "Hiện đang chạy quyền thường",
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
    `</section>`
  );
}
