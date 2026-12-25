## 🎵 Danh sách bài hát phía trên Popup nhạc & khử nháy nền khi đổi Widget (v2.3.13)

- **Danh sách bài hát ngay phía trên Popup nhạc (`348×384`):**
  - **Có Extension (`antiSky Dock Bridge v1.1.0`):** Tự động lấy danh sách phát / Up Next từ **YouTube, YouTube Music, Spotify Web, SoundCloud** qua WebSocket nội bộ — bấm vào bất kỳ bài nào để chuyển phát trực tiếp trong tab mà không cần tải lại trang.
  - **Không cần Extension (Fallback tự động):** Liệt kê tất cả nguồn phát SMTC đang mở (Chrome, Cốc Cốc, Spotify, Edge…) để chuyển nguồn nhanh + tự động lưu lịch sử 15 bài vừa nghe gần đây trong phiên.
- **Khử lỗi nháy nền cũ (~0.5–1 giây) khi chuyển mẫu Widget Desktop:**
  - Reset nhịp idle 2 FPS, đồng bộ ngay `data-media-img` / `data-depth-classic`, xóa `#viz` và vẽ đồng bộ khung hình đầu tiên của mẫu mới ngay trong tick đổi mẫu (`0ms` độ trễ).
