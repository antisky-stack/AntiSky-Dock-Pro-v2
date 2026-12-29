import {
  loadAppState,
  ocrImageBase64,
  safeEmit,
  safeInvoke,
  safeListen,
  setClipboardText,
} from "../../core/tauri-bridge";
import type { DockSettings } from "../../core/state";

const bgImg = document.querySelector<HTMLImageElement>("#snip-bg")!;
const canvas = document.querySelector<HTMLCanvasElement>("#snip-canvas")!;
const ctx = canvas.getContext("2d")!;
const dimTip = document.querySelector<HTMLElement>("#snip-dim")!;
const sizeBadge = document.querySelector<HTMLElement>("#snip-size")!;
const bar = document.querySelector<HTMLElement>("#snip-bar")!;
const aiPanel = document.querySelector<HTMLElement>("#snip-ai-panel")!;
const aiTitle = document.querySelector<HTMLElement>("#sn-ai-title")!;
const aiBody = document.querySelector<HTMLElement>("#sn-ai-body")!;
const aiInput = document.querySelector<HTMLInputElement>("#sn-ai-q")!;
const aiCopyBtn = document.querySelector<HTMLButtonElement>("#sn-ai-copy")!;
const trCard = document.querySelector<HTMLElement>("#snip-tr-card")!;
const trBody = document.querySelector<HTMLElement>("#tr-body")!;
const trModelEl = document.querySelector<HTMLElement>("#tr-model")!;
const trInput = document.querySelector<HTMLInputElement>("#tr-q")!;
const trCopyBtn = document.querySelector<HTMLButtonElement>("#tr-copy")!;
const trSpeakBtn = document.querySelector<HTMLButtonElement>("#tr-speak")!;
const trDragHandle = document.querySelector<HTMLElement>("#tr-drag-handle")!;

let geminiApiKey = "";
let geminiModel = "gemini-2.5-flash";
let lastCroppedB64 = "";
let lastAiText = "";
let aiBusy = false;

async function refreshGeminiConfig(): Promise<void> {
  const saved = await loadAppState();
  const s = saved?.settings;
  if (s?.geminiApiKey) geminiApiKey = s.geminiApiKey.trim();
  if (s?.geminiModel) geminiModel = s.geminiModel.trim();
}
void refreshGeminiConfig();
void safeListen<DockSettings>("settings:sync", (s) => {
  if (s.geminiApiKey !== undefined) geminiApiKey = (s.geminiApiKey || "").trim();
  if (s.geminiModel) geminiModel = s.geminiModel.trim();
});

type Tool = "select" | "pen" | "arrow" | "rect";
interface Shape {
  tool: "pen" | "arrow" | "rect";
  color: string;
  pts: Array<{ x: number; y: number }>;
}

let overlayMode: "snip" | "picker" | "translate" = "snip";
let tool: Tool = "select";
let color = "#ef4444";
let sel: { x: number; y: number; w: number; h: number } | null = null;
let draggingSel = false;
let trCardDragging = false;
let trCardDragOff = { x: 0, y: 0 };
let drawingShape: Shape | null = null;
let startX = 0;
let startY = 0;
let shapes: Shape[] = [];
let pickX = -1;
let pickY = -1;
let offCanvas: HTMLCanvasElement | null = null;
let offCtx: CanvasRenderingContext2D | null = null;

function prepareOffscreen(): void {
  if (!bgImg.naturalWidth || !bgImg.naturalHeight) return;
  if (!offCanvas) {
    offCanvas = document.createElement("canvas");
    offCtx = offCanvas.getContext("2d", { willReadFrequently: true });
  }
  offCanvas.width = bgImg.naturalWidth;
  offCanvas.height = bgImg.naturalHeight;
  offCtx?.drawImage(bgImg, 0, 0);
}

function samplePixel(cx: number, cy: number): { r: number; g: number; b: number; hex: string; rgb: string } {
  if (!offCtx || !offCanvas || !window.innerWidth || !window.innerHeight) {
    return { r: 0, g: 0, b: 0, hex: "#000000", rgb: "rgb(0, 0, 0)" };
  }
  const sx = Math.max(0, Math.min(offCanvas.width - 1, Math.round((cx / window.innerWidth) * offCanvas.width)));
  const sy = Math.max(0, Math.min(offCanvas.height - 1, Math.round((cy / window.innerHeight) * offCanvas.height)));
  const d = offCtx.getImageData(sx, sy, 1, 1).data;
  const r = d[0], g = d[1], b = d[2];
  const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
  return { r, g, b, hex, rgb: `rgb(${r}, ${g}, ${b})` };
}

function drawPickerLoupe(): void {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (pickX < 0 || pickY < 0 || !offCanvas) return;

  const sample = samplePixel(pickX, pickY);
  const radius = 58;
  const zoom = 8;
  const cx = pickX + radius + 24 < canvas.width ? pickX + radius + 24 : pickX - radius - 24;
  const cy = pickY - radius - 24 > 10 ? pickY - radius - 24 : pickY + radius + 24;

  ctx.save();
  // Circular zoomed pixel preview
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();

  const sx = (pickX / window.innerWidth) * offCanvas.width;
  const sy = (pickY / window.innerHeight) * offCanvas.height;
  const srcSpan = (radius * 2) / zoom;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(
    offCanvas,
    sx - srcSpan / 2,
    sy - srcSpan / 2,
    srcSpan,
    srcSpan,
    cx - radius,
    cy - radius,
    radius * 2,
    radius * 2
  );

  // Center pixel reticle
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(cx - zoom / 2, cy - zoom / 2, zoom, zoom);
  ctx.strokeStyle = "#000000";
  ctx.lineWidth = 1;
  ctx.strokeRect(cx - zoom / 2 - 1, cy - zoom / 2 - 1, zoom + 2, zoom + 2);
  ctx.restore();

  // Outer ring colored with picked pixel
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.lineWidth = 4;
  ctx.strokeStyle = sample.hex;
  ctx.stroke();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = "rgba(255,255,255,0.85)";
  ctx.stroke();

  // Pill label below loupe
  const label = `${sample.hex}  ·  ${sample.rgb}`;
  ctx.font = '600 11.5px "Segoe UI", system-ui, sans-serif';
  const tw = ctx.measureText(label).width;
  const bw = tw + 28;
  const bh = 26;
  const bx = Math.max(8, Math.min(canvas.width - bw - 8, cx - bw / 2));
  const by = cy + radius + 8 + bh < canvas.height ? cy + radius + 8 : cy - radius - bh - 8;
  ctx.fillStyle = "rgba(16, 20, 28, 0.92)";
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, 8);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.22)";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = sample.hex;
  ctx.beginPath();
  ctx.arc(bx + 12, by + bh / 2, 5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#f8fafc";
  ctx.textBaseline = "middle";
  ctx.fillText(label, bx + 22, by + bh / 2);
  ctx.restore();
}

function resizeCanvas(): void {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  redraw();
}

function drawArrow(c: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number): void {
  const head = 13;
  const ang = Math.atan2(y2 - y1, x2 - x1);
  c.beginPath();
  c.moveTo(x1, y1);
  c.lineTo(x2, y2);
  c.stroke();
  c.beginPath();
  c.moveTo(x2, y2);
  c.lineTo(x2 - head * Math.cos(ang - Math.PI / 6), y2 - head * Math.sin(ang - Math.PI / 6));
  c.lineTo(x2 - head * Math.cos(ang + Math.PI / 6), y2 - head * Math.sin(ang + Math.PI / 6));
  c.closePath();
  c.fill();
}

function drawShapes(c: CanvasRenderingContext2D, offsetX = 0, offsetY = 0, scaleX = 1, scaleY = 1): void {
  const all = drawingShape ? [...shapes, drawingShape] : shapes;
  for (const s of all) {
    if (s.pts.length < 2) continue;
    c.save();
    c.strokeStyle = s.color;
    c.fillStyle = s.color;
    c.lineWidth = 3 * ((scaleX + scaleY) / 2);
    c.lineCap = "round";
    c.lineJoin = "round";
    if (s.tool === "pen") {
      c.beginPath();
      c.moveTo((s.pts[0].x - offsetX) * scaleX, (s.pts[0].y - offsetY) * scaleY);
      for (let i = 1; i < s.pts.length; i++) {
        c.lineTo((s.pts[i].x - offsetX) * scaleX, (s.pts[i].y - offsetY) * scaleY);
      }
      c.stroke();
    } else if (s.tool === "rect") {
      const a = s.pts[0];
      const b = s.pts[s.pts.length - 1];
      c.strokeRect(
        (Math.min(a.x, b.x) - offsetX) * scaleX,
        (Math.min(a.y, b.y) - offsetY) * scaleY,
        Math.abs(b.x - a.x) * scaleX,
        Math.abs(b.y - a.y) * scaleY
      );
    } else if (s.tool === "arrow") {
      const a = s.pts[0];
      const b = s.pts[s.pts.length - 1];
      drawArrow(
        c,
        (a.x - offsetX) * scaleX,
        (a.y - offsetY) * scaleY,
        (b.x - offsetX) * scaleX,
        (b.y - offsetY) * scaleY
      );
    }
    c.restore();
  }
}

function positionToolbar(): void {
  if (!sel || sel.w < 8 || sel.h < 8) {
    bar.style.display = "none";
    sizeBadge.style.display = "none";
    return;
  }
  sizeBadge.style.display = "block";
  sizeBadge.textContent = `${Math.round(sel.w)} × ${Math.round(sel.h)}`;
  sizeBadge.style.left = `${Math.max(6, sel.x)}px`;
  sizeBadge.style.top = `${Math.max(6, sel.y - 26)}px`;

  bar.style.display = "flex";
  const bw = bar.offsetWidth || 380;
  const bh = bar.offsetHeight || 40;
  const left = Math.max(8, Math.min(window.innerWidth - bw - 8, sel.x + sel.w - bw));
  const top =
    sel.y + sel.h + bh + 12 < window.innerHeight
      ? sel.y + sel.h + 8
      : Math.max(8, sel.y - bh - 8);
  bar.style.left = `${left}px`;
  bar.style.top = `${top}px`;
}

function redraw(): void {
  if (overlayMode === "picker") {
    drawPickerLoupe();
    return;
  }
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = overlayMode === "translate" ? "rgba(4, 10, 18, 0.36)" : "rgba(0, 0, 0, 0.45)";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (sel && sel.w > 2 && sel.h > 2) {
    ctx.clearRect(sel.x, sel.y, sel.w, sel.h);
    if (overlayMode === "translate") {
      // Sleek gaming HUD corner brackets + glowing cyan/emerald border
      ctx.save();
      ctx.strokeStyle = "rgba(56, 232, 198, 0.85)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(sel.x + 0.5, sel.y + 0.5, sel.w - 1, sel.h - 1);
      const cl = Math.min(18, Math.max(8, Math.min(sel.w, sel.h) * 0.25));
      ctx.strokeStyle = "#7efce4";
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      const x1 = sel.x, y1 = sel.y, x2 = sel.x + sel.w, y2 = sel.y + sel.h;
      ctx.beginPath();
      ctx.moveTo(x1, y1 + cl); ctx.lineTo(x1, y1); ctx.lineTo(x1 + cl, y1);
      ctx.moveTo(x2 - cl, y1); ctx.lineTo(x2, y1); ctx.lineTo(x2, y1 + cl);
      ctx.moveTo(x1, y2 - cl); ctx.lineTo(x1, y2); ctx.lineTo(x1 + cl, y2);
      ctx.moveTo(x2 - cl, y2); ctx.lineTo(x2, y2); ctx.lineTo(x2, y2 - cl);
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.strokeStyle = "#4fc0ff";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(sel.x + 0.5, sel.y + 0.5, sel.w - 1, sel.h - 1);
    }
  }
  drawShapes(ctx);
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderFormattedTranslation(raw: string): string {
  const lines = raw.trim().split(/\r?\n/);
  const out: string[] = [];
  let inList = false;
  const inlineFmt = (line: string) =>
    escapeHtml(line)
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/`([^`]+)`/g, "<strong>$1</strong>");
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (inList) {
        out.push("</ul>");
        inList = false;
      }
      continue;
    }
    const bullet = trimmed.match(/^[-*•]\s+(.*)$/);
    if (bullet) {
      if (!inList) {
        out.push("<ul>");
        inList = true;
      }
      out.push(`<li>${inlineFmt(bullet[1])}</li>`);
    } else {
      if (inList) {
        out.push("</ul>");
        inList = false;
      }
      out.push(`<p>${inlineFmt(trimmed)}</p>`);
    }
  }
  if (inList) out.push("</ul>");
  return out.join("") || `<p>${escapeHtml(raw)}</p>`;
}

function stopSpeech(): void {
  try {
    window.speechSynthesis?.cancel();
  } catch {
    // ignore
  }
  if (trSpeakBtn) trSpeakBtn.textContent = "🔊";
}

function closeSnip(): void {
  stopSpeech();
  sel = null;
  shapes = [];
  drawingShape = null;
  tool = "select";
  lastCroppedB64 = "";
  lastAiText = "";
  aiBusy = false;
  bar.style.display = "none";
  aiPanel.style.display = "none";
  trCard.style.display = "none";
  sizeBadge.style.display = "none";
  bgImg.removeAttribute("src");
  void safeInvoke("clear_latest_screenshot");
  void safeInvoke("hide_window", { label: "snip" });
}

function positionTrCard(): void {
  trCard.style.display = "flex";
  const pw = trCard.offsetWidth || 460;
  const ph = trCard.offsetHeight || 220;
  let left = Math.round((window.innerWidth - pw) / 2);
  let top = Math.round((window.innerHeight - ph) / 2);
  if (sel) {
    if (sel.y + sel.h + ph + 18 < window.innerHeight) {
      left = Math.max(12, Math.min(window.innerWidth - pw - 12, sel.x));
      top = sel.y + sel.h + 12;
    } else if (sel.y - ph - 18 > 10) {
      left = Math.max(12, Math.min(window.innerWidth - pw - 12, sel.x));
      top = sel.y - ph - 12;
    } else if (sel.x + sel.w + pw + 18 < window.innerWidth) {
      left = sel.x + sel.w + 12;
      top = Math.max(12, Math.min(window.innerHeight - ph - 12, sel.y));
    } else if (sel.x - pw - 18 > 10) {
      left = sel.x - pw - 12;
      top = Math.max(12, Math.min(window.innerHeight - ph - 12, sel.y));
    }
  }
  trCard.style.left = `${left}px`;
  trCard.style.top = `${top}px`;
}

async function runGameTranslate(customQuestion?: string): Promise<void> {
  if (aiBusy) return;
  stopSpeech();
  if (!geminiApiKey) await refreshGeminiConfig();
  if (!lastCroppedB64) {
    const b64 = captureCroppedJpegBase64();
    if (!b64) return;
    lastCroppedB64 = b64;
  }

  trModelEl.textContent = geminiModel;
  positionTrCard();

  if (!geminiApiKey) {
    lastAiText = "";
    trBody.innerHTML =
      `<p><strong>Chưa cấu hình Gemini API Key.</strong></p>` +
      `<p>Vào <strong>Cài đặt → Gemini AI</strong> để dán API Key miễn phí từ Google AI Studio (chỉ mất 30 giây).</p>`;
    return;
  }

  const prompt = customQuestion?.trim()
    ? `Bạn là trợ lý chơi game người Việt. Trả lời ngắn gọn, dễ hiểu bằng tiếng Việt dựa trên ảnh chụp game đính kèm: ${customQuestion.trim()}`
    : "Bạn là trợ lý dịch game chuyên nghiệp sang Tiếng Việt. Đọc chính xác toàn bộ chữ trong vùng ảnh chụp game này (hội thoại, nhiệm vụ, mô tả kỹ năng, chỉ số trang bị, menu...) và dịch sang Tiếng Việt tự nhiên, súc tích, dễ hiểu cho game thủ. Giữ nguyên bố cục đoạn/gạch đầu dòng nếu có, in đậm tên kỹ năng/nhiệm vụ/vật phẩm quan trọng bằng **...**. Chỉ trả về bản dịch sạch đẹp, không giải thích thừa.";

  aiBusy = true;
  lastAiText = "";
  trBody.innerHTML =
    `<div class="tr-skel"><i style="width:92%"></i><i style="width:78%"></i><i style="width:60%"></i></div>` +
    `<p style="font-size:12px;color:#7efce4;margin-top:6px">⚡ Đang đọc chữ cục bộ (Windows OCR) & dịch…</p>`;
  try {
    // Fast text-first path: run offline Windows.Media.Ocr (~50ms) first so Gemini translates tiny text (~4x faster!)
    // Falls back seamlessly to Gemini Vision image upload for stylized game fonts or follow-up visual questions.
    let ocrText = "";
    if (!customQuestion) {
      const pngB64 = captureCroppedPngBase64();
      if (pngB64) {
        try {
          ocrText = (await ocrImageBase64(pngB64)).trim();
        } catch {
          ocrText = "";
        }
      }
    }
    const useTextOnly = !customQuestion && ocrText.length >= 3;
    trModelEl.textContent = useTextOnly ? `⚡ OCR + ${geminiModel}` : geminiModel;

    const parts: Array<Record<string, unknown>> = useTextOnly
      ? [
          {
            text:
              "Bạn là trợ lý dịch game chuyên nghiệp sang Tiếng Việt. Dịch đoạn chữ game sau sang Tiếng Việt tự nhiên, súc tích, dễ hiểu cho game thủ. Giữ nguyên bố cục đoạn/gạch đầu dòng nếu có, in đậm tên kỹ năng/nhiệm vụ/vật phẩm quan trọng bằng **...**. Chỉ trả về bản dịch sạch đẹp, không giải thích thừa:\n\n" +
              ocrText,
          },
        ]
      : [
          { text: prompt },
          { inline_data: { mime_type: "image/jpeg", data: lastCroppedB64 } },
        ];

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent?key=${encodeURIComponent(geminiApiKey)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: { temperature: 0.25, maxOutputTokens: 1200 },
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
    const reply: string =
      data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || "").join("")?.trim() ||
      "(Không nhận diện được chữ trong vùng chọn)";
    lastAiText = reply;
    trBody.innerHTML = renderFormattedTranslation(reply);
    positionTrCard();
  } catch (err) {
    trBody.innerHTML = `<p style="color:#fda4af">❌ Lỗi dịch (${escapeHtml(geminiModel)}): ${escapeHtml(err instanceof Error ? err.message : String(err))}</p>`;
  } finally {
    aiBusy = false;
  }
}

function positionAiPanel(): void {
  aiPanel.style.display = "flex";
  const pw = aiPanel.offsetWidth || 440;
  const ph = aiPanel.offsetHeight || 280;
  let left = Math.round((window.innerWidth - pw) / 2);
  let top = Math.round((window.innerHeight - ph) / 2);
  if (sel) {
    if (sel.x + sel.w + pw + 16 < window.innerWidth) {
      left = sel.x + sel.w + 12;
      top = Math.max(12, Math.min(window.innerHeight - ph - 12, sel.y));
    } else if (sel.x - pw - 16 > 0) {
      left = sel.x - pw - 12;
      top = Math.max(12, Math.min(window.innerHeight - ph - 12, sel.y));
    } else {
      left = Math.max(12, Math.min(window.innerWidth - pw - 12, sel.x));
      top = Math.max(12, Math.min(window.innerHeight - ph - 12, sel.y + sel.h + 52));
    }
  }
  aiPanel.style.left = `${left}px`;
  aiPanel.style.top = `${top}px`;
}

function captureCroppedPngBase64(): string | null {
  const raw = renderCroppedCanvas();
  if (!raw) return null;
  const url = raw.toDataURL("image/png");
  const comma = url.indexOf(",");
  return comma > 0 ? url.slice(comma + 1) : null;
}

async function runOfflineOcr(): Promise<void> {
  if (aiBusy) return;
  const pngB64 = captureCroppedPngBase64();
  if (!pngB64) return;
  aiTitle.textContent = "📝 Windows OCR (Ngoại tuyến · 0 API)";
  positionAiPanel();
  aiBusy = true;
  lastAiText = "";
  aiBody.textContent = "⚡ Đang nhận diện chữ cục bộ…";
  try {
    const text = (await ocrImageBase64(pngB64)).trim();
    if (!text) {
      aiBody.textContent = "Không nhận diện được chữ trong vùng chọn. Thử khoanh rộng hơn hoặc dùng 🌐 Dịch AI / 🤖 Hỏi AI.";
      return;
    }
    lastAiText = text;
    aiBody.textContent = text;
    void setClipboardText(text);
    aiCopyBtn.textContent = "✅ Đã copy";
    window.setTimeout(() => {
      aiCopyBtn.textContent = "📋 Copy";
    }, 1600);
  } catch (err) {
    aiBody.textContent = `❌ Lỗi Windows OCR: ${err instanceof Error ? err.message : String(err)}`;
  } finally {
    aiBusy = false;
  }
}

function captureCroppedJpegBase64(): string | null {
  const raw = renderCroppedCanvas();
  if (!raw) return null;
  const maxW = 1280;
  let target = raw;
  if (raw.width > maxW) {
    const scaled = document.createElement("canvas");
    scaled.width = maxW;
    scaled.height = Math.max(1, Math.round((raw.height * maxW) / raw.width));
    scaled.getContext("2d")!.drawImage(raw, 0, 0, scaled.width, scaled.height);
    target = scaled;
  }
  const url = target.toDataURL("image/jpeg", 0.88);
  const comma = url.indexOf(",");
  return comma > 0 ? url.slice(comma + 1) : null;
}

async function runGeminiVision(mode: "translate" | "explain", customQuestion?: string): Promise<void> {
  if (aiBusy) return;
  if (!geminiApiKey) await refreshGeminiConfig();
  if (!lastCroppedB64) {
    const b64 = captureCroppedJpegBase64();
    if (!b64) return;
    lastCroppedB64 = b64;
  }

  aiTitle.textContent =
    mode === "translate" ? `🌐 Dịch ảnh (${geminiModel})` : `🤖 Gemini Vision (${geminiModel})`;
  positionAiPanel();

  if (!geminiApiKey) {
    lastAiText = "";
    aiBody.textContent =
      "Chưa cấu hình Gemini API Key.\n\nVào Cài đặt → Gemini AI để dán API Key miễn phí từ Google AI Studio.";
    return;
  }

  const prompt = customQuestion?.trim()
    ? `Trả lời ngắn gọn, chính xác bằng tiếng Việt dựa trên hình ảnh đính kèm: ${customQuestion.trim()}`
    : mode === "translate"
      ? "Trích xuất và dịch toàn bộ chữ trong hình ảnh này sang tiếng Việt tự nhiên, giữ nguyên bố cục dễ đọc. Chỉ trả về bản dịch gọn gàng."
      : "Phân tích hình ảnh này bằng tiếng Việt ngắn gọn, đi thẳng vào trọng tâm: nếu là lỗi code hãy chỉ rõ nguyên nhân và cách sửa; nếu là văn bản/biểu đồ/UI hãy tóm tắt ý chính rõ ràng.";

  aiBusy = true;
  lastAiText = "";
  aiBody.textContent = "⏳ Đang gửi vùng ảnh cho Gemini phân tích…";
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent?key=${encodeURIComponent(geminiApiKey)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              { text: prompt },
              { inline_data: { mime_type: "image/jpeg", data: lastCroppedB64 } },
            ],
          },
        ],
        generationConfig: { temperature: 0.3, maxOutputTokens: 1200 },
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
    const reply: string =
      data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || "").join("")?.trim() ||
      "(Gemini không trả về nội dung)";
    lastAiText = reply;
    aiBody.textContent = reply;
    aiInput.focus();
  } catch (err) {
    aiBody.textContent = `❌ Lỗi gọi Gemini (${geminiModel}): ${err instanceof Error ? err.message : String(err)}`;
  } finally {
    aiBusy = false;
  }
}

function renderCroppedCanvas(): HTMLCanvasElement | null {
  if (!sel || sel.w < 4 || sel.h < 4 || !bgImg.naturalWidth) return null;
  const scaleX = bgImg.naturalWidth / window.innerWidth;
  const scaleY = bgImg.naturalHeight / window.innerHeight;
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(sel.w * scaleX));
  out.height = Math.max(1, Math.round(sel.h * scaleY));
  const oc = out.getContext("2d")!;
  oc.drawImage(
    bgImg,
    sel.x * scaleX,
    sel.y * scaleY,
    sel.w * scaleX,
    sel.h * scaleY,
    0,
    0,
    out.width,
    out.height
  );
  drawShapes(oc, sel.x, sel.y, scaleX, scaleY);
  return out;
}

async function copySelection(): Promise<void> {
  const out = renderCroppedCanvas();
  if (!out) return;
  const oc = out.getContext("2d")!;
  const imgData = oc.getImageData(0, 0, out.width, out.height);
  await safeInvoke("copy_screenshot_rgba", {
    width: out.width,
    height: out.height,
    rgba: Array.from(imgData.data),
  });
  closeSnip();
  void safeEmit("island:alert", {
    id: `snip_${Date.now()}`,
    title: "📸 Đã sao chép ảnh chụp",
    body: "Nhấn Ctrl+V để dán ngay vào Zalo / Discord",
    urgency: "info",
  });
}

async function saveSelection(): Promise<void> {
  const out = renderCroppedCanvas();
  if (!out) return;
  const blob = await new Promise<Blob | null>((res) => out.toBlob(res, "image/png"));
  if (!blob) return;
  const buf = new Uint8Array(await blob.arrayBuffer());
  const saved = await safeInvoke<string>("save_screenshot_png", { pngBytes: Array.from(buf) });
  closeSnip();
  void safeEmit("island:alert", {
    id: `snip_save_${Date.now()}`,
    title: "💾 Đã lưu ảnh chụp màn hình",
    body: saved || "Pictures\\Screenshots",
    urgency: "info",
  });
}

canvas.addEventListener("pointerdown", (e) => {
  if (overlayMode === "picker") {
    const sample = samplePixel(e.clientX, e.clientY);
    const val = e.button === 2 ? sample.rgb : sample.hex;
    void setClipboardText(val);
    closeSnip();
    void safeEmit("island:alert", {
      id: `pick_${Date.now()}`,
      title: `🎨 Đã sao chép mã màu ${val}`,
      body: e.button === 2 ? `HEX: ${sample.hex}` : `RGB: ${sample.rgb}`,
      urgency: "info",
    });
    return;
  }
  if (overlayMode === "translate" && e.button === 2) {
    closeSnip();
    return;
  }
  if (e.button !== 0) return;
  dimTip.style.display = "none";
  startX = e.clientX;
  startY = e.clientY;
  if (overlayMode === "translate" || tool === "select" || !sel) {
    draggingSel = true;
    sel = { x: startX, y: startY, w: 0, h: 0 };
    bar.style.display = "none";
    if (overlayMode === "translate") {
      trCard.style.display = "none";
      lastCroppedB64 = "";
      stopSpeech();
    }
  } else {
    drawingShape = { tool, color, pts: [{ x: startX, y: startY }] };
  }
});

canvas.addEventListener("contextmenu", (e) => e.preventDefault());

canvas.addEventListener("pointermove", (e) => {
  if (overlayMode === "picker") {
    pickX = e.clientX;
    pickY = e.clientY;
    drawPickerLoupe();
    return;
  }
  if (draggingSel) {
    sel = {
      x: Math.min(startX, e.clientX),
      y: Math.min(startY, e.clientY),
      w: Math.abs(e.clientX - startX),
      h: Math.abs(e.clientY - startY),
    };
    redraw();
    sizeBadge.style.display = "block";
    sizeBadge.textContent = `${Math.round(sel.w)} × ${Math.round(sel.h)}`;
    sizeBadge.style.left = `${Math.max(6, sel.x)}px`;
    sizeBadge.style.top = `${Math.max(6, sel.y - 26)}px`;
  } else if (drawingShape) {
    drawingShape.pts.push({ x: e.clientX, y: e.clientY });
    redraw();
  }
});

window.addEventListener("pointerup", () => {
  if (trCardDragging) {
    trCardDragging = false;
    return;
  }
  if (draggingSel) {
    draggingSel = false;
    redraw();
    if (overlayMode === "translate") {
      sizeBadge.style.display = "none";
      if (sel && sel.w >= 14 && sel.h >= 14) {
        lastCroppedB64 = "";
        void runGameTranslate();
      }
      return;
    }
    positionToolbar();
  } else if (drawingShape) {
    if (drawingShape.pts.length >= 2) shapes.push(drawingShape);
    drawingShape = null;
    redraw();
  }
});

trDragHandle.addEventListener("pointerdown", (e) => {
  if ((e.target as HTMLElement | null)?.closest("button")) return;
  trCardDragging = true;
  const r = trCard.getBoundingClientRect();
  trCardDragOff = { x: e.clientX - r.left, y: e.clientY - r.top };
  trDragHandle.setPointerCapture(e.pointerId);
});

trDragHandle.addEventListener("pointermove", (e) => {
  if (!trCardDragging) return;
  const pw = trCard.offsetWidth || 460;
  const ph = trCard.offsetHeight || 220;
  const left = Math.max(8, Math.min(window.innerWidth - pw - 8, e.clientX - trCardDragOff.x));
  const top = Math.max(8, Math.min(window.innerHeight - ph - 8, e.clientY - trCardDragOff.y));
  trCard.style.left = `${left}px`;
  trCard.style.top = `${top}px`;
});

document.querySelector("#tr-close")?.addEventListener("click", () => closeSnip());
document.querySelector("#tr-reselect")?.addEventListener("click", () => {
  stopSpeech();
  trCard.style.display = "none";
  sel = null;
  lastCroppedB64 = "";
  dimTip.style.display = "block";
  redraw();
});
trCopyBtn.addEventListener("click", () => {
  if (!lastAiText) return;
  void setClipboardText(lastAiText);
  trCopyBtn.textContent = "✅ Đã copy";
  window.setTimeout(() => {
    trCopyBtn.textContent = "📋 Copy";
  }, 1500);
});
trSpeakBtn.addEventListener("click", () => {
  if (!lastAiText) return;
  try {
    if (window.speechSynthesis?.speaking) {
      stopSpeech();
      return;
    }
    const clean = lastAiText.replace(/\*\*/g, "").replace(/[`#]/g, "");
    const u = new SpeechSynthesisUtterance(clean);
    u.lang = "vi-VN";
    u.rate = 1.05;
    u.onend = () => {
      trSpeakBtn.textContent = "🔊";
    };
    u.onerror = () => {
      trSpeakBtn.textContent = "🔊";
    };
    trSpeakBtn.textContent = "⏹";
    window.speechSynthesis?.speak(u);
  } catch {
    // ignore if TTS unavailable
  }
});
document.querySelector("#tr-send")?.addEventListener("click", () => {
  const q = trInput.value.trim();
  if (!q) return;
  trInput.value = "";
  void runGameTranslate(q);
});
trInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    const q = trInput.value.trim();
    if (!q) return;
    trInput.value = "";
    void runGameTranslate(q);
  }
});

bar.addEventListener("click", (e) => {
  const t = (e.target as HTMLElement | null)?.closest<HTMLElement>("button");
  if (!t) return;
  if (t.dataset.tool) {
    const next = t.dataset.tool as Tool;
    tool = tool === next ? "select" : next;
    bar.querySelectorAll<HTMLElement>("[data-tool]").forEach((b) => b.classList.toggle("on", b.dataset.tool === tool));
    return;
  }
  if (t.dataset.col) {
    color = t.dataset.col;
    bar.querySelectorAll<HTMLElement>("[data-col]").forEach((b) => b.classList.toggle("on", b.dataset.col === color));
    return;
  }
  if (t.id === "sn-ocr") {
    void runOfflineOcr();
  } else if (t.id === "sn-ai-tr") {
    lastCroppedB64 = "";
    void runGeminiVision("translate");
  } else if (t.id === "sn-ai-ask") {
    lastCroppedB64 = "";
    void runGeminiVision("explain");
  } else if (t.id === "sn-undo") {
    shapes.pop();
    redraw();
  } else if (t.id === "sn-copy") {
    void copySelection();
  } else if (t.id === "sn-save") {
    void saveSelection();
  } else if (t.id === "sn-cancel") {
    closeSnip();
  }
});

document.querySelector("#sn-ai-close")?.addEventListener("click", () => {
  aiPanel.style.display = "none";
});

aiCopyBtn.addEventListener("click", () => {
  if (!lastAiText) return;
  void setClipboardText(lastAiText);
  aiCopyBtn.textContent = "✅ Đã copy";
  window.setTimeout(() => {
    aiCopyBtn.textContent = "📋 Copy";
  }, 1600);
});

document.querySelector("#sn-ai-send")?.addEventListener("click", () => {
  const q = aiInput.value.trim();
  if (!q) return;
  aiInput.value = "";
  void runGeminiVision("explain", q);
});

aiInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    const q = aiInput.value.trim();
    if (!q) return;
    aiInput.value = "";
    void runGeminiVision("explain", q);
  }
});

window.addEventListener("keydown", (e) => {
  const inInput = document.activeElement === aiInput || document.activeElement === trInput;
  if (e.key === "Escape") {
    if (overlayMode === "translate") {
      closeSnip();
      return;
    }
    if (aiPanel.style.display === "flex") {
      aiPanel.style.display = "none";
    } else {
      closeSnip();
    }
    return;
  }
  if (inInput) return;
  if (e.ctrlKey && e.key.toLowerCase() === "c") void copySelection();
  else if (e.ctrlKey && e.key.toLowerCase() === "s") {
    e.preventDefault();
    void saveSelection();
  } else if (e.ctrlKey && e.key.toLowerCase() === "z") {
    shapes.pop();
    redraw();
  }
});

window.addEventListener("resize", resizeCanvas);

async function loadLatestCapture(mode: "snip" | "picker" | "translate" = "snip"): Promise<void> {
  stopSpeech();
  overlayMode = mode;
  sel = null;
  shapes = [];
  drawingShape = null;
  pickX = -1;
  pickY = -1;
  tool = "select";
  lastCroppedB64 = "";
  lastAiText = "";
  bar.querySelectorAll<HTMLElement>("[data-tool]").forEach((b) => b.classList.remove("on"));
  bar.style.display = "none";
  aiPanel.style.display = "none";
  trCard.style.display = "none";
  sizeBadge.style.display = "none";
  dimTip.style.display = "block";
  dimTip.classList.toggle("tr-mode", mode === "translate");
  dimTip.textContent =
    mode === "picker"
      ? "🎨 Chấm mã màu (Alt+P) · Chuột trái copy #HEX · Chuột phải copy RGB · Esc hủy"
      : mode === "translate"
        ? "🎮 Dịch Game (Alt+T) · Kéo khoanh vùng chữ cần dịch → Tự động dịch sang Tiếng Việt · Esc / Chuột phải về game"
        : "Kéo chuột để chọn vùng chụp (Lightshot) · Esc để hủy";
  const dataUrl = await safeInvoke<string>("get_latest_screenshot");
  if (dataUrl) {
    bgImg.onload = () => {
      prepareOffscreen();
      resizeCanvas();
    };
    bgImg.src = dataUrl;
  }
  resizeCanvas();
}

function normalizeSnipMode(mode: string | undefined): "snip" | "picker" | "translate" {
  if (mode === "picker") return "picker";
  if (mode === "translate") return "translate";
  return "snip";
}

void safeListen<string>("snip:ready", (mode) => {
  void loadLatestCapture(normalizeSnipMode(mode));
});

resizeCanvas();
void safeInvoke<string>("get_snip_mode").then((mode) => {
  void loadLatestCapture(normalizeSnipMode(mode));
});
