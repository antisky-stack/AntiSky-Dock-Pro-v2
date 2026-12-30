## ⚡ Bản sửa nhanh v2.6.6: Triệt tiêu nháy màn nền gốc khi bấm `Win + D` (<1ms) & Gia cố nút đóng Cài đặt

- **🚀 Giảm độ trễ nâng Desktop Widget sau `Win + D` từ 35–65ms xuống `<1ms`:**
  - `desktop_widget.rs` & `win_event_hook.rs`: cache HWND của `desktopwidget` trong `CACHED_DW_HWNDS` (lock-free `AtomicIsize`, tự đồng bộ lại sau khi thoát game Fullscreen) và gọi `raise_desktop_widgets_on_desktop_fg()` ngay trong callback `EVENT_SYSTEM_FOREGROUND` khi `Progman`/`WorkerW` lên foreground.
  - Vẫn tự kiểm tra `GW_HWNDPREV` để không bao giờ đè lên ứng dụng đang mở nửa màn hình khi click Desktop, và không dùng cross-process `GWLP_HWNDPARENT`.
- **🛡️ Gia cố đóng cửa sổ Cài đặt (`settings/main.ts`):**
  - Đóng ngay tại `mousedown` trên nút `×` (`[data-x]`) để tránh mất click nếu `drawS()` kịp re-render giữa lúc nhấn và nhả chuột; phím `Esc` dùng chung `closeSettingsNow()` kèm `getCurrentWindow().hide()` dự phòng.
