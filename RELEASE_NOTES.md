## 🧲 Ngăn kéo Island File Shelf thật (Kéo thả OLE + Copy file `CF_HDROP`) & chặn tự bật khi bấm tab trình duyệt (v2.3.20)

- **Chặn Dynamic Island tự bật khi bấm / kéo tab trình duyệt:**
  - `island-drag-edge` ghi nhận tọa độ điểm nhấn chuột (`drag_start_pt`), bỏ qua hoàn toàn các thao tác xuất phát trong dải `84px` trên cùng (thanh tab Chrome/Edge/Cốc Cốc/Firefox, thanh tiêu đề) khi không có `SysDragImage`.
  - Yêu cầu quãng kéo thực `>= 36px`, kiểm tra cửa sổ kéo file thật `SysDragImage` của Windows Shell và tự tạm ngưng khi đang kéo file từ Island ra ngoài (`ISLAND_DRAG_OUT_ACTIVE`).
- **Nâng cấp Ngăn kéo Island thành File Shelf thật (không còn chỉ lưu đường dẫn):**
  - **Kéo thả file ngược ra ngoài (`SHDoDragDrop`):** Giữ & kéo từng thẻ file hoặc nút **`🧲 Kéo hết`** thả trực tiếp vào Explorer, Desktop, Zalo, Telegram, Chrome, Discord, Photoshop... kèm hình bóng kéo chuẩn Windows.
  - **Copy file thật (`CF_HDROP`):** Bấm **`📋`** (1 file) hoặc **`📋 Copy file`** (tất cả) để ghi file thật vào Windows Clipboard — nhấn **`Ctrl+V`** dán thẳng file vào app khác.
  - **Thumbnail ảnh / Icon Windows native + Dung lượng + Mở thư mục (`📂`)** và tự lưu bền danh sách qua `localStorage`.
