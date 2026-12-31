## 📐 Bản sửa nhanh v2.6.8: Chống cắt mép phải Dock cho người dùng cài mới & Sửa cắt Tab/Window Preview

- **🧭 Sửa lỗi người dùng cài mới bị mặc định 3 cục và cắt mất cụm sau đồng hồ / nút Cài đặt ⚙️:**
  - Đặt mặc định lần đầu cài (`DEFAULT_SETTINGS`) là **thanh liền mạch 1 cục** (`pro2UnifiedBar: true`, icon `42px`); người dùng cũ đã có `state.json` vẫn giữ nguyên cấu hình đang dùng.
  - Sửa bố cục `pro2.css` cho cả chế độ 1 cục (`grid-template-columns: minmax(0, 1fr) auto minmax(max-content, 1fr)`) lẫn 3 cục (`box-sizing: border-box`, `.pro2-left` co gọn trước, `.pro2-right` khóa `flex: 0 0 auto` + responsive `≤ 1380px` & `≤ 1160px`) — đảm bảo nút **Cài đặt ⚙️** và toàn bộ cụm bên phải không bao giờ bị đẩy ra ngoài màn hình trên laptop `1366px` hay `1080p` scale `125%–150%`.
- **🖼️ Sửa lỗi cắt giao diện Tab Preview / Window Preview / Multi-Window Preview:**
  - `popups.css`: chuyển `.pv-card` sang `height: 100%; display: flex; flex-direction: column;` và `.pb` / `.pb.pv-dwm-slot` sang `flex: 1; min-height: 0` (hết tràn đáy trên 125%–150% DPI), `.pv-multi-card` sang `flex: 1 1 0; min-width: 0`.
  - `preview.rs`: tính động `eff_card_w` theo `pv_size.width` thực tế sau khi clamp để khung thumbnail DWM luôn khớp 100% thẻ preview.
