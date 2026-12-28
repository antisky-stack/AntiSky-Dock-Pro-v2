import { esc, type DockSettings } from "../../../core/state";

export function renderAppsTab(
  S: DockSettings,
  activeFolderId: string,
  folderDraftName: string,
  appQuery: string
): string {
  const folders = S.appFolders || [];
  return (
    `<div class="sp-ph"><span class="sp-ic" style="--c:#4ade80">📦</span><div><h1>Ứng dụng</h1><p>Ghim ứng dụng, game, thư mục Desktop và gom nhóm App Stacks lên Dock</p></div></div>` +
    `<section class="sp-card" data-sub="folders"><h3>📁 Thư mục ứng dụng (App Stacks)</h3>` +
    `<div class="sp-frm">` +
    `<input type="text" class="sp-in" id="fld-name" placeholder="Tên thư mục mới (vd: Dev, Office, Game…)" value="${esc(folderDraftName)}" autocomplete="off" spellcheck="false" />` +
    `<button type="button" class="sb on" id="btn-fld-add" data-fld-add="1">＋ Tạo nhóm</button>` +
    `</div>` +
    (folders.length > 0
      ? folders
          .map((f) => {
            const thumbs = f.apps
              .slice(0, 4)
              .map((a) => (a.iconDataUrl ? `<img src="${a.iconDataUrl}" alt="" />` : `<span>📦</span>`))
              .join("");
            return (
              `<div class="sp-stk${activeFolderId === f.id ? " sel" : ""}">` +
              `<div class="sp-fold" data-fld-sel="${esc(f.id)}" title="Bấm để chọn thư mục này rồi thêm app bên dưới">${thumbs || "📁"}</div>` +
              `<div class="sp-rt" data-fld-sel="${esc(f.id)}" style="cursor:pointer"><b>${esc(f.name)}</b><small>${f.apps.length} ứng dụng${activeFolderId === f.id ? " · Đang chọn để thêm app" : " · Bấm để chọn & thêm app"}</small></div>` +
              `<button type="button" class="sb${f.showNames !== false ? " on" : ""}" data-fld-names="${esc(f.id)}" title="Bật/tắt hiển thị tên app trong nhóm này">${f.showNames !== false ? "🏷️ Hiện tên" : "🙈 Ẩn tên"}</button>` +
              `<button type="button" class="sb" data-fld-del="${esc(f.id)}" title="Xóa thư mục">×</button>` +
              `</div>`
            );
          })
          .join("")
      : `<div class="sp-row"><span class="th">Tạo thư mục để gom nhiều game / app vào 1 icon lưới 2×2 gọn gàng trên Dock.</span></div>`) +
    `</section>` +
    `<section class="sp-card" data-sub="pin"><h3>${activeFolderId ? "➕ Thêm ứng dụng / game vào nhóm đang chọn" : "📌 Ghim ứng dụng, game & thư mục"}</h3>` +
    `<div class="sp-apps-bar">` +
    `<div class="sp-frm">` +
    `<input id="custom-path-inp" class="sp-in" placeholder="Dán đường dẫn .exe / game / thư mục bất kỳ…" />` +
    `<button type="button" class="sb on" data-add-custom-path="1">${activeFolderId ? "➕ Thêm" : "📌 Ghim"}</button>` +
    `</div>` +
    `<div class="sp-frm">` +
    `<input class="sp-in" id="ap-q" placeholder="Tìm ứng dụng, game hoặc thư mục Desktop… (Ctrl+F)" value="${esc(appQuery)}" autocomplete="off" />` +
    `<button type="button" class="sb" data-apps-rescan="1" title="Quét lại Start Menu & Desktop">🔄 Quét lại</button>` +
    `<span class="val-pill" id="ap-cnt"></span>` +
    `<button type="button" class="sb" id="ap-clr" data-ap-clr="1" title="Xóa từ khóa" style="display:${appQuery ? "inline-flex" : "none"}">×</button>` +
    `</div></div></section>` +
    `<h3 class="sp-sec" data-sub="pin">${activeFolderId ? "Bấm vào ứng dụng bên dưới để thêm vào nhóm đang chọn" : "Ứng dụng & Game đã quét (đã ẩn công cụ hệ thống thừa)"}</h3>` +
    `<div class="ap-grid" id="ap-grid" data-sub="pin"></div>`
  );
}
