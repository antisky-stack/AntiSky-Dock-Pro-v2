import { esc, type DockSettings } from "../../../core/state";
import { btnIc } from "../icons";
import { spRow, spTg, TH } from "../ui-helpers";

export function renderAppearanceTab(S: DockSettings): string {
  return (
    `<div class="sp-ph"><span class="sp-ic" style="--c:#4cc2ff">🎨</span><div><h1>Giao diện</h1><p>Chủ đề, kính mờ, Dynamic Island và tùy biến CSS</p></div></div>` +
    `<div class="sp-g2"><div class="sp-col">` +
    `<section class="sp-card"><h3>Kiểu thanh Dock</h3>` +
    spTg(S, "pro2UnifiedBar", "🧩", "#b794ff", "Gom 3 cụm thành 1 thanh liền mạch", "Cân đối hai bên ngoài Desktop") +
    `</section>` +
    `<section class="sp-card"><h3>Chủ đề (Theme)</h3><div class="sp-tiles">` +
    TH.map(
      (t) =>
        `<button type="button" class="sp-tile${S.th === t[0] ? " on" : ""}" data-th="${t[0]}"><em style="background:${t[2]}"><b></b></em>${t[1]}</button>`
    ).join("") +
    `</div></section>` +
    `</div><div class="sp-col">` +
    `<section class="sp-card"><h3>Nền thanh Dock</h3>` +
    spRow(
      `<svg viewBox="0 0 24 24"><path d="M12 2 2 7l10 5 10-5-10-5z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/></svg>`,
      "#4cc2ff",
      "Chế độ kính (Backdrop)",
      "Wallpaper Glass mờ sẵn từ hình nền (~0% GPU, mượt Win 10)",
      `<div class="sp-seg">` +
        `<button type="button" class="sb${(S.backdropMode || "live") === "live" ? " on" : ""}" data-backdrop-mode="live" title="Kính mờ DWM trực tiếp">${btnIc("sparkles")}<span>Live</span></button>` +
        `<button type="button" class="sb${S.backdropMode === "wallpaper" ? " on" : ""}" data-backdrop-mode="wallpaper" title="Dùng ảnh nền làm mờ sẵn (~0% GPU)">${btnIc("wallpaper")}<span>Wallpaper</span></button>` +
        `<button type="button" class="sb${S.backdropMode === "solid" ? " on" : ""}" data-backdrop-mode="solid" title="Nền đặc sắc nét, tiết kiệm pin tối đa">${btnIc("solid")}<span>Solid</span></button>` +
        `</div>`
    ) +
    spRow(
      "🎨",
      "#ff7ab6",
      "Màu nền",
      "Chọn màu sẵn hoặc tùy chỉnh",
      `<div class="sp-sws">` +
        `<input type="color" id="dock-bg-col" value="${esc(S.dockBgColor || "#181b21")}" style="width:26px;height:26px;border:1px solid rgba(255,255,255,.2);border-radius:50%;background:transparent;cursor:pointer;padding:0" />` +
        `<button type="button" class="sp-sw${S.dockBgColor === "#161a21" ? " on" : ""}" data-dock-col="#161a21" style="background:#161a21" title="Đen khói"></button>` +
        `<button type="button" class="sp-sw${S.dockBgColor === "#0f172a" ? " on" : ""}" data-dock-col="#0f172a" style="background:#0f172a" title="Xanh đêm"></button>` +
        `<button type="button" class="sp-sw${S.dockBgColor === "#1f1630" ? " on" : ""}" data-dock-col="#1f1630" style="background:#1f1630" title="Tím sâu"></button>` +
        `<button type="button" class="sp-sw${!S.dockBgColor ? " on" : ""}" data-dock-col="" style="background:linear-gradient(135deg,#2a3142,#161922)" title="Mặc định"></button>` +
        `</div>`
    ) +
    spRow(
      "☀️",
      "#ffb454",
      "Độ trong suốt nền",
      "",
      `<div class="sp-rg"><b class="val-pill" id="l14">${S.dockOpacity ?? 56}%</b><input type="range" min="15" max="95" step="2" value="${S.dockOpacity ?? 56}" data-r="dockOpacity"></div>`
    ) +
    spRow(
      "🌫️",
      "#2dd4bf",
      "Độ mờ kính (Blur)",
      "",
      `<div class="sp-rg"><b class="val-pill" id="l3">${S.blur}px</b><input type="range" min="0" max="40" value="${S.blur}" data-r="blur"></div>`
    ) +
    `</section></div></div>` +
    `<section class="sp-card sp-two"><h3>Kính & hiệu ứng</h3>` +
    spTg(S, "lg", "💧", "#2dd4bf", "Liquid glass", "Mờ viền sáng, ánh sáng theo chuột") +
    spTg(S, "dynamicWallpaperAccent", "🎨", "#ff7ab6", "Màu nhấn theo hình nền Windows") +
    spTg(S, "autoThemeByWallpaper", "🌓", "#fbbf24", "Tự đổi Sáng / Tối Dock theo nền", "Nền sáng tự sang Frost · Nền tối tự sang Dark Glass (khớp cả ảnh & video slider)") +
    spTg(S, "adaptiveGlass", "💎", "#4cc2ff", "Adaptive Glass", "Mờ đục khi mở cửa sổ phóng to") +
    spTg(S, "audioVisualizer", "🎵", "#b794ff", "Sóng nhạc WASAPI thật", "Theo âm thanh hệ thống") +
    spTg(S, "hideShortcutArrow", "🚫", "#ffb454", "Ẩn mũi tên shortcut (↗) trên icon", "Tự lấy icon gốc sắc nét cho app/game") +
    `</section>` +
    `<section class="sp-card"><h3>Dynamic Island</h3>` +
    spTg(S, "dynamicIsland", "✨", "#b794ff", "Đảo động trên đỉnh màn hình") +
    (S.dynamicIsland
      ? spTg(S, "dynamicIslandAutoHide", "👻", "#4cc2ff", "Tự ẩn Dynamic Island", "Chỉ hiện khi có nhạc hoặc thông báo") +
        spTg(S, "islandLockKeysHud", "🔠", "#4ade80", "Báo CapsLock / NumLock trên Island", "Hiện nhanh trạng thái bật/tắt phím khóa, 0% CPU khi nghỉ") +
        spTg(S, "islandBtBatteryHud", "🎧", "#38bdf8", "Hiện % pin tai nghe / chuột Bluetooth", "Tự hiện % pin thiết bị Bluetooth đang kết nối") +
        spTg(S, "dynamicIslandReportsOnly", "⏰", "#ffb454", "Chỉ hiện khi có nhắc giờ báo cáo") +
        spTg(S, "nasaniReportAlerts", "📋", "#4ade80", "Nhận lịch nhắc NASANI", "Cổng 21346") +
        spRow("🔔", "#ff7ab6", "Kiểm tra nhắc giờ báo cáo", "", `<button class="sb" data-isl-test="1">${btnIc("bell")}<span>Báo thử</span></button>`)
      : "") +
    `</section>` +
    `<section class="sp-card"><h3>Tùy biến nâng cao (Custom CSS & Theme)</h3>` +
    `<textarea id="custom-css-inp" class="sp-in sp-ta" rows="5" placeholder="/* Dán CSS tùy chỉnh cho Dock */" style="font:11.5px/1.4 ui-monospace,Consolas,monospace">${esc(S.customCss || "")}</textarea>` +
    `<div class="sp-acts">` +
    `<button class="sb on" data-css-save="1">💾 Áp dụng CSS</button>` +
    `<button class="sb" data-th-exp="1">📤 Xuất Theme</button>` +
    `<button class="sb" data-th-imp="1">📥 Nhập Theme</button>` +
    `</div></section>`
  );
}
