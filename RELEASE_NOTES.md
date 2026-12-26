## 🛠️ Sửa triệt để lỗi Dock biến mất sau khi cập nhật 1 chạm (v2.3.30)

- **Khắc phục lỗi Dock chạy ngầm nhưng không hiện sau khi cập nhật tự động (phải End Task mở lại):**
  - Ngay sau khi bản cũ thoát để Updater chạy bản mới, cửa sổ Cài đặt vừa đóng khiến Windows tạm thời trả `GetForegroundWindow() == NULL`.
  - Hàm `is_alt_tab_or_transition_active()` trước đây coi mọi trạng thái `GetForegroundWindow() == NULL` là chuyển cảnh Alt+Tab game Fullscreen, làm `sync_dock_geometry()` và `enforce_z_order()` bị bỏ qua hoàn toàn lúc bản mới khởi động.
  - Đã sửa `is_alt_tab_or_transition_active()` chỉ kiểm tra `NULL` foreground khi `GAME_FULLSCREEN_ACTIVE` đang thực sự bật, đồng thời không bao giờ bỏ qua lần định vị đầu tiên lúc boot và tự đảm bảo hiện cửa sổ Dock an toàn.
