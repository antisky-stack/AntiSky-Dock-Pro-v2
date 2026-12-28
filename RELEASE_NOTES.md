## 🎨 Giao diện Cài đặt Ocean-Slate mới, Spotlight tìm toàn diện & Tách phím Alt+P (v2.5.7)

- **Thiết kế lại toàn bộ cửa sổ Cài đặt & đồng bộ 2 trang Studio (`Depth Effect Studio` + `Widget Studio`):**
  - Giao diện nền Ocean-Slate (`#061016` / `#0c1d27` / `#122a36`) với thanh nhấn động `--ac` theo từng tab & sub-tab.
  - Bổ sung thanh tìm kiếm nhanh trên header, phân nhóm Sub-Tabs cố định, khung xem trước thanh Dock trực tiếp (Live Stage), thanh trượt gradient và gom nhóm Model Gemini theo họ (`Flash` · `Gemini 4` · `Omni` · `Banana` · `Khác`).
- **Nâng cấp Quick Launcher (`Alt+Space`) tìm được Antigravity và nhiều app hơn:**
  - Mở rộng quét sang `%LOCALAPPDATA%\Programs`, Registry `App Paths` + `Uninstall` (`HKCU`/`HKLM`/`WOW6432Node`) và các công cụ hệ thống Windows cơ bản.
  - Thêm thuật toán xếp hạng Fuzzy Search hỗ trợ viết tắt (`vsc` → *Visual Studio Code*) và chịu lỗi gõ nhầm 1–2 ký tự (`antigavity` → *Antigravity IDE*, áp dụng cho cả game Steam).
- **Sửa xung đột phím tắt `Alt+P`:**
  - Giữ `Alt+P` cho **Chấm mã màu màn hình** và tách **Phát / Dừng nhạc** sang **`Alt+Shift+P`** (tự động migrate cho file `state.json` cũ).
