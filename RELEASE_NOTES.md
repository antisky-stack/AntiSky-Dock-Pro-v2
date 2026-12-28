## 🛡️ Sửa triệt để vùng chết không bấm được ngay phía trên thanh Dock (v2.5.4)

- **Xuyên chuột 100% vùng phía trên thanh Dock (Zalo, Chrome, VS Code...):**
  - Khóa chặt `SetWindowRgn` đúng chiều cao thanh Dock thực tế (~48px) cho cả cạnh dưới (`bottom`) lẫn cạnh trên (`top`) khi ứng dụng phóng to.
  - Ở chế độ nổi / cửa sổ chia đôi màn hình: bỏ việc mở rộng vùng bắt chuột lên tận `y = 0`, bỏ vùng cản chuột 48px của Live Preview, và thu hồi vùng hit-region trong **0ms** ngay khi chuột rời khỏi cụm icon vào vùng trong suốt phía trên.
  - Tự đồng bộ lại `SetWindowRgn` (`dock:resync-hit-regions`) ngay sau mỗi lần `resize`, `sync_dock_geometry` và Windows AppBar `ABM_SETPOS` — giữ nguyên 100% trải nghiệm Dock trang chủ & hiệu ứng phóng to icon.
