import { esc, type DockSettings, type RightActionId } from "../../core/state";
import { resolveSettingsIcon, S_ICON } from "./icons";

export type SettingsTab =
  | "pro2"
  | "horiz"
  | "widget"
  | "apps"
  | "shortcuts"
  | "ai"
  | "system"
  | "update";

export const APP_VERSION = "2.6.19";

export const CURRENT_RELEASE_HIGHLIGHTS = [
  "### Bản cập nhật v2.6.19: Sửa triệt để lỗi không load được thư mục hình nền mới",
  "- **URL media theo ID (`antiskymedia.localhost/item/<id>`):** Loại bỏ hoàn toàn lỗi mã hóa đường dẫn tiếng Việt/dấu cách và lỗi `403` khi đổi sang thư mục hình nền mới.",
  "- **Chọn thư mục STA thuần & quét đệ quy thư mục con:** Chạy `IFileOpenDialog` trên luồng STA riêng, quét cả thư mục con (tối đa 3 cấp, 500 file), thêm `.jfif`, `.avif`, `.mkv` và đầy đủ MIME type.",
  "- **Nạp ngay lập tức khi đổi thư mục:** Xóa preset cũ trên mọi theme, tự bật chế độ thư mục (`forceFolderMode: true`) và báo toast số lượng ảnh/video tìm thấy.",
].join("\n");

export interface NavGroup {
  label: string;
  tabs: Array<[SettingsTab, string, string]>;
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Hiển thị",
    tabs: [
      ["pro2", S_ICON.palette, "Giao diện"],
      ["horiz", S_ICON.dock, "Thanh Dock"],
      ["widget", S_ICON.widget, "Widget Desktop"],
    ],
  },
  {
    label: "Công cụ",
    tabs: [
      ["apps", S_ICON.package, "Ứng dụng"],
      ["shortcuts", S_ICON.keyboard, "Phím tắt"],
      ["ai", S_ICON.sparkles, "Gemini AI"],
    ],
  },
  {
    label: "Hệ thống",
    tabs: [
      ["system", S_ICON.monitor, "Hệ thống & Game"],
      ["update", S_ICON.refresh, "Cập nhật"],
    ],
  },
];

export const NAV_TABS: Array<[SettingsTab, string, string]> = NAV_GROUPS.flatMap((g) => g.tabs);

export const TH: Array<[DockSettings["th"], string, string]> = [
  ["night", "Đêm", "linear-gradient(135deg,#2b3758,#0a0c12)"],
  ["dark-glass", "Dark Glass", "linear-gradient(135deg,rgba(110,231,245,.45),rgba(10,12,18,.95) 55%,rgba(255,255,255,.18))"],
  ["catppuccin", "Catppuccin", "linear-gradient(135deg,#cba6f7,#1e1e2e 65%,#89b4fa)"],
  ["frost", "macOS Frost", "linear-gradient(135deg,#ffffff,#cfe2ff 60%,#007aff)"],
  ["light", "Kính sáng", "linear-gradient(135deg,#d9e4ff,#7589ba)"],
  ["graphite", "Than chì", "linear-gradient(135deg,#2b2f3a,#ffb454)"],
  ["aurora", "Cực quang", "linear-gradient(135deg,#6342c0,#0a1030)"],
];

export const TAB_COLORS: Record<SettingsTab, string> = {
  pro2: "#4cc2ff",
  horiz: "#2dd4bf",
  widget: "#b794ff",
  apps: "#4ade80",
  shortcuts: "#ff7ab6",
  ai: "#c084fc",
  system: "#ffb454",
  update: "#38bdf8",
};

export const RIGHT_ACTION_META: Array<{ id: RightActionId; icon: string; color: string; title: string; sub: string }> = [
  { id: "notif", icon: "🔔", color: "#4cc2ff", title: "Thông báo Windows", sub: "Mở Action / Notification Center" },
  { id: "qs", icon: "🎛️", color: "#b794ff", title: "Quick Settings", sub: "Wi-Fi, Bluetooth, độ sáng, âm thanh" },
  { id: "taskmgr", icon: "📈", color: "#4ade80", title: "Task Manager", sub: "Mở trình quản lý tác vụ" },
  { id: "settings", icon: "⚙️", color: "#ffb454", title: "Dock Settings", sub: "Mở cửa sổ cài đặt antiSky Dock" },
];

export const spRow = (icon: string, color: string, title: string, sub: string, right: string) =>
  `<div class="sp-row"><span class="sp-ic" style="--c:${color}">${resolveSettingsIcon(icon)}</span><div class="sp-rt"><b>${title}</b>${sub ? `<small>${sub}</small>` : ""}</div>${right}</div>`;

export const spTg = (S: DockSettings, k: keyof DockSettings, icon: string, color: string, title: string, sub = "") =>
  spRow(
    icon,
    color,
    title,
    sub,
    `<button type="button" class="tgl${S[k] ? " on" : ""}" data-t="${k}" role="switch" aria-checked="${Boolean(S[k])}" aria-label="${esc(title)}"><i></i></button>`
  );
