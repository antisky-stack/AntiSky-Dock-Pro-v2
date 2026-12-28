## 🧩 Widget Studio Trực Quan (12 Sóng nhạc · 7 Thanh nhạc), Tách Module Frontend & Tối ưu AI Worker (v2.5.2)

- **🧩 Widget Studio trực quan trong Cài đặt:**
  - Khung xem trước trực tiếp (Live Preview 16:9 dùng hình nền Windows thật), **kéo thả trực tiếp** để dịch vị trí đồng hồ (`X/Y`), kèm **4 Combo bấm 1 phát** (*🔥 Neon + Glass*, *💿 Đĩa Than + Cầu*, *✨ Gương + Tối Giản*, *🎮 Gaming OSD*).
  - Tự động tắt vòng lặp xem trước khi đóng (0% CPU/RAM khi nghỉ).
- **🌊 12 kiểu Sóng nhạc & 🎵 7 kiểu Thanh nhạc mô-đun hóa:**
  - Bổ sung loạt sóng nhạc mới: **Cột Bass Neon**, **Sóng Gương đối xứng**, **Quả Cầu Năng Lượng**, **Hạt Nhảy LED** cùng tùy chọn vị trí Trên/Giữa/Dưới, chiều cao bass & độ dày nét — hoạt động trên **cả 16 bố cục đồng hồ**.
  - Bổ sung loạt thanh nhạc mới: **Liquid Glass Pill** (thẻ kính mờ kèm ảnh bìa & tiến độ), **Đĩa Than Xoay** (đĩa vinyl xoay theo nhạc), **Tối Giản Nổi** cùng tùy chọn 4 vị trí góc/cạnh.
- **⚡ Tối ưu kiến trúc Frontend & AI Worker:**
  - Tách riêng `color-engine.ts`, `gemini-api.ts` và `module-renderers.ts` giúp mã nguồn nhẹ, dễ bảo trì.
  - Tăng thời gian giữ ấm cửa sổ `ai-worker` từ 8 giây lên **35 giây** giúp slideshow ảnh liên tục không bị khởi tạo lại ONNX/WebView2.
