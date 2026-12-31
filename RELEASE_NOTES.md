## ✨ Bản cập nhật v2.6.11: Sửa CPU·RAM không hiện ở Eco/Low-End Mode & thêm nút cài nhanh agy CLI

- **📊 Sửa lỗi `CPU — RAM —` không hiện số trên máy bật Chế độ máy yếu / Eco Mode:**
  - `workers/mod.rs`: gỡ điều kiện chặn `!is_eco_mode()` ở worker `sysinfo` khi người dùng chủ động bật CPU/RAM (giãn nhịp nhẹ 5s thay vì tắt hẳn).
  - `commands/dock.rs`: bắn ngay 1 mẫu `sysinfo:sync` tức thì lúc bật công tắc để không phải chờ chu kỳ đầu.
- **✦ Nâng cấp Hạn mức Antigravity (`5h · Weekly`):**
  - Mở rộng danh sách đường dẫn tự phát hiện `agy.exe` trên Windows (`%LOCALAPPDATA%`, `%USERPROFILE%\.gemini\antigravity-cli`, `%USERPROFILE%\.agy\bin`, ...).
  - Thêm nút **📋 Copy lệnh cài `agy` CLI (PowerShell)** ngay trong popup chi tiết khi máy chưa cài `agy` CLI.
