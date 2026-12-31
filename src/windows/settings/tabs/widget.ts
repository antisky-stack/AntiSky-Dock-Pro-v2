import { DEFAULT_CLOCK_MODULES, esc, type DockSettings, type MonitorInfo } from "../../../core/state";
import { MUSIC_STYLE_PRESETS, VISUALIZER_PRESETS } from "../../desktopwidget/module-renderers";
import { THEME_LABELS } from "../depth-studio";
import { spRow, spTg } from "../ui-helpers";

export interface DepthStatusInfo {
  state: "off" | "loading" | "ai-ok" | "sky-ok" | "skipped-complex" | "offline" | "video";
  label: string;
}

export function renderWidgetTab(
  S: DockSettings,
  monitors: MonitorInfo[] = [],
  depthStatus: DepthStatusInfo | null = null
): string {
  const curDw = S.desktopWidgetTheme || "aurora";
  const isDepthLayout = curDw === "depth" || curDw === "frame";
  const depthOn = S.desktopWidgetDepthEffect !== undefined ? Boolean(S.desktopWidgetDepthEffect) : isDepthLayout;
  const mediaMode = S.desktopWidgetMediaMode === "folder" ? "folder" : "wallpaper";
  const usesWallpaper = depthOn || isDepthLayout || curDw === "polaroid" || mediaMode === "folder";
  const vLoops = S.desktopWidgetVideoLoops ?? 1;
  const fpsCap = S.desktopWidgetFpsCap === 60 ? 60 : 30;
  const monList: MonitorInfo[] =
    monitors.length > 0
      ? monitors
      : [{ index: 0, name: "Màn hình chính", width: 1920, height: 1080, scale: 1, isPrimary: true }];

  const folderRowsHtml =
    mediaMode === "folder"
      ? (monitors.length > 1
          ? spTg(
              S,
              "desktopWidgetAllMonitors",
              "🖥️",
              "#38bdf8",
              `Chạy trên cả ${monitors.length} màn hình`,
              "Mỗi màn hình có thể chọn 1 thư mục ảnh + video riêng bên dưới"
            )
          : "") +
        monList
          .map((m) => {
            const p =
              (S.desktopWidgetMediaFolders && S.desktopWidgetMediaFolders[m.index]) ||
              (m.index === 0 ? S.desktopWidgetMediaFolder : "") ||
              "";
            const label =
              monList.length > 1
                ? `Thư mục Màn ${m.index + 1}${m.isPrimary ? " (Chính)" : ""}`
                : "Thư mục Ảnh + Video";
            const shortPath = p ? (p.length > 36 ? `…${p.slice(-34)}` : p) : "Chưa chọn thư mục";
            return spRow(
              "📂",
              "#4ade80",
              label,
              esc(shortPath),
              `<div class="rw-acts">` +
                `<button type="button" class="sb on" data-dw-pick-dir="${m.index}">📂 Chọn</button>` +
                (p
                  ? `<button type="button" class="sb" data-dw-clr-dir="${m.index}" title="Xóa thư mục">✕</button>`
                  : "") +
                `</div>`
            );
          })
          .join("") +
        spRow(
          "🔁",
          "#b794ff",
          "Lặp Video rồi chuyển ảnh Slider",
          "Sau khi chạy hết số vòng video sẽ tự động đổi sang ảnh/video tiếp theo",
          `<div class="sp-seg">` +
            `<button type="button" class="sb${vLoops === 1 ? " on" : ""}" data-dw-vloop="1">1 lần</button>` +
            `<button type="button" class="sb${vLoops === 2 ? " on" : ""}" data-dw-vloop="2">2 lần</button>` +
            `<button type="button" class="sb${vLoops === 3 ? " on" : ""}" data-dw-vloop="3">3 lần</button>` +
            `<button type="button" class="sb${vLoops === 0 ? " on" : ""}" data-dw-vloop="0">∞ Lặp mãi</button>` +
            `</div>`
        ) +
        spRow(
          "⏱️",
          "#4cc2ff",
          "Thời gian giữ mỗi ảnh (Slider)",
          "5s – 180s · Ảnh tự dùng lại cache Depth Effect 2.0 trên đĩa (<15ms)",
          `<div class="sp-rg"><b class="val-pill" id="l24">${S.desktopWidgetSlideSec ?? 30}s</b><input type="range" min="5" max="180" step="5" value="${S.desktopWidgetSlideSec ?? 30}" data-r="desktopWidgetSlideSec"></div>`
        ) +
        spTg(S, "desktopWidgetShuffle", "🔀", "#ff7ab6", "Phát ngẫu nhiên (Shuffle)", "Đảo thứ tự ảnh & video trong thư mục") +
        spRow(
          "🔇",
          "#ffb454",
          "Tắt tiếng Video nền",
          "Giữ yên lặng để không đè nhạc YouTube/Spotify",
          `<button type="button" class="tgl${S.desktopWidgetVideoMuted !== false ? " on" : ""}" data-dw-vmute="1"><i></i></button>`
        ) +
        spRow(
          "⏭️",
          "#2dd4bf",
          "Điều khiển Slider",
          "Chuyển nhanh ảnh/video tiếp theo hoặc quét lại thư mục",
          `<div class="rw-acts"><button type="button" class="sb on" data-dw-next-slide="1">⏭️ Chuyển tiếp</button><button type="button" class="sb" data-dw-refresh-wp="1">🔄 Quét lại</button></div>`
        )
      : "";

  return (
    `<div class="sp-ph"><span class="sp-ic" style="--c:#b794ff">🕒</span><div><h1>Widget Desktop</h1><p>Đồng hồ & sóng nhạc tương thích màu nền ngay trên màn hình chính</p></div></div>` +
    `<section class="sp-card"><h3>Wallpaper đồng hồ & sóng nhạc</h3>` +
    spTg(S, "desktopWidget", "🕒", "#b794ff", "Bật lớp Đồng hồ & Sóng nhạc toàn màn hình", "Nằm dưới mọi cửa sổ, xuyên chuột 100%") +
    `</section>` +
    (S.desktopWidget
      ? `<h3 class="sp-sec">Chọn bố cục — Sóng mượt tối giản (6 mẫu)</h3><div class="sp-lps">` +
        `<button type="button" class="sp-lp${curDw === "aurora" ? " on" : ""}" data-dw-th="aurora"><div class="sp-pv aurora"><b>10:24</b></div>Aurora</button>` +
        `<button type="button" class="sp-lp${curDw === "ring" ? " on" : ""}" data-dw-th="ring"><div class="sp-pv ring"><b>10:24</b></div>Vòng sáng</button>` +
        `<button type="button" class="sp-lp${curDw === "corner" ? " on" : ""}" data-dw-th="corner"><div class="sp-pv corner"><b>10:24</b></div>Góc sáng</button>` +
        `<button type="button" class="sp-lp${curDw === "stack" ? " on" : ""}" data-dw-th="stack"><div class="sp-pv stack"><b>10\n24</b></div>Xếp dọc</button>` +
        `<button type="button" class="sp-lp${curDw === "ribbon" ? " on" : ""}" data-dw-th="ribbon"><div class="sp-pv ribbon"><b>10:24</b></div>Dải lụa</button>` +
        `<button type="button" class="sp-lp${curDw === "edge" ? " on" : ""}" data-dw-th="edge"><div class="sp-pv edge"><b>10:24</b></div>Cạnh dọc</button>` +
        `</div>` +
        `<h3 class="sp-sec">Bố cục đồng hồ nhạc nâng cao (7 mẫu mới)</h3><div class="sp-lps">` +
        `<button type="button" class="sp-lp${curDw === "depth" ? " on" : ""}" data-dw-th="depth"><div class="sp-pv depth"><b>10:24</b></div>Chiều sâu</button>` +
        `<button type="button" class="sp-lp${curDw === "frame" ? " on" : ""}" data-dw-th="frame"><div class="sp-pv frame"><b>10:24</b></div>Khung nổi</button>` +
        `<button type="button" class="sp-lp${curDw === "flip" ? " on" : ""}" data-dw-th="flip"><div class="sp-pv flip"><b>10:24</b></div>Lật số</button>` +
        `<button type="button" class="sp-lp${curDw === "vertical" ? " on" : ""}" data-dw-th="vertical"><div class="sp-pv vertical"><b>10\n24</b></div>Cột dọc</button>` +
        `<button type="button" class="sp-lp${curDw === "dial" ? " on" : ""}" data-dw-th="dial"><div class="sp-pv dial"><b>10:24</b></div>Vòng số</button>` +
        `<button type="button" class="sp-lp${curDw === "hud" ? " on" : ""}" data-dw-th="hud"><div class="sp-pv hud"><b>10:24</b></div>HUD Sci-Fi</button>` +
        `<button type="button" class="sp-lp${curDw === "polaroid" ? " on" : ""}" data-dw-th="polaroid"><div class="sp-pv polaroid"><b>10:24</b></div>Polaroid</button>` +
        `</div>` +
        `<h3 class="sp-sec">Bố cục đa ảnh & hiệu ứng điện ảnh (3 mẫu mới · hỗ trợ nhiều ảnh từ Thư mục)</h3><div class="sp-lps">` +
        `<button type="button" class="sp-lp${curDw === "film" ? " on" : ""}" data-dw-th="film"><div class="sp-pv film"><b>10:24</b></div>Cuộn phim</button>` +
        `<button type="button" class="sp-lp${curDw === "ripple" ? " on" : ""}" data-dw-th="ripple"><div class="sp-pv ripple"><b>10:24</b></div>Giọt nhạc</button>` +
        `<button type="button" class="sp-lp${curDw === "collage" ? " on" : ""}" data-dw-th="collage"><div class="sp-pv collage"><b>10:24</b></div>Chồng ảnh</button>` +
        `</div>` +
        (() => {
          const curPreset = S.desktopWidgetThemePresets?.[curDw];
          const hasPreset = Boolean(curPreset && Object.keys(curPreset).length > 0);
          const selCount = curPreset?.selectedMedia?.length || 0;
          const presetDesc = hasPreset
            ? `Đang có cấu hình riêng${curPreset?.mediaFolder ? " · Thư mục riêng" : ""}${selCount > 0 ? ` · ${selCount} ảnh riêng` : ""}`
            : "Đang dùng thông số & danh sách ảnh chung (lưu riêng để mỗi mẫu có vị trí/màu/ảnh riêng khi tự đổi theme)";
          return (
            `<section class="sp-card"><h3>Cấu hình riêng cho mẫu: ${esc(THEME_LABELS[curDw] || curDw)}</h3>` +
            spRow(
              "🎛️",
              "#38bdf8",
              `Preset & Bộ ảnh riêng (${THEME_LABELS[curDw] || curDw})`,
              presetDesc,
              `<div class="rw-acts">` +
                `<button type="button" class="sb on" data-dw-preset-save="1" title="Lưu cỡ đồng hồ, vị trí X/Y, độ mờ, màu chữ, màu nhấn & Depth hiện tại làm preset riêng cho mẫu này">💾 Lưu cho mẫu này</button>` +
                `<button type="button" class="sb" data-dw-open-playlist="1">🖼️ Chọn ảnh riêng</button>` +
                (hasPreset
                  ? `<button type="button" class="sb" data-dw-preset-clr="1" title="Xóa cấu hình riêng của mẫu này">↺ Xóa riêng</button>`
                  : "") +
                `</div>`
            ) +
            `</section>`
          );
        })() +
        `<h3 class="sp-sec">Nền động Thư mục (Ảnh + Video Slider) & Tối ưu GPU</h3><section class="sp-card"><h3>Nguồn hình nền & Đa màn hình</h3>` +
        spRow(
          "🎬",
          "#38bdf8",
          "Nguồn hình nền Widget",
          "Dùng ảnh nền Windows hoặc chạy Slider Ảnh + Video từ thư mục riêng",
          `<div class="sp-seg">` +
            `<button type="button" class="sb${mediaMode === "wallpaper" ? " on" : ""}" data-dw-mm="wallpaper">🖼️ Nền Windows</button>` +
            `<button type="button" class="sb${mediaMode === "folder" ? " on" : ""}" data-dw-mm="folder">📂 Thư mục Ảnh+Video</button>` +
            `</div>`
        ) +
        folderRowsHtml +
        spTg(
          S,
          "desktopWidgetAutoRotateTheme",
          "🎲",
          "#a78bfa",
          "Tự đổi mẫu đồng hồ khi đổi Video / Ảnh / Hình nền",
          "Mỗi lần chuyển slide hoặc đổi nền Windows sẽ tự luân phiên sang mẫu đồng hồ khác (file đã gán ★ luôn giữ đúng mẫu)"
        ) +
        (() => {
          const mappedCount = Object.keys(S.desktopWidgetMediaThemeMap || {}).length;
          return spTg(
            S,
            "desktopWidgetOnlyMappedMedia",
            "⭐",
            "#fbbf24",
            "Chỉ chạy ảnh/video đã gán ★ trong Depth Studio",
            mappedCount > 0
              ? `Đang có ${mappedCount} file đã gán mẫu đồng hồ ★ · Bật để slider chỉ phát đúng danh sách này`
              : "Chưa gán file nào · Mở Depth Studio và bấm 'Gán cho file này' cho các ảnh/video bạn muốn phát"
          );
        })() +
        spRow(
          "🧊",
          "#4ade80",
          "Tự dừng 0% GPU khi có cửa sổ phóng to (Smart Pause)",
          "Đóng băng hẳn rAF & video nền khi đang làm việc trong trình duyệt/game",
          `<button type="button" class="tgl${S.desktopWidgetSmartPause !== false ? " on" : ""}" data-dw-spause="1"><i></i></button>`
        ) +
        spRow(
          "⚡",
          "#ffb454",
          "Giới hạn FPS nền (Smart FPS Cap)",
          "30 FPS tiết kiệm ~60% GPU/DWM; 60 FPS siêu mượt cho sóng nhạc",
          `<div class="sp-seg">` +
            `<button type="button" class="sb${fpsCap === 30 ? " on" : ""}" data-dw-fps="30">⚡ 30 FPS</button>` +
            `<button type="button" class="sb${fpsCap === 60 ? " on" : ""}" data-dw-fps="60">🔥 60 FPS</button>` +
            `</div>`
        ) +
        `</section>` +
        `<h3 class="sp-sec">Hiệu ứng Chiều sâu (Depth Effect — áp dụng cho cả 16 mẫu)</h3><section class="sp-card"><h3>Tách chủ thể đè lên đồng hồ</h3>` +
        spRow(
          "✨",
          "#a78bfa",
          "Bật Depth Effect (AI tách người / núi đè lên đồng hồ)",
          "Bật để chủ thể hình nền nổi lên trên đồng hồ cho bất kỳ mẫu nào (tắt để xuyên nền 0 MB RAM)",
          `<button type="button" class="tgl${depthOn ? " on" : ""}" data-dw-depth-tg="1"><i></i></button>`
        ) +
        (depthOn
          ? (() => {
              const aiMode = S.desktopWidgetDepthAiMode || "fast";
              const aiDesc =
                aiMode === "pro"
                  ? "ISNet (WebGPU/CPU máy bạn) — cắt siêu nét mọi chủ thể (người, anime, áo choàng, xe, đồ vật; tải model ~40MB lần đầu)"
                  : aiMode === "refined"
                    ? "MediaPipe + lọc biên Edge-Aware — sắc nét hơn hẳn cho silhouette/chân dung (0 MB tải thêm, ~0.3s)"
                    : "MediaPipe siêu nhẹ (~0.2s, ~2MB) — nhanh, tiết kiệm RAM/CPU nhất cho slider";
              return spRow(
                "🧠",
                "#38bdf8",
                "Chế độ AI tách nền (chạy cục bộ trên máy)",
                aiDesc,
                `<div class="sp-seg">` +
                  `<button type="button" class="sb${aiMode === "fast" ? " on" : ""}" data-dw-aimode="fast">⚡ Nhanh</button>` +
                  `<button type="button" class="sb${aiMode === "refined" ? " on" : ""}" data-dw-aimode="refined">🎯 Tinh viền</button>` +
                  `<button type="button" class="sb${aiMode === "pro" ? " on" : ""}" data-dw-aimode="pro">✨ Siêu nét</button>` +
                  `</div>`
              );
            })()
          : "") +
        spRow(
          "✂️",
          "#ff7ab6",
          "Depth Effect Studio — Duyệt & Sửa vùng cắt lỗi",
          (() => {
            const ovCount = Object.keys(S.desktopWidgetImageDepth || {}).length;
            return ovCount > 0
              ? `Đã tùy chỉnh riêng ${ovCount} ảnh · Xem phủ đỏ chỗ cắt, tô/tẩy bằng cọ, cắt lại hoặc tắt từng ảnh`
              : "Xem trước lớp cắt đè lên đồng hồ 10:24, phủ đỏ tìm chỗ lỗi, tô/tẩy cọ & lưu thẳng cache đĩa";
          })(),
          `<button type="button" class="sb on" data-dw-open-studio="1">✂️ Mở Depth Studio</button>`
        ) +
        (depthOn && depthStatus
          ? `<div style="margin:0 18px 10px;padding:7px 12px;border-radius:10px;font-size:11.5px;display:flex;align-items:center;gap:8px;background:${
              depthStatus.state === "ai-ok" || depthStatus.state === "sky-ok"
                ? "rgba(34,197,94,0.12)"
                : depthStatus.state === "skipped-complex" || depthStatus.state === "offline"
                  ? "rgba(251,191,36,0.12)"
                  : "rgba(148,163,184,0.12)"
            };border:1px solid ${
              depthStatus.state === "ai-ok" || depthStatus.state === "sky-ok"
                ? "rgba(34,197,94,0.3)"
                : depthStatus.state === "skipped-complex" || depthStatus.state === "offline"
                  ? "rgba(251,191,36,0.32)"
                  : "rgba(148,163,184,0.22)"
            };color:${
              depthStatus.state === "ai-ok" || depthStatus.state === "sky-ok"
                ? "#86efac"
                : depthStatus.state === "skipped-complex" || depthStatus.state === "offline"
                  ? "#fde68a"
                  : "#cbd5e1"
            }"><span>${
              depthStatus.state === "ai-ok" || depthStatus.state === "sky-ok"
                ? "✅"
                : depthStatus.state === "skipped-complex"
                  ? "🛡️"
                  : depthStatus.state === "offline"
                    ? "⚠️"
                    : "ℹ️"
            }</span><span>Trạng thái hiện tại: <b>${esc(depthStatus.label)}</b></span></div>`
          : "") +
        (depthOn
          ? spRow(
              "✂️",
              "#a78bfa",
              "Độ tách nền trời (khi ảnh không có người)",
              "Giá trị nhỏ tách sắc nét hơn, giá trị lớn mở rộng vùng tách",
              `<div class="sp-rg"><b class="val-pill" id="l16">${S.desktopWidgetDepthTol ?? 8}</b><input type="range" min="3" max="60" step="1" value="${S.desktopWidgetDepthTol ?? 8}" data-r="desktopWidgetDepthTol"></div>`
            )
          : "") +
        (usesWallpaper
          ? spRow(
              "🖼️",
              "#ff7ab6",
              "Đồng bộ lại ảnh nền Windows",
              curDw === "polaroid"
                ? "Polaroid ưu tiên thumbnail YouTube HD, hoặc ảnh nền Windows"
                : "Cập nhật khi bạn vừa đổi hình nền Windows mới",
              `<button type="button" class="sb on" data-dw-refresh-wp="1">🔄 Làm mới ảnh nền</button>`
            )
          : "") +
        `</section>` +
        `<h3 class="sp-sec">Tùy chỉnh chi tiết (Kích thước, Vị trí, Cột Bass & Màu sắc)</h3><section class="sp-card"><h3>Màu sắc & Hiển thị</h3>` +
        spRow(
          "🔤",
          "#ffb454",
          "Màu chữ Đồng hồ & Tên bài",
          "Tự động 1 màu, Đa vùng thông minh (tự đổi màu riêng Đồng hồ/Ngày/Nhạc/HUD + bóng bảo vệ nền loang lổ), hoặc chọn màu tùy ý",
          `<div class="sp-sws">` +
            `<div class="sp-seg">` +
            `<button class="sb${!S.desktopWidgetClockCustomColor && (S.desktopWidgetClockColor || "auto") === "auto" ? " on" : ""}" data-dw-col="auto">✨ Tự động</button>` +
            `<button class="sb${!S.desktopWidgetClockCustomColor && S.desktopWidgetClockColor === "smart" ? " on" : ""}" data-dw-col="smart" title="Đo màu riêng cho 4 vùng (Đồng hồ, Ngày, Nhạc, CPU/RAM) & tự bật bóng bảo vệ khi nền loang lổ sáng-tối">🌈 Đa vùng</button>` +
            `<button class="sb${!S.desktopWidgetClockCustomColor && S.desktopWidgetClockColor === "light" ? " on" : ""}" data-dw-col="light">☀️ Sáng</button>` +
            `<button class="sb${!S.desktopWidgetClockCustomColor && S.desktopWidgetClockColor === "dark" ? " on" : ""}" data-dw-col="dark">🌙 Tối</button>` +
            `</div>` +
            `<input type="color" value="${S.desktopWidgetClockCustomColor || "#eafcff"}" data-dw-ink-pick="1" title="Chọn màu chữ tùy ý" style="width:26px;height:26px;border:0;background:none;cursor:pointer;padding:0">` +
            `</div>`
        ) +
        spRow(
          "🎨",
          "#a78bfa",
          "Màu nhấn riêng (sóng nhạc, viền, cột bass, vòng HUD)",
          "Chọn Mặc định, Theo màu chữ hoặc màu bất kỳ",
          `<div class="sp-sws">` +
            `<button type="button" class="sb${!S.desktopWidgetAccent ? " on" : ""}" data-dw-acc="">Mặc định</button>` +
            `<button type="button" class="sb${S.desktopWidgetAccent === "ink" ? " on" : ""}" data-dw-acc="ink">✨ Theo màu chữ</button>` +
            ["#5eead4", "#4cc2ff", "#a78bfa", "#ff5d8f", "#ff9a3c", "#ffd23f", "#4ade80"]
              .map(
                (hex) =>
                  `<button type="button" class="sp-sw${S.desktopWidgetAccent === hex ? " on" : ""}" data-dw-acc="${hex}" style="background:${hex}" title="${hex}"></button>`
              )
              .join("") +
            `<input type="color" value="${S.desktopWidgetAccent && S.desktopWidgetAccent.startsWith("#") ? S.desktopWidgetAccent : "#5eead4"}" data-dw-acc-pick="1" title="Chọn màu tùy ý" style="width:26px;height:26px;border:0;background:none;cursor:pointer;padding:0">` +
            `</div>`
        ) +
        `</section>` +
        `<section class="sp-card sp-two"><h3>Tinh chỉnh kích thước, vị trí & cột Bass</h3>` +
        spRow("🕒", "#4cc2ff", "Cỡ đồng hồ / Khung", "50% – 150%", `<div class="sp-rg"><b class="val-pill" id="l14">${S.desktopWidgetScale ?? 100}%</b><input type="range" min="50" max="150" step="5" value="${S.desktopWidgetScale ?? 100}" data-r="desktopWidgetScale"></div>`) +
        spRow("🔠", "#2dd4bf", "Cỡ chữ Ngày & Tên bài", "70% – 140%", `<div class="sp-rg"><b class="val-pill" id="l19">${S.desktopWidgetTextScale ?? 100}%</b><input type="range" min="70" max="140" step="5" value="${S.desktopWidgetTextScale ?? 100}" data-r="desktopWidgetTextScale"></div>`) +
        spRow("↔️", "#a78bfa", "Dịch ngang đồng hồ (X)", "-40% đến +40%", `<div class="sp-rg"><b class="val-pill" id="l20">${S.desktopWidgetPosX ?? 0}%</b><input type="range" min="-40" max="40" step="1" value="${S.desktopWidgetPosX ?? 0}" data-r="desktopWidgetPosX"></div>`) +
        spRow("↕️", "#ff7ab6", "Dịch dọc đồng hồ (Y)", "-35% đến +35%", `<div class="sp-rg"><b class="val-pill" id="l21">${S.desktopWidgetPosY ?? 0}%</b><input type="range" min="-35" max="35" step="1" value="${S.desktopWidgetPosY ?? 0}" data-r="desktopWidgetPosY"></div>`) +
        spRow("📊", "#ffb454", "Chiều cao cột Bass / Sóng", "40% – 200%", `<div class="sp-rg"><b class="val-pill" id="l22">${S.desktopWidgetBassScale ?? 100}%</b><input type="range" min="40" max="200" step="5" value="${S.desktopWidgetBassScale ?? 100}" data-r="desktopWidgetBassScale"></div>`) +
        spRow("📏", "#4ade80", "Độ dày cột / Nét sóng", "50% – 200%", `<div class="sp-rg"><b class="val-pill" id="l23">${S.desktopWidgetBarWidth ?? 100}%</b><input type="range" min="50" max="200" step="5" value="${S.desktopWidgetBarWidth ?? 100}" data-r="desktopWidgetBarWidth"></div>`) +
        spRow("☀️", "#2dd4bf", "Độ rõ (Opacity)", "40% – 100%", `<div class="sp-rg"><b class="val-pill" id="l13">${S.desktopWidgetOpacity ?? 100}%</b><input type="range" min="40" max="100" step="5" value="${S.desktopWidgetOpacity ?? 100}" data-r="desktopWidgetOpacity"></div>`) +
        spRow("↺", "#98a2b3", "Đặt lại vị trí & kích thước", "Đưa mọi thanh chỉnh chi tiết về mặc định", `<button type="button" class="sb" data-dw-fine-rst="1">↺ Mặc định</button>`) +
        `</section>` +
        `<section class="sp-card"><h3>🧩 Widget Studio & Theme tự tạo (không ghi đè 16 bố cục gốc)</h3>` +
        (() => {
          const m = { ...DEFAULT_CLOCK_MODULES, ...(S.desktopWidgetModules || {}) };
          const vizLabel = VISUALIZER_PRESETS.find((v) => v.id === m.visualizerStyle)?.name || "Theo mẫu";
          const musLabel = MUSIC_STYLE_PRESETS.find((v) => v.id === m.musicStyle)?.name || "Chuẩn theo mẫu";
          const customThemes = S.desktopWidgetCustomThemes || [];
          const activeCustomId = S.desktopWidgetActiveCustomId || "";
          const customRowsHtml = customThemes.length
            ? customThemes
                .map((ct) => {
                  const vLbl = VISUALIZER_PRESETS.find((v) => v.id === ct.modules?.visualizerStyle)?.name || "Theo mẫu";
                  const mLbl = MUSIC_STYLE_PRESETS.find((v) => v.id === ct.modules?.musicStyle)?.name || "Chuẩn";
                  const mediaLbl = ct.mediaPath
                    ? ` · ${ct.mediaKind === "video" ? "🎬" : "🖼️"} ${ct.mediaPath.split(/[\\/]/).pop() || ""}`
                    : "";
                  const isAct = activeCustomId === ct.id;
                  return spRow(
                    isAct ? "⭐" : "🎨",
                    isAct ? "#5eead4" : "#a78bfa",
                    ct.name,
                    `Sóng: ${vLbl} · Nhạc: ${mLbl}${mediaLbl}`,
                    `<div class="rw-acts">` +
                      `<button type="button" class="sb${isAct ? " on" : ""}" data-dw-custom-apply="${esc(ct.id)}">${isAct ? "✓ Đang dùng" : "▶ Dùng"}</button>` +
                      `<button type="button" class="sb" data-dw-custom-edit="${esc(ct.id)}">✎ Sửa</button>` +
                      `<button type="button" class="sb" data-dw-custom-del="${esc(ct.id)}" title="Xóa theme tự tạo">✕</button>` +
                      `</div>`
                  );
                })
                .join("")
            : "";
          return (
            spRow(
              "🧩",
              "#5eead4",
              "Widget Studio — Tạo Theme riêng (12 Sóng · 7 Thanh nhạc · Ảnh/Video)",
              `Đang chạy: Sóng [${vizLabel}] · Thanh nhạc [${musLabel}] · Lưu thành theme riêng độc lập`,
              `<button type="button" class="sb on" data-dw-open-wstudio="1">➕ Mở Widget Studio</button>`
            ) +
            customRowsHtml +
            spRow(
              "🕒",
              "#4cc2ff",
              "Định dạng giờ & Hiện giây",
              "Tùy chọn 24h / 12h và bật thêm phần giây (:ss)",
              `<div class="sp-seg">` +
                `<button type="button" class="sb${m.clock24h ? " on" : ""}" data-dw-mod-tg="clock24h">${m.clock24h ? "24h" : "12h"}</button>` +
                `<button type="button" class="sb${m.showSeconds ? " on" : ""}" data-dw-mod-tg="showSeconds">Giây :ss</button>` +
                `<button type="button" class="sb${m.showDate ? " on" : ""}" data-dw-mod-tg="showDate">Hiện ngày</button>` +
                `</div>`
            ) +
            spRow(
              "📅",
              "#2dd4bf",
              "Kiểu hiển thị ngày",
              "Tiếng Việt · Tiếng Anh · Số gọn (dd.MM.yyyy)",
              `<div class="sp-seg">` +
                `<button type="button" class="sb${m.dateFormat === "vi" ? " on" : ""}" data-dw-mod-val="dateFormat:vi">Việt</button>` +
                `<button type="button" class="sb${m.dateFormat === "en" ? " on" : ""}" data-dw-mod-val="dateFormat:en">English</button>` +
                `<button type="button" class="sb${m.dateFormat === "short" ? " on" : ""}" data-dw-mod-val="dateFormat:short">27.12.2026</button>` +
                `</div>`
            ) +
            spRow(
              "🎵",
              "#a78bfa",
              "Thanh nhạc & Tự ẩn khi dừng",
              "Đầy đủ · Gọn (chỉ tên bài) · Tự ẩn khi không phát nhạc",
              `<div class="sp-seg">` +
                `<button type="button" class="sb${m.musicStyle === "full" ? " on" : ""}" data-dw-mod-val="musicStyle:full">Đầy đủ</button>` +
                `<button type="button" class="sb${m.musicStyle === "compact" ? " on" : ""}" data-dw-mod-val="musicStyle:compact">Gọn</button>` +
                `<button type="button" class="sb${m.musicStyle === "auto-hide" ? " on" : ""}" data-dw-mod-val="musicStyle:auto-hide">Tự ẩn</button>` +
                `</div>`
            )
          );
        })() +
        `</section>` +
        `<section class="sp-card"><h3>Hiển thị & Thông số hệ thống (Desktop)</h3>` +
        spTg(S, "desktopWidgetAvoidDock", "🛡️", "#38bdf8", "Tránh thanh Dock (chữ luôn nằm trên Dock)", "Tự chừa khoảng trống để tên bài hát & đồng hồ không bao giờ bị Dock che") +
        spTg(S, "desktopWidgetThemeBg", "🖼️", "#ff7ab6", "Nền tối mờ của theme", "Tắt để trong suốt, xuyên hình nền Windows") +
        spTg(S, "desktopWidgetShowMusic", "🎵", "#4ade80", "Hiện tên bài hát & thanh tiến độ") +
        spTg(S, "desktopWidgetShowSys", "📊", "#ff7070", "Hiện thẻ OSD CPU · GPU · RAM trên Desktop", "Đọc cảm biến thật CPU/GPU qua NVML, 0% CPU khi tắt (muốn hiện trên Dock thì bật ở tab Thanh Dock)") +
        (S.desktopWidgetShowSys
          ? (() => {
              const m = { ...DEFAULT_CLOCK_MODULES, ...(S.desktopWidgetModules || {}) };
              return spRow(
                "🌡️",
                "#ff7070",
                "Thành phần & Vị trí thẻ OSD",
                "Chọn hiển thị CPU / GPU / RAM và góc đặt trên Desktop",
                `<div class="sp-sws">` +
                  `<div class="sp-seg">` +
                  `<button type="button" class="sb${m.osdShowCpu ? " on" : ""}" data-dw-mod-tg="osdShowCpu">CPU</button>` +
                  `<button type="button" class="sb${m.osdShowGpu ? " on" : ""}" data-dw-mod-tg="osdShowGpu">GPU</button>` +
                  `<button type="button" class="sb${m.osdShowRam ? " on" : ""}" data-dw-mod-tg="osdShowRam">RAM</button>` +
                  `</div>` +
                  `<div class="sp-seg">` +
                  `<button type="button" class="sb${m.osdPosition === "top-right" ? " on" : ""}" data-dw-mod-val="osdPosition:top-right">↗</button>` +
                  `<button type="button" class="sb${m.osdPosition === "top-left" ? " on" : ""}" data-dw-mod-val="osdPosition:top-left">↖</button>` +
                  `<button type="button" class="sb${m.osdPosition === "bottom-right" ? " on" : ""}" data-dw-mod-val="osdPosition:bottom-right">↘</button>` +
                  `<button type="button" class="sb${m.osdPosition === "bottom-left" ? " on" : ""}" data-dw-mod-val="osdPosition:bottom-left">↙</button>` +
                  `</div>` +
                  `</div>`
              );
            })()
          : "") +
        `</section>`
      : `<section class="sp-card"><div class="sp-row"><span class="th">Bật công tắc phía trên để cấu hình 16 bố cục đồng hồ & sóng nhạc.</span></div></section>`)
  );
}
