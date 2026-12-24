## ✨ 3 chế độ AI tách nền Depth Effect & Giữ mượt icon Dock (v2.3.9)

### 🧠 Cho phép chọn 3 chế độ AI tách nền (chạy 100% cục bộ trên phần cứng máy)
- **⚡ AI Nhanh (`fast`):** MediaPipe siêu nhẹ (~0.2s, ~2MB), tối ưu cho máy yếu và chạy slider mượt.
- **🎯 AI Tinh viền (`refined`):** MediaPipe kết hợp bộ lọc biên **Edge-Aware Refinement** ép biên mask khớp chặt đường viền tương phản thật của ảnh gốc (0 MB tải thêm, sắc nét rõ rệt cho silhouette & chân dung).
- **✨ AI Siêu nét (`pro`):** Model **ISNet FP16** (`@imgly/background-removal`) lazy-load theo nhu cầu, chạy trực tiếp trên **WebGPU / CPU** máy bạn — tách siêu chi tiết mọi chủ thể (người, anime, áo choàng, tóc mảnh, xe, đồ vật; tải model ~40MB 1 lần duy nhất, tự cache và lưu PNG ra ổ đĩa để các lần sau load `<15ms` với 0% GPU).
- Có sẵn bộ chọn 3 chế độ ở cả **Cài đặt → Widget Desktop** lẫn trực tiếp trong **Depth Effect Studio** (kèm thanh trạng thái % tiến trình trực tiếp).

### 🛠️ Sửa lỗi giật icon Dock khi rê vào Preview hoặc bấm mở Nhóm
- Giữ ổn định trạng thái phóng đại/nâng icon Dock (`pinnedHoverX`) trong suốt thời gian rê chuột lên **Preview** hoặc mở **Nhóm (Folder)**, ẩn tooltip gọn gàng và chỉ hạ icon mượt mà khi bạn đóng Preview / thoát Nhóm / chọn ứng dụng khác.
- `preview.rs` phát sự kiện `popup:visibility` khi ẩn Preview (cả đóng tay lẫn auto-hide) để Dock hạ icon đúng nhịp, không bị kẹt hay giật.
