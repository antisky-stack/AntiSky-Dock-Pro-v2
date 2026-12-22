import { esc, type MacroType, type ShortcutItem } from "../../../core/state";

export function renderShortcutsTab(SC_LIST: ShortcutItem[], macroTypeSelected: MacroType): string {
  return (
    `<div class="sp-ph"><span class="sp-ic" style="--c:#ff7ab6">⌨️</span><div><h1>Phím tắt</h1><p>Phím tắt toàn cục và macro gắn lên Dock</p></div></div>` +
    `<section class="sp-card"><h3>Thêm phím Macro mới</h3>` +
    `<div class="sp-frm"><input id="m-name" class="sp-in" placeholder="Tên nút (vd: Máy tính, GitHub…)" /><input id="m-key" class="sp-in" placeholder="Phím tắt (vd: Alt+1)" /></div>` +
    `<div class="sp-frm"><div class="sp-seg">` +
    `<button type="button" class="sb${macroTypeSelected === "app" ? " on" : ""}" data-mtype="app">Mở App / Lệnh</button>` +
    `<button type="button" class="sb${macroTypeSelected === "url" ? " on" : ""}" data-mtype="url">Mở Web URL</button>` +
    `<button type="button" class="sb${macroTypeSelected === "keys" ? " on" : ""}" data-mtype="keys">Tổ hợp phím</button>` +
    `</div><input id="m-val" class="sp-in" placeholder="Giá trị (vd: calc.exe / https://… / Win+D)" /><button class="sb on" data-add-macro="1">＋ Thêm</button></div>` +
    `</section>` +
    `<h3 class="sp-sec">Danh sách phím tắt & Macro</h3><div class="sp-mcs">` +
    SC_LIST.map((s, i) => {
      const sub = s.macroType
        ? `${s.macroValue || ""} ${s.combo ? `· <kbd>${esc(s.combo)}</kbd>` : ""}`
        : `<kbd>${esc(s.combo || "—")}</kbd>`;
      return (
        `<div class="sp-mc">` +
        `<div class="sp-rt"><b>${esc(s.label)}</b><small>${sub}</small></div>` +
        `<button class="sb${!s.hidden ? " on" : ""}" data-sc-vis="${i}">${!s.hidden ? "Hiện" : "Ẩn"}</button>` +
        `<button class="sb" data-sc-del="${i}" title="Xóa phím tắt">×</button>` +
        `</div>`
      );
    }).join("") +
    `</div>`
  );
}
