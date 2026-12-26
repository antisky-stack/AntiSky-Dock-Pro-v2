## ⚡ Tối ưu lõi 100% Event-Driven (0% CPU nền, phản hồi `<10ms`) & Rich Clipboard (v2.3.31)

- **Clipboard 100% Event-Driven + Bảo vệ mật khẩu:**
  - Chuyển sang Win32 `AddClipboardFormatListener` (`WM_CLIPBOARDUPDATE`) ngủ hoàn toàn trên `GetMessageW` — bỏ vòng lặp poll `800ms` (**0% CPU nền**, bắt ngay `<1ms`).
  - Tự động bỏ qua dữ liệu đánh dấu riêng tư từ trình quản lý mật khẩu (Bitwarden, 1Password, KeePass, Chrome Password Manager qua `ExcludeClipboardContentFromMonitorProcessing`, `Clipboard Viewer Ignore`, `CanIncludeInClipboardHistory = 0`).
  - **Rich Clipboard trong Quick Launcher (`Alt+Space` → gõ `clip` / `cb` hoặc tìm trực tiếp):** Hiển thị ô màu `#HEX`, ảnh thu nhỏ từ `CF_DIB`, danh sách tệp từ `CF_HDROP` và văn bản.
- **Âm lượng Audio 100% Event-Driven (`IAudioEndpointVolumeCallback`):**
  - Bỏ vòng lặp poll `2000ms` — bấm phím tăng/giảm volume hoặc mute trên bàn phím là thanh Dock nhảy tức thì `<5ms`, tự gắn lại khi đổi thiết bị loa/tai nghe mặc định.
- **Media GSMTC Event-Driven (`SessionsChanged` / `MediaPropertiesChanged` / `PlaybackInfoChanged`):**
  - Đánh thức worker media trong `<5ms` ngay khi đổi bài YouTube/Spotify hoặc bấm Play/Pause, và ngủ `25s` (0% CPU) khi đang tạm dừng hoặc không có nhạc.
