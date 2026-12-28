## ✨ Chấm dứt vĩnh viễn lỗi cắt nửa trên icon khi mở Preview & vùng chết chuột (v2.5.6)

- **Giải pháp kiến trúc triệt để (Cách A — macOS / Seelen UI style):**
  - Bỏ cơ chế `pinnedHoverX` giữ icon nhô ra ngoài `SetWindowRgn` sau khi chuột rời thanh Dock lên khung Live Preview hoặc Folder.
  - Khi rời cụm icon, icon nhún lò xo êm về `1.0x` nằm gọn bên trong thanh Dock (`SetWindowRgn` chờ 125ms cho nhún xong rồi mới co sát thân thanh Dock, hoặc thu ngay 0ms khi chuột di sang app phía trên) → **0% cắt ngang icon, 0% vùng chết chắn chuột**.
  - Thêm hiệu ứng hào quang kính mờ tinh tế (`.pro2-preview-active`) ngay bên trong thanh Dock để đánh dấu rõ ứng dụng đang mở Live Preview / Folder.
  - Khóa `targetLift = 0` và `maxScale = 1.12` ở chế độ phóng to (`pro2-maximized`) để icon luôn nằm trọn trong thanh bar 48px trên mọi kích thước màn hình & mức DPI (100%–200%).
