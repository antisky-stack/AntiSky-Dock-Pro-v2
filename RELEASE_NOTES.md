## ✨ Bản cập nhật v2.6.18: Sửa lỗi Windows Slideshow (WorkerW) che khuất Widget Desktop

- **Tự động chống `WorkerW` đè lên Widget Desktop trên Windows 11 24H2+ (`desktop_widget.rs`):**
  - Khi Windows bật chế độ Desktop Slideshow, mỗi lần chuyển ảnh nền Windows tự nâng cửa sổ con `WorkerW` lên trên `antiSky Desktop Widget` bên trong `Progman`, khiến nền Widget (thư mục ảnh/video mới & nút Chuyển tiếp/Quét lại) bị che khuất hoàn toàn.
  - Hàm `keep_desktop_widget_visible_on_desktop` nay kiểm tra Z-order trong `Progman` và tự kéo `antiSky Desktop Widget` về ngay dưới `SHELLDLL_DefView` (nằm trên `WorkerW`) bất cứ khi nào bị đè.
- **Đa màn hình (`capabilities/default.json`):**
  - Bổ sung quyền capability cho các cửa sổ phụ `desktopwidget-1` đến `desktopwidget-5`.
