## 🚀 Big Update v2.6.0: Windows Native OCR ngoại tuyến, Live Lyrics đồng bộ & HUD CapsLock / Pin Bluetooth

- **📝 Windows Native OCR cục bộ (`Windows.Media.Ocr` — ngoại tuyến, ~50ms, 0 API key):**
  - Thêm nút **📝 Copy chữ** trực tiếp trên thanh chụp màn hình `Alt+S` để trích xuất & copy văn bản từ ảnh ngay lập tức.
  - Tăng tốc dịch game `Alt+T`: tự chạy OCR cục bộ trước rồi gửi văn bản siêu nhẹ sang Gemini (**`⚡ OCR + Gemini`**, nhanh gấp ~4–5 lần), tự động fallback sang Gemini Vision nếu gặp font game nghệ thuật.
- **🎤 Lời bài hát đồng bộ (Live Lyrics · `lrclib.net`):**
  - Chạy lời theo nhịp nhạc trên cả **Dynamic Island** (gọn & bung) lẫn **Desktop Widget** (trên cả 16 bố cục), tự làm sạch tiêu đề YouTube/Spotify, tốn ~0.1 MB RAM và 0% CPU khi dừng nhạc.
- **🔠 HUD `CapsLock / NumLock` & 🎧 `% Pin Bluetooth` trên Dynamic Island:**
  - Đọc `%` pin tai nghe/chuột Bluetooth trực tiếp qua Win32 `cfgmgr32.dll` (`DEVPKEY_Bluetooth_Battery`, không spawn PowerShell), tự báo khi kết nối mới hoặc pin yếu ≤20%.
  - Hiện nhanh thẻ trạng thái `CapsLock` / `NumLock` bật/tắt (không dùng global keyboard hook, an toàn Anti-Cheat, 0% CPU khi tắt Island/chơi game).
  - Bổ sung 3 công tắc bật/tắt độc lập trong **Cài đặt → Giao diện**.
