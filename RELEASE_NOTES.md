## ⭐ Sửa lỗi mẫu đồng hồ đã gán ★ bị ghi đè ngược về mẫu mặc định khi đổi nền (v2.3.23)

- **Giữ chuẩn mẫu đồng hồ `★` của từng Ảnh / Video:** `settings:sync` không còn ghi đè ngược mẫu đồng hồ đang phát về mẫu mặc định (`Polaroid`) khi nhận đồng bộ cài đặt.
- **Chuẩn hóa lọc `Chỉ chạy ảnh/video đã gán ★`:** Chuẩn hóa đường dẫn `\` / `/` trong `lookupMappedTheme()` & `syncFolderPlaylist()`, luôn quét từ thư mục gốc khi bật chế độ chỉ chạy file đã gán `★`, và cập nhật `currentSlideKind` trước khi `applyTheme` để chuyển giữa Classic ↔ Canvas mượt ngay từ frame đầu.
