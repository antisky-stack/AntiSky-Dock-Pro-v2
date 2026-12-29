## ⚡ Video nền chạy lại tức thì (<50ms), lọc Unread Badge giải trí & tối ưu chu kỳ nghỉ (v2.5.12)

- **Video nền chạy lại ngay lập tức (<50ms) sau khi đóng Cài đặt, chụp ảnh `Alt+S` hoặc dịch game `Alt+T`:**
  - Rust phát sự kiện `desktopwidget:wake` ngay khi đóng `settings`, `snip`, `videoplayer` để vượt qua độ trễ 5–10 giây của `CalculateNativeWinOcclusion` trong WebView2 (vẫn giữ Smart Pause 0% GPU khi có cửa sổ phóng to/game/khóa máy).
- **Lọc Unread Badge thông minh trên trình duyệt (`windows_tracker.rs`):**
  - Bỏ qua số đếm chuông `(N)` từ YouTube, TikTok, Twitch, Bilibili, SoundCloud — chấm đỏ chỉ báo cho tin nhắn/email thực sự cần chú ý (Zalo, Messenger, Discord, Telegram, Gmail...).
- **Tối ưu CPU/DOM khi nghỉ & cập nhật `FIXES_LOG.md`:**
  - Dừng `tickClock()` trong `desktopwidget` khi đang Smart Pause / Game Fullscreen; chỉ cập nhật DOM đồng hồ Dock khi phút/ngày thực sự thay đổi.
  - Bổ sung các bất biến kiến trúc `v2.5.1 – v2.5.12` vào `FIXES_LOG.md`.
