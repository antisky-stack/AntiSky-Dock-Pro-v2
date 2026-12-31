import { esc, normalizeRightActions, type DockSettings } from "../../../core/state";
import { RIGHT_ACTION_META, spRow, spTg } from "../ui-helpers";

export function renderHorizTab(S: DockSettings): string {
  const activeRa = normalizeRightActions(S.rightActions);
  const hiddenRa = RIGHT_ACTION_META.filter((m) => !activeRa.includes(m.id));
  const metaMap = new Map(RIGHT_ACTION_META.map((m) => [m.id, m]));

  const enabledRows = activeRa
    .map((id, idx) => {
      const m = metaMap.get(id)!;
      return spRow(
        m.icon,
        m.color,
        m.title,
        m.sub,
        `<div class="rw-acts">` +
          `<button type="button" class="sb" data-ra-mv="${id}:-1"${idx === 0 ? " disabled" : ""} title="Lên / Sang trái">▲</button>` +
          `<button type="button" class="sb" data-ra-mv="${id}:1"${idx === activeRa.length - 1 ? " disabled" : ""} title="Xuống / Sang phải">▼</button>` +
          `<button type="button" class="tgl on" data-ra-tg="${id}" role="switch" aria-checked="true" aria-label="${esc(m.title)}"><i></i></button>` +
          `</div>`
      );
    })
    .join("");

  const disabledRows = hiddenRa
    .map((m) =>
      spRow(
        m.icon,
        m.color,
        m.title,
        m.sub,
        `<button type="button" class="tgl" data-ra-tg="${m.id}" role="switch" aria-checked="false" aria-label="${esc(m.title)}"><i></i></button>`
      )
    )
    .join("");

  return (
    `<div class="sp-ph"><span class="sp-ic" style="--c:#2dd4bf">🧭</span><div><h1>Dock Ngang</h1><p>Vị trí, kích thước icon, khoảng đệm và hiệu ứng rê chuột</p></div></div>` +
    `<section class="sp-card"><h3>Vị trí & Cột trái</h3>` +
    spRow(
      "🧭",
      "#2dd4bf",
      "Đặt Dock ngang ở cạnh",
      "Trên hoặc dưới màn hình",
      `<div class="sp-seg"><button class="sb${S.pos === "bottom" ? " on" : ""}" data-pos="bottom">Dưới màn hình</button><button class="sb${S.pos === "top" ? " on" : ""}" data-pos="top">Trên màn hình</button></div>`
    ) +
    spTg(
      S,
      "dockShowWeather",
      "⛅",
      "#fbbf24",
      "Hiện thời tiết ở cột trái Dock",
      "Bật/tắt nhiệt độ ở cột trái thanh Dock (thời tiết vẫn luôn xem được bên dưới bảng Lịch)"
    ) +
    spTg(
      S,
      "dockShowSys",
      "📊",
      "#38bdf8",
      "Hiện CPU · RAM cạnh thời tiết (cột trái Dock)",
      "Hiển thị gọn % CPU & RAM ngay bên trái thanh Dock; bấm để mở Task Manager"
    ) +
    spTg(
      S,
      "dockShowAgyQuota",
      "✦",
      "#a78bfa",
      "Hiện hạn mức Antigravity (5h · Weekly) ở cột trái",
      "Hiển thị % hạn mức 5 giờ & tuần ngay cột trái; bấm vào xem chi tiết số ngày, giờ hồi & đồng bộ agy CLI"
    ) +
    `</section>` +
    `<section class="sp-card sp-two"><h3>Biểu tượng & hiệu ứng hover</h3>` +
    spRow("🔳", "#4cc2ff", "Kích thước icon", "", `<div class="sp-rg"><b class="val-pill" id="l1">${S.size}px</b><input type="range" min="32" max="60" value="${S.size}" data-r="size"></div>`) +
    spRow("⭕", "#ff7ab6", "Độ bo góc khung icon", "", `<div class="sp-rg"><b class="val-pill" id="l9">${S.iconRadius ?? 22}%</b><input type="range" min="0" max="50" value="${S.iconRadius ?? 22}" data-r="iconRadius"></div>`) +
    spRow("⬜", "#38bdf8", "Đệm trong khung icon", "Khoảng cách từ viền ô app vào hình icon", `<div class="sp-rg"><b class="val-pill" id="l15">${S.iconPad ?? 4}px</b><input type="range" min="0" max="12" value="${S.iconPad ?? 4}" data-r="iconPad"></div>`) +
    spRow("↔️", "#b794ff", "Khoảng trống viền Dock", "Khoảng cách từ viền thanh Dock đến icon", `<div class="sp-rg"><b class="val-pill" id="l10">${S.dockPad ?? 10}px</b><input type="range" min="4" max="20" value="${S.dockPad ?? 10}" data-r="dockPad"></div>`) +
    spRow("⬆️", "#ffb454", "Độ cao so với mép màn hình", "", `<div class="sp-rg"><b class="val-pill" id="l11">${S.dockOffset ?? 10}px</b><input type="range" min="0" max="36" value="${S.dockOffset ?? 10}" data-r="dockOffset"></div>`) +
    spRow("🔍", "#4ade80", "Độ phóng to khi rê chuột", "", `<div class="sp-rg"><b class="val-pill" id="l2">${S.mag.toFixed(2)}x</b><input type="range" min="1" max="2" step="0.05" value="${S.mag}" data-r="mag"></div>`) +
    `</section>` +
    `<section class="sp-card"><h3>Icon chức năng góc phải</h3>` +
    enabledRows +
    disabledRows +
    spRow(
      "↺",
      "#2dd4bf",
      "Thứ tự mặc định",
      "Thông báo → Quick Settings → Task Manager → Dock Settings",
      `<button type="button" class="sb" data-ra-rst="1">↺ Đặt lại mặc định</button>`
    ) +
    `</section>`
  );
}
