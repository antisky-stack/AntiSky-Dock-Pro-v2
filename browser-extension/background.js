const WS_URL = "ws://127.0.0.1:47891";
let ws = null;
let syncTimer = null;
let lastMediaQueue = null;
const previewCache = new Map(); // tabId -> dataUrl

async function requestMediaQueueFromTabs() {
  if (lastMediaQueue && Array.isArray(lastMediaQueue.items) && lastMediaQueue.items.length > 0) {
    sendJson(lastMediaQueue);
  }
  try {
    const tabs = await chrome.tabs.query({
      url: [
        "*://*.youtube.com/*",
        "*://open.spotify.com/*",
        "*://soundcloud.com/*",
      ],
    });
    // Scan audible (currently playing) tabs last so they win if multiple tabs are open
    tabs.sort((a, b) => Number(Boolean(a.audible)) - Number(Boolean(b.audible)));
    for (const t of tabs) {
      if (typeof t.id === "number") {
        chrome.tabs.sendMessage(t.id, { cmd: "scan-media-queue" }).catch(() => {});
      }
    }
  } catch {
    // ignore
  }
}

function detectBrowserName() {
  const ua = navigator.userAgent || "";
  if (ua.includes("coc_coc_browser")) return "Cốc Cốc";
  if (ua.includes("Edg/")) return "Edge";
  if (ua.includes("Brave")) return "Brave";
  if (ua.includes("OPR/")) return "Opera";
  return "Chrome";
}

function colorForUrl(url) {
  const u = (url || "").toLowerCase();
  if (u.includes("youtube.com")) return "#ef4444";
  if (u.includes("github.com")) return "#64748b";
  if (u.includes("google.com") || u.includes("maps.google")) return "#22c55e";
  if (u.includes("facebook.com") || u.includes("zalo")) return "#3b82f6";
  if (u.includes("spotify.com")) return "#10b981";
  if (u.includes("laravel.com")) return "#fb7185";
  if (u.includes("localhost") || u.includes("127.0.0.1")) return "#f59e0b";
  return "#6366f1";
}

function sendJson(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(obj));
    } catch {
      // ignore
    }
  }
}

async function captureActivePreview(windowId, tabId) {
  try {
    const dataUrl = await chrome.tabs.captureVisibleTab(windowId, {
      format: "jpeg",
      quality: 42,
    });
    if (dataUrl) {
      previewCache.set(tabId, dataUrl);
      // Keep cache bounded to 40 tabs
      if (previewCache.size > 40) {
        const firstKey = previewCache.keys().next().value;
        previewCache.delete(firstKey);
      }
      sendJson({ type: "preview", tabId, dataUrl });
    }
  } catch {
    // chrome:// or restricted pages cannot be captured — ignore gracefully
  }
}

async function pushAllTabs() {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  try {
    // Query ALL windows of this browser (e.g. YouTube window + Work window)
    const tabs = await chrome.tabs.query({});
    const browserName = detectBrowserName();
    const mapped = tabs.map((t) => ({
      id: t.id,
      windowId: t.windowId,
      title: t.title || "Tab mới",
      url: (t.url || "").replace(/^https?:\/\//, ""),
      favIconUrl: t.favIconUrl || null,
      active: Boolean(t.active),
      browser: browserName,
      color: colorForUrl(t.url),
      previewDataUrl: previewCache.get(t.id) || null,
    }));
    sendJson({
      type: "tabs",
      browser: browserName,
      tabs: mapped,
    });
  } catch {
    // ignore
  }
}

function scheduleSync() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    void pushAllTabs();
  }, 120);
}

async function handleCommand(msg) {
  if (!msg || !msg.cmd) return;
  try {
    if (msg.cmd === "sync") {
      await pushAllTabs();
      await requestMediaQueueFromTabs();
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (activeTab && activeTab.id && activeTab.windowId) {
        await captureActivePreview(activeTab.windowId, activeTab.id);
      }
    } else if (msg.cmd === "sync-media-queue") {
      await requestMediaQueueFromTabs();
    } else if (msg.cmd === "capture" && typeof msg.tabId === "number" && typeof msg.windowId === "number") {
      await captureActivePreview(msg.windowId, msg.tabId);
    } else if (msg.cmd === "activate" && typeof msg.tabId === "number") {
      await chrome.tabs.update(msg.tabId, { active: true });
      if (typeof msg.windowId === "number") {
        await chrome.windows.update(msg.windowId, { focused: true });
      }
    } else if (msg.cmd === "close" && typeof msg.tabId === "number") {
      await chrome.tabs.remove(msg.tabId);
      previewCache.delete(msg.tabId);
    } else if (msg.cmd === "move" && typeof msg.tabId === "number" && typeof msg.index === "number") {
      await chrome.tabs.move(msg.tabId, { index: msg.index });
    } else if (msg.cmd === "play-queue-item" && typeof msg.tabId === "number") {
      let played = false;
      try {
        const res = await chrome.tabs.sendMessage(msg.tabId, {
          cmd: "play-queue-item",
          index: msg.index,
          url: msg.url || "",
          kind: msg.kind || "",
          id: msg.id || "",
        });
        played = Boolean(res && res.ok);
      } catch {
        played = false;
      }
      if (!played && typeof msg.url === "string" && msg.url.startsWith("http")) {
        await chrome.tabs.update(msg.tabId, { url: msg.url });
      }
    }
  } catch {
    // ignore closed tab errors
  }
}

function connect() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }
  try {
    ws = new WebSocket(WS_URL);
    ws.onopen = async () => {
      await pushAllTabs();
      await requestMediaQueueFromTabs();
      try {
        const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (activeTab && activeTab.id && activeTab.windowId) {
          await captureActivePreview(activeTab.windowId, activeTab.id);
        }
      } catch {
        // ignore
      }
    };
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        void handleCommand(msg);
      } catch {
        // ignore
      }
    };
    ws.onclose = () => {
      ws = null;
      setTimeout(connect, 3000);
    };
    ws.onerror = () => {
      try {
        ws?.close();
      } catch {
        // ignore
      }
    };
  } catch {
    setTimeout(connect, 3000);
  }
}

// Keep MV3 service worker alive & connected
chrome.alarms.create("antisky-keepalive", { periodInMinutes: 0.4 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "antisky-keepalive") {
    connect();
    if (ws && ws.readyState === WebSocket.OPEN) {
      void requestMediaQueueFromTabs();
    }
  }
});

chrome.tabs.onCreated.addListener(scheduleSync);
chrome.tabs.onRemoved.addListener((tabId) => {
  previewCache.delete(tabId);
  if (lastMediaQueue && lastMediaQueue.tabId === tabId) {
    lastMediaQueue = null;
    sendJson({ type: "media-queue", tabId, items: [] });
  }
  scheduleSync();
});
chrome.tabs.onMoved.addListener(scheduleSync);
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === "complete" && tab.active && tab.windowId) {
    void captureActivePreview(tab.windowId, tabId);
  }
  if (changeInfo.title || changeInfo.url || changeInfo.favIconUrl || changeInfo.status === "complete") {
    scheduleSync();
  }
  if (
    (changeInfo.status === "complete" || changeInfo.audible === true) &&
    tab.url &&
    /(youtube\.com|open\.spotify\.com|soundcloud\.com)/i.test(tab.url)
  ) {
    setTimeout(() => {
      chrome.tabs.sendMessage(tabId, { cmd: "scan-media-queue" }).catch(() => {});
    }, 1200);
  }
});
chrome.tabs.onActivated.addListener((activeInfo) => {
  scheduleSync();
  setTimeout(() => {
    void captureActivePreview(activeInfo.windowId, activeInfo.tabId);
  }, 180);
});
chrome.windows.onFocusChanged.addListener((windowId) => {
  if (windowId !== chrome.windows.WINDOW_ID_NONE) {
    scheduleSync();
  }
});

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || msg.type !== "media-queue") return;
  const tab = sender && sender.tab;
  if (!tab || typeof tab.id !== "number") return;
  const items = Array.isArray(msg.items) ? msg.items.slice(0, 20) : [];
  // Ignore empty queue from non-owner tabs (e.g. YouTube Home) so they never wipe the playing tab's playlist!
  if (items.length === 0) {
    if (!lastMediaQueue || lastMediaQueue.tabId !== tab.id) return;
  }
  // If another tab is currently audible and already owns a queue, don't let a silent background tab hijack it
  if (
    lastMediaQueue &&
    lastMediaQueue.tabId !== tab.id &&
    lastMediaQueue.items.length > 0 &&
    !tab.audible &&
    !tab.active
  ) {
    return;
  }
  const payload = {
    type: "media-queue",
    browser: detectBrowserName(),
    tabId: tab.id,
    windowId: tab.windowId,
    site: msg.site || "Media",
    tabUrl: msg.tabUrl || tab.url || "",
    items,
  };
  lastMediaQueue = items.length > 0 ? payload : null;
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    connect();
  } else {
    sendJson(payload);
  }
});

connect();
