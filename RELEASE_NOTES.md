## 🛡️ Sửa hộp thoại Explorer bị che sau Cài đặt & chống giật Dock khi Alt+Tab game (v2.3.12)

- **Hộp thoại Explorer chọn thư mục luôn nổi trên Cài đặt:**
  - Chuyển lệnh chọn thư mục (`Thư mục Ảnh + Video` và `Depth Effect Studio`) sang bất đồng bộ (`async` + `spawn_blocking`), tạm hạ cửa sổ Cài đặt xuống `HWND_NOTOPMOST`, khóa `enforce_z_order` trong suốt lúc hộp thoại đang mở và gắn owner modal để Explorer luôn hiện trên cùng, thao tác mượt và không làm kẹt nút tắt Cài đặt.
- **Khắc phục triệt để thanh Dock bị giật / nháy khi `Alt+Tab` trong lúc chơi game Fullscreen:**
  - Đóng băng chuyển trạng thái fullscreen khi bảng `Alt+Tab` đang mở hoặc lúc game DXGI/Vulkan chuyển chế độ (`GetForegroundWindow() == NULL`).
  - Yêu cầu 2 nhịp ổn định liên tiếp trước khi hiện lại Dock & đăng ký lại AppBar (vào game vẫn ẩn tức thì `0ms`).
  - Gộp `SetWindowPos` nguyên tử, chống đua `set_appbar`/`enforce_z_order` giữa các worker bằng cửa sổ nghỉ `550ms`, và bỏ qua FLIP morph lúc WebView2 vừa tỉnh dậy từ game để Dock hiện gọn trong đúng 1 frame.
