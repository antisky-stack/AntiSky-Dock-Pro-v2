## ✨ Bản cập nhật v2.6.22: Sửa triệt để lỗi nháy màn hình ngẫu nhiên & Dock đè lên app

- **Chặn vòng lặp tự kích hoạt `TaskbarCreated` giữa `systray.rs` và `shell_guardian.rs`:**
  - Trước đây, mỗi khi `systray.rs` phát `TaskbarCreated` để làm mới danh sách icon khay hệ thống, chính `shell_guardian.rs` nhận lại broadcast đó và tưởng nhầm `explorer.exe` vừa crash, từ đó gọi lại `hide_windows_taskbar()` làm màn hình nháy 1 cái và reset `rcWork` khiến các cửa sổ đang phóng to tụt xuống phía sau thanh Dock.
  - Đã đánh dấu mốc tự phát trong `systray.rs` (`is_self_taskbar_broadcast_recent()`) để `shell_guardian.rs` bỏ qua hoàn toàn broadcast nội bộ, đồng thời debounce `trigger_recovery` (`1200ms`) tránh chạy trùng luồng hồi phục.
