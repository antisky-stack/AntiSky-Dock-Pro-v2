## ✨ Sửa giật hover icon Dock, tìm Antigravity qua Alt+Space & tinh gọn toàn diện giao diện Cài đặt (v2.5.9)

- **Khắc phục triệt để lỗi giật lên xuống khi hover icon trên thanh Dock (`pro2-bar.ts`):**
  - Bỏ qua reset hover khi con trỏ đang nằm trên `#p2-center` (bất kỳ icon nào trên Dock) và tính đúng khoảng nhô lên của icon phóng to, khôi phục độ mượt tự nhiên như bản v2.4.2 đồng thời vẫn giữ click-through vùng trống phía trên Dock.
- **Tìm Antigravity & ứng dụng mượt hơn bằng `Alt+Space` (`launcher/main.ts`):**
  - Nạp sẵn danh sách ứng dụng ngay lúc khởi tạo cửa sổ Launcher (tránh race condition ở lần mở đầu tiên), gộp thêm app đang chạy/đã ghim, hỗ trợ fuzzy match tiêu đề cửa sổ và đưa App/Cửa sổ lên đầu danh sách kết quả.
- **Mở rộng cửa sổ Cài đặt & sửa rò rỉ sub-tab:**
  - Tăng kích thước cửa sổ Cài đặt từ `1120×750` lên `1240×820` cho thoáng hơn.
  - Thêm quy tắc `[hidden] { display: none !important; }` sửa triệt để lỗi lưới chọn đồng hồ hiện ở mọi sub-tab Widget, preview thừa ở `Nút góc phải` và khối bảo trì hiện nhầm ở sub-tab `Cập nhật`.
- **Tinh gọn bố cục các tab Cài đặt:**
  - **Cập nhật & Bảo trì:** 3 thẻ (`Sao lưu cấu hình`, `Nhật ký & đặt lại`, `Kiểm tra thông báo`) trải đều full 100% chiều ngang.
  - **Hệ thống & Game:** Sắp xếp lại `Thanh Taskbar Windows` và `1-Click & tiện ích nhanh` dạng full-width 4 cột, xóa khoảng trống thừa.
  - **Ứng dụng:** Bỏ thanh cuộn kép (`max-height`) trên danh sách ứng dụng và tách rõ sub-tab `Ghim & đã quét` / `Nhóm ứng dụng`.
  - **Thanh Dock & Giao diện:** Xóa khung preview Dock bị nhân đôi, nâng cấp live preview nhiều màu và tách riêng từng sub-tab Giao diện gọn gàng, hết khoảng hở.
