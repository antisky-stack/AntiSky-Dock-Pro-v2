## Bản cập nhật v2.6.19: Sửa triệt để lỗi không load được thư mục hình nền mới

- **Chuyển protocol `antiskymedia` sang URL theo ID (`http://antiskymedia.localhost/item/<id>`):**
  - Loại bỏ hoàn toàn lỗi mã hóa đường dẫn Windows (dấu cách, tiếng Việt, ký tự đặc biệt) và lỗi `403 Forbidden` do lệch `canonicalize` trên symlink / OneDrive khi đổi sang thư mục mới.
- **Sửa luồng chọn thư mục `pick_wallpaper_folder` & quét thư mục đệ quy:**
  - Chạy `IFileOpenDialog` trên `std::thread` STA riêng biệt để không bao giờ xung đột COM MTA/STA với luồng nền.
  - Quét đệ quy cả thư mục con (tối đa 3 cấp, 500 file), bổ sung định dạng `.jfif`, `.avif`, `.mkv` và đầy đủ MIME type (`bmp`, `jfif`, `avif`, `m4v`, `mkv`).
- **Đồng bộ ngay lập tức khi chọn thư mục mới:**
  - Tự động xóa `mediaFolder`/`selectedMedia` cũ trên toàn bộ các theme preset, tự bật `desktopWidget` + chế độ `folder`, hiện toast báo chính xác số ảnh/video quét được và ép `desktopwidget` nạp ngay lập tức (`forceFolderMode: true`).
