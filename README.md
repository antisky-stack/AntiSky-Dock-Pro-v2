# ✨ antiSky Dock Pro 2 (`v2.4.0`)

**Thanh Dock Liquid Glass hiện đại, 100% Event-Driven (0% CPU nền) cho Windows 10 & Windows 11** — kết hợp sức mạnh Rust + Win32/COM/WinRT native và giao diện kính lỏng siêu mượt, an toàn tuyệt đối với Anti-Cheat (Vanguard, EAC, BattlEye).

---

## 🌟 Tính năng nổi bật

### 💎 Giao diện Liquid Glass & Chuyển động Vật lý
- **2 kiểu thanh Dock linh hoạt**: Chế độ **3 viên thuốc nổi (3 Floating Pills)** hoặc **Gom 1 thanh liền mạch** ngoài Desktop, tự động biến hình mượt bằng **GPU FLIP Morph** thành **thanh Taskbar phẳng 48px sát cạnh** khi mở cửa sổ phóng to.
- **3 chế độ Kính Backdrop**:
  - `✨ Live`: Kính mờ DWM trực tiếp theo thời gian thực.
  - `🖼️ Wallpaper` *(Wallpaper Glass)*: Làm mờ sẵn từ hình nền (`<12KB`), **~0% GPU thời gian thực**, mượt đẹp đồng đều trên cả **Windows 10** & máy cấu hình yếu.
  - `⬛ Solid`: Nền đặc sắc nét, tiết kiệm pin tối đa.
- **Kính chồng lớp (`Glass::over`) & 7 chủ đề màu**: *Night · Dark Glass · Catppuccin · Graphite · Aurora · Light · Frost*, hỗ trợ tự đổi màu nhấn theo hình nền Windows và Custom CSS.
- **Lò xo Vật lý thật (`Interruptible Spring Physics`)**: Phóng đại & nâng icon Dock bảo toàn vận tốc quán tính khi đảo chuột giữa chừng, tự dừng về **0% CPU** khi ổn định.
- **Nhóm thư mục ứng dụng (App Folders)** & **Live Window Preview (DWM Thumbnail thật)** khi rê chuột vào icon.

### 🏝️ Dynamic Island thông minh
- Tự hiện **4 nhịp mượt** (nhỏ → bung nở → thu gọn → ẩn) đồng bộ nhạc đang phát, sóng nhạc **WASAPI thật**, đồng hồ đếm ngược, và **Ngăn kéo thả file (File Shelf)** kéo-thả trực tiếp ra Zalo/Discord/Chrome.
- **Cảnh báo Mic / Camera chuẩn macOS (0% CPU)**: Tự theo dõi `RegNotifyChangeKeyValue` và bật chấm **cam (Mic)** / **xanh lá (Camera)** kèm tên ứng dụng đang dùng.

### 🖼️ Widget Desktop — 16 Bố cục, Slider Ảnh/Video & AI Depth Studio
- **16 mẫu đồng hồ & sóng nhạc toàn màn hình** xuyên chuột 100% (tự dừng 0% GPU khi có cửa sổ phóng to nhờ **Smart Pause** và hỗ trợ đa màn hình).
- **AI Depth Effect Studio**: Duyệt từng ảnh, xem phủ đỏ vùng cắt, tô/tẩy mask bằng cọ tay, lưu cache đĩa (`<15ms`), hỗ trợ **3 chế độ AI chạy cục bộ trên máy** (`⚡ Nhanh` · `🎯 Tinh viền` · `✨ Siêu nét ISNet`) và lưu preset + bộ ảnh riêng cho từng mẫu đồng hồ.
- **Đổi màu chữ đa vùng siêu tốc (`<0.3ms`)**: Tự đo độ sáng 4 vùng (Đồng hồ, Ngày, Nhạc, CPU/RAM) theo từng ảnh/video nền và tự bật bóng bảo vệ khi nền loang lổ.

### ⚡ Quick Launcher (`Alt+Space`), Window Switcher (`Alt+W`) & Home Panel (`Alt+L`)
- **Spotlight `Alt+Space`**:
  - Tìm ứng dụng Start Menu, **tự động quét toàn bộ Game Steam** trên mọi ổ đĩa (`libraryfolders.vdf` / `appmanifest_*.acf`), tab trình duyệt, phép tính, macro.
  - **Rich Clipboard** (`clip` / `cb`): Xem trước ô màu `#HEX`, ảnh thu nhỏ, danh sách tệp, văn bản — **tự động bỏ qua mật khẩu** từ Bitwarden, 1Password, KeePass, Chrome Password Manager.
  - Bấm **`Tab`** chuyển ngay sang **🤖 Chat Gemini AI** (tự quét model từ API Key) hoặc gõ **`dịch <văn bản>`** để dịch nhanh Anh ↔ Việt.
- **Liquid Glass Window Switcher (`Alt+W`)**: Bảng chuyển nhanh mọi cửa sổ đang chạy bằng bàn phím.
- **Home Panel gộp gọn (`Alt+L` / bấm Đồng hồ)** *(0 icon thừa trên Dock)*:
  - `📅 Lịch`: Lịch Âm Dương Việt Nam, đếm ngày Tết, ghi chú & nhắc giờ.
  - `✅ To-Do`: Danh sách việc cần làm nhanh, lưu cục bộ trong `state.json`.
  - `📊 Home`: **Screen Time** thống kê thời gian dùng từng app trong ngày (**0% CPU nền**) + trạng thái **Dev & AI Local** (`Claude Code`, `Codex CLI`, `Cursor IDE`, `GitHub`).

### 🛠️ Công cụ tích hợp & Tối ưu Lõi Event-Driven
- **100% Event-Driven (0% CPU khi nghỉ)**: Clipboard (`WM_CLIPBOARDUPDATE`), Audio Volume (`IAudioEndpointVolumeCallback`), Media GSMTC (`SessionsChanged` / `MediaPropertiesChanged`), Foreground Apps (`SetWinEventHook` + cache `HWND → exe`), Mic/Cam Privacy (`RegNotifyChangeKeyValue`), Per-monitor Wallpaper (`IDesktopWallpaper` COM).
- **Chụp ảnh màn hình kiểu Lightshot (`Alt+S`)** · **Chấm mã màu kính lúp 8× (`Alt+P`)** · **Ẩn/Hiện icon Desktop (`Alt+D`)** · **Khung phát Video nổi (`Alt+V`)** · **Quick Settings (Wi-Fi, Độ sáng đa màn hình, Âm lượng từng app)** · **Trung tâm thông báo Windows (bấm mở link `↗`)**.
- **Cập nhật 1 chạm từ GitHub** ngay trong **Cài đặt → Cập nhật** + công cụ chẩn đoán & dọn RAM cửa sổ ẩn.
- **🛡️ 100% An toàn Anti-Cheat**: Thuần Win32 / COM / WinRT / DWM user-mode — **KHÔNG** DLL injection, **KHÔNG** `SetWindowsHookEx`, **KHÔNG** kernel driver. Tự ẩn hoàn toàn khi chơi game toàn màn hình / không viền.

---

## ⌨️ Phím tắt nhanh

| Phím tắt | Chức năng |
|---|---|
| `Alt + Space` | Mở Quick Launcher (tìm app, game Steam, clipboard `clip`, nhấn `Tab` để Chat Gemini AI) |
| `Alt + W` | Mở bảng chuyển cửa sổ nhanh (Liquid Glass Window Switcher) |
| `Alt + L` | Mở Home Panel (Lịch Âm Dương · To-Do · Screen Time · Dev Local) |
| `Alt + S` | Chụp ảnh màn hình & vẽ chú thích kiểu Lightshot |
| `Alt + P` | Chấm mã màu màn hình có kính lúp 8× |
| `Alt + D` | Ẩn / Hiện toàn bộ biểu tượng ngoài Desktop |
| `Alt + V` | Ẩn / Hiện khung phát Video nổi |
| `Ctrl + Alt + Shift + T` | Phím cứu hộ khôi phục Taskbar Windows gốc ngay lập tức |

---

## 🛠️ Phát triển & Đóng gói

```bash
npm install
npm run build         # Kiểm tra TypeScript + build frontend
npm run tauri dev     # Chạy thử chế độ dev
npm run tauri build   # Đóng gói bản .exe / .msi release
```

```bash
# Kiểm tra Rust (cùng rule CI -D warnings)
cd src-tauri && cargo test
```
