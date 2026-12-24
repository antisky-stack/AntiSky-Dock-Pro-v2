## ✨ Tính năng mới (v2.3.7)

### ✂️ Depth Effect Studio — Duyệt ảnh cắt tách nền & sửa vùng lỗi trực tiếp
- Mở chế độ **Depth Studio** ngay trong **Cài đặt → Widget Desktop → Depth Effect**:
  - Duyệt danh sách toàn bộ ảnh trong thư mục Slider (hoặc hình nền Windows hiện tại) kèm trạng thái cache (`✏️` chỉnh tay, `🏔️` tách trời, `🚫` tắt Depth, `✅` AI cache, `🤖` tự động) và nút **⚡ Quét**.
  - **3 chế độ xem trực quan:** Xem cùng đồng hồ mẫu `10:24` (thấy ngay chỗ bị che thừa/thiếu), **Phủ đỏ vùng cắt** (lộ rõ chỗ cắt hụt tóc/vai hoặc dính nền thừa), và **Chỉ chủ thể**.
  - **Cọ sửa tay trực tiếp trên ảnh:** `🖌️ Tô thêm (+)` / `🧹 Tẩy bớt (-)`, chỉnh cỡ cọ (`8–90px`), `↩️ Hoàn tác (Undo)` 16 bước.
  - **Cắt lại & lưu riêng từng ảnh:** Cắt lại bằng AI, cắt lại theo nền trời với thanh chỉnh **Ngưỡng trời** trực tiếp, **Tắt Depth riêng cho ảnh này**, hoặc **💾 Lưu Mask** ghi đè vào cache đĩa `manual:` (không bao giờ bị AI tự ghi đè) và áp dụng ngay lên Desktop Widget.

### 🎛️ Cấu hình riêng & Bộ ảnh Slide riêng cho từng mẫu Theme
- Mỗi mẫu trong 16 mẫu đồng hồ đều có thể **💾 Lưu cấu hình riêng** (cỡ đồng hồ, vị trí X/Y, độ mờ, màu chữ, màu nhấn, Depth Effect, ngưỡng tách trời). Khi bật **Tự đổi mẫu đồng hồ**, mỗi mẫu sẽ tự áp dụng đúng bố cục đẹp nhất của riêng nó.
- **🖼️ Chọn ảnh / thư mục riêng cho từng Theme:** Gán thư mục riêng hoặc tick chọn từng ảnh/video cụ thể cho mỗi mẫu đồng hồ, kèm nút `🚫` ẩn các file không muốn hiện khỏi mọi slide mà không cần xóa file gốc.

---

## 🛠️ Sửa lỗi triệt để

- **Settings & cửa sổ phụ sau khi ẩn lâu không còn tự tắt cấu hình:** Khóa nút thao tác trong `settings` trước khi hydrate xong, nâng fallback hiện cửa sổ lên `1100ms` (không nháy `DEFAULT_SETTINGS`); đồng bộ `await safeListen("settings:sync")` trước `settings:request` trên `launcher`, `island`, `desktopwidget`; giữ ấm `launcher` & `preview` không bị `ram-gc` hủy sau 3 phút.
- **Giữ & khôi phục Taskbar Windows an toàn:** Lưu/khôi phục đúng trạng thái Taskbar gốc từ `taskbar.lock` lúc boot để không bị kẹt chế độ tự ẩn (`ABS_AUTOHIDE`) vĩnh viễn sau khi tắt máy đột ngột; bỏ lỗi file lock cũ tự ẩn Taskbar mỗi 500ms khi `replaceTaskbar` đang tắt; tự khôi phục AppBar & giữ ẩn Taskbar ngay khi thoát game fullscreen.
- **Bật app Administrator & xử lý UIPI đồng bộ:** Thêm mục **🛡️ Chạy với quyền Admin** (`ShellExecuteW("runas")`) trong menu chuột phải icon Dock; hiển thị thông báo `UIPI_ADMIN` đầy đủ ở mọi điểm click & lăn chuột (app đa cửa sổ, Preview, Context Menu); ghi log rõ nếu COM Explorer fallback.
- **4 bản vá ổn định bổ sung:**
  - Menu Tray **Thoát** dùng chung `quit_dock_app` (flush `state.json`, nhả single-instance mutex, khôi phục Taskbar/AppBar, fallback `process::exit(0)`).
  - Updater loại trừ `*watchdog*` khi tìm `.exe` mới để không bao giờ ghi đè nhầm `antisky-dock.exe`.
  - Wi-Fi hỗ trợ kết nối mạng **Open (không mật khẩu)** chưa lưu bằng cách tự tạo profile `open/none`.
  - Watchdog cứu hộ cả cạnh dưới (`rcWork.bottom`) nếu AppBar bị kẹt sau crash.
