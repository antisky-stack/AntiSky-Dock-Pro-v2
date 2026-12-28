## 🧩 Widget Studio Theme Tự Tạo + Chọn Ảnh/Video, Sửa Đứng Video, Sóng Chờ Mượt & Chống Cắt Hover (v2.5.5)

- **🧩 Widget Studio lưu thành Theme riêng & chọn Ảnh/Video trực tiếp:**
  - Chỉnh trên bản nháp và lưu thành **Theme riêng độc lập** (có danh sách *▶ Dùng / ✎ Sửa / ✕ Xóa* trong Cài đặt), tuyệt đối không ghi đè 16 bố cục gốc.
  - Bổ sung tab **🖼️ Ảnh & Video** ngay trong Widget Studio để chọn ảnh/video nền và xem trước động 16:9 trực tiếp.
  - Sửa bố cục header (nút `✕` không bị rớt dòng) và đưa nhãn `LIVE PREVIEW` ra ngoài khung ảnh để 4 góc OSD không bao giờ bị che.
- **🌊 Ẩn sóng gốc trên 10 mẫu Canvas & Sóng chờ mượt không lag:**
  - Thêm cờ `hideBuiltinViz` giúp 10 mẫu Canvas ẩn sạch sóng gốc khi dùng sóng mô-đun hoặc *Tắt Sóng*.
  - Giữ nhịp sóng chờ mượt 30/60 FPS thay vì tụt xuống 2–11 FPS khi không có nhạc (chỉ hạ 2 FPS khi tắt sóng).
- **🎬 Chống đứng Video khi Alt+Tab & 🖱️ Sửa cắt mép Hover trên mọi màn hình/DPI:**
  - Tự phát hiện & khôi phục bộ giải mã video WebView2 bị treo sau khi quay lại từ cửa sổ khác / Smart Pause.
  - Nâng headroom phóng to & tooltip chuẩn cho mọi độ phân giải và mức DPI (100%–200%) trong khi vẫn giữ xuyên chuột 0ms phía trên Dock.
- **🛡️ Tăng cường kiểm tra tự động:** Thêm Rule #9 vào `verify-contracts.mjs` kiểm tra toàn bộ 27 nút `data-dw-*` trong Cài đặt.
