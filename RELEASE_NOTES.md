## 🛠️ Bản sửa nhanh v2.6.3: Khắc phục triệt để lỗi bấm `Win + D` bị mất Desktop Widget

- **📌 Giữ Desktop Widget luôn hiện khi bấm `Win + D` (Win 10 & Win 11):**
  - Sửa `anchor_desktop_widgets_above_host` trong `desktop_widget.rs`: lọc bỏ các cửa sổ đã thu nhỏ (`IsIconic`), `WS_EX_TOOLWINDOW`, cửa sổ ẩn `≤ 2px` và `Progman`/`WorkerW`/`Shell_TrayWnd` khỏi danh sách ứng dụng thường.
  - Khi không còn cửa sổ ứng dụng thường nào nằm trên `desktop_host` (`SHELLDLL_DefView`), tự động nâng `desktopwidget` lên `HWND_TOP` (non-topmost) + giữ Z-order Dock/Island ở trên cùng bất kể `GetForegroundWindow()` là gì (khôi phục đúng bất biến #23 trong `FIXES_LOG.md`), đồng thời phát `desktopwidget:wake` để video/canvas chạy lại tức thì.
  - Vẫn giữ nguyên fast-path 0-flash khi mở hộp thoại chọn file từ trình duyệt/app.
