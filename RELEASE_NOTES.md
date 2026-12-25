## 🛠️ Sửa lỗi nút ⏭️ Chuyển tiếp & Tự đổi mẫu đồng hồ đứng yên 1 mẫu (v2.3.24)

- **Nút `⏭️ Chuyển tiếp` hoạt động ngay cả khi đang bật Smart Pause:**
  - Trước đây khi có cửa sổ phóng to phía sau Settings, Smart Pause dừng vòng lặp `rAF` nên bấm `⏭️ Chuyển tiếp` không vẽ lại Canvas; ngoài ra khi chưa chọn thư mục hoặc chỉ có 1 ảnh/video thì nút này im lặng không làm gì.
  - Nay bấm `⏭️ Chuyển tiếp` luôn ép vẽ ngay 1 frame mới (`renderCanvasOnceNow()`), tự chuyển sang mẫu đồng hồ khác nếu đang bật `Tự đổi mẫu đồng hồ` mà chưa có nhiều slide, và hiển thị thông báo nhắc rõ ràng nếu chưa chọn thư mục Ảnh+Video.
- **Sửa bật `Tự đổi mẫu đồng hồ` (random đồng hồ) đứng yên 1 mẫu:**
  - Bổ sung bộ đếm xoay mẫu đồng hồ độc lập (`syncThemeAutoRotateTimer`) theo nhịp `Thời gian giữ mỗi ảnh` khi dùng hình nền Windows tĩnh, chưa chọn thư mục hoặc thư mục chỉ có 1 file.
  - Khi gạt bật công tắc `Tự đổi mẫu đồng hồ`, đổi ngay sang mẫu mới để phản hồi trực quan và không bị `settings:sync` kéo ngược về mẫu mặc định.
