/**
 * Ultra-lightweight Live Lyrics engine powered by lrclib.net (free, no API key).
 * - Fetches ONCE per track change (0 polling)
 * - Caps cache at 20 tracks (~0.08 MB RAM max)
 * - Cleans YouTube/Spotify noise tags ([Official MV], (Lyrics), | Live, etc.)
 * - O(log N) binary search for active line (<0.001ms per tick)
 */

export interface LyricLine {
  timeSec: number;
  text: string;
}

export interface LyricsResult {
  synced: LyricLine[];
  plain: string | null;
}

const CACHE = new Map<string, LyricsResult | null>();
const INFLIGHT = new Map<string, Promise<LyricsResult | null>>();
const MAX_CACHE = 20;

export function cleanTrackForLyrics(rawTitle: string, rawArtist: string): { title: string; artist: string } {
  let title = (rawTitle || "").trim();
  let artist = (rawArtist || "").trim();

  // Strip common YouTube/channel suffixes from artist
  artist = artist
    .replace(/\s*-\s*Topic$/i, "")
    .replace(/\b(Official|VEVO|Music|Channel|Records|Entertainment)\b/gi, "")
    .trim();

  // If YouTube title is "Artist - Song Title (Official MV)" and artist is generic/empty, split it
  const dashSplit = title.match(/^([^-–—|]{2,42})\s[-–—]\s(.+)$/);
  if (dashSplit) {
    const left = dashSplit[1].trim();
    const right = dashSplit[2].trim();
    if (!artist || artist.toLowerCase() === "youtube" || left.length <= 28) {
      if (!artist || artist.toLowerCase() === "youtube") artist = left;
      title = right;
    }
  }

  // Strip bracketed/parenthesized YouTube tags & pipe suffixes
  title = title
    .replace(/\|.*$/g, "")
    .replace(/[\(\[\{][^)\]\}]*(official|mv|video|lyric|audio|live|concert|hd|4k|remix|cover|visualizer|prod\.|feat\.|ft\.)[^)\]\}]*[\)\]\}]/gi, "")
    .replace(/\b(official\s*(music\s*)?video|official\s*mv|lyric\s*video|visualizer|audio)\b/gi, "")
    .replace(/\b(ft\.|feat\.|featuring)\s+[^-–—|]+/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s\-–—'"•·]+|[\s\-–—'"•·]+$/g, "")
    .trim();

  return { title, artist };
}

export function parseLrc(lrc: string): LyricLine[] {
  const lines: LyricLine[] = [];
  if (!lrc) return lines;
  const re = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
  for (const raw of lrc.split(/\r?\n/)) {
    const matches = [...raw.matchAll(re)];
    if (!matches.length) continue;
    const text = raw.replace(re, "").trim();
    if (!text) continue;
    for (const m of matches) {
      const min = Number(m[1]);
      const sec = Number(m[2]);
      const msRaw = m[3] || "0";
      const frac = Number(msRaw) / (msRaw.length === 3 ? 1000 : msRaw.length === 2 ? 100 : 10);
      lines.push({ timeSec: min * 60 + sec + frac, text });
    }
  }
  lines.sort((a, b) => a.timeSec - b.timeSec);
  return lines;
}

export function getActiveLyricLine(lines: readonly LyricLine[], posSec: number): { current: string; next: string } {
  if (!lines.length) return { current: "", next: "" };
  let lo = 0;
  let hi = lines.length - 1;
  let best = -1;
  // Tiny 0.25s lead feels snappier with GSMTC position cadence
  const t = posSec + 0.25;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].timeSec <= t) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (best < 0) {
    return { current: "", next: lines[0]?.text || "" };
  }
  return {
    current: lines[best]?.text || "",
    next: lines[best + 1]?.text || "",
  };
}

function cacheSet(key: string, val: LyricsResult | null): void {
  if (CACHE.size >= MAX_CACHE) {
    const firstKey = CACHE.keys().next().value;
    if (firstKey !== undefined) CACHE.delete(firstKey);
  }
  CACHE.set(key, val);
}

export async function fetchSyncedLyrics(
  rawTitle: string,
  rawArtist: string,
  durationSec?: number
): Promise<LyricsResult | null> {
  const { title, artist } = cleanTrackForLyrics(rawTitle, rawArtist);
  if (!title || title.length < 2) return null;

  const key = `${title.toLowerCase()}|${artist.toLowerCase()}`;
  if (CACHE.has(key)) return CACHE.get(key) ?? null;
  if (INFLIGHT.has(key)) return INFLIGHT.get(key)!;

  const task = (async (): Promise<LyricsResult | null> => {
    try {
      const ctrl = new AbortController();
      const timer = window.setTimeout(() => ctrl.abort(), 5000);
      try {
        // 1. Try exact match first
        if (artist) {
          const params = new URLSearchParams({ track_name: title, artist_name: artist });
          if (durationSec && durationSec > 10) params.set("duration", String(Math.round(durationSec)));
          const r1 = await fetch(`https://lrclib.net/api/get?${params.toString()}`, { signal: ctrl.signal });
          if (r1.ok) {
            const d = (await r1.json()) as { syncedLyrics?: string; plainLyrics?: string };
            if (d?.syncedLyrics) {
              const res: LyricsResult = { synced: parseLrc(d.syncedLyrics), plain: d.plainLyrics || null };
              cacheSet(key, res);
              return res;
            }
          }
        }
        // 2. Fallback to fuzzy search
        const q = artist ? `${title} ${artist}` : title;
        const r2 = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`, { signal: ctrl.signal });
        if (r2.ok) {
          const arr = (await r2.json()) as Array<{ syncedLyrics?: string; plainLyrics?: string; duration?: number }>;
          if (Array.isArray(arr) && arr.length > 0) {
            // Prefer synced lyrics closest to duration
            const withSync = arr.filter((x) => Boolean(x.syncedLyrics));
            const picked = withSync.length
              ? withSync.sort((a, b) => {
                  const da = durationSec && a.duration ? Math.abs(a.duration - durationSec) : 0;
                  const db = durationSec && b.duration ? Math.abs(b.duration - durationSec) : 0;
                  return da - db;
                })[0]
              : arr[0];
            if (picked?.syncedLyrics) {
              const res: LyricsResult = { synced: parseLrc(picked.syncedLyrics), plain: picked.plainLyrics || null };
              cacheSet(key, res);
              return res;
            }
          }
        }
      } finally {
        window.clearTimeout(timer);
      }
      cacheSet(key, null);
      return null;
    } catch {
      return null;
    } finally {
      INFLIGHT.delete(key);
    }
  })();

  INFLIGHT.set(key, task);
  return task;
}
