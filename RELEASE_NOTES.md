## 🛡️ Bản nâng cấp lõi v2.6.7: Nhúng Desktop Widget chuẩn Lively / Wallpaper Engine (`WorkerW` Win 10 & Win 11 24H2)

- **🎯 Giải quyết triệt để đồng thời cả 2 lỗi `Alt+Tab` đè App/Game & `Win + D` mất/nháy màn nền gốc:**
  - Chuyển kiến trúc `desktopwidget` trong `desktop_widget.rs` sang nhúng trực tiếp vào lớp nền **`WorkerW`** (`SendMessageTimeout(Progman, 0x052C)` + `SetParent` + `WS_CHILD` + quy đổi tọa độ đa màn hình bằng `ScreenToClient`).
  - Hỗ trợ đầy đủ cả **Windows 10 / Win 11 23H2** (sibling `WorkerW` sau `SHELLDLL_DefView`) lẫn **Windows 11 24H2+** (`Progman` chứa `SHELLDLL_DefView` + child `WorkerW`).
  - Gỡ hoàn toàn mọi lệnh `HWND_TOPMOST` và hook Z-order trong `win_event_hook.rs`:
    - **0% khả năng đè lên App/Game** khi `Alt+Tab` hay chơi Game Fullscreen/Borderless.
    - **0ms mất/nháy màn nền gốc** khi bấm `Win + D`, **0% CPU** canh Z-order lúc đứng yên.
    - Tự động detach về `WS_POPUP` khi ẩn/tắt và tự gắn lại sạch sẽ sau khi `explorer.exe` restart hoặc thoát Game Fullscreen; giữ nhánh fallback Rainmeter không `HWND_TOPMOST` nếu máy dùng shell bên thứ ba.
