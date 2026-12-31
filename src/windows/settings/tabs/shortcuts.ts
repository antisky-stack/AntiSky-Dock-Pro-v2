import { esc, type MacroType, type ShortcutItem } from "../../../core/state";

export function renderShortcutsTab(
  SC_LIST: ShortcutItem[],
  macroTypeSelected: MacroType,
  recordingIdx = -1
): string {
  return (
    `<div class="sp-ph"><span class="sp-ic" style="--c:#ff7ab6">⌨️</span><div><h1>Phím tắt</h1><p>Tùy chỉnh toàn bộ phím tắt toàn cục (tránh trùng phím app/game) và macro gắn lên Dock</p></div></div>` +
    `<section class="sp-card"><h3>Phím khẩn cấp & Đặt lại</h3>` +
    `<div class="sp-mcs" style="padding:8px 14px 12px">` +
    `<div class="sp-mc"><div class="sp-rt"><b>🆘 Khôi phục Taskbar Windows khẩn cấp</b><small>Luôn cố định để cứu Taskbar mọi lúc</small></div><kbd>Ctrl+Alt+Shift+T</kbd></div>` +
    `<div class="sp-mc"><div class="sp-rt"><b>↺ Khôi phục phím tắt mặc định</b><small>Đưa toàn bộ phím hệ thống (Alt+Space, Alt+S, Alt+T…) về ban đầu</small></div><button type="button" class="sb" data-sc-reset="1">↺ Đặt lại</button></div>` +
    `</div></section>` +
    `<section class="sp-card"><h3>Thêm phím Macro mới</h3>` +
    `<div class="sp-frm"><input id="m-name" class="sp-in" placeholder="Tên nút (vd: Máy tính, GitHub…)" /><input id="m-key" class="sp-in" placeholder="Phím tắt (vd: Alt+1)" /></div>` +
    `<div class="sp-frm"><div class="sp-seg">` +
    `<button type="button" class="sb${macroTypeSelected === "app" ? " on" : ""}" data-mtype="app">Mở App / Lệnh</button>` +
    `<button type="button" class="sb${macroTypeSelected === "url" ? " on" : ""}" data-mtype="url">Mở Web URL</button>` +
    `<button type="button" class="sb${macroTypeSelected === "keys" ? " on" : ""}" data-mtype="keys">Tổ hợp phím</button>` +
    `</div><input id="m-val" class="sp-in" placeholder="Giá trị (vd: calc.exe / https://… / Win+D)" /><button class="sb on" data-add-macro="1">＋ Thêm</button></div>` +
    `</section>` +
    `<h3 class="sp-sec">Danh sách phím tắt & Macro (bấm vào phím để đổi · bấm Tắt để nhả phím)</h3><div class="sp-mcs">` +
    SC_LIST.map((s, i) => {
      const isRec = recordingIdx === i;
      const sub = s.macroType ? esc(s.macroValue || "") : "Phím tắt toàn cục";
      const keyLabel = isRec ? "⌨️ Nhấn phím mới… (Esc hủy)" : `⌨️ ${esc(s.combo || "Chưa gán")}`;
      return (
        `<div class="sp-mc">` +
        `<div class="sp-rt"><b>${esc(s.label)}</b><small>${sub}</small></div>` +
        `<button type="button" class="sb${isRec ? " on" : ""}" data-sc-edit="${i}" title="Bấm để đổi tổ hợp phím mới">${keyLabel}</button>` +
        `<button type="button" class="sb${!s.hidden ? " on" : ""}" data-sc-vis="${i}" title="Tắt để giải phóng phím cho app/game khác">${!s.hidden ? "Bật" : "Tắt"}</button>` +
        (s.macroType
          ? `<button type="button" class="sb" data-sc-del="${i}" title="Xóa macro">×</button>`
          : "") +
        `</div>`
      );
    }).join("") +
    `</div>`
  );
}
