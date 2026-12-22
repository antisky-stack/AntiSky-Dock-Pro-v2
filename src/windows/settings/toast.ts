import { esc } from "../../core/state";

let toastTimer = 0;

/** Lightweight in-window floating toast for Settings when Dynamic Island is off or reports-only. */
export function showSettingsToast(title: string, body = ""): void {
  let el = document.getElementById("sp-toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "sp-toast";
    el.style.cssText =
      "position:fixed;left:50%;bottom:18px;transform:translateX(-50%) translateY(8px);z-index:99999;" +
      "max-width:440px;padding:9px 16px;border-radius:14px;background:rgba(15,20,30,0.94);" +
      "border:1px solid rgba(143,216,255,0.35);color:#f4f7ff;font:500 12.5px/1.35 'Segoe UI',system-ui,sans-serif;" +
      "box-shadow:0 12px 32px rgba(0,0,0,0.55);opacity:0;pointer-events:none;transition:opacity .2s ease,transform .2s ease;";
    document.body.appendChild(el);
  }
  el.innerHTML = `<b style="display:block;color:#8fd8ff">${esc(title)}</b>${body ? `<span style="opacity:.85;font-size:11.5px">${esc(body)}</span>` : ""}`;
  requestAnimationFrame(() => {
    if (!el) return;
    el.style.opacity = "1";
    el.style.transform = "translateX(-50%) translateY(0)";
  });
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    if (!el) return;
    el.style.opacity = "0";
    el.style.transform = "translateX(-50%) translateY(8px)";
  }, 3400);
}
