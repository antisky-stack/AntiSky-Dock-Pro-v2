## 🛡️ Bịt kín 6 trường hợp biên khi chơi Game & Alt+Tab (v2.3.26)

- **Chặn phím tắt dễ bấm nhầm gây văng focus trong game (`hotkey.rs`):** Khi đang trong game fullscreen, tạm khóa `Alt+V`, `Alt+P`, `Alt+D`, `Alt+Space`..., nhưng **vẫn giữ** `Alt+S` (chụp màn hình GDI User-Mode thuần an toàn Anti-Cheat), `Alt+G` (Game Mode) và `Ctrl+Alt+Shift+T` (cứu hộ).
- **Bảo vệ `sync_dock_geometry` & `sync_desktop_widget`:** Thoát sớm khi `GAME_FULLSCREEN_ACTIVE` hoặc đang giữ `Alt+Tab`, tránh dời cửa sổ hay bật Widget trễ đè lên game.
- **Tự phục hồi cờ `GAME_FULLSCREEN_ACTIVE` & chuẩn hóa đa màn hình / thu nhỏ:**
  - Tự reset `GAME_FULLSCREEN_ACTIVE` ở nhánh `!fs && !hidden_for_fs` để không bao giờ kẹt cờ khi lướt qua game < 500ms.
  - Bỏ qua cửa sổ đang thu nhỏ (`IsIconic`) và chỉ áp `QUNS_RUNNING_D3D_FULL_SCREEN` khi game thực sự nằm trên đúng màn hình đặt Dock (hỗ trợ chuẩn 2 màn hình).
