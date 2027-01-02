## ✨ Bản cập nhật v2.6.20: Sửa lỗi Widget Desktop tàng hình trên Windows 11 24H2+

- **Sửa lỗi `WS_EX_LAYERED` có `alpha = 0` khi nhúng Widget vào `Progman` trên Windows 11 24H2+ (`desktop_widget.rs`):**
  - Trên Windows 11 24H2+, `Progman` mang cờ `WS_EX_NOREDIRECTIONBITMAP`. Khi `antiSky Desktop Widget` (có `WS_EX_LAYERED`) được `SetParent` làm cửa sổ con của `Progman` mà chưa khởi tạo `SetLayeredWindowAttributes(..., 255, LWA_ALPHA)`, DWM giữ độ mờ ở `0` khiến Widget bật lên nhưng hoàn toàn tàng hình.
  - Đã bổ sung khởi tạo `LWA_ALPHA = 255` (đồng bộ chuẩn với `SHELLDLL_DefView`) và tự động phục hồi trong `keep_desktop_widget_visible_on_desktop`.
- **Không xung đột với Windows 10 / Win 11 23H2:**
  - Chỉ áp dụng cho chế độ `Progman24H2` (`WS_EX_NOREDIRECTIONBITMAP`), giữ nguyên cơ chế `ClassicWorkerW` trên các bản Windows cũ hơn.
