## ✨ Khôi phục Hover nhô icon khi mở Preview/Folder, HUD Âm lượng/Độ sáng Island & Badge thông báo (v2.5.8)

- **Khôi phục hiệu ứng giữ icon nhô lên phía trên Dock khi mở Live Preview / Folder:**
  - Mang lại `pinnedHoverX` + `isHoverHeldByOverlay()` để icon đang chọn giữ trạng thái phóng to & nhô cao mượt mà trong lúc rê chuột lên khung Preview hoặc Folder.
  - Mở rộng `SetWindowRgn` khớp chiều cao nhô lên trong lúc Preview/Folder mở (không cắt đỉnh icon) và co gọn ngay khi đóng popup.
- **HUD Âm lượng & Độ sáng kính mờ trên Dynamic Island:**
  - Tự trượt hiện thanh tiến trình kính + % ngay đỉnh màn hình trong 1.8s mỗi khi thay đổi âm lượng hoặc độ sáng, sau đó tự thu gọn mượt.
- **Badge đỏ đếm tin nhắn chưa đọc kiểu macOS trên icon Dock:**
  - Tự nhận diện số chưa đọc `(3)`, `[5]` từ Zalo, Discord, Messenger, Telegram… và hiển thị chấm đỏ sắc nét góc trên phải icon.
- **Chuột giữa trên icon Dock để mở cửa sổ mới (New Instance):**
  - Bấm chuột giữa vào bất kỳ ứng dụng nào trên thanh Dock để mở thêm cửa sổ mới kèm hiệu ứng nhún.
- **Dọn gọn CSS cài đặt:**
  - Gộp bảng màu Ocean-Slate thẳng vào quy tắc gốc trong `settings-pro.css`, giảm hơn 100 dòng CSS trùng lặp & `!important`.
