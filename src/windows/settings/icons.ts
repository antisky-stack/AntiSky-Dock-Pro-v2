// Style #7: Gradient Luminous (Liquid Glass Cyan->Sky) SVG icon library for Settings UI.
// Uses CSS custom properties --ic-s / --ic-f defaulting to url(#agGlow), automatically
// switching to dark contrast (#05131c) inside bright active Cyan buttons.

const S = 'var(--ic-s,url(#agGlow))';
const F = 'var(--ic-f,url(#agGlow))';

const gsvg = (body: string) =>
  `<svg class="ag-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true">${body}</svg>`;

export const S_ICON = {
  palette: gsvg(
    `<path d="M12 2.5a9.5 9.5 0 1 0 9.5 9.5c0-1.2-.9-2-2-2h-1.8a1.7 1.7 0 0 1 0-3.4h1.3A2 2 0 0 0 19 2.8 9.5 9.5 0 0 0 12 2.5Z" fill="${F}" fill-opacity=".24" stroke="${S}" stroke-width="1.75"/>` +
    `<circle cx="8" cy="11" r="1.25" fill="${F}"/><circle cx="12" cy="7.5" r="1.25" fill="${F}"/><circle cx="16" cy="10.5" r="1.25" fill="${F}"/>`
  ),
  droplet: gsvg(
    `<path d="M12 2.6 6.2 9.5a7.5 7.5 0 1 0 11.6 0L12 2.6Z" fill="${F}" fill-opacity=".3" stroke="${S}" stroke-width="1.75" stroke-linejoin="round"/>` +
    `<path d="M9.6 14.5a2.6 2.6 0 0 0 2.4 2.4" stroke="${S}" stroke-width="1.6" stroke-linecap="round"/>`
  ),
  sparkles: gsvg(
    `<path d="M12 2.2 14.4 9.2 21.4 11.6 14.4 14 12 21l-2.4-7-7-2.4 7-2.4L12 2.2Z" fill="${F}" fill-opacity=".32" stroke="${S}" stroke-width="1.65" stroke-linejoin="round"/>` +
    `<path d="M18.5 3.5v3M17 5h3" stroke="${S}" stroke-width="1.6" stroke-linecap="round"/>`
  ),
  wallpaper: gsvg(
    `<rect x="3" y="4" width="18" height="16" rx="3.2" fill="${F}" fill-opacity=".22" stroke="${S}" stroke-width="1.7"/>` +
    `<circle cx="8.5" cy="9.5" r="1.5" fill="${F}"/>` +
    `<path d="M4.5 19.2 15.5 10.8 20.5 16v1a2.5 2.5 0 0 1-2.5 2.5H4.5Z" fill="${F}" fill-opacity=".48"/>`
  ),
  solid: gsvg(
    `<rect x="3.5" y="3.5" width="17" height="17" rx="4.5" fill="${F}" fill-opacity=".24" stroke="${S}" stroke-width="1.7"/>` +
    `<rect x="8" y="8" width="8" height="8" rx="2" fill="${F}"/>`
  ),
  code: gsvg(
    `<rect x="2.5" y="4" width="19" height="16" rx="3.2" fill="${F}" fill-opacity=".2" stroke="${S}" stroke-width="1.7"/>` +
    `<path d="m9.5 9.5-2.5 2.5 2.5 2.5M14.5 9.5 17 12l-2.5 2.5" stroke="${S}" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"/>`
  ),
  dock: gsvg(
    `<rect x="2.5" y="13.5" width="19" height="6.5" rx="2.8" fill="${F}" fill-opacity=".3" stroke="${S}" stroke-width="1.65"/>` +
    `<rect x="5.5" y="5" width="3.8" height="5.5" rx="1.2" fill="${F}" fill-opacity=".5"/>` +
    `<rect x="10.1" y="3.8" width="3.8" height="6.7" rx="1.2" fill="${F}"/>` +
    `<rect x="14.7" y="5" width="3.8" height="5.5" rx="1.2" fill="${F}" fill-opacity=".5"/>`
  ),
  widget: gsvg(
    `<rect x="3" y="4" width="18" height="14" rx="3" fill="${F}" fill-opacity=".22" stroke="${S}" stroke-width="1.7"/>` +
    `<path d="M8 20.5h8M12 8v3.6l2.4 1.4" stroke="${S}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>`
  ),
  compass: gsvg(
    `<circle cx="12" cy="12" r="9" fill="${F}" fill-opacity=".2" stroke="${S}" stroke-width="1.7"/>` +
    `<polygon points="16.2 7.8 14 14 7.8 16.2 10 10 16.2 7.8" fill="${F}" fill-opacity=".75" stroke="${S}" stroke-width="1.4" stroke-linejoin="round"/>`
  ),
  sliders: gsvg(
    `<rect x="3" y="3" width="18" height="18" rx="4" fill="${F}" fill-opacity=".16" stroke="${S}" stroke-width="1.6"/>` +
    `<path d="M7 8h10M7 12h10M7 16h10" stroke="${S}" stroke-width="1.6" stroke-linecap="round"/>` +
    `<circle cx="10" cy="8" r="1.5" fill="${F}"/><circle cx="15" cy="12" r="1.5" fill="${F}"/><circle cx="11" cy="16" r="1.5" fill="${F}"/>`
  ),
  clock: gsvg(
    `<circle cx="12" cy="12" r="9" fill="${F}" fill-opacity=".22" stroke="${S}" stroke-width="1.7"/>` +
    `<path d="M12 7v5l3.5 2" stroke="${S}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`
  ),
  image: gsvg(
    `<rect x="3" y="4" width="18" height="16" rx="3" fill="${F}" fill-opacity=".22" stroke="${S}" stroke-width="1.7"/>` +
    `<circle cx="8.5" cy="9.5" r="1.5" fill="${F}"/>` +
    `<path d="M21 15.5 16 11l-7.5 9" stroke="${S}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>`
  ),
  scissors: gsvg(
    `<circle cx="6.5" cy="6.5" r="2.8" fill="${F}" fill-opacity=".28" stroke="${S}" stroke-width="1.7"/>` +
    `<circle cx="6.5" cy="17.5" r="2.8" fill="${F}" fill-opacity=".28" stroke="${S}" stroke-width="1.7"/>` +
    `<path d="M20 4.5 8.5 15.5M14.5 14.5 20 19.5M8.5 8.5 12 12" stroke="${S}" stroke-width="1.75" stroke-linecap="round"/>`
  ),
  grid: gsvg(
    `<rect x="3.5" y="3.5" width="7" height="7" rx="2" fill="${F}" fill-opacity=".35" stroke="${S}" stroke-width="1.6"/>` +
    `<rect x="13.5" y="3.5" width="7" height="7" rx="2" fill="${F}" fill-opacity=".2" stroke="${S}" stroke-width="1.6"/>` +
    `<rect x="13.5" y="13.5" width="7" height="7" rx="2" fill="${F}" fill-opacity=".35" stroke="${S}" stroke-width="1.6"/>` +
    `<rect x="3.5" y="13.5" width="7" height="7" rx="2" fill="${F}" fill-opacity=".2" stroke="${S}" stroke-width="1.6"/>`
  ),
  search: gsvg(
    `<circle cx="11" cy="11" r="6.8" fill="${F}" fill-opacity=".22" stroke="${S}" stroke-width="1.75"/>` +
    `<path d="m20.5 20.5-4.3-4.3" stroke="${S}" stroke-width="2" stroke-linecap="round"/>`
  ),
  folder: gsvg(
    `<path d="M21.5 18.5a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2h4.8l2 2.8h8.2a2 2 0 0 1 2 2Z" fill="${F}" fill-opacity=".25" stroke="${S}" stroke-width="1.7" stroke-linejoin="round"/>`
  ),
  keyboard: gsvg(
    `<rect x="2.5" y="5.5" width="19" height="13" rx="3" fill="${F}" fill-opacity=".22" stroke="${S}" stroke-width="1.7"/>` +
    `<path d="M6.5 9.5h1.5M10.8 9.5h1.5M15.2 9.5h1.5M7.5 14h9" stroke="${S}" stroke-width="1.9" stroke-linecap="round"/>`
  ),
  zap: gsvg(
    `<polygon points="13 2 3.5 13.5 11.8 13.5 11 22 20.5 10.5 12.2 10.5 13 2" fill="${F}" fill-opacity=".3" stroke="${S}" stroke-width="1.65" stroke-linejoin="round"/>`
  ),
  key: gsvg(
    `<circle cx="7.8" cy="15.2" r="4.3" fill="${F}" fill-opacity=".26" stroke="${S}" stroke-width="1.75"/>` +
    `<path d="M20.8 2.8 11 12.6M15.5 8l3 3 2.3-2.3-3-3" stroke="${S}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>`
  ),
  monitor: gsvg(
    `<rect x="2.5" y="3.5" width="19" height="13.5" rx="2.8" fill="${F}" fill-opacity=".22" stroke="${S}" stroke-width="1.7"/>` +
    `<path d="M8 20.5h8M12 17v3.5" stroke="${S}" stroke-width="1.75" stroke-linecap="round"/>`
  ),
  refresh: gsvg(
    `<circle cx="12" cy="12" r="8.5" fill="${F}" fill-opacity=".16"/>` +
    `<path d="M20 12a8 8 0 1 1-2.4-5.7L20 8.5M20 4v4.5h-4.5" stroke="${S}" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"/>`
  ),
  activity: gsvg(
    `<rect x="2.5" y="4" width="19" height="16" rx="3" fill="${F}" fill-opacity=".18" stroke="${S}" stroke-width="1.6"/>` +
    `<polyline points="5.5 12 8.5 12 10.5 7.5 13.5 16.5 15.5 12 18.5 12" stroke="${S}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`
  ),
  bell: gsvg(
    `<path d="M18 8.5a6 6 0 0 0-12 0c0 6.5-2.8 8.5-2.8 8.5h17.6S18 15 18 8.5Z" fill="${F}" fill-opacity=".25" stroke="${S}" stroke-width="1.7" stroke-linejoin="round"/>` +
    `<path d="M13.7 20.5a2 2 0 0 1-3.4 0" stroke="${S}" stroke-width="1.8" stroke-linecap="round"/>`
  ),
  settings: gsvg(
    `<circle cx="12" cy="12" r="8.2" fill="${F}" fill-opacity=".16" stroke="${S}" stroke-width="1.6" stroke-dasharray="3.5 2.5"/>` +
    `<circle cx="12" cy="12" r="3.4" fill="${F}" fill-opacity=".35" stroke="${S}" stroke-width="1.7"/>`
  ),
  package: gsvg(
    `<path d="M12 2.8 20 7.2v9.6L12 21.2 4 16.8V7.2L12 2.8Z" fill="${F}" fill-opacity=".24" stroke="${S}" stroke-width="1.7" stroke-linejoin="round"/>` +
    `<path d="M12 12 20 7.2M12 12v9.2M12 12 4 7.2" stroke="${S}" stroke-width="1.6" stroke-linejoin="round"/>`
  ),
  sun: gsvg(
    `<circle cx="12" cy="12" r="4.2" fill="${F}" fill-opacity=".35" stroke="${S}" stroke-width="1.7"/>` +
    `<path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" stroke="${S}" stroke-width="1.7" stroke-linecap="round"/>`
  ),
  cloud: gsvg(
    `<path d="M18.2 18.2H7.2a4.4 4.4 0 0 1-.5-8.8A5.4 5.4 0 0 1 17 7.8a4.2 4.2 0 0 1 1.2 10.4Z" fill="${F}" fill-opacity=".28" stroke="${S}" stroke-width="1.7" stroke-linejoin="round"/>`
  ),
  cpu: gsvg(
    `<rect x="5.5" y="5.5" width="13" height="13" rx="2.8" fill="${F}" fill-opacity=".24" stroke="${S}" stroke-width="1.7"/>` +
    `<rect x="9.2" y="9.2" width="5.6" height="5.6" rx="1.3" fill="${F}"/>` +
    `<path d="M9 2.5v3M15 2.5v3M9 18.5v3M15 18.5v3M2.5 9h3M2.5 15h3M18.5 9h3M18.5 15h3" stroke="${S}" stroke-width="1.65" stroke-linecap="round"/>`
  ),
  music: gsvg(
    `<path d="M9 17.5V5.5l11-2v12" stroke="${S}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<circle cx="6.5" cy="17.5" r="2.6" fill="${F}" fill-opacity=".35" stroke="${S}" stroke-width="1.65"/>` +
    `<circle cx="17.5" cy="15.5" r="2.6" fill="${F}" fill-opacity=".35" stroke="${S}" stroke-width="1.65"/>`
  ),
  film: gsvg(
    `<rect x="2.5" y="4" width="19" height="16" rx="2.8" fill="${F}" fill-opacity=".22" stroke="${S}" stroke-width="1.7"/>` +
    `<path d="M7 4v16M17 4v16M2.5 12h19M2.5 8h4.5M2.5 16h4.5M17 8h4.5M17 16h4.5" stroke="${S}" stroke-width="1.5"/>`
  ),
  gamepad: gsvg(
    `<rect x="2.5" y="6.5" width="19" height="11" rx="4.5" fill="${F}" fill-opacity=".24" stroke="${S}" stroke-width="1.7"/>` +
    `<path d="M6.5 12h3.6M8.3 10.2v3.6" stroke="${S}" stroke-width="1.75" stroke-linecap="round"/>` +
    `<circle cx="16.2" cy="10.8" r="1" fill="${F}"/><circle cx="18" cy="13.2" r="1" fill="${F}"/>`
  ),
  shield: gsvg(
    `<path d="M12 21.5s7.8-3.8 7.8-9.5V5.2L12 2.5 4.2 5.2V12c0 5.7 7.8 9.5 7.8 9.5Z" fill="${F}" fill-opacity=".25" stroke="${S}" stroke-width="1.7" stroke-linejoin="round"/>`
  ),
  layers: gsvg(
    `<polygon points="12 2.8 2.8 7.4 12 12 21.2 7.4 12 2.8" fill="${F}" fill-opacity=".3" stroke="${S}" stroke-width="1.65" stroke-linejoin="round"/>` +
    `<polyline points="2.8 12.2 12 16.8 21.2 12.2" stroke="${S}" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<polyline points="2.8 16.8 12 21.2 21.2 16.8" stroke="${S}" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/>`
  ),
  moveH: gsvg(
    `<path d="M17.5 8 21.5 12l-4 4M6.5 8 2.5 12l4 4M3 12h18" stroke="${S}" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"/>`
  ),
  moveV: gsvg(
    `<path d="M8 6.5 12 2.5l4 4M8 17.5 12 21.5l4-4M12 3v18" stroke="${S}" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"/>`
  ),
  arrowUp: gsvg(
    `<circle cx="12" cy="12" r="9" fill="${F}" fill-opacity=".18" stroke="${S}" stroke-width="1.6"/>` +
    `<path d="M12 16.5V7.5M8 11.2 12 7.2l4 4" stroke="${S}" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"/>`
  ),
  square: gsvg(
    `<rect x="4" y="4" width="16" height="16" rx="3.5" fill="${F}" fill-opacity=".22" stroke="${S}" stroke-width="1.7"/>` +
    `<rect x="8.5" y="8.5" width="7" height="7" rx="1.5" stroke="${S}" stroke-width="1.5"/>`
  ),
  circle: gsvg(
    `<circle cx="12" cy="12" r="8.2" fill="${F}" fill-opacity=".22" stroke="${S}" stroke-width="1.75"/>` +
    `<circle cx="12" cy="12" r="3" fill="${F}"/>`
  ),
  calendar: gsvg(
    `<rect x="3" y="4.5" width="18" height="16.5" rx="3" fill="${F}" fill-opacity=".22" stroke="${S}" stroke-width="1.7"/>` +
    `<path d="M3 9.5h18M8 2.5v3.5M16 2.5v3.5" stroke="${S}" stroke-width="1.75" stroke-linecap="round"/>`
  ),
  timer: gsvg(
    `<circle cx="12" cy="13" r="7.8" fill="${F}" fill-opacity=".22" stroke="${S}" stroke-width="1.7"/>` +
    `<path d="M12 9.2V13l2.5 1.8M9.5 2.5h5" stroke="${S}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>`
  ),
  volumeOff: gsvg(
    `<polygon points="11 5.5 6.2 9.2 2.8 9.2 2.8 14.8 6.2 14.8 11 18.5 11 5.5" fill="${F}" fill-opacity=".28" stroke="${S}" stroke-width="1.7" stroke-linejoin="round"/>` +
    `<path d="m21.5 9.2-5.5 5.6M16 9.2l5.5 5.6" stroke="${S}" stroke-width="1.8" stroke-linecap="round"/>`
  ),
  message: gsvg(
    `<path d="M20.5 14.5a2.5 2.5 0 0 1-2.5 2.5H7.5l-4 3.5V6a2.5 2.5 0 0 1 2.5-2.5h12A2.5 2.5 0 0 1 20.5 6Z" fill="${F}" fill-opacity=".24" stroke="${S}" stroke-width="1.7" stroke-linejoin="round"/>`
  ),
  shuffle: gsvg(
    `<path d="M16 3.5h4.5V8M4 19.5 20.5 3.5M20.5 16v4.5H16M14.5 14.5l6 6M4 4.5l5.2 5.2" stroke="${S}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`
  ),
  ban: gsvg(
    `<circle cx="12" cy="12" r="8.8" fill="${F}" fill-opacity=".18" stroke="${S}" stroke-width="1.75"/>` +
    `<path d="M5.8 5.8 18.2 18.2" stroke="${S}" stroke-width="1.85" stroke-linecap="round"/>`
  ),
  eye: gsvg(
    `<path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12Z" fill="${F}" fill-opacity=".22" stroke="${S}" stroke-width="1.7"/>` +
    `<circle cx="12" cy="12" r="2.8" fill="${F}"/>`
  ),
  type: gsvg(
    `<path d="M4.5 7V4.5h15V7M9.2 19.5h5.6M12 4.5v15" stroke="${S}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>`
  ),
  thermometer: gsvg(
    `<path d="M14 14.6V4a2 2 0 0 0-4 0v10.6a4.2 4.2 0 1 0 4 0Z" fill="${F}" fill-opacity=".26" stroke="${S}" stroke-width="1.7"/>` +
    `<circle cx="12" cy="17.2" r="1.8" fill="${F}"/>`
  ),
  power: gsvg(
    `<path d="M18.2 6.8a8.5 8.5 0 1 1-12.4 0M12 2.5v9" stroke="${S}" stroke-width="1.9" stroke-linecap="round"/>`
  ),
  clipboard: gsvg(
    `<path d="M15.8 4.2h2A2.2 2.2 0 0 1 20 6.4v13.4a2.2 2.2 0 0 1-2.2 2.2H6.2A2.2 2.2 0 0 1 4 19.8V6.4a2.2 2.2 0 0 1 2.2-2.2h2" fill="${F}" fill-opacity=".2" stroke="${S}" stroke-width="1.7"/>` +
    `<rect x="8.2" y="2.2" width="7.6" height="3.8" rx="1.2" fill="${F}" fill-opacity=".4" stroke="${S}" stroke-width="1.5"/>`
  ),
  barChart: gsvg(
    `<rect x="4" y="13" width="4" height="7.5" rx="1.2" fill="${F}" fill-opacity=".35" stroke="${S}" stroke-width="1.5"/>` +
    `<rect x="10" y="5" width="4" height="15.5" rx="1.2" fill="${F}" fill-opacity=".5" stroke="${S}" stroke-width="1.5"/>` +
    `<rect x="16" y="9.5" width="4" height="11" rx="1.2" fill="${F}" fill-opacity=".35" stroke="${S}" stroke-width="1.5"/>`
  ),
  star: gsvg(
    `<polygon points="12 2.4 15 8.5 21.6 9.5 16.8 14.2 17.9 20.8 12 17.7 6.1 20.8 7.2 14.2 2.4 9.5 9 8.5 12 2.4" fill="${F}" fill-opacity=".3" stroke="${S}" stroke-width="1.65" stroke-linejoin="round"/>`
  ),
  skipNext: gsvg(
    `<polygon points="5 4.5 15 12 5 19.5 5 4.5" fill="${F}" fill-opacity=".32" stroke="${S}" stroke-width="1.7" stroke-linejoin="round"/>` +
    `<path d="M19 5v14" stroke="${S}" stroke-width="2" stroke-linecap="round"/>`
  ),
  rotateCcw: gsvg(
    `<path d="M2.5 4.5v5.2h5.2M4.4 14.8a8.2 8.2 0 1 0 1.8-8.7L2.5 9.7" stroke="${S}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`
  ),
  globe: gsvg(
    `<circle cx="12" cy="12" r="9" fill="${F}" fill-opacity=".2" stroke="${S}" stroke-width="1.7"/>` +
    `<ellipse cx="12" cy="12" rx="4" ry="9" stroke="${S}" stroke-width="1.5"/><path d="M3.5 12h17" stroke="${S}" stroke-width="1.5"/>`
  ),
  save: gsvg(
    `<path d="M18.5 20.5h-13a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2h10l5 5v10a2 2 0 0 1-2 2Z" fill="${F}" fill-opacity=".22" stroke="${S}" stroke-width="1.7" stroke-linejoin="round"/>` +
    `<rect x="7.5" y="13.5" width="9" height="7" rx="1" fill="${F}" fill-opacity=".35" stroke="${S}" stroke-width="1.5"/>` +
    `<path d="M8 3.5v4.5h6.5" stroke="${S}" stroke-width="1.6" stroke-linecap="round"/>`
  ),
  plug: gsvg(
    `<path d="M12 22v-5M9 7V2.5M15 7V2.5M7 7h10v4a5 5 0 0 1-10 0V7Z" fill="${F}" fill-opacity=".25" stroke="${S}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>`
  ),
} as const;

export type SIconKey = keyof typeof S_ICON;

export const btnIc = (key: SIconKey): string =>
  `<span class="sp-bic">${S_ICON[key]}</span>`;

const EMOJI_TO_SVG: Record<string, string> = {
  "🎨": S_ICON.palette,
  "💧": S_ICON.droplet,
  "✨": S_ICON.sparkles,
  "✦": S_ICON.sparkles,
  "⭐": S_ICON.star,
  "📝": S_ICON.code,
  "🧭": S_ICON.compass,
  "⚙️": S_ICON.settings,
  "⚙": S_ICON.settings,
  "🎛️": S_ICON.sliders,
  "🎛": S_ICON.sliders,
  "🕙": S_ICON.clock,
  "🕒": S_ICON.clock,
  "⏰": S_ICON.timer,
  "⏱️": S_ICON.timer,
  "⏱": S_ICON.timer,
  "🖼️": S_ICON.wallpaper,
  "🖼": S_ICON.wallpaper,
  "✂️": S_ICON.scissors,
  "✂": S_ICON.scissors,
  "🧩": S_ICON.grid,
  "🔍": S_ICON.search,
  "🔎": S_ICON.search,
  "📁": S_ICON.folder,
  "📂": S_ICON.folder,
  "⌨️": S_ICON.keyboard,
  "⌨": S_ICON.keyboard,
  "⚡": S_ICON.zap,
  "🔑": S_ICON.key,
  "🖥️": S_ICON.monitor,
  "🖥": S_ICON.monitor,
  "🔄": S_ICON.refresh,
  "↺": S_ICON.rotateCcw,
  "🩺": S_ICON.activity,
  "📈": S_ICON.activity,
  "📊": S_ICON.barChart,
  "🔔": S_ICON.bell,
  "📦": S_ICON.package,
  "☀️": S_ICON.sun,
  "☀": S_ICON.sun,
  "⛅": S_ICON.cloud,
  "🌫️": S_ICON.droplet,
  "🌫": S_ICON.droplet,
  "🌓": S_ICON.eye,
  "🧊": S_ICON.layers,
  "💎": S_ICON.layers,
  "🎵": S_ICON.music,
  "🎧": S_ICON.music,
  "🎬": S_ICON.film,
  "🎮": S_ICON.gamepad,
  "🛡️": S_ICON.shield,
  "🛡": S_ICON.shield,
  "🧠": S_ICON.cpu,
  "📏": S_ICON.sliders,
  "🔳": S_ICON.square,
  "⬜": S_ICON.square,
  "⭕": S_ICON.circle,
  "↔️": S_ICON.moveH,
  "↔": S_ICON.moveH,
  "↕️": S_ICON.moveV,
  "↕": S_ICON.moveV,
  "⬆️": S_ICON.arrowUp,
  "⬆": S_ICON.arrowUp,
  "📅": S_ICON.calendar,
  "🔇": S_ICON.volumeOff,
  "💬": S_ICON.message,
  "🔀": S_ICON.shuffle,
  "🎲": S_ICON.shuffle,
  "🚫": S_ICON.ban,
  "👻": S_ICON.eye,
  "🔤": S_ICON.type,
  "🔠": S_ICON.type,
  "🌡️": S_ICON.thermometer,
  "🌡": S_ICON.thermometer,
  "📋": S_ICON.clipboard,
  "⏭️": S_ICON.skipNext,
  "⏭": S_ICON.skipNext,
  "🏃": S_ICON.zap,
  "🚀": S_ICON.zap,
  "☠": S_ICON.power,
  "🌐": S_ICON.globe,
  "💾": S_ICON.save,
  "🔌": S_ICON.plug,
};

export function resolveSettingsIcon(raw: string): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return S_ICON.sliders;
  if (trimmed.startsWith("<svg")) return trimmed;
  return EMOJI_TO_SVG[trimmed] || S_ICON.sliders;
}
