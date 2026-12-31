import { daysUntilLunarNewYear, solarToLunar } from "../../core/lunar";
import { esc, pad, ymd, type CalendarState, type TodoItem, type WeatherForecastPayload } from "../../core/state";
import {
  getDevToolsStatus,
  getScreenTimeToday,
  safeEmit,
  type DevStatusReport,
  type ScreenTimeReport,
} from "../../core/tauri-bridge";

let state: CalendarState = { notes: {}, rem: [], todos: [] };
let cm = new Date();
cm.setDate(1);
let sel = ymd(new Date());
let notesDrawerOpen = false;
type CalTab = "calendar" | "todo" | "home";
let activeTab: CalTab = "calendar";
let screenTimeCache: ScreenTimeReport | null = null;
let devStatusCache: DevStatusReport | null = null;
let homeLoading = false;

function readCachedWeather(): WeatherForecastPayload {
  try {
    const raw = localStorage.getItem("antisky_pro2_wx_hcm_v2");
    if (raw) {
      const parsed = JSON.parse(raw) as { data?: WeatherForecastPayload };
      if (parsed?.data && typeof parsed.data.temp === "number") {
        return parsed.data;
      }
    }
  } catch {
    // ignore storage errors
  }
  return {
    city: "TP. Hồ Chí Minh",
    temp: 30,
    condition: "partly cloudy",
    icon: "⛅",
    high: 33,
    low: 25,
    humidity: 72,
    wind: 11,
    hourly: [
      { label: "Now", icon: "⛅", temp: 30 },
      { label: "+1h", icon: "⛅", temp: 31 },
      { label: "+2h", icon: "🌦️", temp: 29 },
      { label: "+3h", icon: "☁️", temp: 28 },
    ],
  };
}

function buildCalendarWeatherStrip(): string {
  const w = readCachedWeather();
  const hours = (w.hourly || []).slice(0, 4);
  return (
    `<div class="p2-cal-wx">` +
    `<div class="p2-cal-wx-main">` +
    `<span class="p2-cal-wx-ico">${w.icon}</span>` +
    `<div class="p2-cal-wx-info">` +
    `<div class="p2-cal-wx-row"><b>${w.temp}°C</b><span>${esc(w.city)}</span></div>` +
    `<div class="p2-cal-wx-sub">${esc(w.condition)} · C:${w.high}° T:${w.low}° · 💧${w.humidity}%</div>` +
    `</div>` +
    `</div>` +
    (hours.length
      ? `<div class="p2-cal-wx-hrs">` +
        hours
          .map(
            (h) =>
              `<div class="p2-cal-wx-h"><span>${esc(h.label)}</span><b>${h.icon}</b><em>${h.temp}°</em></div>`
          )
          .join("") +
        `</div>`
      : "") +
    `</div>`
  );
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}g ${m}p`;
  if (m > 0) return `${m}p`;
  return `${s}s`;
}

async function refreshHomeMetrics(container: HTMLElement): Promise<void> {
  if (homeLoading) return;
  homeLoading = true;
  try {
    const [st, dev] = await Promise.all([getScreenTimeToday(), getDevToolsStatus()]);
    if (st) screenTimeCache = st;
    if (dev) devStatusCache = dev;
  } finally {
    homeLoading = false;
    if (activeTab === "home" && container.isConnected) {
      renderCalendarInto(container);
    }
  }
}

const MONTHS_EN = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const WEEKDAYS_EN = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];

export function setCalendarState(next: CalendarState): void {
  state = {
    notes: next.notes || {},
    rem: Array.isArray(next.rem) ? next.rem : [],
    todos: Array.isArray(next.todos) ? next.todos : [],
  };
}

export function renderCalendarInto(container: HTMLElement): void {
  const y = cm.getFullYear();
  const m = cm.getMonth();
  const firstDow = (new Date(y, m, 1).getDay() + 6) % 7;
  const dim = new Date(y, m + 1, 0).getDate();
  const prevDim = new Date(y, m, 0).getDate();
  const todayKey = ymd(new Date());

  const [sy, sm, sd] = sel.split("-").map(Number);
  const selDate = new Date(sy, sm - 1, sd);
  const selLunar = solarToLunar(sd, sm, sy);
  const daysToTet = daysUntilLunarNewYear(selDate);

  const headers = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    .map((h, idx) => `<b class="${idx === 6 ? "sun" : ""}">${h}</b>`)
    .join("");

  let cells = "";
  const totalCells = firstDow + dim <= 35 ? 35 : 42;
  for (let i = 0; i < totalCells; i++) {
    let cy = y;
    let cm0 = m;
    let cd = 0;
    let muted = false;

    if (i < firstDow) {
      cd = prevDim - firstDow + i + 1;
      cm0 = m - 1;
      if (cm0 < 0) {
        cm0 = 11;
        cy = y - 1;
      }
      muted = true;
    } else if (i >= firstDow + dim) {
      cd = i - (firstDow + dim) + 1;
      cm0 = m + 1;
      if (cm0 > 11) {
        cm0 = 0;
        cy = y + 1;
      }
      muted = true;
    } else {
      cd = i - firstDow + 1;
    }

    const k = `${cy}-${pad(cm0 + 1)}-${pad(cd)}`;
    const lunar = solarToLunar(cd, cm0 + 1, cy);
    const lunarLbl = lunar.day === 1 ? `${lunar.day}/${lunar.month}` : String(lunar.day);
    const isSun = i % 7 === 6;
    const isToday = k === todayKey;
    const isSel = k === sel;
    const has = (state.notes[k] && state.notes[k].length > 0) || state.rem.some((r) => r.date === k);

    cells +=
      `<button type="button" class="p2-cal-cell${muted ? " muted" : ""}${isSun ? " sun" : ""}${isToday ? " today" : ""}${isSel ? " sel" : ""}${has ? " has" : ""}" data-d="${k}">` +
      `<span class="p2-c-sol">${cd}</span>` +
      `<span class="p2-c-lun">${lunarLbl}</span>` +
      `</button>`;
  }

  const tetText =
    daysToTet === 0 ? "Happy Lunar New Year!" : `${daysToTet} days until Lunar New Year`;

  const noteItems =
    (state.notes[sel] || [])
      .map((t, i) => `<div class="it"><span>📝 ${esc(t)}</span><u data-dn="${i}">×</u></div>`)
      .join("") +
    state.rem
      .filter((r) => r.date === sel)
      .sort((a, b) => (a.time < b.time ? -1 : 1))
      .map(
        (r) =>
          `<div class="it${r.fired ? " dn" : ""}"><span>⏰ <b>${r.time}</b> ${esc(r.text)}</span><u data-dr="${r.id}">×</u></div>`
      )
      .join("");

  const noteCount = (state.notes[sel]?.length || 0) + state.rem.filter((r) => r.date === sel).length;
  const todos: TodoItem[] = Array.isArray(state.todos) ? state.todos : [];
  const pendingTodos = todos.filter((t) => !t.done).length;

  let rightBodyHtml = "";
  if (activeTab === "calendar") {
    rightBodyHtml =
      `<div class="p2-cal-hdr">` +
      `<b>${MONTHS_EN[m]} ${y}</b>` +
      `<div class="p2-cal-nav">` +
      `<button type="button" data-n="-1" title="Previous month">‹</button>` +
      `<button type="button" data-n="0" title="Today">•</button>` +
      `<button type="button" data-n="1" title="Next month">›</button>` +
      `</div>` +
      `</div>` +
      `<div class="p2-cal-grid">${headers}${cells}</div>` +
      (notesDrawerOpen
        ? `<div class="p2-cal-drawer">` +
          `<div class="il">${noteItems || '<div class="em">No notes for this day</div>'}</div>` +
          `<div class="fm"><input id="ci" placeholder="Add a quick note…"><button type="button" data-a="note">+</button></div>` +
          `</div>`
        : buildCalendarWeatherStrip());
  } else if (activeTab === "todo") {
    const doneCount = todos.length - pendingTodos;
    rightBodyHtml =
      `<div class="p2-cal-hdr">` +
      `<b>✅ Việc cần làm (${pendingTodos})</b>` +
      (doneCount > 0
        ? `<button type="button" class="p2-home-mini-btn" data-todo-clear="1" title="Xóa các việc đã xong">🧹 Dọn (${doneCount})</button>`
        : "") +
      `</div>` +
      `<div class="p2-todo-form">` +
      `<input id="p2-todo-inp" placeholder="Thêm việc cần làm rồi bấm Enter…" />` +
      `<button type="button" data-todo-add="1">+</button>` +
      `</div>` +
      `<div class="p2-todo-list">` +
      (todos.length
        ? todos
            .map(
              (item) =>
                `<div class="p2-todo-row${item.done ? " done" : ""}">` +
                `<button type="button" class="p2-todo-chk" data-todo-tg="${item.id}">${item.done ? "✓" : ""}</button>` +
                `<span class="p2-todo-txt">${esc(item.text)}</span>` +
                `<button type="button" class="p2-todo-del" data-todo-del="${item.id}" title="Xóa">×</button>` +
                `</div>`
            )
            .join("")
        : `<div class="p2-home-empty">Chưa có việc nào. Gõ ở trên để thêm nhanh!</div>`) +
      `</div>`;
  } else {
    const totalSec = screenTimeCache?.totalSeconds ?? 0;
    const topApps = (screenTimeCache?.apps || []).slice(0, 5);
    const maxSec = topApps[0]?.seconds || 1;
    const devTools = devStatusCache?.tools || [];
    const ghUser = devStatusCache?.githubUser || null;
    rightBodyHtml =
      `<div class="p2-cal-hdr">` +
      `<b>📊 Tổng quan hôm nay</b>` +
      `<button type="button" class="p2-home-mini-btn" data-home-refresh="1" title="Làm mới">↻</button>` +
      `</div>` +
      `<div class="p2-home-scroll">` +
      `<div class="p2-home-sec">` +
      `<div class="p2-home-sec-t"><span>⏱️ Screen Time</span><b>${formatDuration(totalSec)}</b></div>` +
      (topApps.length
        ? topApps
            .map((a) => {
              const pct = Math.max(6, Math.round((a.seconds / maxSec) * 100));
              return (
                `<div class="p2-st-row">` +
                `<div class="p2-st-meta"><span>${esc(a.app)}</span><b>${formatDuration(a.seconds)}</b></div>` +
                `<div class="p2-st-bar"><i style="width:${pct}%"></i></div>` +
                `</div>`
              );
            })
            .join("")
        : `<div class="p2-home-empty">Đang ghi nhận thời gian dùng app (0% CPU nền)…</div>`) +
      `</div>` +
      `<div class="p2-home-sec">` +
      `<div class="p2-home-sec-t"><span>⚡ Dev & AI Local</span>${ghUser ? `<b class="p2-gh-tag">@${esc(ghUser)}</b>` : ""}</div>` +
      `<div class="p2-dev-grid">` +
      (devTools.length
        ? devTools
            .map(
              (dt) =>
                `<div class="p2-dev-pill${dt.installed ? " on" : ""}">` +
                `<b>${dt.installed ? "●" : "○"} ${esc(dt.name)}</b>` +
                `<span>${esc(dt.detail)}</span>` +
                `</div>`
            )
            .join("")
        : `<div class="p2-home-empty">Đang kiểm tra công cụ local…</div>`) +
      `</div>` +
      `</div>` +
      `</div>`;
  }

  container.classList.add("p2-cal-card");
  container.innerHTML =
    `<div class="p2-cal-split">` +
    `<div class="p2-cal-left">` +
    `<div class="p2-cal-dow">${WEEKDAYS_EN[selDate.getDay()]}</div>` +
    `<div class="p2-cal-bigday">${sd}</div>` +
    `<div class="p2-cal-my">${MONTHS_EN[sm - 1]} ${sy}</div>` +
    `<div class="p2-cal-lunar">Lunar ${selLunar.day}/${selLunar.month}${selLunar.leap ? " (Leap)" : ""}</div>` +
    `<div class="p2-cal-zodiac">Year of the ${selLunar.zodiacEn}</div>` +
    `<div class="p2-cal-tet">${tetText}</div>` +
    `<div class="p2-cal-tabs">` +
    `<button type="button" class="p2-cal-tab${activeTab === "calendar" ? " on" : ""}" data-cal-tab="calendar">📅 Lịch</button>` +
    `<button type="button" class="p2-cal-tab${activeTab === "todo" ? " on" : ""}" data-cal-tab="todo">✅ To-Do${pendingTodos > 0 ? ` (${pendingTodos})` : ""}</button>` +
    `<button type="button" class="p2-cal-tab${activeTab === "home" ? " on" : ""}" data-cal-tab="home">📊 Home</button>` +
    `</div>` +
    (activeTab === "calendar"
      ? `<button type="button" class="p2-cal-notes-btn" data-toggle-notes="1">` +
        `${notesDrawerOpen ? "Hide notes" : noteCount > 0 ? `Notes (${noteCount})` : "+ Quick note"}` +
        `</button>`
      : "") +
    `</div>` +
    `<div class="p2-cal-right">${rightBodyHtml}</div>` +
    `</div>`;
}

export function handleCalendarClick(container: HTMLElement, target: HTMLElement): boolean {
  const t = target.closest<HTMLElement>("button,u");
  if (!t) return false;
  const d = t.dataset;
  let mutated = false;

  if (d.calTab) {
    activeTab = d.calTab as CalTab;
    renderCalendarInto(container);
    if (activeTab === "home") {
      void refreshHomeMetrics(container);
    } else if (activeTab === "todo") {
      container.querySelector<HTMLInputElement>("#p2-todo-inp")?.focus();
    }
    return true;
  }

  if (d.homeRefresh) {
    void refreshHomeMetrics(container);
    return true;
  }

  if (d.todoAdd) {
    const inp = container.querySelector<HTMLInputElement>("#p2-todo-inp");
    const text = inp?.value.trim() || "";
    if (!text) {
      inp?.focus();
      return true;
    }
    state.todos = [{ id: Date.now(), text, done: false }, ...(state.todos || [])];
    mutated = true;
  } else if (d.todoTg) {
    const id = Number(d.todoTg);
    state.todos = (state.todos || []).map((item) => (item.id === id ? { ...item, done: !item.done } : item));
    mutated = true;
  } else if (d.todoDel) {
    const id = Number(d.todoDel);
    state.todos = (state.todos || []).filter((item) => item.id !== id);
    mutated = true;
  } else if (d.todoClear) {
    state.todos = (state.todos || []).filter((item) => !item.done);
    mutated = true;
  } else if (d.toggleNotes) {
    notesDrawerOpen = !notesDrawerOpen;
  } else if (d.n !== undefined) {
    if (d.n === "0") {
      cm = new Date();
      cm.setDate(1);
      sel = ymd(new Date());
    } else {
      cm.setMonth(cm.getMonth() + Number(d.n));
    }
  } else if (d.d) {
    sel = d.d;
    const [sy, sm] = sel.split("-").map(Number);
    cm = new Date(sy, sm - 1, 1);
  } else if (d.dn !== undefined) {
    state.notes[sel]?.splice(Number(d.dn), 1);
    mutated = true;
  } else if (d.dr) {
    const idx = state.rem.findIndex((r) => String(r.id) === d.dr);
    if (idx >= 0) {
      state.rem.splice(idx, 1);
      mutated = true;
    }
  } else if (d.a === "note") {
    const ci = container.querySelector<HTMLInputElement>("#ci");
    const v = ci?.value.trim() || "";
    if (!v) {
      ci?.focus();
      return true;
    }
    (state.notes[sel] = state.notes[sel] || []).push(v);
    mutated = true;
  } else {
    return false;
  }

  renderCalendarInto(container);
  if (mutated) void safeEmit("calendar:update", state);
  if (d.a === "note") container.querySelector<HTMLInputElement>("#ci")?.focus();
  if (d.todoAdd) container.querySelector<HTMLInputElement>("#p2-todo-inp")?.focus();
  return true;
}

export function handleCalendarKeydown(container: HTMLElement, e: KeyboardEvent): boolean {
  const id = (e.target as HTMLElement | null)?.id;
  if (e.key === "Enter" && id === "ci") {
    container.querySelector<HTMLButtonElement>("[data-a=note]")?.click();
    return true;
  }
  if (e.key === "Enter" && id === "p2-todo-inp") {
    container.querySelector<HTMLButtonElement>("[data-todo-add]")?.click();
    return true;
  }
  return false;
}
