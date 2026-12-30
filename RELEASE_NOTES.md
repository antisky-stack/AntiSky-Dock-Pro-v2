## 🎨 Bản sửa nhanh v2.6.2: Khóa màu Ocean-Slate cho Cài đặt, sửa icon & rớt dòng Win 10

- **🛡️ Khóa màu cửa sổ Cài đặt khi đổi Theme Dock:**
  - Tách biệt token giao diện của cửa sổ Cài đặt (`applySettingsTheme`) và khóa màu sidebar `.set-nav` / `.set-tab` trong `settings-pro.css` — chọn `macOS Frost`, `Kính sáng` hay bất kỳ chủ đề nào cũng không còn làm xám/mờ chữ sidebar Cài đặt.
- **✨ Sửa icon ô vuông lỗi (`▯`) trên Windows 10:**
  - Thay emoji `🪟` (`U+1FA9F`) ở mục **Chế độ kính (Backdrop)** bằng icon SVG lớp kính sắc nét, hiển thị chuẩn trên cả Windows 10 & Windows 11.
- **📐 Sửa rớt dòng trong thẻ 2 cột (Bento):**
  - Thêm bố cục tự xếp hàng cho `.sp-g2 .sp-row:has(.sp-seg)` giúp tiêu đề + mô tả **Chế độ kính (Backdrop)** hiển thị thoáng trên 1–2 dòng và thanh 3 nút `Live | Wallpaper | Solid` dàn đều full chiều rộng ngay bên dưới.
