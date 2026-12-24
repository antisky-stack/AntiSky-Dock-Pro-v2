## 🛠️ Sửa lỗi giao diện, Z-order & Cập nhật (v2.3.8)

- **Sửa `Alt+S` chụp màn hình không kéo được trên Settings & Dock:** Đưa cửa sổ `snip` lên tầng Z-order cao nhất trong `enforce_z_order` (`["settings", "preview", "contextmenu", "launcher", "island", "snip"]`) để kéo chọn vùng chụp hoạt động 100% trên cả Settings, Dock và Dynamic Island.
- **Sửa Dynamic Island bị cửa sổ Settings che cắt:** Đặt tầng Z-order của `island` luôn nằm trên `settings`, đồng thời tự chừa khoảng trống `52px` phía trên khi mở cửa sổ Settings.
- **Sửa popup Wi-Fi bị cắt chữ và nén bẹp thành vạch mỏng khi quét lại nhiều mạng:** Bổ sung `flex-shrink: 0` cho `.p2-wifi-item` và thanh cuộn mượt trong `.p2-wifi-list` để hiển thị rõ ràng kể cả khi có 20+ mạng Wi-Fi.
- **Sửa khung ghi chú Cập nhật bị cắt giữa câu & lộ ký tự Markdown (`**`):** Luôn hiển thị đầy đủ ghi chú đi kèm bản hiện tại (không bị kẹt chuỗi cắt 600 ký tự cũ) và render chuẩn `**in đậm**` / `` `code` ``.

---

## ✨ Tính năng & bản vá nổi bật đi kèm (v2.3.7)

- **✂️ Depth Effect Studio:** Duyệt ảnh cắt tách nền, xem cùng đồng hồ `10:24` / phủ đỏ vùng cắt lỗi, tô/tẩy bằng cọ có Undo, cắt lại AI / nền trời, tắt Depth từng ảnh và lưu cache `manual:`.
- **🎛️ Preset & Bộ ảnh riêng cho từng Theme:** Lưu cấu hình riêng và chọn thư mục hoặc từng ảnh cụ thể cho mỗi mẫu trong 16 mẫu đồng hồ.
- **Ổn định hệ thống:** Fix Settings sau idle, giữ & khôi phục Taskbar Windows từ `taskbar.lock`, thêm **🛡️ Chạy với quyền Admin** + cảnh báo UIPI đầy đủ, đồng bộ Tray Quit, chống Updater ghi đè nhầm `watchdog.exe`, hỗ trợ Wi-Fi Open chưa lưu.
