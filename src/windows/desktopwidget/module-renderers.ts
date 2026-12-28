import type {
  MusicModulePos,
  MusicModuleStyle,
  VisualizerModulePos,
  VisualizerModuleStyle,
} from "../../core/state";

export interface VisualizerPresetMeta {
  id: VisualizerModuleStyle;
  name: string;
  desc: string;
  tag?: string;
}

export interface MusicPresetMeta {
  id: MusicModuleStyle;
  name: string;
  desc: string;
  tag?: string;
}

export const VISUALIZER_PRESETS: VisualizerPresetMeta[] = [
  { id: "theme", name: "Theo mẫu", desc: "Giữ đúng sóng nhạc gốc của từng bố cục", tag: "Mặc định" },
  { id: "bars", name: "Cột Bass Neon", desc: "Thanh equalizer bo tròn phát sáng sống động", tag: "Hot" },
  { id: "mirror", name: "Sóng Gương", desc: "Equalizer đối xứng 2 chiều cực mượt", tag: "Mới" },
  { id: "aurora", name: "Sóng Aurora", desc: "Đường sóng sin cực quang mềm mại" },
  { id: "ring", name: "Vòng Nhịp", desc: "Vòng tròn xung âm thanh lan tỏa ở giữa" },
  { id: "orb", name: "Quả Cầu Năng Lượng", desc: "Hào quang tròn phát tia theo nhịp bass", tag: "Mới" },
  { id: "ribbon", name: "Dải Lụa 3 Lớp", desc: "3 lớp sóng lụa uốn lượn chồng tầng" },
  { id: "dots", name: "Hạt Nhảy LED", desc: "Ma trận điểm LED bật nảy theo tần số", tag: "Mới" },
  { id: "corner", name: "Nhịp Tim ECG", desc: "Sóng xung nhọn sắc nét chạy dọc đáy" },
  { id: "stack", name: "Sọc Tần Số", desc: "Thanh dọc siêu mảnh phong cách phòng thu" },
  { id: "edge", name: "Sóng Cạnh Dọc", desc: "Dải sóng đứng chạy dọc mép trái" },
  { id: "off", name: "Tắt Sóng", desc: "Ẩn sóng nhạc để màn hình tối giản 100%" },
];

export const MUSIC_STYLE_PRESETS: MusicPresetMeta[] = [
  { id: "full", name: "Chuẩn theo mẫu", desc: "Hiển thị thanh nhạc mặc định của bố cục", tag: "Mặc định" },
  { id: "glass", name: "Liquid Glass Pill", desc: "Thẻ kính mờ kèm ảnh bìa, tên bài & thanh tiến độ", tag: "Hot" },
  { id: "vinyl", name: "Đĩa Than Xoay", desc: "Đĩa vinyl xoay mượt kèm ảnh bìa & kim đọc", tag: "Mới" },
  { id: "minimal", name: "Tối Giản Nổi", desc: "1 dòng thanh mảnh với cột nhịp mini & thanh chạy", tag: "Mới" },
  { id: "compact", name: "Gọn (Chỉ tên bài)", desc: "Ẩn thanh tiến độ, chỉ giữ tên bài hát gọn gàng" },
  { id: "auto-hide", name: "Tự Ẩn Khi Dừng", desc: "Tự động biến mất khi không phát nhạc" },
  { id: "off", name: "Ẩn Hoàn Toàn", desc: "Không hiển thị thanh nhạc trên Desktop" },
];

export interface ModularVisualizerOpts {
  W: number;
  H: number;
  t: number;
  energy: number;
  playing: boolean;
  bands: readonly number[];
  colA: string;
  colB: string;
  pos: VisualizerModulePos;
  bassScale: number;
  barWidthScale: number;
  safeTop: number;
  safeBottom: number;
  lowEndMode?: boolean;
}

export interface ModularMusicBarOpts {
  W: number;
  H: number;
  t: number;
  playing: boolean;
  title: string;
  artist: string;
  progress: number; // 0..1
  curTime: string;
  totTime: string;
  coverImg: HTMLImageElement | null;
  colA: string;
  colB: string;
  inkColor: string;
  muteColor: string;
  pos: MusicModulePos;
  textScale: number;
  safeTop: number;
  safeBottom: number;
  lowEndMode?: boolean;
}

export function isCanvasOverlayMusicStyle(style: MusicModuleStyle | undefined): boolean {
  return style === "glass" || style === "vinyl" || style === "minimal";
}

function roundRectPath(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rr = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + rr, y);
  g.arcTo(x + w, y, x + w, y + h, rr);
  g.arcTo(x + w, y + h, x, y + h, rr);
  g.arcTo(x, y + h, x, y, rr);
  g.arcTo(x, y, x + w, y, rr);
  g.closePath();
}

function sampleBand(bands: readonly number[], u: number, t: number, playing: boolean, energy: number): number {
  const n = bands.length;
  let live = 0;
  if (n > 0) {
    const f = Math.max(0, Math.min(n - 1, u * (n - 1)));
    const i0 = Math.floor(f);
    const i1 = Math.min(n - 1, i0 + 1);
    const frac = f - i0;
    live = bands[i0] * (1 - frac) + bands[i1] * frac;
  }
  const synth =
    (Math.sin(u * 12 + t * 2.4) * 0.45 +
      Math.sin(u * 27 - t * 3.1) * 0.35 +
      Math.cos(u * 43 + t * 1.9) * 0.2) *
      0.5 +
    0.5;
  const base = playing ? Math.max(live * 1.18, synth * Math.min(0.65, energy * 0.55)) : synth * 0.14;
  return Math.max(0.03, Math.min(1.4, base));
}

function sigWave(u: number, k: number, t: number): number {
  return (
    (Math.sin(u * 9 + t * 1.7 * k) * 0.5 +
      Math.sin(u * 23 - t * 2.3) * 0.3 +
      Math.sin(u * 41 + t * 3.1) * 0.2) *
    (0.42 + 0.58 * Math.abs(Math.sin(t * 0.9 + u * 3)))
  );
}

export function renderModularVisualizer(
  g: CanvasRenderingContext2D,
  style: VisualizerModuleStyle,
  opts: ModularVisualizerOpts
): void {
  if (style === "off" || style === "theme") return;
  const { W, H, t, energy, playing, bands, colA, colB, pos, bassScale, barWidthScale, safeTop, safeBottom, lowEndMode } = opts;
  if (W <= 0 || H <= 0) return;

  const effTop = safeTop;
  const effH = Math.max(120, H - safeTop - safeBottom);
  const anchorY =
    pos === "top"
      ? effTop + effH * 0.18
      : pos === "center"
        ? effTop + effH * 0.52
        : effTop + effH * 0.84;

  const makeGrad = (x0: number, y0: number, x1: number, y1: number) => {
    const l = g.createLinearGradient(x0, y0, x1, y1);
    l.addColorStop(0, colA);
    l.addColorStop(1, colB);
    return l;
  };

  g.save();
  g.lineCap = "round";
  g.lineJoin = "round";
  g.shadowBlur = lowEndMode ? 0 : 12;
  g.shadowColor = colA;

  const amp = Math.max(0.18, energy) * bassScale;

  if (style === "bars") {
    const count = Math.max(24, Math.min(64, Math.round(W / (26 / Math.sqrt(barWidthScale)))));
    const totalW = W * 0.72;
    const x0 = (W - totalW) / 2;
    const step = totalW / count;
    const bw = Math.max(2.5, Math.min(step * 0.72, step * 0.56 * barWidthScale));
    const maxH = effH * 0.22 * bassScale;
    const baseLine = pos === "top" ? effTop + effH * 0.08 : pos === "center" ? effTop + effH * 0.62 : effTop + effH * 0.9;
    g.fillStyle = makeGrad(x0, baseLine, x0 + totalW, baseLine - maxH);
    for (let i = 0; i < count; i++) {
      const u = i / Math.max(1, count - 1);
      const env = 0.35 + 0.65 * Math.sin(Math.PI * u);
      const v = sampleBand(bands, u, t, playing, energy);
      const bh = Math.max(4, v * maxH * env);
      const bx = x0 + i * step + (step - bw) / 2;
      const by = pos === "top" ? baseLine : baseLine - bh;
      roundRectPath(g, bx, by, bw, bh, bw / 2);
      g.fill();
    }
  } else if (style === "mirror") {
    const count = Math.max(28, Math.min(72, Math.round(W / (24 / Math.sqrt(barWidthScale)))));
    const totalW = W * 0.76;
    const x0 = (W - totalW) / 2;
    const step = totalW / count;
    const bw = Math.max(2, Math.min(step * 0.68, step * 0.52 * barWidthScale));
    const maxH = effH * 0.14 * bassScale;
    const cy = anchorY;
    g.fillStyle = makeGrad(x0, cy, x0 + totalW, cy);
    for (let i = 0; i < count; i++) {
      const u = i / Math.max(1, count - 1);
      const symU = Math.abs(u - 0.5) * 2;
      const env = Math.pow(Math.sin(Math.PI * u), 0.7);
      const v = sampleBand(bands, symU, t, playing, energy);
      const hh = Math.max(3, v * maxH * env);
      const bx = x0 + i * step + (step - bw) / 2;
      roundRectPath(g, bx, cy - hh, bw, hh * 2, bw / 2);
      g.fill();
    }
  } else if (style === "dots") {
    const cols = Math.max(24, Math.min(56, Math.round(W / 30)));
    const rows = 9;
    const totalW = W * 0.72;
    const x0 = (W - totalW) / 2;
    const stepX = totalW / cols;
    const dotR = Math.max(1.8, Math.min(stepX * 0.28, 3.2 * Math.sqrt(barWidthScale)));
    const gapY = dotR * 3.1;
    const baseLine = pos === "top" ? effTop + effH * 0.28 : pos === "center" ? effTop + effH * 0.62 : effTop + effH * 0.9;
    const grad = makeGrad(x0, baseLine, x0 + totalW, baseLine);
    g.fillStyle = grad;
    for (let c = 0; c < cols; c++) {
      const u = c / Math.max(1, cols - 1);
      const env = 0.4 + 0.6 * Math.sin(Math.PI * u);
      const v = sampleBand(bands, u, t, playing, energy) * bassScale * env;
      const lit = Math.max(1, Math.min(rows, Math.round(v * rows * 1.15)));
      const cx = x0 + c * stepX + stepX / 2;
      for (let r = 0; r < lit; r++) {
        g.globalAlpha = 0.45 + (r / rows) * 0.55;
        g.beginPath();
        g.arc(cx, baseLine - r * gapY, dotR, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.globalAlpha = 1;
  } else if (style === "orb") {
    const cx = W / 2;
    const cy = pos === "top" ? effTop + effH * 0.28 : pos === "bottom" ? effTop + effH * 0.66 : effTop + effH * 0.48;
    const baseR = Math.min(W, effH) * 0.21;
    const rays = 72;
    const maxRay = baseR * 0.42 * bassScale;
    g.strokeStyle = makeGrad(cx - baseR, cy - baseR, cx + baseR, cy + baseR);
    g.lineWidth = Math.max(1.6, 2.4 * barWidthScale);

    // Inner glowing ring
    g.globalAlpha = 0.45;
    g.beginPath();
    g.arc(cx, cy, baseR * (0.94 + Math.min(0.08, amp * 0.04)), 0, Math.PI * 2);
    g.stroke();

    // Radial spectrum rays
    g.globalAlpha = 0.92;
    for (let i = 0; i < rays; i++) {
      const u = i / rays;
      const ang = u * Math.PI * 2 - Math.PI / 2;
      const symU = Math.abs(((u * 2) % 2) - 1);
      const v = sampleBand(bands, symU, t, playing, energy);
      const r0 = baseR;
      const r1 = baseR + Math.max(4, v * maxRay);
      g.beginPath();
      g.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
      g.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
      g.stroke();
    }
    g.globalAlpha = 1;
  } else if (style === "aurora") {
    const y = pos === "bottom" ? effTop + effH * 0.74 : anchorY;
    const A = effH * 0.1 * amp;
    g.lineWidth = 1.8 * barWidthScale;
    g.strokeStyle = makeGrad(0, y, W, y);
    g.beginPath();
    const n = 220;
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const py = y + sigWave(u, 1, t) * A * Math.sin(Math.PI * u);
      if (i) g.lineTo(u * W, py);
      else g.moveTo(u * W, py);
    }
    g.stroke();
  } else if (style === "ring") {
    const cx = W / 2;
    const cy = pos === "top" ? effTop + effH * 0.3 : pos === "bottom" ? effTop + effH * 0.64 : effTop + effH * 0.48;
    const r = Math.min(W, effH) * 0.29;
    const A = r * 0.14 * amp;
    g.lineWidth = 1.8 * barWidthScale;
    g.strokeStyle = makeGrad(cx - r, cy, cx + r, cy);
    g.beginPath();
    for (let i = 0; i <= 220; i++) {
      const a = (i / 220) * Math.PI * 2;
      const s =
        Math.sin(a * 6 + t * 1.5) * 0.5 +
        Math.sin(a * 13 - t * 2) * 0.3 +
        Math.sin(a * 23 + t * 3) * 0.2;
      const rr = r + s * A;
      const x = cx + Math.cos(a - Math.PI / 2) * rr;
      const y = cy + Math.sin(a - Math.PI / 2) * rr;
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.closePath();
    g.stroke();
  } else if (style === "corner") {
    const y = anchorY;
    g.lineWidth = 1.7 * barWidthScale;
    g.strokeStyle = makeGrad(0, y, W, y);
    g.beginPath();
    const n = 320;
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const s = sigWave(u * 1.6, 1, t);
      const py = y - Math.pow(Math.abs(s), 3) * Math.sign(s) * effH * 0.095 * amp;
      if (i) g.lineTo(u * W, py);
      else g.moveTo(u * W, py);
    }
    g.stroke();
  } else if (style === "stack") {
    const x0 = W * 0.52;
    const x1 = W * 0.94;
    const cy = pos === "top" ? effTop + effH * 0.22 : pos === "bottom" ? effTop + effH * 0.78 : effTop + effH * 0.45;
    g.lineWidth = Math.max(1, 1.3 * barWidthScale);
    g.strokeStyle = makeGrad(x0, 0, x1, 0);
    g.beginPath();
    const step = Math.max(5, Math.round(7 * Math.sqrt(barWidthScale)));
    for (let x = x0; x <= x1; x += step) {
      const u = (x - x0) / Math.max(1, x1 - x0);
      const h = (0.05 + Math.abs(sigWave(u, 1, t))) * effH * 0.18 * amp * Math.sin(Math.PI * u) + 2;
      g.moveTo(x, cy - h);
      g.lineTo(x, cy + h);
    }
    g.stroke();
  } else if (style === "ribbon") {
    const y = pos === "bottom" ? effTop + effH * 0.76 : anchorY;
    g.lineWidth = 1.6 * barWidthScale;
    for (let k = 0; k < 3; k++) {
      g.globalAlpha = 1 - k * 0.3;
      g.strokeStyle = makeGrad(0, y, W, y);
      g.beginPath();
      const n = 220;
      for (let i = 0; i <= n; i++) {
        const u = i / n;
        const py = y + sigWave(u + k * 0.17, 1 + k * 0.2, t) * effH * 0.11 * amp * Math.sin(Math.PI * u);
        if (i) g.lineTo(u * W, py);
        else g.moveTo(u * W, py);
      }
      g.stroke();
    }
    g.globalAlpha = 1;
  } else if (style === "edge") {
    const x = W * 0.08;
    const A = W * 0.045 * amp;
    g.lineWidth = 1.7 * barWidthScale;
    g.strokeStyle = makeGrad(x, effTop, x, effTop + effH);
    g.beginPath();
    const n = 220;
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const px = x + sigWave(u, 1, t) * A * Math.sin(Math.PI * u);
      const py = effTop + u * effH;
      if (i) g.lineTo(px, py);
      else g.moveTo(px, py);
    }
    g.stroke();
  }

  g.restore();
}

function truncateText(g: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (!text) return "";
  if (g.measureText(text).width <= maxWidth) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (g.measureText(text.slice(0, mid) + "…").width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? text.slice(0, lo) + "…" : "…";
}

export function renderModularMusicBar(
  g: CanvasRenderingContext2D,
  style: MusicModuleStyle,
  opts: ModularMusicBarOpts
): void {
  if (!isCanvasOverlayMusicStyle(style)) return;
  const { W, H, t, playing, title, artist, progress, curTime, totTime, coverImg, colA, colB, inkColor, muteColor, pos, textScale, safeTop, safeBottom, lowEndMode } = opts;
  if (W <= 0 || H <= 0) return;

  const effTop = safeTop;
  const effH = Math.max(120, H - safeTop - safeBottom);
  const sc = Math.max(0.7, Math.min(1.35, textScale * Math.min(1, W / 1100)));
  const cleanTitle = title || "Chưa có nhạc đang phát";
  const cleanArtist = artist || (playing ? "Đang phát" : "Mở YouTube hoặc Spotify");

  g.save();
  g.textBaseline = "middle";

  if (style === "glass") {
    const cardW = Math.min(W * 0.82, Math.round(410 * sc));
    const cardH = Math.round(74 * sc);
    const padX = Math.round(14 * sc);
    const marginX = Math.round(28 * sc);
    const marginY = Math.round(24 * sc);

    let x = (W - cardW) / 2;
    let y = effTop + effH - cardH - marginY;
    if (pos === "top") {
      y = effTop + marginY;
    } else if (pos === "bottom-left") {
      x = marginX;
    } else if (pos === "bottom-right") {
      x = W - cardW - marginX;
    }

    // Glass pill backdrop
    g.shadowBlur = lowEndMode ? 0 : 22;
    g.shadowColor = "rgba(0,0,0,0.42)";
    roundRectPath(g, x, y, cardW, cardH, cardH / 2);
    const bgGrad = g.createLinearGradient(x, y, x + cardW, y + cardH);
    bgGrad.addColorStop(0, "rgba(12, 18, 30, 0.72)");
    bgGrad.addColorStop(1, "rgba(20, 28, 46, 0.62)");
    g.fillStyle = bgGrad;
    g.fill();
    g.shadowBlur = 0;

    // Subtle iridescent rim
    const rimGrad = g.createLinearGradient(x, y, x + cardW, y);
    rimGrad.addColorStop(0, colA);
    rimGrad.addColorStop(0.5, "rgba(255,255,255,0.22)");
    rimGrad.addColorStop(1, colB);
    g.strokeStyle = rimGrad;
    g.lineWidth = 1.2;
    g.stroke();

    // Album art circle
    const artR = Math.round(24 * sc);
    const artCx = x + padX + artR;
    const artCy = y + cardH / 2;
    g.save();
    g.beginPath();
    g.arc(artCx, artCy, artR, 0, Math.PI * 2);
    g.clip();
    if (coverImg && coverImg.complete && coverImg.naturalWidth > 0) {
      const iw = coverImg.naturalWidth;
      const ih = coverImg.naturalHeight;
      const s = Math.max((artR * 2) / iw, (artR * 2) / ih);
      g.drawImage(coverImg, artCx - (iw * s) / 2, artCy - (ih * s) / 2, iw * s, ih * s);
    } else {
      const ag = g.createLinearGradient(artCx - artR, artCy - artR, artCx + artR, artCy + artR);
      ag.addColorStop(0, colA);
      ag.addColorStop(1, colB);
      g.fillStyle = ag;
      g.fillRect(artCx - artR, artCy - artR, artR * 2, artR * 2);
      g.fillStyle = "rgba(255,255,255,0.92)";
      g.font = `600 ${Math.round(16 * sc)}px "Segoe UI", sans-serif`;
      g.textAlign = "center";
      g.fillText("♫", artCx, artCy + 1);
    }
    g.restore();

    // Text + progress area
    const textX = artCx + artR + Math.round(14 * sc);
    const textMaxW = x + cardW - textX - Math.round(22 * sc);
    g.textAlign = "left";
    g.fillStyle = "#f4f8ff";
    g.font = `600 ${Math.round(13.5 * sc)}px "Be Vietnam Pro", "Segoe UI", sans-serif`;
    g.fillText(truncateText(g, cleanTitle, textMaxW), textX, y + cardH * 0.31);

    g.fillStyle = "rgba(218, 232, 250, 0.76)";
    g.font = `400 ${Math.round(11 * sc)}px "Be Vietnam Pro", "Segoe UI", sans-serif`;
    const timeStr = totTime && totTime !== "0:00" ? `${curTime} / ${totTime}` : "";
    const timeW = timeStr ? g.measureText(timeStr).width + 10 : 0;
    g.fillText(truncateText(g, cleanArtist, Math.max(40, textMaxW - timeW)), textX, y + cardH * 0.56);
    if (timeStr) {
      g.textAlign = "right";
      g.fillStyle = "rgba(200, 220, 245, 0.64)";
      g.fillText(timeStr, x + cardW - Math.round(20 * sc), y + cardH * 0.56);
    }

    // Progress bar
    const barY = y + cardH * 0.77;
    const barH = Math.max(3, Math.round(3.5 * sc));
    roundRectPath(g, textX, barY, textMaxW, barH, barH / 2);
    g.fillStyle = "rgba(255,255,255,0.16)";
    g.fill();

    const pct = Math.max(0.04, Math.min(1, progress > 0 ? progress : playing ? (t * 0.04) % 1 : 0.06));
    const pgGrad = g.createLinearGradient(textX, barY, textX + textMaxW, barY);
    pgGrad.addColorStop(0, colA);
    pgGrad.addColorStop(1, colB);
    roundRectPath(g, textX, barY, textMaxW * pct, barH, barH / 2);
    g.fillStyle = pgGrad;
    g.fill();
  } else if (style === "vinyl") {
    const discR = Math.round(36 * sc);
    const cardW = Math.min(W * 0.82, Math.round(360 * sc));
    const cardH = discR * 2;
    const marginX = Math.round(32 * sc);
    const marginY = Math.round(26 * sc);

    let x = (W - cardW) / 2;
    let y = effTop + effH - cardH - marginY;
    if (pos === "top") y = effTop + marginY;
    else if (pos === "bottom-left") x = marginX;
    else if (pos === "bottom-right") x = W - cardW - marginX;

    const cx = x + discR;
    const cy = y + discR;

    // Floating dark pill behind text
    const pillX = cx;
    const pillW = cardW - discR;
    const pillH = Math.round(54 * sc);
    const pillY = cy - pillH / 2;
    roundRectPath(g, pillX, pillY, pillW, pillH, Math.round(14 * sc));
    g.fillStyle = "rgba(10, 14, 24, 0.68)";
    g.fill();
    g.strokeStyle = "rgba(255,255,255,0.14)";
    g.lineWidth = 1;
    g.stroke();

    // Spinning vinyl disc
    g.save();
    g.translate(cx, cy);
    if (playing) g.rotate((t * 1.15) % (Math.PI * 2));
    g.shadowBlur = lowEndMode ? 0 : 16;
    g.shadowColor = "rgba(0,0,0,0.55)";
    g.beginPath();
    g.arc(0, 0, discR, 0, Math.PI * 2);
    g.fillStyle = "#11131a";
    g.fill();
    g.shadowBlur = 0;

    // Vinyl grooves
    g.strokeStyle = "rgba(255,255,255,0.09)";
    g.lineWidth = 1;
    for (let r = discR * 0.56; r < discR * 0.92; r += discR * 0.11) {
      g.beginPath();
      g.arc(0, 0, r, 0, Math.PI * 2);
      g.stroke();
    }

    // Center cover label
    const lblR = discR * 0.44;
    g.beginPath();
    g.arc(0, 0, lblR, 0, Math.PI * 2);
    g.clip();
    if (coverImg && coverImg.complete && coverImg.naturalWidth > 0) {
      const iw = coverImg.naturalWidth;
      const ih = coverImg.naturalHeight;
      const s = Math.max((lblR * 2) / iw, (lblR * 2) / ih);
      g.drawImage(coverImg, -(iw * s) / 2, -(ih * s) / 2, iw * s, ih * s);
    } else {
      const lg = g.createLinearGradient(-lblR, -lblR, lblR, lblR);
      lg.addColorStop(0, colA);
      lg.addColorStop(1, colB);
      g.fillStyle = lg;
      g.fillRect(-lblR, -lblR, lblR * 2, lblR * 2);
    }
    // Center spindle hole
    g.beginPath();
    g.arc(0, 0, discR * 0.08, 0, Math.PI * 2);
    g.fillStyle = "#0b0d12";
    g.fill();
    g.restore();

    // Accent ring around vinyl
    g.beginPath();
    g.arc(cx, cy, discR, 0, Math.PI * 2);
    g.strokeStyle = colA;
    g.globalAlpha = 0.55;
    g.lineWidth = 1.4;
    g.stroke();
    g.globalAlpha = 1;

    // Track info
    const textX = cx + discR + Math.round(14 * sc);
    const textMaxW = pillX + pillW - textX - Math.round(16 * sc);
    g.textAlign = "left";
    g.fillStyle = "#f4f8ff";
    g.font = `600 ${Math.round(13 * sc)}px "Be Vietnam Pro", "Segoe UI", sans-serif`;
    g.fillText(truncateText(g, cleanTitle, textMaxW), textX, pillY + pillH * 0.34);

    g.fillStyle = "rgba(218, 232, 250, 0.75)";
    g.font = `400 ${Math.round(10.5 * sc)}px "Be Vietnam Pro", "Segoe UI", sans-serif`;
    g.fillText(truncateText(g, cleanArtist, textMaxW), textX, pillY + pillH * 0.64);

    const barY = pillY + pillH - Math.round(7 * sc);
    roundRectPath(g, textX, barY, textMaxW, 2.5, 2);
    g.fillStyle = "rgba(255,255,255,0.16)";
    g.fill();
    const pct = Math.max(0.05, Math.min(1, progress > 0 ? progress : playing ? (t * 0.04) % 1 : 0.08));
    const pgGrad = g.createLinearGradient(textX, barY, textX + textMaxW, barY);
    pgGrad.addColorStop(0, colA);
    pgGrad.addColorStop(1, colB);
    roundRectPath(g, textX, barY, textMaxW * pct, 2.5, 2);
    g.fillStyle = pgGrad;
    g.fill();
  } else if (style === "minimal") {
    const label = artist ? `${cleanTitle}  ·  ${cleanArtist}` : cleanTitle;
    const fontSize = Math.round(13.5 * sc);
    g.font = `500 ${fontSize}px "Be Vietnam Pro", "Segoe UI", sans-serif`;
    const maxW = Math.min(W * 0.72, Math.round(480 * sc));
    const drawn = truncateText(g, label, maxW);
    const tw = g.measureText(drawn).width;
    const marginX = Math.round(32 * sc);
    const marginY = Math.round(28 * sc);

    let y = effTop + effH - marginY;
    if (pos === "top") y = effTop + marginY + 6;
    let x = W / 2;
    let align: CanvasTextAlign = "center";
    if (pos === "bottom-left") {
      x = marginX + 20;
      align = "left";
    } else if (pos === "bottom-right") {
      x = W - marginX;
      align = "right";
    }

    // Mini 3-bar animated equalizer beside title
    const eqX = align === "center" ? x - tw / 2 - 18 : align === "left" ? x - 18 : x - tw - 18;
    const eqGrad = g.createLinearGradient(eqX, y - 6, eqX + 12, y + 6);
    eqGrad.addColorStop(0, colA);
    eqGrad.addColorStop(1, colB);
    g.fillStyle = eqGrad;
    for (let i = 0; i < 3; i++) {
      const h = playing ? 4 + Math.abs(Math.sin(t * 5.2 + i * 1.6)) * 9 : 4;
      roundRectPath(g, eqX + i * 4.5, y - h / 2, 2.6, h, 1.3);
      g.fill();
    }

    g.textAlign = align;
    g.shadowBlur = lowEndMode ? 0 : 8;
    g.shadowColor = "rgba(0,0,0,0.5)";
    g.fillStyle = inkColor || "#eafcff";
    g.fillText(drawn, x, y);
    g.shadowBlur = 0;

    // Hairline progress underline
    const lineX = align === "center" ? x - tw / 2 : align === "left" ? x : x - tw;
    const lineY = y + Math.round(11 * sc);
    g.fillStyle = muteColor || "rgba(255,255,255,0.22)";
    g.globalAlpha = 0.25;
    g.fillRect(lineX, lineY, tw, 1.8);
    g.globalAlpha = 1;
    const pct = Math.max(0.06, Math.min(1, progress > 0 ? progress : playing ? (t * 0.04) % 1 : 0.1));
    const pgGrad = g.createLinearGradient(lineX, lineY, lineX + tw, lineY);
    pgGrad.addColorStop(0, colA);
    pgGrad.addColorStop(1, colB);
    g.fillStyle = pgGrad;
    g.fillRect(lineX, lineY, tw * pct, 2);
  }

  g.restore();
}
