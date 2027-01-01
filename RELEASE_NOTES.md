## ✨ Bản cập nhật v2.6.16: Tùy chọn chỉ thu màn hình chứa Dock khi dùng đa màn hình

- **Bấm khoảng trống Dock chỉ thu màn hình chứa Dock (`showDesktopDockMonitorOnly`):**
  - Thêm công tắc mới trong **Cài đặt → Hệ thống & Game → Thanh Taskbar Windows**.
  - Khi bật, bấm vào khoảng trống trên thanh Dock sẽ chỉ thu gọn và mở lại các cửa sổ nằm trên màn hình chứa Dock (màn 1), giữ nguyên 100% các cửa sổ đang mở ở màn hình 2 / màn hình phụ.
- **Lọc cửa sổ theo `HMONITOR` native (`system.rs`):**
  - Sử dụng `MonitorFromPoint` kết hợp `MonitorFromWindow` ở tầng Win32, đảm bảo nhận diện chính xác màn hình chứa Dock ngay cả khi hai màn hình khác độ phân giải hoặc khác mức scaling DPI.
