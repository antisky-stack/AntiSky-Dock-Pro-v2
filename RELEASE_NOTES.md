## ⚡ Khử triệt để lỗi màn Widget Theme bị đứng / treo 10–25 giây (v2.3.28)

- **Không còn đóng băng luồng UI khi AI tách nền ảnh mới (`canvas-themes.ts`):**
  - Bật `proxyToWorker: true` để ONNX chạy trên Web Worker tách khỏi luồng giao diện Widget.
  - Dùng `768px + isnet_quint8` (nhanh hơn 3–4×, tiết kiệm 50% RAM) cho slideshow tự động (vẫn giữ `1280px + isnet_fp16` khi cắt trong Depth Studio), và tự hủy các slide cũ trong hàng đợi `mpQueue` khi người dùng đã chuyển qua ảnh khác.
- **Bấm đổi trong Cài đặt phản hồi ngay & chống kẹt ảnh lỗi (`desktopwidget/main.ts`):**
  - `applyTheme()` luôn vẽ ngay 1 frame mới kể cả khi Smart Pause đang bật do có cửa sổ phóng to sau Cài đặt.
  - Thêm watchdog 8 giây cho `img.onload`/`img.decode()` để 1 ảnh nặng/lỗi không bao giờ làm đứng slideshow.
