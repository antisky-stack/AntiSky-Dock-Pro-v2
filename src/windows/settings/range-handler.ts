import type { DockSettings } from "../../core/state";

export type RangeSettingKey =
  | "size"
  | "dockPad"
  | "iconPad"
  | "dockOffset"
  | "iconRadius"
  | "mag"
  | "blur"
  | "autoHideDelay"
  | "verticalWidth"
  | "rowHeight"
  | "dockOpacity"
  | "desktopWidgetScale"
  | "desktopWidgetTextScale"
  | "desktopWidgetPosX"
  | "desktopWidgetPosY"
  | "desktopWidgetBassScale"
  | "desktopWidgetBarWidth"
  | "desktopWidgetOpacity"
  | "desktopWidgetDepthTol"
  | "desktopWidgetDepthX"
  | "desktopWidgetDepthY"
  | "desktopWidgetSlideSec";

const RANGE_LABELS: Record<RangeSettingKey, { ids: string[]; fmt: (v: number) => string }> = {
  size: { ids: ["#l1"], fmt: (v) => `${v}px` },
  mag: { ids: ["#l2"], fmt: (v) => `${v.toFixed(2)}x` },
  blur: { ids: ["#l3"], fmt: (v) => `${v}px` },
  autoHideDelay: { ids: ["#l4"], fmt: (v) => `${v}s` },
  verticalWidth: { ids: ["#l7"], fmt: (v) => `${v}px` },
  rowHeight: { ids: ["#l8"], fmt: (v) => `${v}px` },
  iconRadius: { ids: ["#l9"], fmt: (v) => `${v}%` },
  dockPad: { ids: ["#l10"], fmt: (v) => `${v}px` },
  dockOffset: { ids: ["#l11"], fmt: (v) => `${v}px` },
  desktopWidgetOpacity: { ids: ["#l13"], fmt: (v) => `${v}%` },
  dockOpacity: { ids: ["#l14"], fmt: (v) => `${v}%` },
  desktopWidgetScale: { ids: ["#l12", "#l14"], fmt: (v) => `${v}%` },
  iconPad: { ids: ["#l15"], fmt: (v) => `${v}px` },
  desktopWidgetDepthTol: { ids: ["#l16"], fmt: (v) => `${v}` },
  desktopWidgetDepthX: { ids: ["#l17"], fmt: (v) => `${v}%` },
  desktopWidgetDepthY: { ids: ["#l18"], fmt: (v) => `${v}%` },
  desktopWidgetTextScale: { ids: ["#l19"], fmt: (v) => `${v}%` },
  desktopWidgetPosX: { ids: ["#l20"], fmt: (v) => `${v}%` },
  desktopWidgetPosY: { ids: ["#l21"], fmt: (v) => `${v}%` },
  desktopWidgetBassScale: { ids: ["#l22"], fmt: (v) => `${v}%` },
  desktopWidgetBarWidth: { ids: ["#l23"], fmt: (v) => `${v}%` },
  desktopWidgetSlideSec: { ids: ["#l24"], fmt: (v) => `${v}s` },
};

/** Applies a live range slider value onto `S` and updates its matching pill label(s). */
export function applyRangeSliderValue(S: DockSettings, key: string | undefined, rawVal: string): RangeSettingKey | null {
  if (!key || !(key in RANGE_LABELS)) return null;
  const r = key as RangeSettingKey;
  const val = Number(rawVal);
  S[r] = val;
  const meta = RANGE_LABELS[r];
  const text = meta.fmt(val);
  for (const sel of meta.ids) {
    const el = document.querySelector(sel);
    if (el) el.textContent = text;
  }
  return r;
}
