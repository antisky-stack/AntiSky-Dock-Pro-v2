## ✨ Bản cập nhật v2.6.10: Hạn mức Antigravity (5h · Weekly) cột trái, sửa CPU·RAM Win 10/11 & hạ Z-index Settings

- **✦ Hạn mức Antigravity (5h · Weekly) ngay cột trái Dock (`Cài đặt → Thanh Dock`):**
  - Thêm tùy chọn **Hiện hạn mức Antigravity (5h · Weekly) ở cột trái** hiển thị gọn `✦ 5h XX% · W YY%` kèm đổi màu tự động theo mức còn lại.
  - Bấm vào chip để mở popup chi tiết hiển thị thanh tiến độ, **đếm ngược số ngày, giờ, phút hồi** và mốc giờ hồi cụ thể cho cả **Chu kỳ 5 giờ** lẫn **Chu kỳ Tuần**.
  - Tự động đồng bộ dữ liệu thực từ lệnh `agy usage --json` chính thức (chạy ngầm không nháy CMD) khi máy có `agy` CLI, kèm chế độ **Đếm ngược thủ công (✎)** tự hồi 100% khi hết hạn.
- **📊 Sửa CPU · RAM cột trái trên Win 10/11 & chống đè nút điều khiển nhạc:**
  - Nối đúng event `sysinfo:sync` từ backend Rust `sysinfo` native Win32 (chạy ổn định trên cả Windows 10 và Windows 11).
  - Hiển thị cả cụm **CPU · RAM** và **Antigravity 5h/Weekly** kể cả khi không phát nhạc, đồng thời tự nới rộng pill trái để nút `|< || >|` không đè lên ảnh bìa media.
- **🪟 Hạ Z-index cửa sổ Settings (không còn đè Explorer / app khác):**
  - Gỡ `always_on_top` và bỏ `"settings"` khỏi `higher_tiers` trong `enforce_z_order` để Explorer, trình duyệt và mọi ứng dụng khác có thể nổi lên trên Settings khi cần thiết.
