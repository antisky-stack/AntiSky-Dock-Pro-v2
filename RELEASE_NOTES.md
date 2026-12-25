## ✨ Nâng cấp UX/UI Depth Studio, sửa đứng theme Vòng số & Khung nổi video (v2.3.15)

- **Sửa đứng/đơ khi chuyển sang theme Vòng số (`dial`):**
  - Đưa `dial` vào `isAnimatedCanvas` để chạy mượt ngay cả khi tạm dừng nhạc, gom 72 tia sóng nhạc vào 1 lệnh `stroke()`, reset `shadowBlur = 0` và bọc `try/catch` bảo vệ vòng lặp `requestAnimationFrame`.
- **Theme Khung nổi (`frame`) khi chạy Video nền:**
  - Ưu tiên hiển thị **thumbnail HD YouTube / ảnh bìa nhạc đang phát** bên trong khung nổi; nếu không có nhạc sẽ tự lấy **ảnh thật trong thư mục hình nền** (hoặc hình nền Windows / kính mờ tối), bỏ hoàn toàn khung mẫu gradient cũ.
- **Nâng cấp toàn diện UX/UI Depth Effect Studio:**
  - Chọn nhanh cả **16 mẫu đồng hồ** + nút **`▶ Dùng mẫu này`** ngay trên thanh tiêu đề Studio; hỗ trợ đổi thư mục `📂` và **`☆ Gán cho mẫu`** trực quan.
  - Tổ chức lại 3 cụm nút gọn gàng: **Cọ chỉnh tay** (Tô/Tẩy/Cỡ/Hoàn tác/Xóa/Lưu Mask) · **Tách nền & Cắt lại** (Nhanh/Tinh viền/Siêu nét + Cắt lại AI + Cắt nền trời + Ngưỡng + Tắt/Tự động) · **Màu chữ & Giao diện mẫu** (Tự động/Đa vùng/Sáng/Tối/Màu tùy chỉnh + Màu nhấn + Cỡ đồng hồ) với **xem trước trực tiếp** đúng font & màu trên canvas.
