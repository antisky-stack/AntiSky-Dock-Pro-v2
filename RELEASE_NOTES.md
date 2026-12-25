## ⭐ Gán mẫu đồng hồ riêng cho từng Ảnh/Video & khử nháy Widget khi mở Explorer trong app (v2.3.19)

- **Lưu mẫu đồng hồ riêng cho từng Ảnh & từng Video (`desktopWidgetMediaThemeMap`):**
  - Trong **Depth Studio**, bấm **`Gán cho file này`** (hoặc **`Đổi sang <Mẫu>`**) để gán riêng 1 trong 16 mẫu đồng hồ cho từng ảnh / video; mỗi thumbnail giữ cố định nhãn **`★ <Tên mẫu>`** (không mất khi chuyển mẫu) và tự chọn đúng mẫu khi bấm lại vào file đó.
  - Khi slider chạy tới ảnh/video nào sẽ tự bật đúng mẫu đồng hồ + màu chữ/cỡ chữ đã gán mà **không lọc hay khóa vòng lặp slideshow** ở 1 file.
- **Khử lỗi Widget Desktop nháy lên màn hình 1 nhịp khi mở Explorer trong trình duyệt / app khác:**
  - `anchor_desktop_widgets_above_host` bỏ qua toàn bộ cửa sổ helper ẩn (`!IsWindowVisible`), `DWMWA_CLOAKED` và `WS_EX_TOPMOST` khi duyệt `GW_HWNDPREV` — giữ nguyên vị trí với **0 lệnh `SetWindowPos`** thừa.
