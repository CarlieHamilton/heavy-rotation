import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";

const COVER_CACHE_PATH = join(process.cwd(), "data", "cover-cache.json");
const CAA_BASE = "https://coverartarchive.org";
const ITUNES_BASE = "https://itunes.apple.com/search";
const MIN_INTERVAL_MS = 1000;
const FETCH_TIMEOUT_MS = 15000;

type CoverCache = Record<string, { url: string | null; fetchedAt: number }>;

let lastRequestTime = 0;

export interface CoverLookupInput {
  trackName: string;
  artistName: string;
  albumName: string | null;
  releaseMbid: string | null;
}

export function loadCache(): CoverCache {
  if (!existsSync(COVER_CACHE_PATH)) return {};
  try {
    return JSON.parse(readFileSync(COVER_CACHE_PATH, "utf8")) as CoverCache;
  } catch {
    return {};
  }
}

export function saveCache(cache: CoverCache): void {
  mkdirSync(dirname(COVER_CACHE_PATH), { recursive: true });
  writeFileSync(COVER_CACHE_PATH, JSON.stringify(cache, null, 2));
}

async function throttle(): Promise<void> {
  const now = Date.now();
  const elapsed = now - lastRequestTime;
  if (elapsed < MIN_INTERVAL_MS) {
    await new Promise((resolve) => setTimeout(resolve, MIN_INTERVAL_MS - elapsed));
  }
  lastRequestTime = Date.now();
}

async function fetchWithRetry(url: string, maxRetries = 3): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    await throttle();
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
      const res = await fetch(url, {
        headers: { "User-Agent": "heavy-rotation/1.0 (personal use)" },
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (res.status === 429) {
        const retryAfter = res.headers.get("Retry-After");
        const delay = retryAfter ? parseInt(retryAfter, 10) * 1000 : 2000 * (attempt + 1);
        await new Promise((resolve) => setTimeout(resolve, delay));
        continue;
      }
      return res;
    } catch (err) {
      lastError = err;
      await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
    }
  }
  throw lastError;
}

async function lookupCaa(releaseMbid: string): Promise<string | null> {
  const url = `${CAA_BASE}/release/${encodeURIComponent(releaseMbid)}/front-500`;
  const res = await fetchWithRetry(url);
  if (res.status === 404) return null;
  if (!res.ok) return null;
  return url;
}

async function lookupItunes(artistName: string, trackName: string): Promise<string | null> {
  const term = encodeURIComponent(`${artistName} ${trackName}`);
  const url = `${ITUNES_BASE}?term=${term}&entity=album&limit=1`;
  const res = await fetchWithRetry(url);
  if (!res.ok) return null;
  const data = (await res.json()) as { results?: Array<{ artworkUrl100?: string }> };
  const artwork = data.results?.[0]?.artworkUrl100;
  if (!artwork) return null;
  return artwork.replace(/100x100\b/, "500x500");
}

export async function resolveAllCovers(
  tracks: Array<CoverLookupInput & { coverUrl: string | null }>,
  cache: CoverCache,
): Promise<Map<string, string | null>> {
  const resolved = new Map<string, string | null>();

  for (const track of tracks) {
    const key = `${track.trackName.toLowerCase()}|||${track.artistName.toLowerCase()}`;
    if (resolved.has(key)) continue;

    let url: string | null = null;

    try {
      if (track.releaseMbid) {
      const cacheKey = `caa:${track.releaseMbid}`;
      if (cacheKey in cache) {
        url = cache[cacheKey].url;
      } else {
        url = await lookupCaa(track.releaseMbid);
        cache[cacheKey] = { url, fetchedAt: Date.now() };
      }
    } else {
      const cacheKey = `itunes:${track.artistName.toLowerCase()}|||${track.trackName.toLowerCase()}`;
      if (cacheKey in cache) {
        url = cache[cacheKey].url;
      } else {
        url = await lookupItunes(track.artistName, track.trackName);
        cache[cacheKey] = { url, fetchedAt: Date.now() };
      }
    }

    } catch {
      url = null;
    }

    resolved.set(key, url);
  }

  return resolved;
}
