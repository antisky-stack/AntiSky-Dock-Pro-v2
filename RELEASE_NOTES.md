## ✨ Bản cập nhật v2.6.17: Sửa cập nhật thư mục ảnh nền Widget & điều khiển Slider

- **Chọn thư mục Ảnh + Video mới có hiệu lực ngay lập tức:**
  - Tự động xóa `mediaFolder` và `selectedMedia` cũ trong preset của mẫu đồng hồ hiện tại khi người dùng bấm **Chọn** thư mục mới, tránh bị preset cũ giữ lại thư mục trước đó.
  - Gửi kèm đường dẫn thư mục mới và lệnh làm mới trực tiếp sang cửa sổ `desktopwidget`.
- **Sửa nút `⏭️ Chuyển tiếp` & `🔄 Quét lại` trong Điều khiển Slider:**
  - `🔄 Quét lại` nay đọc lại đúng thư mục mới nhất từ cấu hình hiện tại (thay vì đường dẫn cũ lưu trong bộ nhớ) và áp dụng đầy đủ bộ lọc.
  - Tạm đánh thức Smart Pause 8 giây + gọi `bgVideoEl.load()` khi chuyển slide thủ công để ảnh/video nền cập nhật ngay lập tức kể cả khi có cửa sổ phóng to phía sau Cài đặt, đồng thời hiển thị toast xác nhận.
