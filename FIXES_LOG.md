# AntiSky Dock Pro 2 — Nhật ký sửa lỗi & Ràng buộc tương thích (Win 10 & Win 11)

> **Quy tắc làm việc bắt buộc trước khi sửa code:**
>
> 1. Luôn `git fetch upstream` và `git pull` / `merge --ff-only upstream/main` để đồng bộ thay đổi mới nhất trước khi chỉnh sửa.
> 2. Mọi thay đổi Win32 / DWM / WebView2 / CSS **bắt buộc tương thích cả Windows 10 và Windows 11**.
> 3. Đọc kỹ các bất biến (invariants) dưới đây để không làm hỏng lại các lỗi đã khắc phục.

---

## 0. Autostart khi di chuyển thư mục Portable (PR #1)

- **Nguyên nhân:** `is_autostart_enabled()` trước đây chỉ kiểm tra khóa `HKCU\Software\Microsoft\Windows\CurrentVersion\Run\antiSkyDock` có tồn tại hay không, không đối chiếu với `std::env::current_exe()`. Khi người dùng di chuyển thư mục portable sang vị trí mới, Windows không khởi chạy được app lúc boot nhưng Settings vẫn báo đang bật.
- **Đã sửa:**
  - `src-tauri/src/win/autostart.rs`: `is_autostart_enabled()` kiểm tra giá trị `REG_SZ` khớp `current_exe()`; thêm `sync_autostart_path_on_boot()` tự cập nhật Registry nếu phát hiện đường dẫn cũ bị lệch.
  - `src-tauri/src/lib.rs`: gọi `std::thread::spawn(win::autostart::sync_autostart_path_on_boot)` lúc khởi động.
- **Bất biến cần giữ:** Không hardcode đường dẫn `.exe`; luôn lấy động qua `std::env::current_exe()`.

---

## 1. Lỗi Windows 10 render thanh xám / viền lỗi khi hover Dock

- **Nguyên nhân:**
  1. `SetWindowRgn(..., true)` ép GDI Windows 10 vẽ lại (`WM_ERASEBKGND`) vùng nền xám trước khi WebView2 kịp composite frame trong suốt.
  2. Khi hover trong chế độ `pro2-unified` hoặc 3-pill, `syncHitRegionsNow()` mở rộng vùng hit-region lên tận `y = 0` toàn bộ chiều ngang Dock, tạo vùng GDI rỗng lớn phía trên Dock trên Win 10.
  3. Cửa sổ `preview` thiếu `apply_rounded_rgn_win10` ở `show_window_preview` và `show_tab_preview`.
- **Đã sửa:**
  - `src-tauri/src/win/vibrancy.rs`: đổi `bRedraw` từ `true` sang `false` trong mọi lệnh `SetWindowRgn` ở `apply_rounded_rgn_win10` và `set_window_hit_regions`.
  - `src/components/pro2-bar.ts` (`syncHitRegionsNow`): giữ capsule `pro2-unified` đúng chiều cao pill; khi hover chỉ thêm 1 rect nhỏ `centerHeadroomRect` phía trên `centerPill` (cao tối đa `42px` thay vì `y = 0`), và giới hạn tương tự cho 3-pill mode.
  - `src-tauri/src/commands/windows.rs`: gọi `apply_rounded_rgn_win10` cho `show_window_preview` và `show_tab_preview`.
- **Bất biến cần giữ:** Không bao giờ truyền `bRedraw = true` vào `SetWindowRgn` trên HWND chứa WebView2 trong suốt; không mở rộng hit-region lên `y = 0` toàn chiều rộng.

---

## 2. Dời Lịch & Popup Thời tiết / Media vào trong cho cân đối

- **Nguyên nhân:** `weather` dùng offset `dockLeftEdge + 134` (lệch trái vì popup rộng `322px`, nửa chiều rộng là `161px`), `cal` bám sát mép phải icon lịch nên nhô ra ngoài mép Dock, và nhánh `"top"` trong `compute_anchored_popup_pos` không trừ `pw` khi `center_on_anchor = false`.
- **Đã sửa:**
  - `src/components/pro2-bar.ts`: chỉnh `weather` sang `dockLeftEdge + 169` (`161 + 8px` lùi vào trong), `media` sang `dockLeftEdge + 178` (`170 + 8px`), và `cal` kẹp `Math.min(Math.round(r.right), dockRightEdge - 16)`.
  - `src-tauri/src/core/window_manager.rs` (`compute_anchored_popup_pos`): nhánh `"top"` dùng `ax - pw` khi `!center_on_anchor`.
- **Bất biến cần giữ:** Khi đổi kích thước popup `weather` (`322px`) hoặc `media` (`340px`), phải cập nhật lại offset tương ứng ở `pro2-bar.ts`.

---

## 3. Lỗi mất Widget nhạc & đồng hồ Desktop khi bấm `Win + D`

- **Nguyên nhân:** `desktopwidget` đặt `HWND_BOTTOM`, nên khi bấm `Win + D` (Show Desktop), Windows đẩy/ẩn cửa sổ hoặc đưa `WorkerW`/`Progman` lên trước `desktopwidget` mà không có cơ chế khôi phục Z-order tương đối trên Desktop.
- **Đã sửa:**
  - `src-tauri/src/core/state.rs`: thêm `DESKTOP_WIDGET_ON: AtomicBool`.
  - `src-tauri/src/commands/windows.rs`: `sync_desktop_widget` cập nhật `DESKTOP_WIDGET_ON`; thêm `keep_desktop_widget_visible_on_desktop(app)` — nếu `desktopwidget` bị thu nhỏ/ẩn thì gọi `ShowWindow(..., SW_SHOWNOACTIVATE)`, và nếu cửa sổ foreground là `WorkerW` hoặc `Progman` (Desktop đang active) thì đặt `desktopwidget` ngay phía trên `WorkerW`/`Progman` qua `GetWindow(fg, GW_HWNDPREV)` + `SetWindowPos(..., SWP_NOACTIVATE)` (không bao giờ đè lên app thường).
  - `src-tauri/src/workers/mod.rs`: gọi `keep_desktop_widget_visible_on_desktop(&app)` trong worker `apps` (event-driven) và worker `fullscreen`.
- **Bất biến cần giữ:** Chỉ nâng `desktopwidget` khi foreground là `WorkerW` hoặc `Progman` và luôn dùng `SWP_NOACTIVATE` / `SW_SHOWNOACTIVATE`.

---

## 4. Lỗi Popup bị hiện 3 nút mặc định của Windows (`— □ ×`)

- **Nguyên nhân:** Tauri v2 trên Windows (đặc biệt Win 10 và Win 11 24H2) có thể giữ hoặc khôi phục style `WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_THICKFRAME` trên HWND frameless khi khởi tạo hoặc đổi backdrop/size.
- **Đã sửa:**
  - `src-tauri/src/win/vibrancy.rs`: thêm `strip_native_caption_buttons(window, keep_thickframe)` xóa các cờ caption/system-menu/min/max (và `WS_THICKFRAME` nếu `!keep_thickframe`) kèm `SWP_FRAMECHANGED`; gọi tự động trong `apply_acrylic_backdrop`.
  - `src-tauri/src/lib.rs`: gọi `strip_native_caption_buttons(&w, false)` cho toàn bộ các cửa sổ lúc `.setup`.
  - `src-tauri/src/commands/windows.rs`: gọi `strip_native_caption_buttons` cho các cửa sổ lazy-create (`settings`, `snip`, `videoplayer` với `keep_thickframe = true`) và `launcher`.
- **Bất biến cần giữ:** Mọi cửa sổ frameless tạo mới qua `WebviewWindowBuilder` đều phải gọi `strip_native_caption_buttons`.

---

## 5. `Alt + Space` mở Quick Launcher bị mất focus

- **Nguyên nhân:**
  1. `Alt + Space` đi qua đường dynamic hotkey → emit `"hotkey:fired"` về JS `dock` rồi mới IPC ngược lại Rust `toggle_launcher_window` (tốn thêm round-trip và dễ mất quyền `SetForegroundWindow`).
  2. Lúc mở `launcher`, `wake_webview_visibility` chạy bất đồng bộ qua `run_on_main_thread` trong khi `win.show()` và `bring_popup_above_dock` chạy trước; ngoài ra khi phím `Alt` nhả ra, Windows có thể trả focus về menu bar/cửa sổ nền.
- **Đã sửa:**
  - `src-tauri/src/win/hotkey.rs`: xử lý `action == "launcher"` trực tiếp trên main thread trong `WM_HOTKEY` (giống `Alt+V`, `Alt+S`).
  - `src-tauri/src/commands/windows.rs` (`toggle_launcher_window`): gọi `SetIsVisible(true)` đồng bộ trước `win.show()`, chờ phím `Alt` (`VK_MENU`) nhả ra (tối đa 450ms) rồi ép lại `bring_popup_above_dock` và emit `"launcher:focus"`.
  - `src/windows/dock/main.ts`: `launcher:opened` đồng bộ luôn `settings` và `shortcuts`.
  - `src/windows/launcher/main.ts`: lắng nghe `"launcher:focus"` để focus `#ln-q`, tăng grace window chống auto-blur lúc mới mở lên `800ms`.
- **Bất biến cần giữ:** Không chuyển `launcher` hotkey qua round-trip JS; luôn chờ `VK_MENU` nhả trước khi chốt focus cuối.

---

## 6. Ảnh thumbnail YouTube đôi lúc lấy nhầm logo Cốc Cốc

- **Nguyên nhân:** Trình duyệt (nhất là Cốc Cốc / Chrome) thường đẩy logo trình duyệt qua Windows GSMTC trong vài giây đầu khi đổi video, trước khi tải xong ảnh bìa YouTube. `win/media.rs` trước đây cache vĩnh viễn `cover_data_url` đầu tiên theo `title|artist`, và `pro2-bar.ts` chưa ưu tiên `i.ytimg.com/vi/<id>/hqdefault.jpg` từ tab trình duyệt như `now-playing-widget.ts`.
- **Đã sửa:**
  - `src-tauri/src/win/media.rs`: cache lưu kèm `(first_seen_secs, raw_bytes_len)`; trong 12 giây đầu hoặc khi ảnh nhỏ `< 12KB` vẫn re-poll GSMTC để thay thế ngay khi trình duyệt cập nhật ảnh bìa thật.
  - `src-tauri/src/workers/mod.rs`: `msig` dùng độ dài `cover_data_url` thay vì chỉ `is_some()` để phát hiện khi ảnh bìa được thay thế.
  - `src/components/pro2-bar.ts`: lắng nghe `tabs:sync` / `browser:tabs` và ưu tiên `https://i.ytimg.com/vi/<id>/hqdefault.jpg` (fallback về `m.coverDataUrl` nếu lỗi tải).
- **Bất biến cần giữ:** `msig` phải phân biệt được hai `cover_data_url` khác nhau cùng `Some(...)`.

---

## 7. Bỏ 2 tùy chọn "Ghim cố định sát cạnh" và "Tạm ẩn Taskbar gốc"

- **Đã sửa:**
  - `src/windows/settings/main.ts`: gỡ bỏ 2 dòng toggle `pinnedBar` và `hideTaskbarOnly` khỏi mục _Thanh Taskbar Windows_ (chỉ giữ _Thay thế hoàn toàn_ và _Tự ẩn dock khi chơi game / xem phim_).
  - `src/core/store.ts`: ép `pinnedBar = false` và `hideTaskbarOnly = false` khi hydrate `state.json` cũ để người dùng từng bật trước đó không bị kẹt trạng thái ẩn.

---

## 8. Triệt để lỗi nháy 3 nút mặc định Windows (`— □ ×`) trước khi tự ẩn trên mọi popup/form riêng

- **Nguyên nhân:** Ở một số popup/form (`settings`, `calendar`, `contextmenu`, `preview`, v.v.), `strip_native_caption_buttons` trước đó chỉ chạy lúc `.setup` hoặc sau khi `.show()`, và vẫn còn cờ `WS_BORDER | WS_DLGFRAME` hoặc DWM transition animation nên Windows kịp vẽ 1 frame thanh tiêu đề có 3 nút `— □ ×` rồi mới ẩn.
- **Đã sửa:**
  - `src-tauri/src/win/vibrancy.rs` (`strip_native_caption_buttons`): xóa thêm `WS_BORDER | WS_DLGFRAME` và set `DWMWA_TRANSITIONS_FORCEDISABLED = 1` để tắt animation chuyển cảnh non-client của DWM.
  - `src-tauri/src/commands/windows.rs` & `src-tauri/src/core/window_manager.rs` (`position_and_show_settings`): gọi `strip_native_caption_buttons` **trước** `.show()` trên tất cả popup/form (`settings`, `calendar`, `preview`, `contextmenu` các loại).
- **Bất biến cần giữ:** Mọi lệnh `.show()` cho cửa sổ frameless (hoặc tạo mới qua `WebviewWindowBuilder`) đều phải gọi `strip_native_caption_buttons` **trước** khi hiện cửa sổ.

---

## 9. Lỗi hover vào thanh icon Dock bị cắt chữ / cắt góc trên

- **Nguyên nhân:** Khi giới hạn `centerHeadroomRect` / `centerTop` ở mức `cr.top - 42` và lề ngang `18px–26px`, phần chữ tooltip và icon phóng đại (`mag`) nổi lên trên bị `SetWindowRgn` cắt mất phần đỉnh.
- **Đã sửa:**
  - `src/components/pro2-bar.ts` (`syncHitRegionsNow`): khi `isCenterHovered = true`, mở `headTop = 0` và mở rộng ngang `±48px` **chỉ riêng** cho `centerPill` (vẫn giữ `capsuleRect` sát pill trong `pro2-unified`, kết hợp `SetWindowRgn(..., false)` để không bị vệt xám Win 10).
- **Bất biến cần giữ:** Không giới hạn chiều cao vùng `centerHeadroomRect` khi `isCenterHovered = true` dưới chiều cao phóng đại + tooltip (`~60px+`).

---

## 10. Lỗi nút "Khởi động lại với quyền Admin" không tự mở lại

- **Nguyên nhân:** `restart_as_admin` gọi `ShellExecuteW("runas")` rồi `app.exit(0)`. Tiến trình mới (Admin) chạy song song khi tiến trình cũ chưa kịp thoát và giải phóng mutex `Local\antiSky_Dock_SingleInstance_v1`, khiến tiến trình Admin tưởng đã có instance chạy nên tự thoát ngay (`AlreadyRunning => return`), đồng thời không dọn AppBar/Taskbar trước khi thoát.
- **Đã sửa:**
  - `src-tauri/src/commands/system.rs` (`restart_as_admin`): truyền tham số `--restart-admin` cho `ShellExecuteW`, dọn `remove_appbar()` và khôi phục Taskbar (nếu đang ẩn) trước `app.exit(0)`.
  - `src-tauri/src/main.rs`: nếu có cờ `--restart-admin`, retry `acquire_single_instance_lock()` tối đa 40 lần × 100ms (4 giây) để chờ tiến trình cũ thoát hẳn thay vì thoát sớm.
- **Bất biến cần giữ:** Luôn giữ cơ chế retry mutex với `--restart-admin` khi đổi logic single-instance.

---

## 11. Tối ưu `Alt + Space` (focus chắc chắn + mở tức thì, không nặng)

- **Nguyên nhân:**
  1. Cửa sổ `launcher` bị `trim_hidden_window_memory` (`K32EmptyWorkingSet`) sau khi boot, mỗi 5 phút, và mỗi lần đóng → mở lại bị page-fault WebView2 gây khựng/nặng.
  2. `launcher:opened` gọi `buildResults()` nhiều lần liên tiếp cho từng event (`tabs:sync`, `clips:sync`, `shortcuts:sync`, `opened`) và spam 3 timer `focusSearchInput()` qua IPC.
  3. Windows có thể chặn `SetForegroundWindow` nếu chưa có input event mở khóa foreground lock.
- **Đã sửa:**
  - `src-tauri/src/lib.rs`, `src-tauri/src/workers/mod.rs`, `src-tauri/src/commands/windows.rs`: bỏ `"launcher"` khỏi `trim_hidden_window_memory` để giữ WebView2 warm trong RAM.
  - `src-tauri/src/core/window_manager.rs` (`bring_popup_above_dock`): nếu `SetForegroundWindow` trả về `false`, gửi 1 `SendInput` `KEYEVENTF_KEYUP` (`VIRTUAL_KEY(0)`) rồi gọi lại `BringWindowToTop` + `SetForegroundWindow`.
  - `src-tauri/src/commands/windows.rs` (`toggle_launcher_window`): `win.show()` và `bring_popup_above_dock` trước khi emit `launcher:opened`, rồi chỉ 1 pass focus sau khi `VK_MENU` nhả.
  - `src/windows/launcher/main.ts`: gộp các lần `buildResults()` vào `scheduleBuildResults()` (`requestAnimationFrame`) và bỏ 3 `setTimeout` spam IPC.

---

## 12. Tối ưu WebView2 (giảm RAM/GPU, 0% gây khựng khi thao tác)

- **Mục tiêu:** Giảm số lượng WebView2 thường trực từ 7 xuống 4 (`dock`, `launcher`, `contextmenu`, `preview`), loại bỏ page-fault khi mở popup và hạ tải GPU khi idle.
- **Đã sửa:**
  - **Gộp `calendar` vào `contextmenu`:** Tạo `src/windows/contextmenu/calendar-view.ts`, thêm mode `"calendar"` trong `src/windows/contextmenu/main.ts`, điều hướng `toggle_calendar_window` và `hide_window("calendar")` trong `src-tauri/src/commands/windows.rs` sang `contextmenu`, cập nhật `closeActivePopup()` ở `src/components/pro2-bar.ts`.
  - **Lazy-create + `destroy()` cho `island` & `desktopwidget`:** Bỏ `calendar`, `island`, `desktopwidget` khỏi `src-tauri/tauri.conf.json`. `position_dynamic_island` (`src-tauri/src/core/window_manager.rs`) và `sync_desktop_widget` (`src-tauri/src/commands/windows.rs`) chỉ tạo WebView2 khi bật và `destroy()` ngay khi tắt. `src/windows/island/main.ts` gửi `settings:request` sau khi khởi tạo.
  - **Giới hạn Renderer Process & tắt module thừa của Edge:** `configure_webview2_args()` ở đầu `src-tauri/src/main.rs` set `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` (`--renderer-process-limit=2 --disable-features=Translate,OptimizationHints,msEdgeEnableNurturingFramework,msWebOOUI,msPdfOOUI`).
  - **Bỏ `K32EmptyWorkingSet`:** `trim_hidden_window_memory` (`src-tauri/src/core/window_manager.rs`) chỉ gọi `SetIsVisible(false)` để dừng GPU compositing mà không đẩy RAM ra pagefile.
  - **Hạ FPS canvas idle:** `src/windows/desktopwidget/main.ts` hạ `loop()` xuống ~12fps (`80ms/frame`) khi không phát nhạc và giữ 60fps khi có nhạc (hoặc ~20fps ở `lowEndMode`).
- **Bất biến cần giữ:** Không `destroy()` 4 cửa sổ giữ sống (`dock`, `launcher`, `contextmenu`, `preview`) để đảm bảo phản hồi `<16ms`; không dùng lại `K32EmptyWorkingSet` trên `browser_pid`.

---

## 13. Lỗi tắt cửa sổ phụ / popup làm tắt luôn cả Dock

- **Nguyên nhân:**
  1. `--renderer-process-limit=2` trong `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` ép nhiều cửa sổ WebView2 dùng chung renderer process với `dock`; khi đóng/destroy cửa sổ phụ có thể kéo theo renderer của `dock` hoặc kích hoạt `RunEvent::ExitRequested { code: None }`.
  2. Gọi `win.destroy()` đồng bộ ngay bên trong luồng Tauri IPC (`toggle_settings_window`, `hide_window`, `toggle_video_player`, `sync_desktop_widget`, `position_dynamic_island`) dễ gây lỗi giải phóng COM WebView2.
  3. `lib.rs` trước đó không chặn `RunEvent::ExitRequested { code: None }` và `WindowEvent::CloseRequested` trên cửa sổ `dock`.
- **Đã sửa:**
  - `src-tauri/src/main.rs`: bỏ `--renderer-process-limit=2` khỏi `configure_webview2_args()` (chỉ giữ `--disable-features=...`).
  - `src-tauri/src/lib.rs`: chặn `RunEvent::ExitRequested` khi `code.is_none()` (`api.prevent_exit()`) và chặn `CloseRequested` trên `"dock"` (`api.prevent_close()`), ghi log `[lifecycle]`.
  - `src-tauri/src/core/window_manager.rs` & `src-tauri/src/commands/windows.rs`: thêm `destroy_window_deferred()` (ẩn ngay, đợi 60ms rồi mới `destroy()` trên main thread ngoài IPC stack).
- **Bất biến cần giữ:** Không bao giờ dùng `--renderer-process-limit` ép `dock` dùng chung renderer với cửa sổ hay `destroy()`; luôn giữ `api.prevent_exit()` cho `ExitRequested { code: None }`.

---

## 14. Fix gốc rễ `WS_POPUP` cho vệt 24px Win10 khi hover, 3 nút popup, delay Settings & focus `Alt + Space`

- **Nguyên nhân gốc rễ:**
  1. Cửa sổ frameless của Tauri trên Windows mặc định mang style `WS_OVERLAPPED` (chứ không phải `WS_POPUP`), nên khi mở rộng `SetWindowRgn` lên `y = 0` hoặc hiện popup/settings mới, DWM Windows 10/11 vẫn dự trữ vùng non-client 24px trên cùng → gây ra thanh xanh nhạt 24px ở `y = 0` khi hover Dock và làm nháy 3 nút `— □ ×` ở góc trên phải khi popup vừa hiện.
  2. `trim_hidden_window_memory` gọi `SetIsVisible(false)` lên `contextmenu` / `preview` / `launcher`, khiến lúc mở lại cửa sổ bị lộ 1–3 frame nền trắng/khung cũ trước khi WebView2 composite lại.
  3. `settings` bị `destroy()` mỗi lần đóng và `show()` ngay trước khi JS kịp `drawS()`, tạo cảm giác delay + khung trắng "not responding".
  4. `bring_popup_above_dock` gửi `VIRTUAL_KEY(0)` trong `SendInput` (bị Windows bỏ qua nên không mở khóa foreground lock), và focus trước khi Chromium xử lý xong `WM_SYSKEYUP(VK_MENU)`.
- **Đã sửa:**
  - `src-tauri/src/win/vibrancy.rs` (`strip_native_caption_buttons`): bật `WS_POPUP` và xóa `WS_EX_DLGMODALFRAME | WS_EX_WINDOWEDGE | WS_EX_CLIENTEDGE`.
  - `src-tauri/src/core/window_manager.rs`: bỏ `SetIsVisible(false)` ở `trim_hidden_window_memory` cho `contextmenu`, `preview`, `launcher`, `settings`; dùng `VK_MENU` (`KEYEVENTF_EXTENDEDKEY | KEYEVENTF_KEYUP`) trong `SendInput` fallback.
  - `src-tauri/src/commands/windows.rs`, `src-tauri/src/lib.rs`, `src/windows/settings/main.ts`: thêm `show_settings_ready` (chỉ `show()` sau khi `drawS()` render xong hoặc fallback 1.5s), giữ `settings` warm (`hide()` thay vì `destroy()` khi đóng); `toggle_launcher_window` đợi `VK_MENU` nhả + `50ms` rồi mới focus + `w.eval(...)` vào `#ln-q`.
- **Bất biến cần giữ:** Mọi cửa sổ frameless (`dock`, popup, `settings`) phải giữ style `WS_POPUP`; không gọi `SetIsVisible(false)` lên 4 popup tương tác nhanh.

---

## 15. Định vị & co giãn popup theo phần tử cha thay cho fix cứng pixel

- **Nguyên nhân:**
  1. `pro2-bar.ts` từng cộng bù pixel cứng (`dockLeftEdge + 169`, `dockLeftEdge + 178`, `dockRightEdge - 16`) để căn popup Thời tiết/Media/Lịch, dễ lệch khi đổi kích thước popup hoặc trên màn hình nhỏ.
  2. Các lệnh `show_*_popup`, `toggle_calendar_window`, `toggle_launcher_window` nhân thẳng kích thước logic với `m.scale` mà không kẹp theo kích thước màn hình (`m.w`, `m.h`), có thể tràn màn hình 1280×720 / 1366×768 hoặc DPI 150%+.
- **Đã sửa:**
  - `src-tauri/src/core/state.rs` & `src-tauri/src/commands/dock.rs`: lưu dải hiển thị thực tế của thanh Dock (`LAST_BAR_SPAN_X`) từ `set_dock_hit_regions`.
  - `src-tauri/src/core/window_manager.rs`: thêm `PopupAlign::{Left, Center, Right}` và `clamp_popup_size(m, logical_w, logical_h)` kẹp kích thước tối đa theo `m.w - 16*scale` và `m.h - 80*scale`; `compute_anchored_popup_pos` căn **giữa phần tử cha** (`PopupAlign::Center`) và ưu tiên kẹp trong **rìa thanh Dock/Taskbar (`LAST_BAR_SPAN_X`) trước**, sau đó mới kẹp tới rìa màn hình (`m.x + pad .. m.x + m.w - pw - pad`).
  - `src-tauri/src/commands/windows.rs` & `src/components/pro2-bar.ts`: chuyển toàn bộ popup (Weather, Media, Calendar, Quick Settings, Systray, Volume, Folder/Ghim app, Context, Preview, Start Menu) sang `PopupAlign::Center` với tọa độ tâm nút cha `r.left + r.width / 2` — đủ chỗ thì nằm giữa nút cha, sát rìa Taskbar thì tự bám sát mép trái/phải của Taskbar.
- **Bất biến cần giữ:** Không cộng/trừ bù pixel cứng ở frontend; mọi popup phải truyền tâm phần tử cha và qua `compute_anchored_popup_pos` + `clamp_popup_size`.

---

## 16. Chặn triệt để thanh tiêu đề GDI cổ điển Win10 (`_ □ ×` & vệt 24px khi hover) bằng `SetWindowSubclass`

- **Nguyên nhân:** Trên Windows 10, gọi `SetWindowRgn` (để bo góc popup hoặc cắt hit-region của `dock`) khiến Windows tắt DWM non-client và chuyển sang vẽ non-client bằng GDI cổ điển. Khi popup active (`WM_NCACTIVATE` / `WM_NCPAINT`) hoặc khi `dock` mở rộng vùng hit-region lên `y = 0` lúc hover icon, `DefWindowProcW` tự vẽ thanh tiêu đề 24px kèm 3 nút `_ □ ×` đè lên phần trên cửa sổ.
- **Đã sửa:**
  - `src-tauri/src/win/vibrancy.rs`: thêm `install_frameless_subclass(hwnd)` dùng `SetWindowSubclass` chặn `WM_NCPAINT` (`0`), `WM_NCACTIVATE` (`1`), `WM_NCCALCSIZE` (`0` khi `wparam != 0`), và tự gỡ khi `WM_NCDESTROY`; gọi trong `strip_native_caption_buttons` và cuối `configure_overlay_window`.
  - `src-tauri/src/core/window_manager.rs` (`sync_dock_geometry`): gọi lại `strip_native_caption_buttons(&dock, false)` sau `set_size` để `tao` không giữ cờ `WS_CAPTION` trên `dock`.
  - Mọi cửa sổ lazy-create (`island`, `desktopwidget`, `settings`, `snip`, `videoplayer`) đều gọi `strip_native_caption_buttons` / `install_frameless_subclass` bên trong `run_on_main_thread` vì `SetWindowSubclass` chỉ thành công trên thread sở hữu HWND.
- **Bất biến cần giữ:** Mọi cửa sổ frameless dùng `SetWindowRgn` trên Win 10 đều phải đi qua `install_frameless_subclass` trên main UI thread.

---

## 17. Chặn lỗi Dock tự ẩn mất dạng khi `autoHideMode = "line"`

- **Nguyên nhân:** `state.json` còn lưu `autoHideMode: "line"`, nhưng cửa sổ `"restore"` đã bị gỡ bỏ từ `v2.0.1`, khiến sau ~6s idle hoặc chuyển cửa sổ thì `visibility-fsm.ts` gọi `set_dock_off(true)` làm `dock` ẩn đi (`VIS=False`) và không có thanh khôi phục để bật lại.
- **Đã sửa:**
  - `src/core/store.ts` (`hydrate`): tự động migrate `autoHideMode === "line"` về `"off"`.
  - `src-tauri/src/core/window_manager.rs` (`set_dock_off`): nếu `off == true` mà không có cửa sổ `"restore"`, ghi log và bỏ qua thay vì ẩn `dock`.
- **Bất biến cần giữ:** Không bao giờ cho phép `set_dock_off(true)` ẩn `dock` khi không tồn tại cửa sổ `"restore"`.

---

## 18. Bấm lần 2 vào app đang mở để thu nhỏ (`SW_MINIMIZE`) & toggle đóng popup khi bấm lại

- **Nguyên nhân:**
  1. Khi bấm vào icon app trên Dock, cửa sổ `dock` tạm nhận focus hoặc `pro2-bar.ts` truyền `forceFocus = true` nên `activate_or_launch_app` luôn gọi `ShowWindow(SW_SHOW)` thay vì `SW_MINIMIZE`.
  2. Khi popup (`contextmenu` / `calendar` / `folder`) đang mở và người dùng bấm lại chính nút mở đó trên Dock, `outside-click` watcher (40ms) hoặc `blur` đóng popup ngay trước khi sự kiện `click` tới `pro2-bar.ts`, khiến `openPopupKey` vừa bị reset về `null` và click lại mở popup thêm lần nữa (repeat).
- **Đã sửa:**
  - `src-tauri/src/core/state.rs`, `src-tauri/src/workers/mod.rs`, `src-tauri/src/win/windows_tracker.rs`: lưu `LAST_EXTERNAL_FG_HWND`; khi `activate_or_launch_app` nhận `!force_focus` và cửa sổ đích đang active (hoặc là cửa sổ ngoài gần nhất trước khi bấm Dock), gọi `ShowWindow(hwnd, SW_MINIMIZE)`. `src/components/pro2-bar.ts` truyền `wins.length > 1` cho `forceFocus`.
  - `src/components/pro2-bar.ts`: thêm `lastClosedPopup` + `shouldToggleClose(key)` (cửa sổ 380ms chống mở lại ngay sau khi `outside-click`/`blur` vừa đóng) và áp dụng cho toàn bộ popup (Weather, Media, Folder/Ghim app, Systray, Volume, Calendar, Quick Settings).
- **Bất biến cần giữ:** Mọi nút mở popup trên `Pro2Bar` phải đi qua `shouldToggleClose(key)` và gán `this.openPopupKey` khi mở.

---

## 19. Khắc phục triệt để focus `Alt + Space` vào ô tìm kiếm `#ln-q`

- **Nguyên nhân:**
  1. `SetFocus(Chrome_RenderWidgetHostHWND)` trước đó gọi thẳng từ main thread nhưng `Chrome_RenderWidgetHostHWND` của WebView2 có thể chạy trên thread khác, nên `SetFocus` cross-thread bị Windows bỏ qua nếu chưa `AttachThreadInput`.
  2. `focus_webview_controller` trước đó bọc lại trong `app.run_on_main_thread` nên bị trễ 1 tick sau `SetForegroundWindow`, đồng thời không chặn `WM_SYSCOMMAND(SC_KEYMENU)` khi nhả phím `Alt`.
  3. `SendInput` fallback chỉ gửi mỗi `KEYEVENTF_KEYUP` khi `SetForegroundWindow` thất bại.
- **Đã sửa:**
  - `src-tauri/src/win/hotkey.rs`: gọi `AllowSetForegroundWindow(std::process::id())` ngay trong `WM_HOTKEY` khi nhận phím tắt `launcher` trước khi dispatch sang main thread.
  - `src-tauri/src/win/vibrancy.rs` (`install_frameless_subclass`): chặn `WM_SYSCOMMAND` khi `(wparam & 0xFFF0) == SC_KEYMENU` (`0xF100`) để nhả `Alt` không cướp focus.
  - `src-tauri/src/core/window_manager.rs`: `bring_popup_above_dock` thêm fallback `SwitchToThisWindow(hwnd, true)` khi `SetForegroundWindow` trả về `false` lúc phím `Alt` vẫn đang giữ; `focus_webview_controller_now` giữ `MoveFocus(0)` và chỉ chạy `AttachThreadInput` + `SetFocus(Chrome_RenderWidgetHostHWND)` nếu `GetFocus()` vẫn rỗng hoặc nằm trên `TaoWindowClass`.
  - `src-tauri/src/commands/windows.rs` (`toggle_launcher_window`) & `src/windows/launcher/main.ts`: bỏ guard `document.activeElement !== el` (vì `activeElement` có thể đã là `#ln-q` dù `document.hasFocus()` vẫn `false`), luôn gọi `window.focus(); el.focus();` và chạy lại `bring_popup_above_dock` ở pass trễ `90ms` sau khi nhả `Alt`.
- **Bất biến cần giữ:** Luôn giữ `SC_KEYMENU` filter trong `install_frameless_subclass`, `AllowSetForegroundWindow` trong `WM_HOTKEY`, và `SwitchToThisWindow` fallback trong `bring_popup_above_dock`.

---

## 20. Sửa System Tray (`Shell_TrayWnd` forwarding, mở app từ tray không tắt/thao tác được, Zalo ẩn tray & thông báo)

- **Nguyên nhân:**
  1. `tray_wnd_proc` luôn trả về `LRESULT(1)` thay vì trả về kết quả thật từ `SendMessageTimeoutW` tới `Shell_TrayWnd` của `explorer.exe`, làm `Shell_NotifyIconGetRect` (`dwData == 3`, dùng bởi Zalo/Electron để định vị thông báo) và `Shell_NotifyIconW` nhận sai kết quả.
  2. `taskbar.rs` và `status.rs` gọi `FindWindowW("Shell_TrayWnd", None)` nên bị trúng cửa sổ host `0x0` của chính antiSky Dock thay vì `explorer.exe`.
  3. `invoke_tray_icon` gọi `SetForegroundWindow` lên cửa sổ tray ẩn (như `TTrayIcon` của XAMPP) khi click trái, gửi `WM_LBUTTONDBLCLK` mù ngay sau 25ms và gửi thừa `WM_CONTEXTMENU` cho icon `v0/v3` khi chuột phải, đồng thời chạy đồng bộ trước khi `contextmenu` kịp ẩn xong.
  4. `pro2-bar.ts` chỉ poll inline tray mỗi 5s nên app mới thu nhỏ vào tray (như Zalo) không hiện ngay.
- **Đã sửa:**
  - `src-tauri/src/win/systray.rs`: xuất `find_real_explorer_tray_hwnd()`, trả về `LRESULT(res as isize)` từ Explorer trong `tray_wnd_proc`, chỉ parse icon khi `cds.dwData == 1`, phát sự kiện `systray:changed` (throttle 250ms) khi có thay đổi icon; viết lại `invoke_tray_icon` để không `SetForegroundWindow` lên hidden tray HWND khi click trái, chỉ double-click fallback khi `v0/v3` chưa bật được cửa sổ chính, tìm và focus cửa sổ hiển thị thật của `target_pid` (`EnumWindows` + `SW_RESTORE` + `SetForegroundWindow`), chỉ gửi `WM_CONTEXTMENU` với `v4`, và kiểm tra lỗi UIPI từ `PostMessageW`.
  - `src-tauri/src/commands/windows.rs`: chuyển `invoke_systray_icon` sang `async` + `spawn_blocking` với độ trễ 35ms để `hide_window("contextmenu")` hoàn tất trước.
  - `src-tauri/src/win/taskbar.rs`, `src-tauri/src/win/status.rs`: thay `FindWindowW("Shell_TrayWnd", None)` bằng `find_real_explorer_tray_hwnd()`.
  - `src/components/pro2-bar.ts`: lắng nghe `systray:changed` để cập nhật inline tray tức thì.
- **Bất biến cần giữ:** Mọi thao tác tới `Shell_TrayWnd` gốc của Windows phải đi qua `find_real_explorer_tray_hwnd()`, và `tray_wnd_proc` phải trả về `LRESULT(res as isize)` từ Explorer.

---

## 21. Sửa không bấm dừng được YouTube từ Dock trên một số máy / trình duyệt Chromium

- **Nguyên nhân:**
  1. `media_command` chỉ gọi `TryTogglePlayPauseAsync()` và bỏ qua kết quả `false`; nhiều trình duyệt Chromium (Chrome / Edge / Cốc Cốc) trên Win 10/11 đặt `IsPlayPauseToggleEnabled = false` dù vẫn hỗ trợ `TryPauseAsync()` / `TryPlayAsync()`.
  2. `GetCurrentSession()` có thể trỏ sang session khác đang pause thay vì tab YouTube đang phát; đồng thời `commands/media.rs` đọc lại `get_media_state()` ngay ở `0ms` trước khi trình duyệt kịp cập nhật `PlaybackStatus`.
- **Đã sửa:**
  - `src-tauri/src/win/media.rs`: thêm `pick_best_session` ưu tiên session đang `Playing` trong `GetSessions()`; `media_command("toggle")` gọi trực tiếp `TryPauseAsync()` / `TryPlayAsync()` theo `PlaybackStatus` hiện tại, fallback sang `TryTogglePlayPauseAsync()`, rồi cuối cùng fallback sang `VK_MEDIA_PLAY_PAUSE` (`SendInput`). `next`/`prev` cũng fallback sang `VK_MEDIA_NEXT_TRACK`/`VK_MEDIA_PREV_TRACK` nếu GSMTC trả về `false`.
  - `src-tauri/src/commands/media.rs`: chờ `75ms` sau `media_command` rồi mới đọc lại `get_media_state()` và phát `media:sync`.
- **Bất biến cần giữ:** Luôn giữ chuỗi `TryPauseAsync`/`TryPlayAsync` → `TryTogglePlayPauseAsync` → `VK_MEDIA_PLAY_PAUSE` fallback để tương thích cả Chromium lẫn app media UWP/Win32 trên Win 10 & Win 11.

---

## 22. Loại bỏ vùng "bóng ma" vô hình (`HWND_TOPMOST`) chặn click vào app khác

- **Nguyên nhân:**
  1. `Pro2Bar` mở rộng vùng `SetWindowRgn` của cửa sổ `dock` lên `y = 0` (`160–340px` phía trên thanh Dock) khi `isCenterHovered = true`; nếu chuột rời khỏi Dock nhanh hoặc chuyển app mà `pointerleave` bị hụt, `isCenterHovered` bị kẹt `true`, tạo vùng trong suốt chặn click ngay phía trên Dock.
  2. `show_start_menu_popup` thiếu `spawn_ctxmenu_outside_click_watcher(&app)`, và `contextmenu` có thể còn hiển thị rỗng nếu đóng/mở nhanh lệch nhịp.
  3. Cửa sổ `preview` không có OS-level watcher tự ẩn nếu bị hụt sự kiện `mouseleave` từ `dock`/`preview`, nên có thể kẹt `visible` (hoặc trống) ở trên cùng.
  4. Cửa sổ `island` (`380×116` `HWND_TOPMOST`) không gắn `SetWindowRgn` theo kích thước pill thật (`218×40` khi thu gọn, `372×112` khi mở rộng), nên phần nền trong suốt hai bên pill chặn click vào thanh tiêu đề/nút của app nằm phía dưới.
- **Đã sửa:**
  - `src/components/pro2-bar.ts`: thêm `resetCenterHover()` + watchdog `1500ms`, gọi reset ngay khi `blur`, `document mouseleave`, `window:switched` và khi bấm mở app/folder.
  - `src/windows/contextmenu/main.ts`, `src-tauri/src/commands/windows.rs`: tự `closeMenu()` nếu click/pointerdown vào `contextmenu` lúc `innerHTML` rỗng; bổ sung `spawn_ctxmenu_outside_click_watcher(&app)` cho `show_start_menu_popup`; thêm `spawn_preview_auto_hide_watcher(&app)` (120ms, tự ẩn `preview` sau 480ms chuột nằm ngoài cả `preview` & `dock` hoặc khi click ra ngoài).
  - `src-tauri/src/core/window_manager.rs` (`position_dynamic_island`): cắt `set_window_hit_regions` cho `island` đúng bằng kích thước pill thật (`218×40` hoặc `372×112`) để toàn bộ phần trong suốt xung quanh click-through 100%.
- **Bất biến cần giữ:** Mọi cửa sổ `HWND_TOPMOST` có vùng trong suốt (`dock`, `island`) phải luôn giới hạn `SetWindowRgn` sát phần tử hiển thị và mọi popup (`contextmenu`, `preview`) đều phải có outside-click/auto-hide watcher phía Win32.

---

## 23. Sửa thiếu icon System Tray (Zalo/Figma/Bluetooth), kẹt app Delphi (XAMPP) & sự kiện `Win + D`

- **Nguyên nhân:**
  1. `antiSky Tray Host` (`Shell_TrayWnd`) dùng `WINDOW_STYLE(0)` và không mở `ChangeWindowMessageFilterEx(WM_COPYDATA, MSGFLT_ALLOW)`, nên khi Dock chạy Admin hoặc sau khi `explorer.exe` nâng lại Z-order, các app quyền thường (`Zalo`, `Figma`, `Bluetooth`) bị UIPI chặn `WM_COPYDATA` hoặc `FindWindowW("Shell_TrayWnd")` rơi về Explorer.
  2. Với app `v0/v3` như `xampp-control` (Delphi `TTrayIcon`), gửi `WM_LBUTTONDOWN` + `WM_LBUTTONUP` trước khi gửi `WM_LBUTTONDBLCLK` kích hoạt `TrackPopupMenu` ẩn làm treo vòng lặp thông điệp của `TfMain` (không thao tác/bấm `X` được).
  3. Khi nhấn `Win + D` (Show Desktop), Windows nâng `WorkerW`/`Progman` (chứa `SHELLDLL_DefView`) lên trên các cửa sổ thường nhưng không thu nhỏ `IsIconic` một số cửa sổ, nên `EnumWindows` trong `fullscreen.rs` vẫn đếm các cửa sổ nằm _dưới_ Desktop làm Dock kẹt `pro2-maximized` / intellihide; đồng thời `keep_desktop_widget_visible_on_desktop` chỉ chạy khi `GetForegroundWindow()` là `WorkerW`/`Progman`.
- **Đã sửa:**
  - `src-tauri/src/win/systray.rs`: tạo `antiSky Tray Host` với `WS_POPUP` + `ChangeWindowMessageFilterEx(hwnd, WM_COPYDATA, MSGFLT_ALLOW, None)`; thêm `ensure_host_above_explorer_tray()` gọi trước `TaskbarCreated` (`SendNotifyMessageW` + `PostMessageW`) và trong `list_tray_icons()`; trong `invoke_tray_icon`, gửi thẳng `WM_LBUTTONDBLCLK` + `WM_LBUTTONUP` (không gửi `WM_LBUTTONUP` trước) cho app `v0/v3` không phải IME/hệ thống, và gửi `WM_NULL` sau chuột phải (`KB135788`).
  - `src-tauri/src/win/fullscreen.rs`: thêm `is_desktop_shell_window` dừng `EnumWindows` (`return BOOL(0)`) ngay khi gặp `WorkerW`/`Progman` sở hữu `SHELLDLL_DefView` để mọi cửa sổ nằm dưới Desktop sau `Win + D` không kích hoạt `maximized`/`overlap`.
  - `src-tauri/src/commands/windows.rs` (`keep_desktop_widget_visible_on_desktop`): định vị trực tiếp Desktop host (`Progman`/`WorkerW` có `SHELLDLL_DefView`) và neo `desktopwidget` ngay phía trên nó bất kể `GetForegroundWindow()` có đang là Dock hay không.
- **Bất biến cần giữ:** Luôn giữ `ChangeWindowMessageFilterEx(WM_COPYDATA, MSGFLT_ALLOW)` + `ensure_host_above_explorer_tray()` trong `systray.rs` và điểm dừng `is_desktop_shell_window` trong `fullscreen.rs`.

---

## 24. Highlight thẻ tab khi hover & mở/thu nhỏ tuần tự khi ứng dụng có nhiều cửa sổ

- **Nguyên nhân:**
  1. `.pv-multi-card` chưa có trạng thái `:hover` rõ ràng nên khi rê chuột vào 1 trong nhiều thẻ preview của cùng app, người dùng khó nhận biết thẻ nào đang được chọn.
  2. `app.windows` theo thứ tự Z-order của `EnumWindows` nên thứ tự thẻ preview bị đảo khi chuyển cửa sổ, và click vào icon nhiều cửa sổ chỉ xoay vòng focus mãi mà không thu nhỏ tuần tự từng cửa sổ xuống.
- **Đã sửa:**
  - `src/styles/popups.css`: thêm `.pv-multi:hover .pv-multi-card:not(:hover)` mờ nhẹ (`opacity: 0.72`), `.pv-multi-card:hover` viền xanh nổi bật + glow + sáng thanh tiêu đề `.pu`.
  - `src-tauri/src/win/windows_tracker.rs`, `src-tauri/src/commands/apps.rs`, `src-tauri/src/lib.rs`, `src/core/tauri-bridge.ts`: thêm lệnh `minimize_app_window(hwnd)` gọi `ShowWindow(SW_MINIMIZE)`.
  - `src/components/pro2-bar.ts`: sắp xếp `wins` cố định theo `hwnd` cho `showMultiWindowPreview` để thẻ không nhảy vị trí; thêm `multiCycle` theo `app.id` khi click trái vào icon nhiều cửa sổ: lần lượt mở/focus tuần tự từng cửa sổ (`phase: "open"`), sau khi qua hết tất cả cửa sổ sẽ chuyển sang thu nhỏ tuần tự từng cửa sổ (`phase: "close"` via `minimizeAppWindow`).
- **Bất biến cần giữ:** Giữ thứ tự sắp xếp ổn định theo `hwnd` trong `multiCycle` và `showMultiWindowPreview`, và luôn giữ `minimize_app_window` trong `tauri::generate_handler!`.

---

## 25. Khử giật 1 tick khi hover qua lại giữa các preview ứng dụng trên Dock

- **Nguyên nhân:**
  1. `show_window_preview` và `show_multi_window_preview` gọi `pv.set_size(...)` rồi `pv.set_position(...)` tách rời trước khi `attach_thumbnail`, khiến Windows vẽ 1 frame ở kích thước/vị trí cũ rồi mới nhảy sang vị trí mới.
  2. `pro2-bar.ts` dùng cùng độ trễ `340ms` khi chuyển từ app này sang app khác lúc preview đang mở, nên khi chuột lướt qua khe 4px giữa 2 icon, `scheduleHidePreview(280)` thắng `previewTimer(340)` gây nháy ẩn/hiện 1 tick.
- **Đã sửa:**
  - `src-tauri/src/commands/windows.rs`: thêm `position_preview_atomic` dùng 1 lệnh `SetWindowPos` nguyên tử (vừa đổi vị trí + kích thước + `HWND_TOPMOST`) và chỉ gọi `show()`/`wake_webview_visibility` khi `!already_visible`.
  - `src/components/pro2-bar.ts`: khi `previewHwnd !== null` (preview đang mở), giảm debounce chuyển app xuống `70ms` (giữ `320ms` khi mở mới) và tăng `scheduleHidePreview` trên khe icon lên `380ms`.
- **Bất biến cần giữ:** Luôn dùng `position_preview_atomic` cho `show_window_preview` / `show_multi_window_preview` và tránh gọi `pv.show()` lại khi preview đã hiển thị.

---

## 26. Khắc phục bật app sau `Win + D` & thông báo UIPI cho app Admin ở traybar

- **Nguyên nhân:**
  1. Sau `Win + D` (Show Desktop), Windows đưa `WorkerW`/`Progman` (`SHELLDLL_DefView`) lên trên các cửa sổ app mà không thu nhỏ một số cửa sổ, nên `activate_or_launch_app` tưởng app đang `was_active` (hoặc gọi `ShowWindow(SW_SHOW)` / `SetForegroundWindow` bị giữ nguyên thứ tự nằm _dưới_ Desktop), khiến app chỉ sáng trên Dock/Taskbar mà không hiện lên giao diện.
  2. Các app chạy quyền Admin (`xampp-control`, `EVKey`, `Windows Security`) bị Windows UIPI chặn `PostMessageW` khi antiSky Dock chạy quyền thường, nhưng `safeInvoke` nuốt lỗi nên người dùng không biết lý do.
- **Đã sửa:**
  - `src-tauri/src/win/windows_tracker.rs`: thêm `is_window_behind_desktop(hwnd)` kiểm tra Z-order trước `WorkerW`/`Progman` có `SHELLDLL_DefView`; không click-to-minimize khi `behind_desktop == true`; gọi `SwitchToThisWindow(hwnd, true)` + `SetWindowPos(hwnd, HWND_TOP, ...)` + `AllowSetForegroundWindow(ASFW_ANY)` để kéo cửa sổ lên trên Desktop ngay cả sau `Win + D`; `close_window` trả về `Err` nếu bị UIPI chặn.
  - `src/core/tauri-bridge.ts`, `src/components/pro2-bar.ts`, `src/windows/contextmenu/main.ts`: `invokeSystrayIcon` trả lỗi UIPI và hiển thị thông báo `🔒 Cần quyền Admin` hướng dẫn bật Admin trong Cài đặt → Game & Hệ thống (hoặc mở `↗` khay gốc).
- **Bất biến cần giữ:** Giữ `is_window_behind_desktop` + `SwitchToThisWindow(hwnd, true)` trong `activate_or_launch_app` để thoát trạng thái `Win + D` ổn định trên cả Win 10 và Win 11.

---

## 27. Sửa lỗi nút "Khởi động lại Admin" (mutex handoff, UAC async, working directory)

- **Nguyên nhân:**
  1. Trong `acquire_single_instance_lock` (`src-tauri/src/main.rs`), khi `CreateMutexW` trả về `ERROR_ALREADY_EXISTS`, code không gọi `CloseHandle(HANDLE(handle))` trước khi trả `AlreadyRunning`, khiến bản Admin mới tự giữ handle mutex cũ trong vòng retry 4 giây rồi tự thoát.
  2. `restart_as_admin` chạy đồng bộ trên UI thread với `lpDirectory = null`, chưa bỏ prefix `\\?\`, chưa ẩn `settings`/hạ `alwaysOnTop` trước UAC và chưa chủ động nhả `INSTANCE_MUTEX_HANDLE` trước `app.exit(0)`.
- **Đã sửa:**
  - `src-tauri/src/main.rs`, `src-tauri/src/core/state.rs`, `src-tauri/src/lib.rs`: đóng `handle` khi `ERROR_ALREADY_EXISTS`, lưu `INSTANCE_MUTEX_HANDLE` và thêm `release_instance_mutex()`.
  - `src-tauri/src/commands/system.rs`: chuyển `restart_as_admin` sang `async` + `spawn_blocking`, chuẩn hóa path bỏ `\\?\`, truyền `lpDirectory` là thư mục chứa `.exe`, ẩn `settings` + hạ `alwaysOnTop` trước UAC, nhả `release_instance_mutex()` ngay sau khi `ShellExecuteW("runas")` thành công, và thêm `std::process::exit(0)` dự phòng sau 1500ms.
  - `src/core/tauri-bridge.ts`, `src/windows/settings/main.ts`: hiển thị thông báo nếu người dùng hủy/lỗi UAC.
- **Bất biến cần giữ:** Mọi đường thoát `AlreadyRunning` trong `acquire_single_instance_lock` phải đóng `handle` mutex, và `restart_as_admin` phải gọi `release_instance_mutex()` ngay sau khi `ShellExecuteW("runas")` thành công.

---

## 28. Nút thoát hoàn toàn `Dr. Doom`, sửa Z-order `Alt+Tab`, giữ popup System Tray & lăn chuột đổi tab

- **Đã sửa:**
  1. **Nút `Dr. Doom` đóng hoàn toàn Dock:** thêm command `quit_dock_app` ([system.rs](src-tauri/src/commands/system.rs), [lib.rs](src-tauri/src/lib.rs), [tauri-bridge.ts](src/core/tauri-bridge.ts)) nhả `release_instance_mutex()`, gỡ AppBar, khôi phục Windows Taskbar nếu đang ẩn và `app.exit(0)` (+ fallback `std::process::exit(0)`); gắn nút `☠ Dr. Doom` ở sidebar Cài đặt ([settings/main.ts](src/windows/settings/main.ts), [settings-pro.css](src/styles/settings-pro.css)).
  2. **Lỗi `Alt + Tab` làm app đè Dock hoặc mất phần dưới:** trong `workers/mod.rs` (worker `apps`), mỗi lần `fg_seq != last_fg_seq` (`Alt + Tab` / chuyển foreground), tự kiểm tra nếu `replaceTaskbar` đang bật mà AppBar bị rớt (`!win::appbar::is_registered()`) thì đăng ký lại AppBar 48px và gọi `enforce_z_order` trên main thread.
  3. **Popup System Tray tự đóng khi click trái/phải:** bỏ `closeMenu()` ở click trái/phải trên tile tray và miễn auto-close `blur`/`window:switched` khi `popupMode === "systray"` ([contextmenu/main.ts](src/windows/contextmenu/main.ts)); popup chỉ đóng khi click ra ngoài (`ctxmenu:outside-click`), nhấn `Esc` hoặc bấm lại nút `^`.
  4. **Lăn chuột đổi nhanh tab/cửa sổ khi hover:** thêm listener `wheel` (throttle 150ms) trên icon nhiều cửa sổ ở Dock ([pro2-bar.ts](src/components/pro2-bar.ts)) và trên khung preview nhiều cửa sổ ([preview/main.ts](src/windows/preview/main.ts)) để cuộn lên/xuống chuyển nhanh giữa các cửa sổ và cập nhật highlight ngay.
- **Bất biến cần giữ:** `quit_dock_app` luôn phải gỡ AppBar + khôi phục Taskbar trước khi thoát; `popupMode === "systray"` chỉ đóng qua outside-click/Esc/toggle.

---

## 29. Bỏ nút ghim video YouTube & thêm icon mở Trung tâm Thông báo Windows ở góc phải

- **Đã sửa:**
  1. **Bỏ toàn bộ khung load Video/YouTube & nút ghim:** xóa slide `.p2-mc-vidpane`, YouTube `<iframe>`, `<video>`, nút chuyển slide camera (`data-mc-slide`), `File`/`YT`/`TikTok`/`📌 Ghim` và các helper đồng bộ YouTube iframe trong `src/windows/contextmenu/main.ts`, chỉ giữ lại phần điều hướng media (ảnh bìa, tên bài/nguồn, thanh tua, nút Trước/Phát-Tạm dừng/Sau).
  2. **Icon Trung tâm Thông báo Windows ở góc phải Dock:** thêm nút chuông (`data-p2="notif"`) ở cuối `#p2-right` trong `src/components/pro2-bar.ts`, nối với `openNotificationCenter` (`src/core/tauri-bridge.ts`) → `open_notification_center` (`src-tauri/src/commands/system.rs`, `src-tauri/src/lib.rs`, `src-tauri/src/win/status.rs`), gửi `Win+N` trên Windows 11 và `Win+A` trên Windows 10.
- **Bất biến cần giữ:** Giữ phân nhánh `is_windows_11()` (`Win+N` vs `Win+A`) để nút thông báo hoạt động đúng trên cả Windows 10 và Windows 11.

### #30 · Tùy chỉnh thứ tự & bật/tắt icon chức năng góc phải Dock

- **Files:** `src/core/state.ts`, `src/components/pro2-bar.ts`, `src/windows/dock/main.ts`, `src/windows/settings/main.ts`.
- **Đã sửa:**
  1. Thêm `rightActions?: RightActionId[]` (`"notif" | "qs" | "taskmgr" | "settings"`) vào `DockSettings` với thứ tự mặc định `["notif", "qs", "taskmgr", "settings"]` (Thông báo → Quick Settings → Task Manager → Dock Settings) và helper `normalizeRightActions`.
  2. Chuyển 4 nút chức năng góc phải trong `Pro2Bar` sang render động qua `renderRightActions()` trong `#p2-actions` (`display:contents`), tự ẩn `#p2-actions-sep` nếu tắt hết và reset `lastHitSig` + gọi `scheduleHitRegionsSync()`.
  3. Thêm mục **Icon chức năng góc phải** trong `Cài đặt → Dock Ngang` (`▲`/`▼` đổi vị trí, công tắc bật/tắt từng icon, nút `↺ Đặt lại mặc định`).
- **Bất biến cần giữ:** Luôn giữ `display:contents` cho `#p2-actions` và reset `lastHitSig` + resync hit-region mỗi khi danh sách `rightActions` thay đổi để không lệch vùng click trên Win32.

### #31 · Popup Thông báo riêng kiểu Quick Settings

- **Files:** `src-tauri/Cargo.toml`, `src-tauri/src/win/mod.rs`, `src-tauri/src/win/notifications.rs`, `src-tauri/src/commands/system.rs`, `src-tauri/src/commands/windows.rs`, `src-tauri/src/lib.rs`, `src/core/tauri-bridge.ts`, `src/components/pro2-bar.ts`, `src/windows/contextmenu/main.ts`, `src/styles/popups.css`.
- **Đã sửa:**
  1. Thêm `win::notifications::list_windows_notifications(30)` đọc bản sao tạm của `%LOCALAPPDATA%\Microsoft\Windows\Notifications\wpndatabase.db` bằng `winsqlite3.dll` (hỗ trợ cả Win 10 & Win 11), parse `<text>` XML toast thành danh sách `WinNotificationItem`.
  2. Thêm `show_notifications_popup` & `list_windows_notifications`, đổi nút chuông (`data-p2="notif"`) mở popup `.p2-qs-card` riêng (toggle khi bấm lại) có nút làm mới `↻`, xóa từng thông báo `×` / `Xóa hết` (vừa ẩn trong popup vừa xóa thật trong Action Center của Windows qua `ToastNotificationManager::History()` — `RemoveGroupedTagWithId` / `ClearWithId`) và nút `↗` mở Trung tâm thông báo gốc của Windows khi cần.
- **Bất biến cần giữ:** Luôn copy `wpndatabase.db` (+ `-wal`/`-shm`) ra thư mục tạm rồi đọc chỉ đọc (`SQLITE_OPEN_READONLY`) để không khóa service thông báo của Windows.

---

## 32. Sửa lỗi Win 10 & Win 11: Dock đè app lúc boot, mất Dynamic Island, sóng nhạc kịch trần & Theme không đổi

- **Files:** `src-tauri/src/win/appbar.rs`, `src-tauri/src/commands/dock.rs`, `src-tauri/src/core/window_manager.rs`, `src-tauri/src/workers/mod.rs`, `src-tauri/src/win/audio_viz.rs`, `src/core/tauri-bridge.ts`, `src/windows/dock/main.ts`, `src/windows/island/main.ts`, `src/windows/desktopwidget/main.ts`, `src/windows/desktopwidget/canvas-themes.ts`, `src/windows/settings/main.ts`, `src/styles/pro2.css`.
- **Nguyên nhân & Đã sửa:**
  1. **Dock đè app/trình duyệt lúc khởi động (cả Win 10 & Win 11):**
     - `applyAll()` ở `dock/main.ts` gọi song song `setReplaceTaskbar` và `geo.syncNow(true)` → `sync_dock_geometry` chạy trước với `replace_enabled = false` và gọi `remove_appbar()` xóa mất AppBar ngay lúc boot.
     - Trên Win 11, Explorer xử lý `ABM_SETSTATE(ABS_AUTOHIDE)` bất đồng bộ làm reset `rcWork`, nhưng `set_appbar` early-return theo biến cục bộ `st.registered = true`.
     - **Sửa:** Tuần tự hóa `geo.syncNow(true)` chạy **sau** `setReplaceTaskbar(...).then(...)`; thêm `is_workarea_reserved()` truy vấn trực tiếp `GetMonitorInfoW` (`rcWork`) từ Windows để tự đăng ký lại AppBar khi OS reset `rcWork` (kèm 3 nhịp kiểm chứng 240/520/1200ms và self-heal khi chuyển cửa sổ).
  2. **Dynamic Island biến mất sau tối ưu lazy-load:**
     - `position_dynamic_island` trả về sớm khi `visible = false` (chế độ Tự ẩn / Chỉ hiện nhắc giờ) mà không tạo cửa sổ `island`, nên listener `island:alert`/`media:sync` không bao giờ chạy.
     - **Sửa:** Luôn lazy-create `island` khi `enabled = true` (ẩn nếu `visible = false`, hiện nếu `visible = true`) với cờ `ISLAND_WANT_VISIBLE`; sửa selector `.isl-eq` → `.isl-wave`.
  3. **Sóng nhạc bị kẹt 100% ở gần hết các thanh:**
     - Rust `audio_viz.rs` phát `audio:spectrum` dạng `[u8; 10]` (`0..100`) nhưng `desktopwidget` đọc trực tiếp như `0.0..1.0` (lệch 100 lần).
     - **Sửa:** Chuẩn hóa tập trung 1 chỗ qua `listenAudioSpectrum` trong `src/core/tauri-bridge.ts` (luôn trả về `0.0..1.0` cho mọi consumer), đồng thời bổ sung **AGC + treble tilt** trong `audio_viz.rs` để sóng chạy đều ở mọi mức âm lượng giữa các máy.
  4. **Theme ở tab Giao diện đa số không đổi màu Dock:**
     - `pro2.css` hardcode nền tối và chỉ có rule cho `light` / `frost`, bỏ quên 5 theme còn lại (`night`, `dark-glass`, `catppuccin`, `graphite`, `aurora`).
     - **Sửa:** Định nghĩa đầy đủ token `--p2-th-*` cho cả 7 theme + Liquid Glass + Adaptive Glass trong `pro2.css`, và tự xóa `dockBgColor` khi bấm chọn Theme mới trong `settings/main.ts`.
- **Bất biến cần giữ & Checklist trước khi release (Win 10 + Win 11):**
  - Không bao giờ tin biến static `registered` cho AppBar/Taskbar — luôn kiểm chứng bằng OS API (`GetMonitorInfoW` / `IsWindowVisible`).
  - Mọi consumer sóng nhạc phải dùng `listenAudioSpectrum` (`0.0..1.0`) thay vì `safeListen("audio:spectrum")` thô.
  - Checklist test nhanh trước khi release trên cả Win 10 & Win 11:
    1. Bật sẵn `replaceTaskbar: true`, khởi động lại app → Maximize Chrome/Edge xem có bị Dock đè không.
    2. Bật Dynamic Island (cả 2 chế độ: luôn hiện & tự ẩn) → bấm **Báo thử** và đổi bài nhạc.
    3. Mở nhạc ở mức volume 20% và 90% → kiểm tra sóng nhạc nhảy đều các thanh.
    4. Bấm lần lượt cả 7 Theme ở tab Giao diện → xác nhận Dock đổi màu/viền/chấm active rõ ràng.

---

## 33. Chặn Desktop Widget hiện trong Alt+Tab, sửa toast/wallpaper accent/preview, thêm Chẩn đoán nhanh & CI + Contract Tests

- **Files:** `src-tauri/src/commands/windows.rs`, `src-tauri/src/commands/system.rs`, `src-tauri/src/core/window_manager.rs`, `src-tauri/src/lib.rs`, `src-tauri/src/win/appbar.rs`, `src-tauri/src/win/audio_viz.rs`, `src/core/state.ts`, `src/core/tauri-bridge.ts`, `src/styles/pro2.css`, `src/windows/island/main.ts`, `src/windows/settings/main.ts`, `src/windows/settings/tabs/system.ts`, `scripts/verify-contracts.mjs`, `.github/workflows/ci.yml`, `package.json`.
- **Đã sửa & nâng cấp:**
  1. **Desktop Widget hiện trong `Alt+Tab` và nổi đè lên IDE/trình duyệt:** `configure_and_show_desktop_widget` trước đây thêm `WS_EX_TOOLWINDOW` nhưng **không xóa `WS_EX_APPWINDOW`** (trên Win 10/11 `WS_EX_APPWINDOW` thắng và ép cửa sổ vào danh sách `Alt+Tab`). Đã xóa `WS_EX_APPWINDOW`, ẩn-hiện lại kèm `SWP_FRAMECHANGED` để DWM loại khỏi cache `Alt+Tab`, và luôn ép `HWND_BOTTOM` khi `!on_desktop`.
  2. **Toast `notifications:push` không còn tàng hình:** `island/main.ts` hiển thị toast bất cứ khi nào `dynamicIsland` bật (không bắt buộc `dynamicIslandAutoHide`), và `settings/main.ts` có toast nội bộ khi Island đang tắt.
  3. **Màu nhấn theo hình nền Windows (`dynamicWallpaperAccent`):** gắn lớp `:root.dyn-accent` trong `state.ts` & `pro2.css` để Pro 2 Dock đổi viền và chấm active theo màu nhấn hình nền.
  4. **Pre-warm `preview` sau 2.5s** (`lib.rs`) để lần rê chuột đầu tiên hiện preview ngay; dọn sạch nhánh cửa sổ chết `notifications`/`restore`.
  5. **Bảng Chẩn đoán nhanh (Health Check)** trong `Cài đặt → Game & Hệ thống` (`get_diagnostics_report`) + nút Copy báo cáo JSON.
  6. **Lưới an toàn tự động:** thêm `npm run verify` (`scripts/verify-contracts.mjs`), unit test Rust cho `audio_viz` & `appbar`, và `.github/workflows/ci.yml` chạy tự động trên mọi push/PR.
- **Bất biến cần giữ:** Mọi cửa sổ nền/overlay muốn ẩn khỏi `Alt+Tab` bắt buộc set `WS_EX_TOOLWINDOW` **và** xóa `WS_EX_APPWINDOW` (`& !(WS_EX_APPWINDOW.0 as i32)`) kèm `SWP_FRAMECHANGED`. Luôn chạy `npm run verify && npm run build && cargo test` trước khi release.

---

## 34. Chặn triệt để lỗi thanh Dock thỉnh thoảng hiện lại trong `Alt+Tab` (nhất là khi chạy quyền Admin hoặc thoát Fullscreen)

- **Files:** `src-tauri/src/win/vibrancy.rs`, `src-tauri/src/core/window_manager.rs`, `src-tauri/src/workers/mod.rs`, `scripts/verify-contracts.mjs`.
- **Nguyên nhân:**
  1. `dock` khởi tạo với `"visible": true` trong `tauri.conf.json`; khi `.setup()` gọi `configure_overlay_window(&dock, false)`, hàm này đổi `WS_EX_TOOLWINDOW` trên cửa sổ **đang hiển thị** mà không `SW_HIDE` → `SetWindowLongW` → `SW_SHOWNOACTIVATE`, nên Explorer/DWM (đặc biệt khi chạy quyền Admin) vẫn giữ `dock` trong cache `Alt+Tab`.
  2. Còn sót 3 chỗ gọi trực tiếp `dock.show()` / `dock_w.show()` (`window_manager.rs` khi khôi phục Dock, `workers/mod.rs` mỗi lần thoát game/YouTube Fullscreen) khiến Tao đăng ký lại `dock` vào `Alt+Tab`.
- **Đã sửa:**
  1. `configure_overlay_window`: nếu cửa sổ đang visible và `GWL_EXSTYLE` thay đổi, ẩn nhanh (`SW_HIDE`) → áp `WS_EX_TOOLWINDOW & !WS_EX_APPWINDOW` + `SWP_FRAMECHANGED` → hiện lại bằng `SW_SHOWNOACTIVATE`.
  2. Thay toàn bộ 3 lệnh `dock.show()` / `dock_w.show()` bằng `win::vibrancy::show_overlay_no_alttab(&dock, false)`.
  3. Trong `enforce_z_order`: tự kiểm tra `WS_EX_TOOLWINDOW` & `!WS_EX_APPWINDOW` trên `dock` và tự phục hồi ngay nếu OS/Tao lỡ gỡ mất.
  4. Thêm Check #8 trong `scripts/verify-contracts.mjs` chặn vĩnh viễn mọi lời gọi `dock.show()` / `island.show()` trong tương lai.
- **Bất biến cần giữ:** Tuyệt đối không bao giờ gọi `.show()` trực tiếp trên `dock` hay `island`; luôn dùng `win::vibrancy::show_overlay_no_alttab(...)`.

---

## 35. Sửa lỗi Widget Desktop bị ẩn khi bấm vào ứng dụng (cửa sổ nhỏ) và nháy khi bấm `Win+D`

- **Files:** `src-tauri/src/commands/windows/desktop_widget.rs`.
- **Nguyên nhân:** `keep_desktop_widget_visible_on_desktop` và `configure_and_show_desktop_widget_on_monitor` trước đây ép `SetWindowPos(dw_hwnd, HWND_BOTTOM, ...)` bất cứ khi nào foreground không phải `Progman`/`WorkerW` (`!on_desktop`). Trên Windows 10/11, `HWND_BOTTOM` đẩy `desktopwidget` xuống **dưới cả `Progman`/`WorkerW` (tức nằm sau hình nền Windows)** → cứ bấm vào ứng dụng cửa sổ nhỏ (hoặc bấm lên Dock) là Widget biến mất, rồi khi bấm `Win+D` lại bị giật ngược từ sau hình nền lên gây nháy.
- **Đã sửa:** Thay bằng `anchor_desktop_widgets_above_host(app, &dw_hwnds)` dùng `GetWindow(desktop_host, GW_HWNDPREV)` để luôn neo cố định `desktopwidget` **ngay phía trên `Progman`/`WorkerW`** và **ngay dưới toàn bộ cửa sổ app thường** (nếu đã đúng chỗ thì bỏ qua 0 lệnh `SetWindowPos` → hết nháy khi `Win+D` và không bao giờ biến mất khi bấm vào ứng dụng!).
- **Bất biến cần giữ:** Không bao giờ đẩy `desktopwidget` xuống `HWND_BOTTOM` khi tìm thấy `desktop_host` (`Progman`/`WorkerW` chứa `SHELLDLL_DefView`); luôn neo ngay phía trên `desktop_host` qua `GW_HWNDPREV`.

---

## 36. Mở app ở quyền User thường khi Dock chạy Admin, chống bể theme Depth Effect trên ảnh phức tạp & fix triệt để lệch trạng thái/setting sau khi cập nhật

- **Files:** `src-tauri/Cargo.toml`, `src-tauri/src/win/windows_tracker.rs`, `src-tauri/src/win/macros.rs`, `src-tauri/src/commands/dock.rs`, `src-tauri/src/lib.rs`, `src/core/tauri-bridge.ts`, `src/windows/dock/main.ts`, `src/windows/desktopwidget/canvas-themes.ts`, `src/windows/desktopwidget/main.ts`, `src/windows/island/main.ts`.
- **Nguyên nhân & Đã sửa:**
  1. **Mở app không kế thừa quyền Admin từ Dock:** `activate_or_launch_app`, `open_files_with_app`, `run_macro` trước đây gọi thẳng `ShellExecuteW` từ tiến trình Dock. Đã thêm `launch_unelevated_or_default` dùng COM `IShellWindows` → `IShellDispatch2::ShellExecute` ủy quyền cho `explorer.exe` (quyền Medium/User thường) khi Dock đang chạy Admin (tự fallback `ShellExecuteW` nếu Explorer chưa sẵn sàng).
  2. **Depth Effect bỏ qua ảnh phức tạp thay vì ép cắt làm bể theme:** bổ sung kiểm tra mật độ cạnh vùng nền trên (`>24%`), độ vỡ/răng cưa biên mask (`compactness > 22`), chạm mép trên (`top5FgRatio > 0.30`) trong `skyFront` và kiểm tra độ mơ hồ (`fuzzyRatio > 0.38`) + vùng đồng hồ (`topRatio > 0.72`) trong `runPersonSeg`, đồng thời nâng cache key lên `v3:`.
  3. **Sửa triệt để lỗi sau khi cập nhật/khởi động lại trong trình duyệt khiến Dock kẹt ở chế độ trang chủ & setting không ăn:**
     - Worker `fullscreen` trước đây emit `"dock:maximized-state": true` lúc `dock` WebView2 chưa kịp mount listener rồi giữ `LAST_MAXIMIZED_STATE = true` không emit lại. Đã thêm command `get_dock_runtime_state` truy vấn trực tiếp OS và gọi ngay sau `hydrate()` + trong `set_replace_taskbar` verify thread + nhịp kiểm chứng `650ms`/`1600ms`.
     - Loại bỏ 2 timer `geo.syncNow(true)` (`160ms`/`420ms`) đua với `setReplaceTaskbar`, bổ sung `monitorIndex` vào `replaceChanged`, đợi `hydrate()` xong mới gọi `getDockApps()`, giữ hàng đợi `settings:request` trước khi hydrate xong và thêm retry handshake (`450ms`/`1200ms`/`2600ms`) ở `desktopwidget` & `island`.
- **Bất biến cần giữ:** Mọi đường mở app/tệp/macro từ Dock phải đi qua `launch_unelevated_or_default`; `dock/main.ts` phải luôn gọi `syncRuntimeStateFromOS()` sau `hydrate()` và không trả lời `settings:request` trước khi `hasHydratedBoot = true`.

---

## 37. Nâng cấp độ ổn định & hiệu năng: 1-Click Re-sync, bỏ polling GDI nền, trạng thái Depth Effect & bàn giao cập nhật an toàn

- **Files:** `src-tauri/src/commands/dock.rs`, `src-tauri/src/lib.rs`, `src-tauri/src/win/shell_guardian.rs`, `src-tauri/src/core/updater.rs`, `src/core/tauri-bridge.ts`, `src/windows/dock/main.ts`, `src/windows/desktopwidget/canvas-themes.ts`, `src/windows/desktopwidget/main.ts`, `src/windows/settings/tabs/system.ts`, `src/windows/settings/tabs/widget.ts`, `src/windows/settings/main.ts`.
- **Đã triển khai:**
  1. **Mở rộng `get_dock_runtime_state` & nút "Đồng bộ lại ngay":** bổ sung `replaceTaskbarActive`, `appbarReserved`, `desktopWidgetActive`, `isAdmin`; thêm nút **🔄 Đồng bộ lại ngay** trong Cài đặt → Chẩn đoán nhanh và mục **Đồng bộ lại Dock & Widget** trên menu Tray (`dock:force-resync`), đồng thời gọi `syncRuntimeStateFromOS()` cả khi nhận `dock:reposition` sau Sleep/Wake hoặc DisplayChange.
  2. **0% idle GDI polling khi đổi hình nền:** bắt `WM_SETTINGCHANGE (SPI_SETDESKWALLPAPER)` trong `shell_guardian.rs` → phát `"system:wallpaper-changed"`; gỡ `setInterval(30_000)` ở `dock/main.ts` và gỡ `refreshWallpaperContrast()` trong `setInterval(6500)` ở `desktopwidget/main.ts` (chỉ đo lại màu chữ khi thực sự đổi hình nền/slide/theme).
  3. **Báo trạng thái Depth Effect rõ ràng trong Cài đặt Widget:** `canvas-themes.ts` phát `"desktopwidget:depth-status"` phân biệt rõ `ai-ok`, `sky-ok`, `skipped-complex`, `offline`, `loading`, hiển thị trực tiếp ngay dưới công tắc Depth Effect.
  4. **Làm mượt bàn giao cập nhật 1 chạm (`updater.rs`):** phát `"dock:flush-state"` ép lưu `state.json` trước khi thoát, ghi log version cũ → mới, truyền `--restart-admin` cho bản mới chạy retry mutex, chủ động `release_instance_mutex()` và thêm fallback `std::process::exit(0)` sau 1.5s.
- **Bất biến cần giữ:** Không quay lại polling GDI chu kỳ cố định khi chưa đổi hình nền; `install_github_update` luôn phải gọi `release_instance_mutex()` và gỡ AppBar trước `app.exit(0)`.

---

## 38. Sửa lỗi bấm app đang mở trên Dock không bật lên được (Foreground Lock & app Admin như Task Manager)

- **Files:** `src-tauri/src/win/windows_tracker.rs`, `src/core/tauri-bridge.ts`, `src/components/pro2-bar.ts`.
- **Nguyên nhân:**
  1. Cửa sổ `dock` dùng `WS_EX_NOACTIVATE` nên đôi khi không giữ quyền Foreground Lock; `activate_or_launch_app` trước đây bỏ qua giá trị trả về của `SetForegroundWindow`, không gọi `ShowWindowAsync` / `SwitchToThisWindow(hwnd, true)` / `SendInput(VK_MENU)` fallback khi cửa sổ bị thu nhỏ hoặc bị kẹt sau app khác.
  2. Các app chạy quyền Admin (`Task Manager`, `Regedit`, `XAMPP Admin`...) bị Windows UIPI chặn hoàn toàn mọi thao tác `ShowWindow` / `SetForegroundWindow` từ Dock quyền thường nhưng code trước đây im lặng trả `Ok(())`.
- **Đã sửa:**
  - `windows_tracker.rs`: bổ sung chuỗi fallback `ShowWindowAsync` → `SwitchToThisWindow(hwnd, true)` → `SendInput(VK_MENU)` + `SetForegroundWindow` khi cửa sổ chưa lên foreground; thêm `is_hwnd_elevated_uipi_blocked(hwnd)` phát hiện chính xác cửa sổ Admin bị UIPI chặn và trả lỗi `UIPI_ADMIN`.
  - `tauri-bridge.ts` & `pro2-bar.ts`: `activateApp` trả lỗi thay vì nuốt im; hiển thị thông báo `🔒 <App> cần quyền Admin` hướng dẫn bật Admin cho Dock (kết hợp mục #36: app mới mở từ Dock vẫn giữ quyền User thường).
- **Bất biến cần giữ:** Luôn giữ chuỗi fallback `SwitchToThisWindow` + `SendInput(VK_MENU)` trong `activate_or_launch_app` để vượt Foreground Lock trên cả Win 10 & Win 11.

---

## 39. Tối ưu RAM & GPU cho Desktop Widget Slider và tự giải phóng cửa sổ Settings sau 5 phút ẩn (v2.3.4)

- **Files:** `src/windows/desktopwidget/canvas-themes.ts`, `src/windows/desktopwidget/main.ts`, `src-tauri/src/commands/windows/mod.rs`.
- **Đã triển khai:**
  1. **Downscale ảnh 4K/8K về đúng kích thước màn hình (`downscaleImageForViewport`):** giải phóng ngay ảnh RGBA gốc sau khi resize, tiết kiệm 50–120 MB RAM/VRAM trên slider ảnh độ phân giải cao.
  2. **Preload + Crossfade mượt 440ms & xả decoder video ngay (`bgVideoEl.load()`):** preload trước ảnh kế tiếp 2 giây (`img.decode()`), crossfade mượt khi đổi slide và xả ngay buffer hardware video decoder khi chuyển từ video sang ảnh.
  3. **0 redraw thừa & hạ idle GPU về ~0%:** cache signature `(bg, front, W, H, drawFg)` trong `renderClassicDepthLayers`, giới hạn DPR canvas `#viz` ở `1.5`, và hạ Canvas themes xuống `2 FPS` (`500ms`) khi không phát nhạc (`idleNoMusic`).
  4. **Idle auto-destroy cửa sổ `settings` sau 5 phút ẩn:** dùng `SETTINGS_HIDE_GEN` — mở lại trong 5 phút vẫn tức thì `<16ms`, nhưng đóng lâu không dùng sẽ tự `destroy_window_deferred("settings")` thu hồi ~40–60 MB RAM WebView2.
- **Bất biến cần giữ:** Không `destroy()` 4 cửa sổ giữ sống (`dock`, `launcher`, `contextmenu`, `preview`); chỉ auto-destroy `settings` sau thời gian ẩn dài và hủy ngay timer nếu `SETTINGS_HIDE_GEN` thay đổi.

---

## 40. Sửa lỗi không quét được Wi-Fi (Win 10 & Win 11 24H2) & lỗi Settings mất trạng thái sau khi auto-destroy

- **Files:** `src-tauri/src/win/wifi.rs`, `src/windows/contextmenu/main.ts`, `src/windows/settings/main.ts`, `src-tauri/src/commands/windows/mod.rs`.
- **Nguyên nhân & Đã sửa:**
  1. **Không quét được Wi-Fi:** `wifi.rs` trước đây chỉ gọi `netsh wlan show networks mode=bssid` — không kích hoạt quét chủ động (`WlanScan`), dễ lệch ngôn ngữ/codepage Windows và bị chặn trắng danh sách trên Windows 11 24H2 khi tắt quyền Vị trí (Location). Đã nâng cấp sang **Win32 Native `wlanapi.dll`** (`WlanOpenHandle` → `WlanEnumInterfaces` → `WlanScan` → `WlanGetAvailableNetworkList`) đọc thẳng UTF-8 SSID & mức sóng, kèm chuỗi fallback `netsh mode=bssid` → `netsh` thường → tự gộp danh sách **profile Wi-Fi đã lưu** khi Location 24H2 chặn quét chủ động.
  2. **Settings tự mất / tắt sạch công tắc sau khi auto-destroy:** Khi `settings` bị hủy giải phóng RAM rồi mở lại, `settings/main.ts` khởi tạo `S = { ...DEFAULT_SETTINGS }` (tất cả công tắc OFF) và bắn `safeEmit("settings:request")` **ngay trước khi `safeListen("settings:sync")` đăng ký xong qua IPC**, làm gói `settings:sync` trả về từ Dock bị rớt mất! Đã sửa: nạp thẳng `loadAppState()` từ `state.json` trước khi render, `await settingsSyncListenerReady` rồi mới bắn `settings:request` kèm 2 nhịp retry (`260ms`/`850ms`) và chờ có dữ liệu thật mới gọi `show_settings_ready`.
- **Bất biến cần giữ:** Mọi cửa sổ phụ lazy-create/auto-destroy (`settings`, `island`, `desktopwidget`) bắt buộc `await safeListen("settings:sync", ...)` trước khi gọi `safeEmit("settings:request")`.

---

## 41. Khóa triệt để lỗi Settings/cửa sổ phụ mất sync sau idle, kẹt Taskbar từ `taskbar.lock` & hoàn thiện bật app Admin / UIPI

- **Files:** `src/windows/settings/main.ts`, `src/windows/launcher/main.ts`, `src/windows/island/main.ts`, `src/windows/desktopwidget/main.ts`, `src-tauri/src/workers/mod.rs`, `src-tauri/src/win/taskbar.rs`, `src-tauri/src/lib.rs`, `src-tauri/src/core/window_manager.rs`, `src-tauri/src/win/windows_tracker.rs`, `src-tauri/src/commands/apps.rs`, `src-tauri/src/commands/windows/popups.rs`, `src/core/tauri-bridge.ts`, `src/components/pro2-bar.ts`, `src/windows/contextmenu/main.ts`, `src/windows/preview/main.ts`.
- **Đã sửa:**
  1. **Settings & cửa sổ phụ sau idle:** Chặn mutating click trong `settings/main.ts` trước khi `hasHydratedState = true`, nâng fallback `markSettingsReady()` lên `1100ms` (không nháy `DEFAULT_SETTINGS` ở `260ms`); chuyển `launcher`, `island`, `desktopwidget` sang `await safeListen("settings:sync")` trước khi `settings:request`; bỏ `launcher` & `preview` khỏi danh sách `ram-gc` auto-destroy ở `workers/mod.rs` để giữ đúng bất biến #12/#39.
  2. **Giữ & khôi phục Taskbar an toàn:** Tách `load_preserved_taskbar_state_on_startup()` + `has_stale_taskbar_lock()` trong `taskbar.rs` (gọi lúc boot ở `lib.rs`): đọc lại `ORIGINAL_TASKBAR_STATE` từ `taskbar.lock` sau tắt máy đột ngột để không bao giờ ghi đè bằng `ABS_AUTOHIDE`; `is_taskbar_hidden()` chỉ theo `TASKBAR_HIDDEN` trong RAM để file lock cũ không tự ẩn Taskbar mỗi 500ms khi `replaceTaskbar` đang TẮT; `sync_dock_geometry` tự gọi `restore_windows_taskbar()` 1 lần nếu còn lock cũ lúc `replaceTaskbar = false`; và worker `fullscreen` chủ động re-apply `preserve_hidden_taskbar_now()` + `set_appbar()` ngay khi thoát game fullscreen (kèm pass 240ms).
  3. **Bật app Administrator & UIPI đồng bộ mọi điểm click:** Thêm `launch_app_as_admin` (`ShellExecuteW("runas")`) + mục **🛡️ Chạy với quyền Admin** trong menu chuột phải icon Dock (`contextmenu/main.ts`, `popups.rs`), ghi log nếu `shell_execute_via_explorer` fallback về `ShellExecuteW`, và bắt lỗi `UIPI_ADMIN` hiện thông báo rõ ràng ở toàn bộ điểm click/lăn chuột (`pro2-bar.ts` đa cửa sổ, `preview/main.ts`, `contextmenu/main.ts`).
  4. **Vá 4 kẽ hở bổ sung (`lib.rs`, `system.rs`, `updater.rs`, `wifi.rs`, `watchdog.rs`):** Menu Tray `"quit"` dùng chung `quit_dock_app` (flush `state.json` + nhả `INSTANCE_MUTEX_HANDLE` + fallback `process::exit(0)`); script cập nhật loại trừ `*watchdog*` khi tìm `.exe` mới; `connect_wifi_network` tạo profile `open/none` cho Wi-Fi không mật khẩu chưa lưu; `watchdog.rs` phục hồi cả `rcWork.bottom` nếu AppBar cạnh dưới bị kẹt sau crash.
- **Bất biến cần giữ:** Không bao giờ dùng `taskbar.lock` tồn tại để trả `true` cho `is_taskbar_hidden()`; luôn gọi `load_preserved_taskbar_state_on_startup()` lúc boot trước khi `hide_windows_taskbar()` chạy; mọi đường `activateApp` đều phải xử lý lỗi `UIPI_ADMIN`.

---

## 42. Depth Effect Studio (duyệt & sửa mask bằng cọ) + Cấu hình & Bộ ảnh riêng cho từng Theme (v2.3.7)

- **Files:** `src/core/state.ts`, `src/windows/desktopwidget/canvas-themes.ts`, `src/windows/desktopwidget/main.ts`, `src/windows/settings/depth-studio.ts`, `src/windows/settings/tabs/widget.ts`, `src/windows/settings/main.ts`, `src/styles/settings-pro.css`, `src/windows/settings/ui-helpers.ts`, `RELEASE_NOTES.md`, `.github/workflows/release.yml`, `src-tauri/src/core/updater.rs`.
- **Đã triển khai:**
  1. **Per-Theme Presets & Playlists:** Thêm `desktopWidgetThemePresets` (cỡ, X/Y, opacity, màu, Depth, `mediaFolder`, `selectedMedia` riêng từng mẫu) và `desktopWidgetExcludedMedia`; `desktopwidget/main.ts` tự áp dụng khi đổi mẫu hoặc khi `rotateToNextTheme()`.
  2. **Depth Effect Studio:** Modal duyệt ảnh trong thư mục/hình nền Windows với 3 chế độ xem (đồng hồ 10:24, phủ đỏ chỗ cắt, chỉ chủ thể), cọ Tô thêm (+) / Tẩy bớt (-) + Undo 16 bước, cắt lại AI / nền trời, tắt Depth riêng từng ảnh và lưu PNG vào `manual:<cacheKey>` trên đĩa (ưu tiên cao hơn `v3:<cacheKey>`).
  3. **Release notes chi tiết tự động:** Dùng `RELEASE_NOTES.md` cho `body_path` trong `.github/workflows/release.yml` và nâng giới hạn đọc `notes` trong `updater.rs` lên 2400 ký tự để tab Cập nhật hiển thị đầy đủ nội dung thay vì chỉ 1 đường link.
- **Bất biến cần giữ:** Luôn cập nhật `RELEASE_NOTES.md` và `CURRENT_RELEASE_HIGHLIGHTS` trước khi gắn tag release; mask `manual:<cacheKey>` phải luôn ưu tiên trước `v3:<cacheKey>` trong `getForegroundLayer`.

---

## 43. Sửa `Alt+S` bị Settings/Dock chặn, Dynamic Island bị Settings che, Wi-Fi list nén bẹp & Changelog bị cắt (v2.3.8)

- **Files:** `src-tauri/src/core/window_manager.rs`, `src/styles/popups.css`, `src/windows/settings/tabs/update.ts`, `src/windows/settings/ui-helpers.ts`, `RELEASE_NOTES.md`.
- **Đã sửa:**
  1. **`enforce_z_order` (`window_manager.rs`):** Sắp thứ tự `higher_tiers = ["settings", "preview", "contextmenu", "launcher", "island", "snip"]` để `island` luôn trên `settings` và `snip` (`Alt+S`) luôn ở tầng cao nhất trên mọi cửa sổ; `position_and_show_settings` chừa thêm `52px` phía trên khi `DYNAMIC_ISLAND_ON`.
  2. **Popup Wi-Fi nén bẹp (`popups.css`):** Thêm `flex-shrink: 0` cho `.p2-wifi-item` (vì `overflow: hidden` trên flex item làm `min-height: auto` về `0` khiến flexbox nén mọi dòng thành vạch mỏng khi có nhiều mạng).
  3. **Changelog (`update.ts`):** Luôn dùng `CURRENT_RELEASE_HIGHLIGHTS` cho phiên bản hiện tại (tránh hiện `S.lastUpdateNotes` cũ bị cắt 600 ký tự) và render `**bold**` / `` `code` `` an toàn.
- **Bất biến cần giữ:** Luôn giữ `"island"` trên `"settings"` và `"snip"` ở cuối cùng (cao nhất) trong `higher_tiers` của `enforce_z_order`; mọi item có `overflow: hidden` trong flex-column cuộn đều phải có `flex-shrink: 0`.

---

## 44. Giữ mượt icon Dock khi rê vào Preview hoặc mở Nhóm (hết giật lên/xuống)

- **Files:** `src/components/pro2-bar.ts`, `src-tauri/src/commands/windows/preview.rs`.
- **Nguyên nhân:** Khi di chuột từ icon Dock lên cửa sổ Preview (hoặc bấm mở Nhóm/Folder), Dock bắn `pointerleave` / `mouseleave` / `window.blur` → gọi `resetCenterHover()` làm icon rớt xuống ngay lập tức, gây giật lên/xuống liên tục.
- **Đã sửa:**
  - `pro2-bar.ts`: thêm `pinnedHoverX` + `isHoverHeldByOverlay()` (giữ trạng thái phóng đại/nhấc icon mượt khi `previewHwnd !== null` hoặc đang mở `folder:*`, đồng thời ẩn tooltip và giữ vùng hit-region sát `26px` phía trên `centerPill` để không bị cắt đỉnh icon và không tạo vùng chết); chỉ gọi `resetCenterHover(true)` cho icon rớt xuống khi Preview/Folder thực sự đóng hoặc bấm chọn app/popup khác; re-apply `pinnedHoverX` sau `renderCenterPill()` để `apps:sync` không làm nháy.
  - `preview.rs`: phát `popup:visibility { label: "preview", open: false }` trong cả `hide_tab_preview` và `spawn_preview_auto_hide_watcher` để Dock biết chính xác lúc Preview đóng.
- **Bất biến cần giữ:** `preview.rs` luôn phát `popup:visibility` khi ẩn Preview; `resetCenterHover(false)` không được hạ icon khi `isHoverHeldByOverlay()` đang bật.

---

## 45. 3 chế độ AI tách nền Depth Effect (`fast` / `refined` / `pro` ISNet WebGPU/CPU) (v2.3.9)

- **Files:** `package.json`, `src/core/state.ts`, `src/windows/desktopwidget/canvas-themes.ts`, `src/windows/desktopwidget/main.ts`, `src/windows/settings/tabs/widget.ts`, `src/windows/settings/main.ts`, `src/windows/settings/depth-studio.ts`, `src/windows/settings/ui-helpers.ts`, `RELEASE_NOTES.md`.
- **Đã triển khai:** Thêm `desktopWidgetDepthAiMode: "fast" | "refined" | "pro"` (cache đĩa tách biệt `v3:` / `v3r:` / `v3p:`, luôn xếp dưới `manual:`); `refined` chạy Edge-Aware Alpha Refinement khớp biên ảnh gốc; `pro` lazy-load `@imgly/background-removal` (`isnet_fp16`, ưu tiên WebGPU và tự fallback CPU WASM) hiển thị tiến trình `%` trực tiếp trong Depth Studio.
- **Bất biến cần giữ:** Luôn giữ `await import("@imgly/background-removal")` lazy để không làm phình bundle khởi động của Dock/Settings; luôn có fallback `device: "cpu"` khi WebGPU không khả dụng.

---

## 46. Hiệu ứng chuyển mượt GPU FLIP Spring Morph giữa thanh Full (`pro2-maximized`) và Dock màn chính

- **Files:** `src/components/pro2-bar.ts`, `src/windows/dock/main.ts`, `src/styles/pro2.css`.
- **Đã triển khai:**
  - Thêm `animateMaximizedMorph(toMaximized, skipAnim)` dùng Web Animations API (GPU compositor `translate3d` + `scale` từ đáy `center bottom`, `380ms cubic-bezier(0.16, 1, 0.3, 1)` khi nổi về màn chính và `260ms` khi ghép thanh full) kèm micro-spring `0.86 → 1.0` cho icon Dock.
  - Trong suốt thời gian morph (`morphingUntil`), giữ vùng `SetWindowRgn` mở đủ khung bao để không bị xén góc giữa chừng, sau khi kết thúc mới cắt gọn lại sát từng viên thuốc (`syncHitRegionsNow`); tự bỏ qua khi bật `lowEndMode` và hủy mượt khi đảo chiều liên tục.
  - Gỡ `!important` trên `.pro2-maximized .pro2-pill` để nền kính/bo góc fade đồng bộ cùng pha với FLIP.
- **Bất biến cần giữ:** `syncHitRegionsNow()` phải tôn trọng `morphingUntil` để không cắt ngang giữa chừng animation; luôn tôn trọng `lowEndMode`.

---

## 47. Tối ưu đổi màu chữ Desktop Widget tức thì (`<0.3ms`, 0 IPC) & đúng từng màn hình (v2.3.10)

- **Files:** `src/windows/desktopwidget/main.ts`, `src/windows/desktopwidget/canvas-themes.ts`, `src-tauri/src/commands/windows/desktop_widget.rs`, `src/core/tauri-bridge.ts`.
- **Đã triển khai:**
  - Thêm `sampleMediaRegionColor` (canvas `24×16` tái sử dụng, tính đúng crop `object-fit: cover` ngay vùng đồng hồ) chạy đồng bộ `<0.3ms` ngay lúc chuyển slide ảnh, `loadeddata` của video nền, và `setOnWallpaperChanged` của hình nền Windows (không còn trễ 120–350ms và không bị kẹt hysteresis khi đổi ảnh).
  - Truyền `monitorIndex` (`resolvedMonIdx`) vào `get_desktop_region_color` cho nhánh fallback GDI để chính xác 100% trên cấu hình đa màn hình.
- **Bất biến cần giữ:** Luôn ưu tiên đọc màu từ ảnh/video đã nạp trong bộ nhớ trước khi fallback GDI; mọi lời gọi `getDesktopRegionColor` phải truyền `resolvedMonIdx`.

---

## 48. Chế độ Đổi màu chữ Đa vùng thông minh (`smart`) + Bóng bảo vệ nền loang lổ (v2.3.11)

- **Files:** `src/core/state.ts`, `desktopwidget.html`, `src/windows/desktopwidget/main.ts`, `src/windows/desktopwidget/canvas-themes.ts`, `src/windows/settings/tabs/widget.ts`, `src/windows/settings/ui-helpers.ts`, `RELEASE_NOTES.md`.
- **Đã triển khai:** Thêm chế độ `clockColor = "smart"` (`🌈 Đa vùng`) đo riêng 4 vùng (`--ink-clock`, `--ink-date`, `--ink-music`/`--mute-music`, `--ink-sys`) + tính độ lệch chuẩn độ sáng `stdDev` để tự bật bóng bảo vệ `--halo-*` khi vùng nền loang lổ (`stdDev > 40`); tự xóa biến đa vùng khi chuyển về `auto`/`light`/`dark`/màu tùy chọn.
- **Bất biến cần giữ:** Luôn gọi `clearMultiZoneVars()` khi rời chế độ `"smart"` để không dính màu vùng cũ sang chế độ màu cố định.

---

## 49. Sửa lỗi hộp thoại Explorer chọn thư mục bị nằm phía sau cửa sổ Cài đặt không thao tác được

- **Files:** `src-tauri/src/core/window_manager.rs`, `src-tauri/src/commands/windows/desktop_widget.rs`.
- **Nguyên nhân:** `pick_wallpaper_folder` trước đây gọi đồng bộ `IFileOpenDialog::Show(None)` không truyền owner `HWND` trong khi cửa sổ `settings` luôn là `HWND_TOPMOST` và `enforce_z_order()` liên tục đẩy `settings` lên `HWND_TOPMOST` mỗi lần chuyển focus, khiến cửa sổ Explorer chọn thư mục bị chôn hẳn phía sau Cài đặt và không bấm vào được.
- **Đã sửa:**
  1. Thêm cờ `SETTINGS_NATIVE_DIALOG_OPEN` (`try_acquire_settings_native_dialog` / `set_settings_native_dialog_open` / `is_settings_native_dialog_open`) trong `window_manager.rs` để `enforce_z_order()` bỏ qua `"settings"` trong suốt thời gian hộp thoại native đang mở.
  2. Chuyển `pick_wallpaper_folder` sang `async` + `spawn_blocking` kèm `SettingsDialogGuard` (RAII): tạm hạ `settings` xuống `HWND_NOTOPMOST` (`set_always_on_top(false)`), truyền `Some(settings_hwnd)` làm owner modal cho `IFileOpenDialog::Show(owner)` để Explorer luôn nổi trên Cài đặt & nhận focus ngay, và tự khôi phục `always_on_top(true)` + `enforce_z_order` + focus lại `settings` ngay khi đóng hộp thoại.
- **Bất biến cần giữ:** Mọi hộp thoại Windows native (`IFileOpenDialog` / `FolderBrowserDialog`) mở từ cửa sổ `HWND_TOPMOST` (`settings`) phải bật `SETTINGS_NATIVE_DIALOG_OPEN`, tạm hạ `settings` xuống `HWND_NOTOPMOST`, chạy trên `spawn_blocking` và truyền `Some(settings_hwnd)` làm owner.

---

## 50. Khắc phục triệt để thanh Dock bị giật / nháy khi `Alt+Tab` trong lúc chơi game Fullscreen

- **Files:** `src-tauri/src/win/fullscreen.rs`, `src-tauri/src/workers/mod.rs`, `src/windows/dock/main.ts`.
- **Nguyên nhân:**
  1. Worker `fullscreen` không kiểm tra `is_alt_tab_switcher_active()` / `GetForegroundWindow() == NULL` (DXGI mode switch), nên ngay khoảnh khắc giữ `Alt+Tab` trong game, `is_fullscreen_active_on_monitor` trả `false` → lập tức bật lại Dock, đăng ký lại `set_appbar()` làm dịch chuyển vùng làm việc, rồi lại ẩn ngay khi thả `Alt+Tab` hoặc game giật focus lại.
  2. Không có độ trễ xác nhận (hysteresis) khi thoát game fullscreen; tách rời `set_position` + `set_size` thành 2 bước khi hiện lại; worker `apps` chạy đua `set_appbar()` / `enforce_z_order()` cùng lúc với worker `fullscreen`; và frontend chạy hiệu ứng FLIP Spring Morph 380ms ngay lúc WebView2 vừa tỉnh dậy từ game.
- **Đã sửa:**
  1. `fullscreen.rs`: thêm `is_alt_tab_or_transition_active()` (đóng băng chuyển trạng thái fullscreen khi bảng `Alt+Tab` đang mở hoặc `GetForegroundWindow()` tạm `NULL` lúc chuyển chế độ DXGI).
  2. `workers/mod.rs`: yêu cầu 2 nhịp ổn định liên tiếp (`fs_exit_streak >= 2`, mỗi nhịp `220ms`) trước khi thoát fullscreen; giữ `GAME_FULLSCREEN_ACTIVE` bỏ qua `dock:maximized-state` và hoãn `dock:reposition` lúc đang trong game; dùng 1 lệnh `SetWindowPos` nguyên tử trước `show_overlay_no_alttab`; thêm `FS_EXIT_GRACE_UNTIL_MS` (`550ms`) để worker `apps` không chạy đua `set_appbar`/`enforce_z_order`.
  3. `dock/main.ts`: đặt `skipMorphUntil = Date.now() + 900` khi vừa thoát fullscreen game để Dock khớp thẳng trạng thái trong 1 frame không bị giật FLIP morph.
- **Bất biến cần giữ:** Không bao giờ chuyển trạng thái `hidden_for_fs` khi `is_alt_tab_or_transition_active()` đang `true`, và luôn giữ hysteresis `>= 2` nhịp khi thoát game fullscreen.

---

## 51. Khử lỗi nháy nền cũ ~0.5–1 giây khi chuyển mẫu Widget Desktop

- **Files:** `src/windows/desktopwidget/main.ts`.
- **Nguyên nhân:**
  1. Khi không phát nhạc, vòng lặp `loop()` chạy chế độ tiết kiệm 2 FPS (`500ms/frame`). `applyTheme()` không reset `lastFrameAt = 0` và không xóa/vẽ lại `#viz` ngay khi đổi mẫu → nền của mẫu Canvas cũ bị giữ cứng trên `#viz` tới `500ms`.
  2. `applyTheme()` không đồng bộ `root.dataset.mediaImg` và chỉ gọi `renderClassicDepthLayers()` khi `widgetDepthEffect === true` — nên khi chuyển giữa mẫu Canvas và mẫu Sóng cổ điển trong chế độ Thư mục ảnh, `#bg-depth` giữ ảnh cũ hoặc ẩn sai cho tới nhịp `Math.floor(t * 2)` kế tiếp (`500–1000ms`).
- **Đã sửa:** `applyTheme()` cập nhật ngay `data-media-img` + `data-depth-classic`, reset `lastFrameAt = 0`, xóa `#viz` ngay khi `prevTheme !== next`, vẽ đồng bộ khung đầu tiên của mẫu Canvas mới ngay trong tick đổi mẫu (`renderCanvasTheme`) hoặc vẽ ngay `#bg-depth`/`#fg-depth` cho mẫu cổ điển (`0ms` độ trễ).
- **Bất biến cần giữ:** Mọi thao tác đổi `theme` trong `desktopwidget/main.ts` phải reset `lastFrameAt = 0` và đồng bộ cả `data-media-img` lẫn `data-depth-classic` ngay lập tức.

---

## 52. Danh sách bài hát (Playlist / Up Next + Nguồn phát + Lịch sử gần đây) phía trên Popup nhạc

- **Files:** `browser-extension/manifest.json`, `browser-extension/media-queue.js`, `browser-extension/background.js`, `src-tauri/src/bridge/browser_ws.rs`, `src-tauri/src/win/media.rs`, `src-tauri/src/commands/media.rs`, `src-tauri/src/commands/windows/popups.rs`, `src-tauri/src/lib.rs`, `src/core/tauri-bridge.ts`, `src/windows/contextmenu/main.ts`, `src/styles/popups.css`.
- **Đã triển khai:**
  1. **Extension `antiSky Dock Bridge v1.1.0` (`media-queue.js`):** Trích xuất danh sách phát / Up Next từ YouTube, YouTube Music, Spotify Web, SoundCloud qua WebSocket sẵn có (`127.0.0.1:47891`), hỗ trợ bấm chọn bài phát trực tiếp trong tab mà không cần tải lại trang.
  2. **Fallback không cần Extension:** Liệt kê tất cả nguồn SMTC đang mở (`list_media_sessions` / `switch_media_session`) để chuyển nhanh giữa Chrome/Cốc Cốc/Spotify + tự ghi lịch sử tối đa 15 bài vừa nghe trong phiên.
  3. **Giao diện popup nhạc (`348×384`):** Hiện danh sách bài cuộn mượt ở nửa trên, thẻ điều khiển Now Playing cố định ở nửa dưới (vẫn giữ fast-path chỉ cập nhật thanh tua mỗi giây, `flex-shrink: 0` chống nén item).
- **Bất biến cần giữ:** Mọi item `.p2-mc-qitem` trong `.p2-mc-qlist` đều phải giữ `flex-shrink: 0`; luôn giữ fast-path cập nhật `#p2-mc-pg`/`#p2-mc-pos` khi `media:sync` không đổi tên bài.

---

## 53. Sửa đứng theme Vòng số (`dial`), thay khung mẫu video ở Khung nổi (`frame`) bằng thumb YouTube / ảnh thư mục & nâng cấp UX/UI Depth Studio

- **Files:** `src/windows/desktopwidget/canvas-themes.ts`, `src/windows/desktopwidget/main.ts`, `src/windows/settings/depth-studio.ts`, `src/styles/settings-pro.css`.
- **Đã sửa & nâng cấp:**
  1. **Hết đứng/đơ khi chuyển sang theme Vòng số (`dial`):** Đưa `"dial"` vào danh sách `isAnimatedCanvas` (chạy mượt thay vì bị khóa 2 FPS), gom 72 tia sóng nhạc vào 1 lệnh `stroke()` duy nhất, reset `g.shadowBlur = 0` cuối `case "dial"` và bọc `try/catch` quanh `renderCanvasTheme` trong `loop()` để lỗi 1 frame không bao giờ làm chết vòng lặp `rAF`.
  2. **Theme Khung nổi (`frame`) khi phát video nền:** Thêm `getVideoFrameImage()` ưu tiên hiển thị **thumbnail HD YouTube / ảnh bìa nhạc**, sau đó lấy **ảnh thật trong thư mục hình nền (`galleryImgs`)**, rồi mới tới hình nền Windows hoặc kính mờ tối (loại bỏ hoàn toàn khung nền mẫu gradient xấu).
  3. **Nâng cấp UX/UI Depth Effect Studio:**
     - Thêm dropdown chọn nhanh cả **16 mẫu đồng hồ** + nút `▶ Dùng mẫu này` ngay trên thanh tiêu đề Studio; nút `📂` đổi thư mục ảnh nền & `☆ Gán cho mẫu` trực quan.
     - Tổ chức lại bộ điều khiển thành 3 cụm gọn gàng: **Cọ chỉnh tay** (Tô/Tẩy/Cỡ/Hoàn tác/Xóa/Lưu Mask) · **Tách nền & Cắt lại** (Nhanh/Tinh viền/Siêu nét + Cắt lại AI + Cắt nền trời + Ngưỡng + Tắt/Tự động) · **Màu chữ & Giao diện mẫu** (Tự động/Đa vùng/Sáng/Tối/Màu tùy chọn + Màu nhấn + Cỡ đồng hồ) với **xem trước trực tiếp** đúng font & màu ngay trên canvas Studio.
- **Bất biến cần giữ:** Luôn bọc `renderCanvasTheme()` trong `try/catch` trước `requestAnimationFrame(loop)`; mọi theme vẽ `shadowBlur > 0` phải reset `g.shadowBlur = 0` trước khi `break`.

---

## 54. Tự bung Dynamic Island khi kéo file chạm đỉnh màn hình & hỗ trợ Video nền trong Depth Studio

- **Files:** `src-tauri/src/workers/mod.rs`, `src/windows/island/main.ts`, `src/windows/settings/depth-studio.ts`, `src/styles/settings-pro.css`.
- **Đã triển khai:**
  1. **Tự bung Dynamic Island khi kéo file chạm đỉnh (`workers/mod.rs` + `island/main.ts`):** Thêm worker `"island-drag-edge"` phát hiện giữ chuột trái (`VK_LBUTTON`) đưa lên dải giữa đỉnh màn hình (`y <= m.y + 18`), loại trừ kéo tiêu đề cửa sổ bằng `GetGUIThreadInfo` (`GUI_INMOVESIZE`), tự gọi `position_dynamic_island(true, true, true)` (bung cả khi đang bật Tự ẩn) + phát `"island:file-drag-over"`, và tự thu gọn/ẩn lại khi nhả chuột hoặc rời vùng đỉnh.
  2. **Hỗ trợ Video nền ngay trong Depth Studio (`depth-studio.ts` + `settings-pro.css`):** Cột trái hiển thị đầy đủ cả **Ảnh & Video** (với thumbnail video `🎬`), cho phép xem trước video phát trực tiếp kèm lớp đồng hồ mẫu, chọn bất kỳ 1 trong 16 mẫu đồng hồ, chỉnh màu chữ / màu nhấn / cỡ đồng hồ và bấm `☆ Gán cho mẫu` trực tiếp cho video.
- **Bất biến cần giữ:** Luôn kiểm tra `GUI_INMOVESIZE` trong `"island-drag-edge"` để kéo cửa sổ lên mép trên phóng to (Aero Snap) không kích hoạt nhầm Dynamic Island.

---

## 55. Thiết kế lại Depth Studio theo bố cục 3 cột hiện đại, dải 16 thẻ đồng hồ tương tác thật & bộ lọc Ảnh / Video

- **Files:** `src/windows/settings/depth-studio.ts`, `src/styles/settings-pro.css`.
- **Đã triển khai:**
  1. **Bố cục 3 cột Pro (`204px | 1fr | 316px`):** Cột trái quản lý Thư mục + Quét + bộ lọc **`Tất cả / Ảnh / Video`** + danh sách thumbnail; cột giữa hiển thị Stage xem trước lớn + dải **16 thẻ mẫu đồng hồ** (2 hàng × 8 cột, lăn chuột dọc cuộn ngang); cột phải gồm 3 thẻ đánh số **`1 Tách nền`** · **`2 Chỉnh mép bằng cọ`** · **`3 Màu chữ và cỡ`** (tự ẩn thẻ 1 & 2 khi đang xem Video).
  2. **16 thẻ mẫu đồng hồ tương tác trực tiếp (`data-ds-pick-th`):** Bấm bất kỳ mẫu nào đều cập nhật tức thì kiểu đồng hồ đặc trưng của mẫu đó ngay trên canvas Ảnh (phía sau chủ thể tách nền) hoặc trực tiếp trên nền Video, đồng bộ luôn bảng màu chữ / màu nhấn / cỡ chữ và nút **`Dùng <Mẫu>`** / **`Gán cho mẫu`** trên header.
  3. **Bảng màu nút phân cấp trực quan:** Nhấn chính xanh ngọc `#5ee6c8` cho hành động chính (`Dùng mẫu`, `Lưu mask`, trạng thái đang chọn), tím xanh nhẹ cho `Cắt bằng AI`, đỏ hồng dịu cho `Tắt tách nền`, vàng hổ phách cho `Đã gán mẫu`.
- **Bất biến cần giữ:** Mọi mẫu trong `THEME_LABELS` đều phải có preview riêng trong `drawStyledClockOnCanvas()` và `ds-cs-*` để bấm chọn mẫu đồng hồ luôn phản hồi trực quan ngay lập tức.

---

## 56. Render giao diện thật 100% của cả 16 mẫu Widget trực tiếp trong Depth Studio (cả Ảnh & Video)

- **Files:** `settings.html`, `src/windows/settings/depth-studio.ts`, `src/styles/settings-pro.css`.
- **Đã triển khai:**
  1. Thay bản xem trước `"10:24"` giả bằng **engine render thật** (`renderCanvasTheme` từ `canvas-themes.ts` cho 10 mẫu Canvas + sóng/đồng hồ/ngày/nhạc thật cho 6 mẫu Sóng cổ điển), chạy live ~20 FPS khi mở Studio (tự dừng `0% CPU` khi đóng hoặc chuyển sang tab Phủ đỏ / Chỉ chủ thể / Bộ ảnh riêng).
  2. Chồng trực tiếp `maskCanvas` lên trên kết quả render thật khi xem Ảnh, và phủ `<canvas id="ds-vid-overlay-cv">` trực tiếp lên trên `<video>` đang chạy khi xem Video.
  3. Nạp thêm bộ Google Fonts của Desktop Widget vào `settings.html` và nạp sẵn ảnh thư mục vào `setGalleryImages` để các mẫu nhiều ảnh (`Cuộn phim`, `Chồng ảnh`, `Khung nổi`) hiển thị giống 100% ngoài màn hình chính.
- **Bất biến cần giữ:** `closeDepthStudio()` phải luôn gọi `stopPreviewLoop()` để không chạy `requestAnimationFrame` ngầm khi đóng Studio.

---

## 57. Gán mẫu đồng hồ riêng cho từng Ảnh / Video (`desktopWidgetMediaThemeMap`) & sửa kẹt slideshow 1 ảnh

- **Files:** `src/core/state.ts`, `src/windows/desktopwidget/main.ts`, `src/windows/settings/depth-studio.ts`.
- **Nguyên nhân:** Nút `Gán cho mẫu` trước đây lưu vào `desktopWidgetThemePresets[theme].selectedMedia`, dẫn đến 2 vấn đề: (1) đổi sang mẫu đồng hồ khác bị mất dấu sao `★` vì sao gắn theo theme thay vì theo file; (2) gán 1 ảnh làm `playlist` bị lọc còn đúng 1 phần tử (`playlist.length === 1`) khiến slider đứng yên mãi ở 1 ảnh & 1 mẫu.
- **Đã sửa:**
  1. Thêm `desktopWidgetMediaThemeMap?: Record<string, DesktopWidgetTheme>` lưu trực tiếp cặp **File (Ảnh / Video) → Mẫu đồng hồ**.
  2. Trong `desktopwidget/main.ts` (`showSlideAt`): mỗi lần slider chuyển tới ảnh hoặc video nào, tự kiểm tra `desktopWidgetMediaThemeMap` và bật đúng mẫu đồng hồ + màu/cỡ đã gán cho file đó mà **không lọc lại `playlist`** (`syncPlaylist = false`).
  3. Trong `depth-studio.ts`: mỗi thumbnail hiện cố định nhãn **`★ <Tên mẫu>`** đã gán (không mất khi chuyển qua mẫu khác), bấm vào ảnh/video sẽ tự chọn đúng mẫu đồng hồ đã gán cho file đó, và tự gỡ khóa `selectedMedia` 1 phần tử nếu trước đó lỡ gán theo kiểu cũ.
- **Bất biến cần giữ:** Chuyển mẫu đồng hồ giữa chừng trong `showSlideAt` / `rotateToNextTheme` phải luôn truyền `syncPlaylist = false` để không bao giờ khóa hoặc làm gián đoạn vòng lặp slideshow.

---

## 58. Khử lỗi Widget Desktop nháy lên màn hình 1 nhịp khi mở hộp thoại Explorer trong trình duyệt / app khác

- **Files:** `src-tauri/src/commands/windows/desktop_widget.rs`.
- **Nguyên nhân:** Khi trình duyệt (Chrome/Cốc Cốc) hoặc app khác mở hộp thoại Explorer (`Open`/`Save`), Windows tạm tạo các cửa sổ helper ẩn / cloaked ngay phía trên `desktop_host` (`Progman`/`WorkerW`). `anchor_desktop_widgets_above_host` trước đây gọi thẳng `SetWindowPos(dw_hwnd, prev, ...)` với `prev` là cửa sổ ẩn/cloaked/topmost đó → DWM nhảy `desktopwidget` lên trên cửa sổ trình duyệt trong 1 frame rồi mới hạ xuống, gây nháy.
- **Đã sửa:** Trong `anchor_desktop_widgets_above_host`, duyệt `GW_HWNDPREV` bỏ qua mọi cửa sổ ẩn (`!IsWindowVisible`), `DWMWA_CLOAKED` và `WS_EX_TOPMOST`: nếu toàn bộ `desktopwidget` đã nằm dưới cửa sổ app hiển thị thấp nhất (và trên `desktop_host`) thì thoát ngay với **0 lệnh `SetWindowPos`**; chỉ neo `dw_hwnd` dưới một cửa sổ app thường thực sự hiển thị (`first_visible_app`).
- **Bất biến cần giữ:** Không bao giờ truyền `HWND` ẩn, `DWMWA_CLOAKED`, hoặc `WS_EX_TOPMOST` vào `SetWindowPos(dw_hwnd, anchor, ...)` trong `anchor_desktop_widgets_above_host`.

---

## 59. Chặn Dynamic Island tự bật khi bấm tab trình duyệt & nâng cấp Ngăn kéo Island thành File Shelf thật (Kéo thả OLE + Copy file thật `CF_HDROP`)
- **Files:** `src-tauri/src/core/state.rs`, `src-tauri/src/workers/mod.rs`, `src-tauri/src/win/clipboard.rs`, `src-tauri/src/commands/system.rs`, `src-tauri/src/lib.rs`, `src/core/tauri-bridge.ts`, `src/windows/island/main.ts`, `src/styles/island.css`.
- **Nguyên nhân:**
  1. Worker `island-drag-edge` chỉ kiểm tra `VK_LBUTTON` + `pt.y <= 18` nên mỗi lần bấm hoặc kéo tab trình duyệt (nằm ngay mép trên màn hình) là Island bị hiểu nhầm thành đang kéo file và tự bung ra.
  2. Ngăn kéo file trước đây chỉ lưu chuỗi đường dẫn và gọi `setClipboardText(item.path)`, không copy được file thật, không có thumbnail/icon, không kéo thả file ngược ra app khác được.
- **Đã sửa:**
  1. **Chặn nhận nhầm tab trình duyệt:** `island-drag-edge` ghi nhận tọa độ điểm nhấn chuột (`drag_start_pt`), bỏ qua hoàn toàn mọi thao tác xuất phát từ dải 84px trên cùng (tab bar/titlebar), yêu cầu quãng kéo `>= 36px`, kiểm tra `SysDragImage` (cửa sổ ghost kéo file thật của Windows Shell), chặn fallback trên tiến trình trình duyệt (`chrome`, `msedge`, `brave`, `firefox`, `opera`, `vivaldi`, `coccoc`, `arc`, `zen`, ...) và tạm ngưng khi đang kéo file ra ngoài (`ISLAND_DRAG_OUT_ACTIVE`).
  2. **File Shelf thật chuẩn macOS Dropover:**
     - **Kéo thả ngược ra ngoài (`start_file_drag`):** dùng Windows Shell `SHCreateShellItemArrayFromIDLists` → `IShellItemArray::BindToHandler(BHID_DataObject)` → `SHDoDragDrop` để kéo từng file hoặc **`🧲 Kéo hết`** thả trực tiếp ra Explorer, Desktop, Zalo, Telegram, Chrome, Discord, Photoshop... kèm hình bóng kéo chuẩn Windows.
     - **Copy file thật (`copy_files_to_clipboard`):** ghi `CF_HDROP` + `DROPFILES` vào Windows Clipboard để nhấn `Ctrl+V` dán thẳng file thật (1 file hoặc toàn bộ ngăn kéo).
     - **Ảnh thumbnail & icon thật + dung lượng + Mở thư mục (`inspect_shelf_files`, `reveal_in_explorer`)** và lưu bền danh sách qua `localStorage`.
- **Bất biến cần giữ:** `island-drag-edge` không bao giờ được kích hoạt cho thao tác nhấn chuột bắt đầu ở dải trên cùng (`y <= m.y + 84`) khi không có `SysDragImage`, và luôn kiểm tra `ISLAND_DRAG_OUT_ACTIVE` để không tự pop đè lúc đang kéo file ra khỏi Island.

---

## 60. Depth Studio: Khoanh vùng AI (`⬚ Khoanh AI`) + Khoanh xóa (`✂️ Khoanh xóa`) & tùy chọn Chỉ chạy ảnh/video đã gán `★`
- **Files:** `src/core/state.ts`, `src/windows/settings/depth-studio.ts`, `src/windows/desktopwidget/main.ts`, `src/windows/settings/tabs/widget.ts`.
- **Đã bổ sung:**
  1. **Khoanh vùng cắt lại bằng AI (`⬚ Khoanh AI`) & Khoanh xóa nhanh (`✂️ Khoanh xóa`)** trong bước 2 Depth Studio:
     - Kéo khung trực tiếp trên ảnh xem trước (hiển thị khung nét đứt + nhãn hướng dẫn trực quan).
     - `⬚ Khoanh AI`: tự cắt riêng vùng khoanh (kèm đệm 12% ngữ cảnh, tối đa 1024px) đưa vào `runAiSegByMode` (tôn trọng chế độ Nhanh / Tinh viền / Siêu nét) rồi ghép đè chính xác vào đúng khung đã vẽ trên `maskCanvas` (không ảnh hưởng vùng ngoài, có Hoàn tác).
     - `✂️ Khoanh xóa`: xóa sạch cả mảng nền thừa trong 1 lần kéo thay vì phải tẩy bằng cọ nhỏ.
  2. **Tùy chọn `Chỉ chạy ảnh/video đã gán ★ trong Depth Studio` (`desktopWidgetOnlyMappedMedia`):**
     - Thêm công tắc trong `Cài đặt → Widget Desktop` hiển thị số file đã gán `★`; khi bật, `syncFolderPlaylist` lọc slider chỉ phát đúng các ảnh/video đã gán mẫu đồng hồ trong `desktopWidgetMediaThemeMap`.
  3. **Trạng thái Depth Effect khi chạy Video:** khi slide đang phát Video nền (hoặc khi Settings gửi `desktopwidget:depth-status-request`), phát rõ trạng thái `"Đang phát Video nền (Depth Effect tự áp dụng khi chuyển sang Ảnh)"` thay vì kẹt ở `"Đang phân tích chủ thể..."`.

---

## 61. Nâng cấp nhận diện màu chữ hài hòa HSL & Đa vùng chuẩn thật cho cả 16 mẫu Widget Desktop (Ảnh + Video)
- **Files:** `src/windows/desktopwidget/main.ts`, `src/windows/desktopwidget/canvas-themes.ts`.
- **Nguyên nhân:**
  1. Cả 10 mẫu Canvas (`depth`, `frame`, `flip`, `vertical`, `dial`, `hud`, `polaroid`, `film`, `ripple`, `collage`) trước đây vẽ chung Đồng hồ, Ngày và Tên bài hát bằng đúng 1 biến `inkColor`, bỏ qua `musicInkColor` và `muteColor`.
  2. Bộ lấy mẫu vùng `smart` đọc tọa độ DOM (`.clock`/`.track` bị ẩn ở mẫu Canvas) nên rơi vào fallback `ry: 0.68` thay vì mép dưới `0.86..0.96` nơi vẽ tên bài hát.
  3. `pickHarmoniousAdaptivePalette` ép ngưỡng WCAG `7.0` làm kéo màu hài hòa gần về trắng tinh/đen xì; còn `Màu nhấn = Theo màu chữ` ép sóng nhạc về đúng 1 màu trắng/đen của đồng hồ.
- **Đã sửa:**
  1. **Bộ sinh màu hài hòa HSL liên tục (`pickHarmoniousAdaptivePalette`):** trích Hue/Saturation thực của từng vùng ảnh/video để tạo màu chữ pastel sáng hài hòa (nền tối) hoặc mực màu đậm sâu (nền sáng) giữ nguyên bản sắc màu nền ở chuẩn đọc rõ WCAG AA+ (`>= 5.2:1`), kèm màu nhấn tương đồng rực rỡ (`resolvedAdaptiveAccent`) khi chọn `Màu nhấn = Theo màu chữ`.
  2. **Đa vùng chuẩn cho cả 16 mẫu (`getThemeZoneBoxes` + `canvas-themes.ts`):** lấy mẫu đúng tọa độ thật của từng vùng Đồng hồ / Ngày / Tên bài hát (mép dưới) cho từng mẫu Canvas và Classic, truyền riêng `inkColor` (Đồng hồ), `dateCol` (Ngày), `trackCol` (Tên bài hát) vào toàn bộ 10 mẫu Canvas; tự lấy mẫu lại mỗi 3.5 giây khi đang phát Video nền để chữ đổi màu hài hòa theo cảnh video.

---

## 62. Sửa lỗi `settings:sync` ghi đè mẫu đồng hồ đã gán `★` quay ngược lại mẫu mặc định (`Polaroid`)
- **Files:** `src/windows/desktopwidget/main.ts`.
- **Nguyên nhân:** Mỗi khi nhận sự kiện `settings:sync` (bật/tắt bất kỳ công tắc nào, mở/đóng Cài đặt hoặc Dock đồng bộ lại trạng thái), `desktopwidget/main.ts` gọi vô điều kiện `applyTheme(valid, ...)` với `valid = s.desktopWidgetTheme` (ví dụ `polaroid`), ghi đè luôn mẫu đồng hồ `★` của slide đang phát (hoặc mẫu đang xoay tự động) quay ngược về `Polaroid`. Đồng thời `syncFolderPlaylist` chưa chuẩn hóa `\`/`/` khi so khớp `desktopWidgetMediaThemeMap` và có thể bị `preset.mediaFolder` của 1 mẫu đơn lẻ chen ngang khi bật `Chỉ chạy ảnh/video đã gán ★`.
- **Đã sửa:**
  1. Theo dõi `lastSyncedDefaultTheme`: trong `settings:sync`, nếu người dùng không chủ động đổi `desktopWidgetTheme`, luôn giữ nguyên `mappedTheme` (`★`) của slide đang phát (hoặc mẫu đang xoay khi bật `autoRotateTheme`) — không bao giờ ghi đè ngược về mẫu mặc định.
  2. Chuẩn hóa đường dẫn bằng `normMediaPath()` (`\` → `/` + lowercase) trong `lookupMappedTheme()` và `syncFolderPlaylist()`; khi bật `Chỉ chạy ảnh/video đã gán ★`, luôn quét từ `baseFolder` và bỏ qua `preset.mediaFolder`/`preset.selectedMedia` riêng lẻ.
  3. Cập nhật `currentSlideKind = item.kind` trước khi gọi `applyTheme(...)` trong `showSlideAt()` để chuyển đổi giữa mẫu Classic ↔ Canvas hiển thị nền ảnh/video đúng ngay frame đầu.
- **Bất biến cần giữ:** `settings:sync` tuyệt đối không được gọi `applyTheme(valid, ...)` đè lên `activeSlideMapped` khi `s.desktopWidgetTheme` không đổi.

---

## 63. Khử triệt để lỗi giật thanh Dock & đá văng ra Trang chủ khi `Alt+Tab` ra / vào game Fullscreen (cả 2 chiều)
- **Files:** `src-tauri/src/win/fullscreen.rs`, `src-tauri/src/core/window_manager.rs`, `src-tauri/src/workers/mod.rs`.
- **Nguyên nhân:**
  1. Gỡ `remove_appbar()` lúc vào game và gọi `set_appbar()` liên tiếp 2 lần lúc thoát game gây bão `WM_SETTINGCHANGE`/`SPI_SETWORKAREA` làm giật cửa sổ và đá game Exclusive Fullscreen ra ngoài Desktop.
  2. Race condition 500ms khi từ Trang chủ quay lại vào Game: worker `apps` thức dậy trong <16ms trước worker `fullscreen` (500ms), tưởng không ở trong game nên gọi ngay `set_appbar()` + `enforce_z_order()` (`HWND_TOPMOST`) + `keep_desktop_widget_visible_on_desktop()` đúng lúc DirectX/Vulkan đang chiếm lại fullscreen → game mất focus và văng ngược ra Trang chủ.
  3. `is_alt_tab_or_transition_active()` chưa kiểm tra phím `Alt` (`VK_MENU`) đang giữ nên người dùng giữ `Alt+Tab` lâu >0.2s bị Dock nhảy ra sớm làm hủy phiên Alt+Tab.
  4. Thoát game gọi `SetWindowPos(last_geo)` rồi lại bắn `dock:reposition` làm thanh Dock nhảy giật 2 nhịp.
- **Đã sửa:**
  1. `is_alt_tab_or_transition_active()` kiểm tra thêm `GetAsyncKeyState(VK_MENU)` để đóng băng hoàn toàn mọi can thiệp Dock/AppBar/Z-order suốt lúc giữ phím `Alt`.
  2. Giữ AppBar helper ổn định khi vào game (không `remove_appbar()`), chỉ tự phục hồi `set_appbar()` đúng 1 lần lúc thoát game nếu Windows thực sự làm mất `rcWork` (ví dụ game stretched-res).
  3. Worker `apps` kiểm tra `is_fullscreen_active_on_monitor()` trực tiếp (<0.1ms) trước mọi `set_appbar()` / `enforce_z_order()` / `keep_desktop_widget_visible_on_desktop()` và bật ngay `GAME_FULLSCREEN_ACTIVE`; `enforce_z_order()` tự thoát sớm khi `GAME_FULLSCREEN_ACTIVE || is_alt_tab_or_transition_active()`.
  4. Khi thoát game mà độ phân giải không đổi, hiện Dock ngay tại chỗ không gọi `reset_last_dock_geo()` + `dock:reposition` thừa.
- **Bất biến cần giữ:** Không bao giờ gọi `remove_appbar()` khi vào game fullscreen, không gọi `enforce_z_order()` / `set_appbar()` khi đang giữ phím `Alt` (`VK_MENU`) hoặc foreground là game fullscreen.

---

## 64. Bịt kín 6 trường hợp biên khi chơi Game & `Alt+Tab` (Hotkey, Geometry, Desktop Widget, Self-heal cờ FS, Minimized & Đa màn hình)
- **Files:** `src-tauri/src/win/hotkey.rs`, `src-tauri/src/core/window_manager.rs`, `src-tauri/src/commands/windows/desktop_widget.rs`, `src-tauri/src/workers/mod.rs`, `src-tauri/src/win/fullscreen.rs`.
- **Đã sửa:**
  1. **Hotkey trong game (`hotkey.rs`):** khi `GAME_FULLSCREEN_ACTIVE == true`, chặn các phím tắt dễ bấm nhầm gây mất focus (`Alt+V`, `Alt+P`, `Alt+D`, `Alt+Space`...) nhưng **vẫn giữ** `Alt+S` (chụp màn hình GDI User-Mode thuần), `Alt+G` (Game Mode) và `Ctrl+Alt+Shift+T` (cứu hộ).
  2. **Chặn `sync_dock_geometry()`** khi đang trong game fullscreen hoặc đang giữ `Alt+Tab` để không gọi `SetWindowPos`/`set_appbar` ngầm.
  3. **Chặn `sync_desktop_widget()`** không hiện/tạo widget khi `GAME_FULLSCREEN_ACTIVE == true` (tránh timer 180ms khi thoát game bắn trễ vào lúc người dùng đã quay lại game).
  4. **Self-heal cờ `GAME_FULLSCREEN_ACTIVE`** ở nhánh `!fs && !hidden_for_fs` trong worker `fullscreen` để không bao giờ kẹt cờ khi lướt qua game < 500ms.
  5. **Chặn `IsIconic(fg)`** trong `is_fullscreen_active_on_monitor()` để game đã thu nhỏ không bị nhận nhầm là đang fullscreen.
  6. **Đa màn hình (`QUNS_RUNNING_D3D_FULL_SCREEN`):** kiểm tra tọa độ tâm cửa sổ `fg` có thực sự nằm trên màn hình đặt Dock không trước khi ẩn Dock (game màn 1 không ẩn oan Dock ở màn 2).

---

## 65. Thêm chế độ Chụp & Dịch Game tức thì sang Tiếng Việt (`Alt+T`) với giao diện HUD Gaming
- **Files:** `src-tauri/src/commands/windows/media_tools.rs`, `src-tauri/src/lib.rs`, `src-tauri/src/win/hotkey.rs`, `snip.html`, `src/windows/snip/main.ts`, `src/windows/settings/tabs/shortcuts.ts`.
- **Tính năng mới:**
  1. **Phím tắt toàn cục `Alt+T` (`start_game_translate`):** hoạt động ngay cả khi đang chơi game (dùng GDI User-Mode thuần an toàn Anti-Cheat), mở thẳng lớp phủ `overlayMode: "translate"`.
  2. **1 bước siêu tốc:** Kéo khung ngắm góc phát sáng xanh ngọc quanh đoạn hội thoại / nhiệm vụ / kỹ năng / trang bị → **thả chuột là tự động dịch ngay sang Tiếng Việt** (prompt chuyên tối ưu cho game, in đậm tên kỹ năng/nhiệm vụ/vật phẩm).
  3. **Thẻ dịch Gaming HUD kính mờ cao cấp (`#snip-tr-card`):** hiệu ứng shimmer lúc đang dịch, hiển thị định dạng rõ nét, kéo di chuyển tự do, hỗ trợ **🔄 Dịch vùng khác** (hoặc kéo khoanh thẳng vùng mới không cần bấm lại `Alt+T`), **🔊 Đọc to tiếng Việt** (Web Speech API), **📋 Copy**, ô **Hỏi thêm AI** về nhiệm vụ/kỹ năng, và bấm **`Esc` hoặc Chuột phải** để đóng quay lại game ngay lập tức.
  4. Hiển thị bảng phím tắt hệ thống có sẵn (kèm `Alt+T`) trong `Cài đặt → Phím tắt`.

---

## 66. Sửa lỗi không tắt được cửa sổ Cài đặt (`×`) và nút `☠ Dr. Doom`
- **Files:** `src-tauri/src/commands/windows/mod.rs`, `src-tauri/src/core/window_manager.rs`, `src-tauri/src/commands/system.rs`, `src/windows/settings/main.ts`.
- **Nguyên nhân:**
  1. `toggle_settings_window(false)` và `position_and_show_settings(false)` trước đây chỉ gọi `win.hide()` của Tao thay vì `win::vibrancy::hide_overlay_now(&win)` (gọi thẳng Win32 `ShowWindow(SW_HIDE)`), nên khi cửa sổ được hiện qua Win32 `bring_popup_above_dock` thì `win.hide()` có thể bị lệch trạng thái và không ẩn cửa sổ.
  2. Nút `☠ Dr. Doom` (`[data-doom]`) nằm phía sau chốt chặn `if (!hasHydratedState) return;` trong `settings/main.ts` nên nếu mở Cài đặt khi chưa đồng bộ xong state thì bấm Dr. Doom không có tác dụng; đồng thời `quit_dock_app` chạy `sleep(120ms)` + `remove_appbar()` đồng bộ trên luồng chính IPC.
- **Đã sửa:**
  1. Đổi cả `toggle_settings_window(false)` và `position_and_show_settings(false)` sang `win::vibrancy::hide_overlay_now(&win)` + `trim_hidden_window_memory`, thêm `type="button"` + `pointer-events: none` trên SVG của `.set-x` và `stopPropagation` trên `mousedown`.
  2. Đưa `[data-doom]` lên xử lý trực tiếp ngay cạnh `[data-x]` (trước `hasHydratedState`), và nâng cấp `quit_dock_app` ẩn ngay lập tức mọi cửa sổ bằng Win32 `SW_HIDE`, dọn AppBar/Taskbar trên luồng nền rồi `app.exit(0)` + fallback `std::process::exit(0)` sau 450ms.

---

## 67. Khử lỗi màn hình Widget Theme bị đứng 10–25 giây (không load, bấm Settings không ăn)
- **Files:** `src/windows/desktopwidget/canvas-themes.ts`, `src/windows/desktopwidget/main.ts`.
- **Nguyên nhân:**
  1. Khi bật AI tách nền `Siêu nét` (`isnet_fp16`), mỗi ảnh mới chưa có cache đĩa chạy `runProAiSeg` ở độ phân giải 1440px trên luồng chính UI của `desktopwidget` (không dùng `proxyToWorker: true`) và xếp hàng cả các slide cũ đã trượt qua → đóng băng toàn bộ luồng JS/IPC của Widget trong 10–25 giây.
  2. Trong `applyTheme()`, điều kiện `!isOccludedPaused()` chặn vẽ lại khung hình khi có cửa sổ phóng to nằm sau Cài đặt → bấm đổi mẫu/cỡ/màu trong Cài đặt không thấy Widget phản hồi ngay.
  3. Trong `showSlideAt()`, nếu 1 ảnh lớn/lỗi bị treo `img.decode()` thì không có watchdog để tự vượt qua.
- **Đã sửa:**
  1. Trong `runProAiSeg` & `getForegroundLayer`: bật `proxyToWorker: true` (chạy ONNX trên Web Worker tách khỏi luồng UI), dùng `768px + isnet_quint8` (nhanh hơn 3–4×, nhẹ RAM 50%) cho slideshow nền trực tiếp (vẫn giữ `1280px + isnet_fp16` khi cắt tay trong Depth Studio), và tự bỏ qua các slide cũ trong hàng đợi `mpQueue` nếu không còn hiển thị.
  2. `applyTheme()` luôn vẽ ngay 1 frame mới khi `!document.hidden && !gameFullscreen` (kể cả lúc Smart Pause đang bật vì có cửa sổ phóng to sau Cài đặt).
  3. Thêm watchdog 8 giây cho `img.onload`/`img.decode()` trong `showSlideAt()` để ảnh lỗi không bao giờ làm kẹt slideshow.

---

## 68. Tự phân tầng cấu hình máy cho AI tách nền Siêu nét (Máy mạnh siêu nét `fp16` · Máy yếu/trung bình siêu mượt `quint8`)
- **Files:** `src/windows/desktopwidget/canvas-themes.ts`, `src/windows/desktopwidget/main.ts`.
- **Đã bổ sung:**
  - `isStrongAiHardware()`: tự kiểm tra WebGPU + `hardwareConcurrency >= 8` + `deviceMemory >= 8GB` + không bật `lowEndMode`.
  - **Máy mạnh:** chạy **`1280px + isnet_fp16`** (xuất mask tới 1920px) trên WebGPU + Web Worker (`proxyToWorker: true`) → vừa sắc nét tối đa vừa không đứng UI.
  - **Máy trung bình / yếu** (hoặc fallback CPU WASM): tự hạ xuống **`768px + isnet_quint8`** trên Web Worker → nhanh hơn 3–4×, nhẹ RAM 50%, không đứng hình.

---

## 66. Sửa triệt để lỗi Dock biến mất sau khi cập nhật 1 chạm (`GetForegroundWindow() == NULL`) (v2.3.30)
- **Files:** `src-tauri/src/win/fullscreen.rs`, `src-tauri/src/core/window_manager.rs`, `src/windows/settings/ui-helpers.ts`, `RELEASE_NOTES.md`.
- **Nguyên nhân:** Sau khi bản cũ đóng cửa sổ Cài đặt để Updater khởi chạy bản mới, Windows tạm trả `GetForegroundWindow() == NULL`. Hàm `is_alt_tab_or_transition_active()` (thêm từ v2.3.26) coi mọi `GetForegroundWindow() == NULL` là đang chuyển cảnh Alt+Tab game Fullscreen → làm `sync_dock_geometry()` và `enforce_z_order()` tự return sớm, khiến Dock không được định vị và không hiện lên (phải End Task bật lại).
- **Đã sửa:**
  - `fullscreen.rs`: `is_alt_tab_or_transition_active()` chỉ coi `GetForegroundWindow() == NULL` là chuyển cảnh DXGI khi `GAME_FULLSCREEN_ACTIVE` đang thực sự `true`.
  - `window_manager.rs`: `sync_dock_geometry()` không bao giờ bỏ qua lần định vị đầu tiên lúc boot (`!has_positioned_once`) và tự đảm bảo `show_overlay_no_alttab(&dock, false)` nếu `!is_dock_off()` và `!dock.is_visible()`.
- **Bất biến cần giữ:** Không bao giờ coi `GetForegroundWindow() == NULL` là trạng thái Alt+Tab/fullscreen khi `!GAME_FULLSCREEN_ACTIVE`.

---

## 67. Tối ưu lõi Event-Driven cho Clipboard, Audio Volume & Media GSMTC + Rich Clipboard chống lưu mật khẩu (v2.3.31)
- **Files:** `src-tauri/Cargo.toml`, `src-tauri/src/win/clipboard.rs`, `src-tauri/src/win/audio.rs`, `src-tauri/src/win/media.rs`, `src-tauri/src/workers/mod.rs`, `src/core/state.ts`, `src/windows/dock/main.ts`, `src/windows/launcher/main.ts`.
- **Đã triển khai:**
  1. **Clipboard (`clipboard.rs`):** Thay vòng lặp poll `800ms` bằng `AddClipboardFormatListener` (`WM_CLIPBOARDUPDATE`, 0% CPU nền), kiểm tra `ExcludeClipboardContentFromMonitorProcessing` / `Clipboard Viewer Ignore` / `CanIncludeInClipboardHistory == 0` để chặn lưu mật khẩu, và đọc đa định dạng (`text`, `color` `#HEX`, `files` `CF_HDROP`, `image` `CF_DIB` thumbnail 128×96).
  2. **Audio Volume (`audio.rs`):** Dùng COM `IAudioEndpointVolumeCallback` đẩy `"audio:sync"` tức thì `<5ms` và tự rebind khi đổi thiết bị mặc định.
  3. **Media GSMTC (`media.rs`, `workers/mod.rs`):** Đăng ký `SessionsChanged`, `MediaPropertiesChanged`, `PlaybackInfoChanged` đánh thức `Condvar` trong `<5ms`; ngủ 25s khi paused.
- **Bất biến cần giữ:** Luôn kiểm tra `is_clipboard_sensitive_open()` trước khi đọc bất kỳ định dạng clipboard nào để không bao giờ lưu mật khẩu người dùng.



















---

## Bất biến bổ sung (v2.5.1 – v2.5.12)

- **Bố cục Settings (`popups.css` vs `settings-pro.css`):** `popups.css` có thể nạp sau trong bundle Vite; mọi override kích thước chính trên `.set-nav` (`236px !important`), `.set-body .ap-grid` (`max-height: none !important`), và `.sp-ft` (`display: block !important`) phải giữ `!important` để không bị bóp cột hay cắt danh sách app.
- **Chặn phím reload WebView2 (`F5`, `Ctrl+R`, `Ctrl+P`, `Alt+←/→`):** `src/core/tauri-bridge.ts` gắn listener `capture: true` toàn cục cho mọi cửa sổ Tauri để bấm nhầm `F5` trên Dock không bao giờ reload/nhảy thanh Dock.
- **Chống trễ 5–10s video nền do `CalculateNativeWinOcclusion`:** Khi đóng `settings`, `snip` (`Alt+S`/`Alt+T`), hoặc `videoplayer`, Rust phải phát `desktopwidget:wake` và `desktopwidget/main.ts` bỏ qua `document.hidden` trong 12s để video phát lại `<50ms` (vẫn giữ Smart Pause 0% GPU khi có cửa sổ phóng to/game/khóa máy).
- **Lọc Unread Badge trình duyệt:** `parse_badge_count_from_title` bỏ qua các tab giải trí/video (`youtube`, `tiktok`, `twitch`, `bilibili`, `soundcloud`) để chỉ báo tin nhắn/mail thực sự quan trọng.
- **Contract #9 (`verify-contracts.mjs`):** Tự động kiểm tra toàn bộ nút `data-dw-*` trong `settings/tabs/widget.ts` đều đã có mặt trong chuỗi `closest(...)` của `settings/main.ts`.

---

## Bất biến bổ sung (v2.6.0 – v2.6.1)

- **Thao tác khoảng trống trên Dock (`pro2-bar.ts`, `commands/system.rs`):** Click trái khoảng trống gọi `toggle_show_desktop_smart` (ẩn về Desktop hoặc khôi phục app gần nhất), lăn chuột khoảng trống gọi `cycle_open_windows` (throttle 180ms); cả hai bắt buộc bỏ qua khi con trỏ nằm trên `#p2-vol`, `button`, `.p2-ico`, `.p2-tile`, `.p2-pill-btn`, `input`, `.p2-sep`.
- **Smart Wallpaper Auto-Match (`dock/main.ts`, `desktopwidget/main.ts`):** Dùng ngưỡng hysteresis (`> 162` → `frost`, `< 142` → `dark-glass`) theo độ sáng thực tế của hình nền Windows (`system:wallpaper-changed`) và slide ảnh/video Desktop Widget (`desktopwidget:bg-luminance`), không phụ thuộc giờ đồng hồ.
- **Phục hồi sau `WM_DISPLAYCHANGE` / `WM_POWERBROADCAST` (`shell_guardian.rs`):** Luôn phát `dock:resync-hit-regions` và `desktopwidget:wake` khi phục hồi sau đổi độ phân giải/màn hình hoặc thức giấc từ Sleep.
- **Cấu trúc module `contextmenu`:** Giữ các hàm dựng HTML popup tách biệt theo nhóm tại `volume-view.ts`, `qs-view.ts`, `media-view.ts`, `calendar-view.ts`; `contextmenu/main.ts` chỉ điều phối state và sự kiện.
- **Giữ Widget Desktop khi bấm `Win + D` (`commands/windows/desktop_widget.rs` — bất biến #3 & #23):** Không dùng `GWLP_HWNDPARENT` trỏ sang `explorer.exe` (tránh gắn chéo input queue làm khựng Dock/Settings/Launcher hoặc mất Widget khi `explorer.exe` restart). Khi không còn cửa sổ thường nào phía trên `desktop_host` (`first_visible_app.is_none()` sau `Win + D`), dùng cặp `SetWindowPos(HWND_TOPMOST)` → `SetWindowPos(HWND_NOTOPMOST)` kèm `SWP_NOACTIVATE` để thoát khỏi lớp Show-Desktop của `win32k`, sau đó `enforce_z_order(app)` và phát `desktopwidget:wake`. Đồng thời `toggle_show_desktop_smart` phải dừng `EnumWindows` khi chạm `SHELLDLL_DefView`.
