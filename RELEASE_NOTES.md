## 🧹 Tối ưu RAM & Hiệu năng v2.4.2 — Điểm cân bằng vàng

- **Tự giải phóng bộ máy AI Depth sau 20s nghỉ ([canvas-themes.ts](src/windows/desktopwidget/canvas-themes.ts)):**
  - Tự động gọi `close()` giải phóng MediaPipe `SelfieSegmentation` và giải phóng ngay các canvas tạm sau khi cắt nền & lưu cache đĩa xong — giảm đáng kể RAM của Desktop Widget mà không ảnh hưởng tốc độ hiển thị (ảnh đã cache đĩa đọc `<15ms`).
- **Tối ưu `ram-gc` cân bằng vàng ([workers/mod.rs](src-tauri/src/workers/mod.rs)):**
  - Tự thu hồi `settings` / `snip` / `videoplayer` sau **3 phút** ẩn, `launcher` sau **5 phút** ẩn, `preview` sau **10 phút** ẩn (~150 MB RAM tiết kiệm).
  - Vẫn giữ ấm `dock` và `contextmenu` để bấm Âm lượng / Wi-Fi / Lịch / Folder luôn tức thì `<16ms`.
- **Gỡ bỏ Worker canh kéo file lên Dynamic Island (`85ms/lần`):**
  - Loại bỏ hoàn toàn vòng lặp poll `GetCursorPos` + `GetAsyncKeyState` ~12 lần/giây không cần thiết.
- **Sửa lỗi cắt đỉnh icon khi rê chuột lên khung Live Preview ([pro2-bar.ts](src/components/pro2-bar.ts)):**
  - Nâng vùng đệm phía trên `centerPill` từ `26px` → `48px` khi đang mở Preview/Folder để icon phóng đại tối đa không bao giờ bị cắt mất đỉnh.
