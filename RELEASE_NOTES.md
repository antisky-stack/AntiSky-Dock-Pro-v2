## ✨ Bản cập nhật v2.6.21: Chống Dock đè lên ứng dụng phóng to & gia cố khởi động lại sau cập nhật

- **Tự động co các cửa sổ phóng to về đúng vùng làm việc `rcWork` (`appbar.rs`):**
  - Ngay sau khi Dock đăng ký AppBar (lúc khởi động hoặc vừa cập nhật xong), tự động kiểm tra các cửa sổ đang ở trạng thái `Maximize` (như Antigravity IDE, VS Code, Chrome, Discord) bị tràn xuống phía sau thanh Dock và co gọn chúng về đúng `rcWork` (0 nhấp nháy, không cướp focus, bỏ qua game fullscreen).
- **Gia cố tự khởi động lại sau khi cập nhật (`updater.rs`):**
  - Chạy script cập nhật trong process group độc lập (`CREATE_NEW_PROCESS_GROUP`) và tự kiểm tra lại sau 2 giây — nếu tiến trình mới chưa chạy sẽ tự mở lại qua `explorer.exe`, tránh hoàn toàn tình trạng cập nhật xong Dock bị biến mất.
