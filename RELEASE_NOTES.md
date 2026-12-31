## ✨ Bản cập nhật v2.6.9: Tùy chỉnh toàn bộ phím tắt, CPU·RAM cột trái Dock, sửa triệt để cắt mép DPI & hover icon

- **⌨️ Tùy chỉnh & Bật/Tắt toàn bộ phím tắt mặc định (`Cài đặt → Phím tắt`):**
  - Chuyển toàn bộ phím công cụ (`Alt+Space`, `Alt+S`, `Alt+T`, `Alt+G`, `Alt+P`, `Alt+V`, `Alt+D`) sang hệ thống phím tắt động (chỉ giữ cố định duy nhất phím khẩn cấp `Ctrl+Alt+Shift+T`).
  - Bấm trực tiếp vào nút phím để ghi tổ hợp phím mới, bấm **Tắt** để giải phóng phím ngay cho app/game khác, hoặc **↺ Đặt lại** về mặc định.
- **📊 Thêm CPU · RAM ở cột trái Dock & Dọn gọn cài đặt OSD:**
  - Thêm công tắc **Hiện CPU · RAM cạnh thời tiết (cột trái Dock)** trong **Cài đặt → Thanh Dock** (bấm vào chip `CPU · RAM` để mở Task Manager, 0% CPU khi tắt).
  - Gom 2 mục cấu hình OSD CPU/GPU/RAM ở tab **Widget Desktop** về 1 cụm duy nhất (chỉ hiện thành phần & góc đặt khi bật OSD Desktop).
- **📐 Sửa triệt để cắt mép phải trên máy lệch DPI/Text-Scale & sửa cắt mép trên icon khi hover:**
  - `vibrancy.rs` & `pro2-bar.ts`: tính tỉ lệ pixel thực `GetClientRect.width / window.innerWidth` khi cắt `SetWindowRgn`, bao trọn `rightPill`, thêm `ResizeObserver` cho `root`/`rightPill`, và trả `topY = 0` khi hover icon (đúng bất biến `#9`).
- **🏝️ Sửa lỗi tắt tổng Dynamic Island nhưng vẫn tự hiện lại:**
  - `island/main.ts`: bọc toàn bộ đường gọi `setDynamicIsland` bằng `syncIslandWindow()` kiểm tra nghiêm ngặt `settings.dynamicIsland` (chặn alert, file-drag, mouseenter, timer tự bật lại Island khi đã tắt tổng).
