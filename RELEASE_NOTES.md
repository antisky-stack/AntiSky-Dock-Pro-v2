## 🛡️ Bản vá nóng v2.4.1 — Sửa triệt để lỗi Dock biến mất sau khi cập nhật

- **Sửa tận gốc lỗi Dock hiện lên rồi tàng hình hoàn toàn sau khi cập nhật / khởi động lại:**
  - Loại trừ cửa sổ chính `"dock"` khỏi `trim_hidden_window_memory` (`WebView2::SetIsVisible(false)`) và bỏ lệnh suspend WebView2 của `dock` khi ẩn fullscreen (`SW_HIDE` đã đủ đưa GPU về 0% mà không bao giờ làm kẹt DirectComposition visual tree về trạng thái trong suốt khi `Shell Guardian` / `enforce_z_order` hiện lại cửa sổ).
  - Thêm cơ chế tự phục hồi hiển thị (`SW_SHOWNOACTIVATE` + `SetIsVisible(true)`) ngay trong `enforce_z_order` nếu `dock` bị ẩn ngoài ý muốn.
  - Sửa log khởi động ghi đúng số phiên bản thật (`v2.4.1`).
- **Bao gồm trọn bộ tính năng lớn từ v2.4.0:** 3 chế độ Backdrop (`Live` / `Wallpaper Glass` / `Solid`), Lò xo Vật lý, Home Panel + To-Do + Screen Time, Quét Game Steam, Window Switcher (`Alt+W`), Cảnh báo Mic/Cam trên Dynamic Island, và 5 tối ưu lõi.
