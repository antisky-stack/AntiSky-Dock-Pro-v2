import { esc, type DockSettings, type RightActionId } from "../../core/state";

export type SettingsTab =
  | "pro2"
  | "horiz"
  | "widget"
  | "apps"
  | "shortcuts"
  | "ai"
  | "system"
  | "update";

export const APP_VERSION = "2.5.9";

export const CURRENT_RELEASE_HIGHLIGHTS = [
  "### ✨ Sửa giật hover icon Dock, tìm Antigravity qua Alt+Space & tinh gọn toàn diện giao diện Cài đặt (v2.5.9)",
  "- **Khắc phục triệt để lỗi giật lên xuống khi rê chuột vào icon Dock (`pro2-bar.ts`):** Bỏ qua reset hover khi con trỏ nằm trên `#p2-center` và tính đúng vùng nhô lên của icon phóng to, mang lại cảm giác hover mượt mà như v2.4.2 mà vẫn giữ click-through vùng trống phía trên Dock.",
  "- **Tìm Antigravity & ứng dụng ngay lập tức bằng `Alt+Space` (`launcher/main.ts`):** Nạp danh sách app ngay khi khởi tạo, gộp app đang chạy/đã ghim, hỗ trợ fuzzy match cả tiêu đề cửa sổ và ưu tiên hiển thị App/Cửa sổ lên đầu.",
  "- **Mở rộng cửa sổ Cài đặt (`1240×820`) & sửa triệt để rò rỉ sub-tab (`[hidden]`):** Hết lỗi lưới chọn đồng hồ hiện ở mọi tab Widget, bỏ preview Dock trùng lặp, 3 thẻ Sao lưu/Log/Thông báo full 100% chiều ngang.",
  "- **Tối ưu bố cục các tab Hệ thống, Ứng dụng, Thanh Dock & Giao diện:** Bỏ khoảng trống thừa cột Taskbar, bỏ thanh cuộn kép ở Ứng dụng và tách gọn từng sub-tab Giao diện không còn hở khoảng trắng.",
].join("\n");

export interface NavGroup {
  label: string;
  tabs: Array<[SettingsTab, string, string]>;
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Hiển thị",
    tabs: [
      [
        "pro2",
        '<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 10 10c0-1.1-.9-2-2-2h-1.5a1.5 1.5 0 0 1 0-3H20a2 2 0 0 0 0-4"/><circle cx="7.5" cy="10.5" r="1"/><circle cx="12" cy="7.5" r="1"/><circle cx="16.5" cy="10.5" r="1"/></svg>',
        "Giao diện",
      ],
      [
        "horiz",
        '<svg viewBox="0 0 24 24"><rect x="2" y="14" width="20" height="6" rx="2"/><path d="M6 10h12M9 6h6"/></svg>',
        "Thanh Dock",
      ],
      [
        "widget",
        '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="14" rx="2.5"/><path d="M8 20h8M12 8v4l2.5 1.5"/></svg>',
        "Widget Desktop",
      ],
    ],
  },
  {
    label: "Công cụ",
    tabs: [
      [
        "apps",
        '<svg viewBox="0 0 24 24"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/></svg>',
        "Ứng dụng",
      ],
      [
        "shortcuts",
        '<svg viewBox="0 0 24 24"><rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8"/></svg>',
        "Phím tắt",
      ],
      [
        "ai",
        '<svg viewBox="0 0 24 24"><path d="M12 2l2.4 7.2L22 12l-7.6 2.8L12 22l-2.4-7.2L2 12l7.6-2.8z"/></svg>',
        "Gemini AI",
      ],
    ],
  },
  {
    label: "Hệ thống",
    tabs: [
      [
        "system",
        '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
        "Hệ thống & Game",
      ],
      [
        "update",
        '<svg viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>',
        "Cập nhật",
      ],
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
  `<div class="sp-row"><span class="sp-ic" style="--c:${color}">${icon}</span><div class="sp-rt"><b>${title}</b>${sub ? `<small>${sub}</small>` : ""}</div>${right}</div>`;

export const spTg = (S: DockSettings, k: keyof DockSettings, icon: string, color: string, title: string, sub = "") =>
  spRow(
    icon,
    color,
    title,
    sub,
    `<button type="button" class="tgl${S[k] ? " on" : ""}" data-t="${k}" role="switch" aria-checked="${Boolean(S[k])}" aria-label="${esc(title)}"><i></i></button>`
  );
