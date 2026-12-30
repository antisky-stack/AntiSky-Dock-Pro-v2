## 🛠️ Bản sửa nhanh v2.6.4: Thoát lớp Show-Desktop Win 10/11 khi bấm `Win + D`

- **📌 Giữ Desktop Widget luôn hiện sau `Win + D` (không dùng cross-process owner):**
  - Trong chế độ Show Desktop (`Win + D`) trên Windows 10/11, `SetWindowPos(..., HWND_TOP)` thuần trên cửa sổ `WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW` bị `win32k` giữ lại phía dưới `WorkerW`/`Progman`.
  - Đã chuyển sang cặp `SetWindowPos(HWND_TOPMOST)` → `SetWindowPos(HWND_NOTOPMOST)` (kèm `SWP_NOACTIVATE`, `SW_RESTORE` nếu bị thu nhỏ, `enforce_z_order`, và `desktopwidget:wake`) khi không còn cửa sổ app thường nào phía trên Desktop — vừa thoát sạch lớp Show-Desktop, vừa không gắn chéo input queue với `explorer.exe` (an toàn tuyệt đối cho Dock, Settings, `Alt+Space`, hộp thoại Explorer, Game Fullscreen và `explorer.exe` restart).
- **🖱️ Tương thích `Win + D` cho tính năng Click khoảng trống Dock:**
  - Cập nhật `toggle_show_desktop_smart` dừng `EnumWindows` tại `SHELLDLL_DefView` để nhận diện chính xác trạng thái Desktop sau khi bấm `Win + D`.
