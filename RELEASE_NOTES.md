## ✨ Bản cập nhật v2.6.12: Tự nhận `agy.exe` & parse hạn mức thực, bật/tắt thời tiết cột trái và thẻ thời tiết dưới Lịch

- **✦ Tự động đọc hạn mức Antigravity thực (`5h · Weekly`):**
  - Tự tìm đúng đường dẫn cài đặt mặc định `%LOCALAPPDATA%\agy\bin\agy.exe` (không cần tự thêm vào PATH Windows).
  - Cập nhật parser khớp chuẩn JSON thực tế từ `agy usage --json` (`groups[].buckets[].window` là `"5h"` / `"weekly"`) để hiển thị chính xác `%` 5h, Weekly, thời gian hồi và chi tiết từng nhóm Model (Gemini Models, Claude & GPT).
- **⛅ Bật/tắt thời tiết cột trái Dock (`Cài đặt → Thanh Dock`):**
  - Thêm công tắc **Hiện thời tiết ở cột trái Dock** (mặc định bật); tự ghép dấu ngăn cách động và tự ẩn pill trái nếu tắt hết các mục khi không phát nhạc.
- **📅 Thẻ thời tiết ngay bên dưới bảng Lịch:**
  - Bổ sung thẻ thời tiết kính mờ nằm gọn dưới lưới lịch hiển thị icon, nhiệt độ hiện tại, cao/thấp, độ ẩm và dự báo 4 mốc giờ tiếp theo (tự ẩn nhường chỗ khi mở `+ Quick note`).
