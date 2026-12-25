## 🎬 Xem trước 100% giao diện thực tế (Live) của cả 16 mẫu Widget trong Depth Studio (v2.3.18)

- **Render giao diện thật trực tiếp trong Depth Studio:**
  - **10 mẫu Canvas (`Chiều sâu`, `Khung nổi`, `Lật số`, `Cột dọc`, `Vòng số`, `HUD Sci-Fi`, `Polaroid`, `Cuộn phim`, `Giọt nhạc`, `Chồng ảnh`):** Dùng trực tiếp engine `renderCanvasTheme()` thật — hiện đầy đủ sóng nhạc, khung nổi, Polaroid, dải phim nhựa với ảnh thật trong thư mục, vòng số xoay, radar HUD, gợn nước, ngày tháng & tên bài hát.
  - **6 mẫu Sóng cổ điển (`Aurora`, `Vòng sáng`, `Góc sáng`, `Xếp dọc`, `Dải lụa`, `Cạnh dọc`):** Vẽ đúng vị trí đồng hồ, font chữ, đường sóng động, ngày tháng & thanh nhạc như ngoài màn hình chính.
- **Tương thích cả Ảnh tách nền & Video nền:**
  - Trên **Ảnh:** Chồng trực tiếp lớp `maskCanvas` chỉnh tay lên trên giao diện mẫu thật.
  - Trên **Video:** Chạy live canvas overlay (~20 FPS, tự tắt `0% CPU` khi đóng Studio) trực tiếp phía trên video đang phát.
