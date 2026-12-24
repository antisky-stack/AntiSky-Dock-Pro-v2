## ✨ Hiệu ứng chuyển Full ↔ Màn chính siêu mượt & Đổi màu chữ tức thì theo từng màn hình (v2.3.10)

### 🌊 Hiệu ứng chuyển Full Taskbar ↔ Dock màn chính (GPU FLIP Spring Morph)
- Chuyển đổi giữa thanh Full (`pro2-maximized`) và Dock nổi ở màn hình chính bằng **GPU FLIP Spring Morph** (`Web Animations API`, `380ms cubic-bezier(0.16, 1, 0.3, 1)`) kèm hiệu ứng micro-spring cho icon Dock.
- Tự động giữ vùng Win32 `SetWindowRgn` mở đủ khung trong suốt thời gian chuyển để góc bo không bao giờ bị xén giữa chừng, sau khi ổn định mới cắt sát từng viên thuốc.
- Hủy mượt khi bấm `Win+D` / `Alt+Tab` liên tục và tự động bỏ qua hiệu ứng khi bật **Chế độ máy yếu**.

### 🎨 Đổi màu chữ đồng hồ tức thì (`<0.3ms`) & đúng từng màn hình
- Thay vì chờ trễ `120–350ms` rồi gọi Win32 GDI chụp màn hình, Desktop Widget nay đọc màu vùng sau đồng hồ **trực tiếp trong bộ nhớ** (`24×16` canvas, khớp chính xác tỷ lệ `object-fit: cover`) mất **`<0.3ms`**, **0 IPC**:
  - Bắt **đúng frame** khi chuyển slide ảnh trong thư mục.
  - Bắt **ngay frame đầu** khi chuyển sang video nền (`loadeddata`).
  - Bắt **ngay lập tức** khi hình nền Windows thay đổi (`setOnWallpaperChanged`).
  - Hỗ trợ đúng từng màn hình (`monitorIndex`) khi dùng chế độ đa màn hình, kể cả ở nhánh fallback GDI.
