## ⚡ Bản cập nhật v2.6.5: Event-Driven Fullscreen Worker, Sao lưu `state.json.bak` nguyên tử & Fallback đa màn hình

- **🔋 Tối ưu Hiệu năng & Pin Laptop (`workers/mod.rs`):**
  - Chuyển `fullscreen-worker` từ poll `500ms` sang **Event-Driven** (`wait_for_window_event`, fallback `1200ms` / `1600ms` Eco) giúp phản ứng `<35ms` khi vào/thoát game Fullscreen và giảm hơn **2.4×** số lần thức CPU lúc rảnh.
  - Điều chỉnh nhịp `island-hud` (`240ms` AC / `450ms` Eco) và fallback `media` (`4s` AC / `8s` Eco, vẫn thức tức thì `<5ms` khi GSMTC báo sự kiện).
- **🛡️ An toàn dữ liệu & Đa màn hình Hotplug:**
  - `storage/config.rs`: ghi `state.json.tmp` kèm `sync_all()`, sao lưu bản hợp lệ gần nhất sang `state.json.bak` trước khi atomic rename và tự phục hồi nếu `state.json` hỏng khi mất điện.
  - `win/shell_guardian.rs`: tự phát hiện rút màn hình phụ (`ACTIVE_MONITOR_IDX >= monitors.len()`) và chuyển mượt về màn hình chính `0`.
- **🧩 Kiến trúc & Kiểm tra tự động IPC (Contract #10):**
  - Bổ sung Check #10 trong `scripts/verify-contracts.mjs` xác minh toàn bộ **134** lệnh `safeInvoke()` khớp với `tauri::generate_handler![]` trong `src-tauri/src/lib.rs`, dọn hàm IPC chết `showAppContextMenu`.
  - Tách thuật toán tách nền & tinh chỉnh viền từ `canvas-themes.ts` sang module độc lập `src/windows/desktopwidget/depth-algo.ts`.
