// antiSky Dock Bridge — Lightweight Media Queue Extractor (YouTube, YT Music, Spotify Web, SoundCloud)
(function () {
  "use strict";
  if (window.__antiskyMediaQueueInit) return;
  window.__antiskyMediaQueueInit = true;

  const host = (location.hostname || "").toLowerCase();
  const isYtMusic = host.includes("music.youtube.com");
  const isYouTube = !isYtMusic && host.includes("youtube.com");
  const isSpotify = host.includes("open.spotify.com");
  const isSoundCloud = host.includes("soundcloud.com");

  let lastSig = "";
  let scanTimer = 0;

  function cleanText(el) {
    return (el && el.textContent ? el.textContent : "").replace(/\s+/g, " ").trim();
  }

  function extractYouTubeId(href) {
    if (!href) return "";
    const m = href.match(/[?&]v=([\w-]{11})/) || href.match(/\/shorts\/([\w-]{11})/);
    return m ? m[1] : "";
  }

  function scanYouTube() {
    const curId = extractYouTubeId(location.href);
    const items = [];
    const seen = new Set();

    // 1. Active Playlist / Mix panel first (true queue!)
    const panelRows = document.querySelectorAll("ytd-playlist-panel-video-renderer");
    if (panelRows.length > 0) {
      panelRows.forEach((row, idx) => {
        if (items.length >= 20) return;
        const link = row.querySelector("a#wc-endpoint") || row.querySelector("a[href*='watch']");
        const href = link ? link.getAttribute("href") || "" : "";
        const id = extractYouTubeId(href);
        const title = cleanText(row.querySelector("#video-title"));
        if (!title) return;
        const key = id || `${title}:${idx}`;
        if (seen.has(key)) return;
        seen.add(key);
        const artist = cleanText(row.querySelector("#byline"));
        const duration = cleanText(row.querySelector("span.ytd-thumbnail-overlay-time-status-renderer, #text.ytd-thumbnail-overlay-time-status-renderer, .badge-shape-wiz__text"));
        const img = row.querySelector("img");
        const thumb = (img && img.src && img.src.startsWith("http") ? img.src : "") || (id ? `https://i.ytimg.com/vi/${id}/mqdefault.jpg` : "");
        const active = row.hasAttribute("selected") || (Boolean(curId) && id === curId);
        const url = href ? new URL(href, location.origin).href : "";
        items.push({ id: key, title, artist, duration, thumb, url, active, index: idx, kind: "playlist" });
      });
      if (items.length > 0) return { site: "YouTube Playlist", items };
    }

    // 2. Fallback: Up Next / Related videos sidebar on watch page (classic + 2025/2026 yt-lockup-view-model-wiz)
    const related = document.querySelectorAll(
      "ytd-compact-video-renderer, yt-lockup-view-model, ytd-playlist-video-renderer"
    );
    related.forEach((row, idx) => {
      if (items.length >= 16) return;
      const link = row.querySelector("a[href*='/watch?v='], a#thumbnail, a#video-title");
      const href = link ? link.getAttribute("href") || "" : "";
      const id = extractYouTubeId(href);
      if (!id || seen.has(id)) return;
      const titleEl = row.querySelector(
        "#video-title, .yt-lockup-metadata-view-model-wiz__title, .yt-lockup-metadata-view-model__title, h3 a, h3 span.yt-core-attributed-string, h3"
      );
      const title = cleanText(titleEl) || (link ? (link.getAttribute("title") || "").trim() : "");
      if (!title) return;
      seen.add(id);
      const artist = cleanText(
        row.querySelector(
          "ytd-channel-name #text, .yt-content-metadata-view-model-wiz__metadata-text, .yt-content-metadata-view-model__metadata-text, #channel-name #text"
        )
      );
      const duration = cleanText(
        row.querySelector(
          "span.ytd-thumbnail-overlay-time-status-renderer, .badge-shape-wiz__text, .yt-badge-shape__text, badge-shape"
        )
      );
      const thumb = `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
      const url = href ? new URL(href, location.origin).href : `https://www.youtube.com/watch?v=${id}`;
      items.push({ id, title, artist, duration, thumb, url, active: id === curId, index: idx, kind: "upnext" });
    });

    // 3. Universal DOM fallback (immune to YouTube CSS class renames): scan #playlist / #secondary watch links
    if (items.length === 0) {
      const scope =
        document.querySelector("ytd-playlist-panel-renderer, #secondary-inner, #secondary, #related") ||
        document.body;
      if (scope) {
        const links = scope.querySelectorAll('a[href*="/watch?v="], a[href*="watch?v="]');
        links.forEach((a, idx) => {
          if (items.length >= 16) return;
          const href = a.getAttribute("href") || "";
          const id = extractYouTubeId(href);
          if (!id || id === curId || seen.has(id)) return;
          const title = (
            a.getAttribute("title") ||
            a.getAttribute("aria-label") ||
            cleanText(a) ||
            ""
          )
            .replace(/\s+/g, " ")
            .trim();
          // Skip bare thumbnail links with no title text (wait for the title <a> with same video id)
          if (!title || title.length < 3 || /^\d+:\d+/.test(title)) return;
          seen.add(id);
          const url = new URL(href, location.origin).href;
          items.push({
            id,
            title,
            artist: "",
            duration: "",
            thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
            url,
            active: false,
            index: idx,
            kind: "upnext",
          });
        });
      }
    }

    return { site: "YouTube", items };
  }

  function scanYouTubeMusic() {
    const items = [];
    const rows = document.querySelectorAll("ytmusic-player-queue-item");
    rows.forEach((row, idx) => {
      if (items.length >= 20) return;
      const title = cleanText(row.querySelector(".song-title"));
      if (!title) return;
      const artist = cleanText(row.querySelector(".byline"));
      const duration = cleanText(row.querySelector(".duration"));
      const img = row.querySelector("img");
      const thumb = img && img.src && img.src.startsWith("http") ? img.src : "";
      const active = row.hasAttribute("selected") || row.getAttribute("play-button-state") === "playing";
      items.push({ id: `ytm:${idx}:${title}`, title, artist, duration, thumb, url: "", active, index: idx, kind: "ytmusic" });
    });
    return { site: "YouTube Music", items };
  }

  function scanSpotify() {
    const items = [];
    const rows = document.querySelectorAll('[data-testid="tracklist-row"]');
    rows.forEach((row, idx) => {
      if (items.length >= 20) return;
      const titleEl = row.querySelector('a[data-testid="internal-track-link"] div, div[dir="auto"]');
      const title = cleanText(titleEl);
      if (!title) return;
      const artistEl = row.querySelector('span a[href*="/artist/"]');
      const artist = cleanText(artistEl);
      const img = row.querySelector("img");
      const thumb = img && img.src && img.src.startsWith("http") ? img.src : "";
      const active = row.getAttribute("aria-selected") === "true" || Boolean(row.querySelector('[aria-label*="Pause"], [aria-label*="Tạm dừng"]'));
      items.push({ id: `sp:${idx}:${title}`, title, artist, duration: "", thumb, url: "", active, index: idx, kind: "spotify" });
    });
    return { site: "Spotify", items };
  }

  function scanSoundCloud() {
    const items = [];
    const rows = document.querySelectorAll(".queueItemView");
    rows.forEach((row, idx) => {
      if (items.length >= 20) return;
      const title = cleanText(row.querySelector(".queueItemView__title a, .queueItemView__title"));
      if (!title) return;
      const artist = cleanText(row.querySelector(".queueItemView__username"));
      const active = row.classList.contains("m-active");
      items.push({ id: `sc:${idx}:${title}`, title, artist, duration: "", thumb: "", url: "", active, index: idx, kind: "soundcloud" });
    });
    return { site: "SoundCloud", items };
  }

  function scanAndPush(force) {
    let res = { site: "", items: [] };
    try {
      if (isYouTube) res = scanYouTube();
      else if (isYtMusic) res = scanYouTubeMusic();
      else if (isSpotify) res = scanSpotify();
      else if (isSoundCloud) res = scanSoundCloud();
    } catch {
      return;
    }

    // Never overwrite another playing tab's queue with an empty array from YouTube Home/Search
    if (res.items.length === 0 && !force) return;

    const sig = res.site + "|" + res.items.map((x) => `${x.id}:${x.active ? 1 : 0}`).join(",");
    if (!force && sig === lastSig) return;
    lastSig = sig;
    try {
      chrome.runtime.sendMessage({
        type: "media-queue",
        site: res.site,
        tabUrl: location.href,
        items: res.items,
      });
    } catch {
      // extension context invalidated
    }
  }

  function scheduleScan(delayMs) {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(() => scanAndPush(false), delayMs || 450);
  }

  // Click target track in DOM so playback switches without reloading the tab
  function playQueueItem(msg) {
    const idx = typeof msg.index === "number" ? msg.index : -1;
    const url = typeof msg.url === "string" ? msg.url : "";
    try {
      if (isYouTube) {
        const panelRows = document.querySelectorAll("ytd-playlist-panel-video-renderer");
        if (msg.kind === "playlist" && idx >= 0 && panelRows[idx]) {
          const a = panelRows[idx].querySelector("a#wc-endpoint") || panelRows[idx].querySelector("a[href*='watch']");
          if (a) {
            a.click();
            scheduleScan(900);
            return true;
          }
        }
        if (url) {
          const allLinks = document.querySelectorAll("a#wc-endpoint, a#thumbnail, a[href*='/watch?v=']");
          const targetId = extractYouTubeId(url);
          for (const a of allLinks) {
            if (targetId && extractYouTubeId(a.getAttribute("href") || "") === targetId) {
              a.click();
              scheduleScan(900);
              return true;
            }
          }
          location.href = url;
          return true;
        }
      } else if (isYtMusic && idx >= 0) {
        const rows = document.querySelectorAll("ytmusic-player-queue-item");
        const row = rows[idx];
        if (row) {
          const playBtn = row.querySelector("ytmusic-play-button-renderer") || row;
          playBtn.click();
          scheduleScan(700);
          return true;
        }
      } else if (isSpotify && idx >= 0) {
        const rows = document.querySelectorAll('[data-testid="tracklist-row"]');
        const row = rows[idx];
        if (row) {
          const btn = row.querySelector("button[aria-label]") || row;
          btn.click();
          scheduleScan(700);
          return true;
        }
      } else if (isSoundCloud && idx >= 0) {
        const rows = document.querySelectorAll(".queueItemView");
        const row = rows[idx];
        if (row) {
          const btn = row.querySelector(".queueItemView__artwork, .queueItemView__title a") || row;
          btn.click();
          scheduleScan(700);
          return true;
        }
      }
    } catch {
      // fallback handled by background.js
    }
    return false;
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg) return;
    if (msg.cmd === "scan-media-queue") {
      scanAndPush(true);
      sendResponse({ ok: true });
    } else if (msg.cmd === "play-queue-item") {
      const ok = playQueueItem(msg);
      sendResponse({ ok });
    }
  });

  window.addEventListener("yt-navigate-finish", () => scheduleScan(800));
  window.addEventListener("popstate", () => scheduleScan(800));
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) scheduleScan(500);
  });

  // Low-frequency lightweight sync (4s) only when video/audio exists or tab is visible
  setInterval(() => {
    if (!document.hidden || document.querySelector("video, audio")) {
      scanAndPush(false);
    }
  }, 4000);

  scheduleScan(1200);
})();
