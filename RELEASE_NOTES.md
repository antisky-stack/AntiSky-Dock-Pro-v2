## 🎮 Chụp & Dịch Game tức thì sang Tiếng Việt (`Alt+T`) & sửa lỗi không tắt được Cài đặt / Dr. Doom (v2.3.27)

- **Chụp & Dịch Game tức thì (`Alt+T`):**
  - Phím tắt toàn cục **`Alt+T`** hoạt động ngay cả khi đang chơi game (pure User-Mode GDI, an toàn Anti-Cheat).
  - Kéo khung ngắm phát sáng quanh đoạn chữ cần dịch → **thả chuột là tự động dịch ngay sang Tiếng Việt** (tối ưu cho hội thoại, nhiệm vụ, kỹ năng, chỉ số trang bị).
  - Thẻ dịch **HUD Gaming** kính mờ kéo di chuyển được, hỗ trợ **🔄 Dịch tiếp vùng khác**, **🔊 Đọc to tiếng Việt**, **📋 Copy**, **Hỏi thêm AI**, bấm **`Esc` hoặc Chuột phải** để quay lại game ngay.
- **Sửa triệt để lỗi không tắt được Cài đặt (`×`) và nút `☠ Dr. Doom`:**
  - `toggle_settings_window(false)` và `position_and_show_settings(false)` dùng trực tiếp Win32 `hide_overlay_now` (`SW_HIDE`) + `trim_hidden_window_memory`.
  - Đưa `[data-doom]` ra trước chốt chặn `hasHydratedState` và nâng cấp `quit_dock_app` ẩn ngay mọi cửa sổ + dọn AppBar/Taskbar trên luồng nền rồi thoát gọn.
