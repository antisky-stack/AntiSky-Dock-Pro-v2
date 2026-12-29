## 🎨 Hoàn thiện bố cục Cài đặt: Sidebar rộng thoáng, cân đáy 2 cột Giao diện & mở rộng danh sách Ứng dụng (v2.5.10)

- **Cột tab bên trái (`.set-nav`) rộng rãi `236px`:** Khắc phục lỗi `popups.css` nạp sau ghi đè bề rộng `152px` khiến tên tab (*Widget Desktop*, *Hệ thống & Game*) bị xuống dòng và hộp credit đáy bị bóp méo thành 2 cột.
- **Cân bằng khít 2 cột ở tab Giao diện (`.sp-g2`):** Bỏ `margin-bottom` trùng với `gap` trong `.sp-col` (hết khoảng hở đôi 32px) và kéo giãn thẻ *Nền thanh Dock* thẳng hàng mép dưới với thẻ *Chủ đề (Theme)*.
- **Danh sách Ứng dụng & Game trải đầy khung:** Gỡ giới hạn `max-height: 210px` từ `popups.css` trên `.set-body .ap-grid`, loại bỏ hoàn toàn khoảng đen trống phía dưới tab Ứng dụng.
