## 🎧 Ổn định đồng bộ Playlist YouTube / Spotify qua Extension Bridge v1.1.1 (v2.3.14)

- **Chống ghi đè rỗng khi mở nhiều tab YouTube:** Chặn các tab phụ (Trang chủ YouTube / Shorts) gửi `items: []` xóa mất danh sách của tab đang phát nhạc ở cả Extension (`background.js`, `media-queue.js`) và Rust (`browser_ws.rs`), đồng thời ưu tiên tab đang phát âm thanh (`audible`).
- **Tự động đồng bộ & tự kết nối lại WebSocket:** `get_media_queue` chủ động gửi yêu cầu `sync-media-queue` khi cache trống; `background.js` lưu `lastMediaQueue`, tự gọi `connect()` khi Service Worker thức dậy và quét lại tab nhạc khi kết nối lại.
- **Tương thích giao diện YouTube mới (`-wiz`):** Mở rộng host match `*://*.youtube.com/*`, hỗ trợ cả selector YouTube 2025/2026 lẫn bộ quét dự phòng tổng quát `#playlist` / `#secondary`.
