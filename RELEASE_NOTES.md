## ✨ Bản cập nhật v2.6.1: Thao tác Dock thông minh, Tự đổi Sáng/Tối theo nền & Tối ưu luồng vận hành

- **🖱️ Click khoảng trống Dock để về Desktop / quay lại app vừa mở:**
  - Khi đang dùng trình duyệt hoặc ứng dụng, bấm chuột trái vào khoảng trống trên thanh Dock để thu gọn nhanh về trang chủ Desktop; bấm lại vào khoảng trống sẽ khôi phục đúng ứng dụng vừa thu gọn (`toggle_show_desktop_smart`).
- **🔄 Lăn chuột trên khoảng trống Dock để chuyển cửa sổ như `Alt+Tab`:**
  - Cuộn con lăn chuột trên vùng trống thanh Dock để lướt qua lại các cửa sổ ứng dụng đang mở (`cycle_open_windows`), tự khôi phục cửa sổ đang thu nhỏ và bỏ qua khi đang lăn trên nút âm lượng hay icon.
- **🌓 Smart Wallpaper Auto-Match theo ngữ cảnh nền:**
  - Bổ sung công tắc **Tự đổi Sáng / Tối Dock theo nền** trong **Cài đặt → Giao diện**: tự phân tích độ sáng thực tế khi đổi hình nền Windows hoặc khi Desktop Widget chuyển ảnh/video slide để tự động chuyển giữa `frost` (nền sáng) và `dark-glass` (nền tối) có khoảng đệm hysteresis chống nhấp nháy.
- **⚡ Tối ưu & Dọn gọn:**
  - Gom nhịp `broadcastSettings` (32ms) tránh nghẽn IPC khi kéo slider nhanh; tự phục hồi hit-region & đánh thức video sau `WM_DISPLAYCHANGE` / `WM_POWERBROADCAST`.
  - Gỡ bỏ tính năng Live Lyrics (vốn dễ trễ nhịp trên YouTube qua GSMTC) giúp Island & Desktop Widget nhẹ hơn.
  - Tách `src/windows/contextmenu/main.ts` thành các module view độc lập (`volume-view.ts`, `qs-view.ts`, `media-view.ts`).
