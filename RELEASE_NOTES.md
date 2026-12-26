## 🚀 antiSky Dock Pro 2 — Bản cập nhật lớn v2.4.0

### 💎 Kính & Chuyển động (Glass & Motion)
- **3 chế độ kính Backdrop (`✨ Live` · `🖼️ Wallpaper` · `⬛ Solid`):**
  - **Wallpaper Glass (`🖼️ Wallpaper`):** Tự lấy hình nền hiện tại, làm mờ sẵn ra ảnh siêu nhẹ `<12KB` và đồng bộ tức thì sang Dock + Popup + Launcher — **~0% GPU thời gian thực**, mượt đồng đều trên cả **Windows 10** & máy yếu.
  - **Solid (`⬛ Solid`):** Nền đặc sắc nét, tắt blur DWM, tiết kiệm pin tối đa.
- **Kính chồng lớp `Glass::over` & Bóng đổ nổi chống cắt góc `SetWindowRgn`:**
  - Tăng độ tách nền + viền sáng cạnh trên khi các bảng con/popup mở đè lên kính.
  - Thêm bóng đổ mềm quanh các viên thuốc Dock và nới đệm vùng `SetWindowRgn` hợp lý (+10px, giữ `bRedraw = false` an toàn cho Win 10) để bóng đổ và bo góc không bị cắt cứng.
- **Lò xo Vật lý có thể ngắt giữa chừng (`Interruptible Spring Physics`):**
  - Phóng đại & nâng icon Dock bằng lò xo vật lý bảo toàn vận tốc quán tính (`stiffness / damping / velocity`), tự dừng vòng lặp về **0% CPU** khi ổn định và tự tắt khi bật chế độ máy yếu.

### 🧭 Tiện ích Shell mới (0 icon thừa trên thanh Dock)
- **Home Panel gộp gọn + Quick To-Do + Screen Time + Dev Local:**
  - Tích hợp ngay 3 tab (`📅 Lịch` · `✅ To-Do` · `📊 Home`) trong popup Đồng hồ (`Alt+L`):
    - **Quick To-Do:** Thêm/tick/xóa/dọn nhanh việc cần làm, tự lưu cục bộ vào `state.json`.
    - **Screen Time (0% CPU nền):** Thống kê thời gian dùng từng app trong ngày trực tiếp từ sự kiện `EVENT_SYSTEM_FOREGROUND`.
    - **Dev & AI Local:** Hiển thị trạng thái local của `Claude Code`, `Codex CLI`, `Cursor IDE` và tài khoản GitHub.
- **Quét tự động Game Steam trong Quick Launcher (`Alt+Space`):**
  - Tự đọc Registry `SteamPath` + `libraryfolders.vdf` + `appmanifest_*.acf` trên mọi ổ đĩa — gõ tên game (hoặc `steam`) là mở thẳng qua `steam://rungameid/<appid>`.
- **Liquid Glass Window Switcher (`Alt+W`):**
  - Bấm `Alt+W` (hoặc gõ `win` / `sw` trong `Alt+Space`) để mở bảng chuyển nhanh mọi cửa sổ đang chạy.
- **Cảnh báo Mic / Camera chuẩn macOS trên Dynamic Island (0% CPU):**
  - Theo dõi `ConsentStore\{microphone,webcam}` bằng `RegNotifyChangeKeyValue` (ngủ 0% CPU), hiện chấm cam (Mic) / xanh lá (Camera) kèm tên app ngay trên Dynamic Island.
- **Mở link trực tiếp từ Thông báo Windows:**
  - Bóc đường link từ toast XML trong `wpndatabase.db`, bấm vào thông báo có dấu `↗` để mở thẳng.

### ⚡ Tối ưu Lõi hệ thống & Sửa lỗi
- **Explorer Asker Thread cho Taskbar (`taskbar.rs`):** Mọi lệnh `SHAppBarMessage` chạy trên luồng tuần tự riêng + bơm `PeekMessageW(PM_QS_SENDMESSAGE)` khi thoát, chống khựng UI và chống deadlock khi Explorer lag/restart.
- **Cache `HWND → (pid, exe_path)` (`windows_tracker.rs`):** Giảm mạnh syscall `OpenProcess` / `QueryFullProcessImageNameW`, tăng tốc quét app trên Dock **3–5×**.
- **Đọc hình nền riêng từng màn hình (`IDesktopWallpaper` COM):** Chuẩn xác trên hệ thống 2 màn hình dùng 2 hình nền khác nhau và hỗ trợ cả nền màu đơn sắc (Solid Color).
- **Sửa triệt để lỗi tắt Theme Widget không có tác dụng:**
  - Force-hide (`SW_HIDE`) & destroy toàn bộ cửa sổ `desktopwidget*` trên main thread khi tắt `Bật lớp Đồng hồ & Sóng nhạc`.
  - Sửa `applyTheme` + 3 mẫu `Khung nổi (frame)`, `Cuộn phim (film)`, `Chồng ảnh (collage)` để tắt **Nền tối mờ của theme** (`desktopWidgetThemeBg`) có hiệu lực ngay lập tức.
