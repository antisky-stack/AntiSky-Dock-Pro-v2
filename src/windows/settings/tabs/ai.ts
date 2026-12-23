import { esc, type DockSettings } from "../../../core/state";
import { spRow } from "../ui-helpers";

export interface AiTabContext {
  S: DockSettings;
  showGeminiKey: boolean;
  geminiKeyDraft: string | null;
  geminiSysDraft: string | null;
  geminiModels: string[];
  geminiLoadingModels: boolean;
  geminiTesting: boolean;
  geminiTestMsg: string;
  geminiTestOk: boolean | null;
}

export function renderAiTab(ctx: AiTabContext): string {
  const {
    S,
    showGeminiKey,
    geminiKeyDraft,
    geminiSysDraft,
    geminiModels,
    geminiLoadingModels,
    geminiTesting,
    geminiTestMsg,
    geminiTestOk,
  } = ctx;
  const modelsList = geminiModels.length ? geminiModels : S.geminiModelsList || [];

  return (
    `<div class="sp-ph"><span class="sp-ic" style="--c:#c084fc">🤖</span><div><h1>Gemini AI</h1><p>Trợ lý hỏi đáp & dịch nhanh ngay trong Spotlight (Alt+Space)</p></div></div>` +
    `<section class="sp-card"><h3>🔑 Kết nối Google Gemini API</h3>` +
    spRow(
      "🔑",
      "#ffb454",
      "Gemini API Key",
      "Lưu cục bộ trên máy, chỉ gửi trực tiếp tới Google Gemini API",
      `<div class="rw-acts" style="gap:6px">` +
        `<input id="gem-key" class="sp-in" style="width:230px;font-family:monospace" type="${showGeminiKey ? "text" : "password"}" placeholder="Dán API Key (AIzaSy…)" value="${esc(geminiKeyDraft ?? S.geminiApiKey ?? "")}" />` +
        `<button class="sb" data-gem-eye="1" title="Hiện/Ẩn Key">${showGeminiKey ? "🙈" : "👁️"}</button>` +
        `<button class="sb on" data-gem-fetch="1"${geminiLoadingModels ? " disabled" : ""}>${geminiLoadingModels ? "⏳ Đang tải…" : "🔄 Tải model"}</button>` +
        `</div>`
    ) +
    `<div style="display:flex;justify-content:space-between;padding:4px 18px 0;font-size:12px;color:#8b95a7"><span>Model đang chọn: <b style="color:#8fd8ff">${esc(S.geminiModel || "Chưa chọn")}</b></span><span>${modelsList.length > 0 ? `${modelsList.length} model khả dụng` : "Dán Key rồi bấm 🔄 Tải model"}</span></div>` +
    `<div class="sp-chipbox">` +
    (modelsList.length > 0
      ? modelsList
          .map(
            (m) =>
              `<button type="button" class="sb${S.geminiModel === m ? " on" : ""}" data-gem-mdl="${esc(m)}" style="font-size:11.5px;padding:4px 10px">${esc(m)}</button>`
          )
          .join("")
      : `<span class="th" style="font-size:11.5px">Chưa tải danh sách model — dán API Key để tự động quét model dùng được.</span>`) +
    `</div>` +
    `</section>` +
    `<section class="sp-card"><h3>🧠 Ràng buộc & Kiểm tra</h3>` +
    `<div style="padding:2px 18px 0;font-size:12px;color:#8b95a7">System Prompt (mặc định ép trả lời tiếng Việt ngắn gọn)</div>` +
    `<textarea id="gem-sys" class="sp-in sp-ta" rows="3">${esc(geminiSysDraft ?? S.geminiSystemPrompt ?? "Bạn là trợ lý AI trong antiSky Dock. LUÔN trả lời bằng tiếng Việt tự nhiên, ngắn gọn, súc tích và đi thẳng vào trọng tâm.")}</textarea>` +
    `<div class="sp-acts" style="justify-content:space-between;align-items:center"><span class="th" style="font-size:11.5px">Bấm <b>💾 Lưu Gemini</b> sau khi chỉnh Key hoặc Prompt</span><div class="rw-acts"><button class="sb" data-gem-test="1"${geminiTesting ? " disabled" : ""}>${geminiTesting ? "⏳ Đang test…" : "🔌 Kiểm tra API"}</button><button class="sb on" data-gem-save="1">💾 Lưu Gemini</button></div></div>` +
    (geminiTestMsg
      ? `<div style="margin:0 18px 12px;padding:8px 12px;border-radius:10px;font-size:12px;background:${geminiTestOk ? "rgba(34,197,94,0.14)" : "rgba(239,68,68,0.14)"};border:1px solid ${geminiTestOk ? "rgba(34,197,94,0.35)" : "rgba(239,68,68,0.35)"};color:${geminiTestOk ? "#86efac" : "#fca5a5"}">${esc(geminiTestMsg)}</div>`
      : "") +
    `</section>` +
    `<section class="sp-card"><h3>⚡ Cách dùng nhanh trong Spotlight</h3>` +
    spRow("🔍", "#b794ff", "Mở Spotlight & chuyển Chat AI", "Bấm Alt+Space rồi bấm Tab để chat trực tiếp với Gemini", `<button class="sb on" data-ln="1">🚀 Mở thử Alt+Space</button>`) +
    spRow("💬", "#4cc2ff", "Hỏi nhanh hoặc Dịch Anh ↔ Việt", "Gõ ? câu hỏi hoặc dịch <văn bản> ngay trong thanh tìm kiếm", `<span class="val-pill">? · dịch</span>`) +
    `</section>`
  );
}
