## 🎮 Khử triệt để giật thanh Dock & văng ra Trang chủ khi Alt+Tab game Fullscreen (v2.3.25)

- **Chống đá game văng ra Trang chủ ở cả 2 chiều (Alt+Tab ra & quay lại vào game):**
  - Không gỡ `remove_appbar()` lúc vào game và không gọi `set_appbar()` 2 lần lúc thoát game (chỉ tự phục hồi 1 lần nếu game đổi độ phân giải làm Windows mất `rcWork`), loại bỏ hoàn toàn bão `WM_SETTINGCHANGE` / `SPI_SETWORKAREA`.
  - Đóng kín race condition 500ms trong worker `apps`: kiểm tra `is_fullscreen_active_on_monitor()` trực tiếp (<0.1ms) trước khi đụng vào `set_appbar()`, `enforce_z_order()` hay `keep_desktop_widget_visible_on_desktop()`.
- **Hết giật thanh Dock khi giữ `Alt+Tab`:**
  - `is_alt_tab_or_transition_active()` kiểm tra trực tiếp phím `Alt` (`VK_MENU`) đang giữ để không bao giờ can thiệp giữa phiên Alt+Tab.
  - Hiện Dock tại chỗ khi thoát game (chỉ gửi `dock:reposition` nếu độ phân giải màn hình thực sự thay đổi).
