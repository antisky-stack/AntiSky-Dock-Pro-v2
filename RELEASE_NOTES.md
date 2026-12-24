## 🌈 Chế độ Đổi màu chữ Đa vùng thông minh (v2.3.11)

- **Đo màu & tính tương phản độc lập cho 4 vùng (`🌈 Đa vùng`):**
  - Bật trong **Cài đặt → Widget Desktop → Màu chữ → `🌈 Đa vùng`**.
  - Đọc trực tiếp trong bộ nhớ (`<0.5ms`, 0 IPC) 4 vùng riêng biệt: **Đồng hồ**, **Ngày tháng**, **Tên bài nhạc & thanh tiến độ**, và **HUD CPU/RAM/GPU**.
  - Mỗi vùng tự chọn bảng màu tương phản chuẩn **WCAG ≥ 7.0** riêng — ví dụ trời sáng ở trên thì đồng hồ chữ tối, thành phố tối ở dưới thì tên bài nhạc chữ sáng, không bao giờ bị chìm chữ khi ảnh có nhiều mảng sáng-tối khác nhau.
- **Tự bật bóng bảo vệ khi nền loang lổ (`lumStdDev > 40`):**
  - Tự phát hiện vùng nền vừa có mảng sáng vừa có mảng tối đan xen ngay sau cùng 1 dòng chữ và bật viền bóng tương phản ngược chiều mềm mại chỉ riêng cho vùng đó.
- Tương thích hoàn toàn với **Preset riêng từng Theme** (có thể lưu `🌈 Đa vùng` cho riêng từng mẫu đồng hồ).
