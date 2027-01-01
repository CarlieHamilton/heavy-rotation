import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";

export function getCoverCachePath(): string {
  return process.env.COVER_CACHE_PATH ?? join(process.cwd(), "data", "cover-cache.json");
}
const COVER_OVERRIDES_PATH = join(process.cwd(), "data", "cover-overrides.json");
const CAA_BASE = "https://coverartarchive.org";
const ITUNES_BASE = "https://itunes.apple.com/search";
const MIN_INTERVAL_MS = 1000;
const FETCH_TIMEOUT_MS = 15000;

export type CoverSource = "caa" | "itunes" | "override" | null;

export interface CoverResolution {
  url: string | null;
  source: CoverSource;
}

export type CoverCache = Record<string, { url: string | null; fetchedAt: number }>;

let lastRequestTime = 0;

export interface CoverLookupInput {
  trackName: string;
  artistName: string;
  albumName: string | null;
  releaseMbid: string | null;
}

export function loadCache(): CoverCache {
  const coverCachePath = getCoverCachePath();
  if (!existsSync(coverCachePath)) return {};
  try {
    return JSON.parse(readFileSync(coverCachePath, "utf8")) as CoverCache;
  } catch {
    return {};
  }
}

export function saveCache(cache: CoverCache): void {
  const coverCachePath = getCoverCachePath();
  mkdirSync(dirname(coverCachePath), { recursive: true });
  writeFileSync(coverCachePath, JSON.stringify(cache, null, 2));
}

export async function throttle(): Promise<void> {
  const now = Date.now();
  const elapsed = now - lastRequestTime;
  if (elapsed < MIN_INTERVAL_MS) {
    await new Promise((resolve) => setTimeout(resolve, MIN_INTERVAL_MS - elapsed));
  }
  lastRequestTime = Date.now();
}

export async function fetchWithRetry(url: string, maxRetries = 3): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    await throttle();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": "heavy-rotation/1.0 (personal use)" },
        signal: controller.signal,
      });
      if (res.status === 429) {
        const retryAfter = res.headers.get("Retry-After");
        const parsed = retryAfter ? parseInt(retryAfter, 10) : NaN;
        const delay = Number.isFinite(parsed)
          ? Math.min(Math.max(parsed * 1000, 1000), 60000)
          : 2000 * (attempt + 1);
        lastError = new Error(`HTTP 429`);
        await new Promise((resolve) => setTimeout(resolve, delay));
        continue;
      }
      return res;
    } catch (err) {
      lastError = err;
      await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
    } finally {
      clearTimeout(timeoutId);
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

function normalizeName(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Loose but conservative match: equal, or one contains the other (min length 4). */
function nameMatches(candidate: string | undefined, target: string): boolean {
  if (!candidate) return false;
  const a = normalizeName(candidate);
  const b = normalizeName(target);
  if (!a || !b) return false;
  if (a === b) return true;
  const shorter = a.length < b.length ? a : b;
  return (a.includes(b) || b.includes(a)) && shorter.length >= 4;
}

/**
 * iTunes fallback: search songs (not albums) and keep only results whose track
 * AND artist match, preferring the result whose album matches the known
 * albumName. Takes that track's album artwork. Returns null if nothing matches,
 * so we never attach a confidently-wrong cover.
 */
async function lookupItunes(
  artistName: string,
  trackName: string,
  albumName: string | null,
): Promise<string | null> {
  const term = encodeURIComponent(`${artistName} ${trackName}`);
  const url = `${ITUNES_BASE}?term=${term}&entity=song&limit=10`;
  const res = await fetchWithRetry(url);
  if (!res.ok) return null;
  const data = (await Promise.race([
    res.json(),
    new Promise((_, reject) => setTimeout(() => reject(new Error("body timeout")), FETCH_TIMEOUT_MS)),
  ])) as {
    results?: Array<{
      trackName?: string;
      artistName?: string;
      collectionName?: string;
      artworkUrl100?: string;
    }>;
  };

  const matches = (data.results ?? [])
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => nameMatches(r.artistName, artistName) && nameMatches(r.trackName, trackName));

  if (matches.length === 0) return null;

  let best: { r: (typeof matches)[number]["r"]; i: number } | null = null;
  if (albumName) {
    const exact = matches.find(({ r }) => normalizeName(r.collectionName ?? "") === normalizeName(albumName));
    const partial = exact ?? matches.find(({ r }) => nameMatches(r.collectionName, albumName));
    if (partial) best = partial;
    else return null; // known album but no collection match → avoid wrong cover
  } else {
    best = matches[0];
  }

  const artwork = best!.r.artworkUrl100;
  if (!artwork) return null;
  return artwork.replace(/100x100/, "500x500");
}

export async function resolveAllCovers(
  tracks: Array<CoverLookupInput & { coverUrl: string | null }>,
  cache: CoverCache,
  opts: { refreshItunes?: boolean; concurrency?: number } = {},
): Promise<Map<string, CoverResolution>> {
  const resolved = new Map<string, CoverResolution>();

  // Dedup keys
  const unique: Array<CoverLookupInput & { coverUrl: string | null }> = [];
  const indexByKey = new Map<string, number>();
  for (const track of tracks) {
    const key = `${track.trackName.toLowerCase()}|||${track.artistName.toLowerCase()}`;
    const idx = indexByKey.get(key);
    if (idx === undefined) {
      indexByKey.set(key, unique.length);
      unique.push(track);
    } else if (!unique[idx].releaseMbid && track.releaseMbid) {
      unique[idx] = track;
    }
  }

  const concurrency = Math.max(1, opts.concurrency ?? 4);
  let done = 0;
  const total = unique.length;

  async function processTrack(track: CoverLookupInput & { coverUrl: string | null }) {
    const key = `${track.trackName.toLowerCase()}|||${track.artistName.toLowerCase()}`;
    let url: string | null = null;
    let source: CoverSource = null;
    try {
      if (track.releaseMbid) {
        const cacheKey = `caa:${track.releaseMbid}`;
        if (cacheKey in cache && !opts.refreshItunes) {
          url = cache[cacheKey].url;
          source = url ? "caa" : null;
        } else {
          url = await lookupCaa(track.releaseMbid);
          cache[cacheKey] = { url, fetchedAt: Date.now() };
          source = url ? "caa" : null;
        }
      } else {
        const cacheKey = track.albumName
          ? `itunes:${track.artistName.toLowerCase()}|||${track.trackName.toLowerCase()}|||${track.albumName.toLowerCase()}`
          : `itunes:${track.artistName.toLowerCase()}|||${track.trackName.toLowerCase()}`;
        if (cacheKey in cache && !opts.refreshItunes) {
          url = cache[cacheKey].url;
          source = url ? "itunes" : null;
        } else {
          url = await lookupItunes(track.artistName, track.trackName, track.albumName);
          cache[cacheKey] = { url, fetchedAt: Date.now() };
          source = url ? "itunes" : null;
        }
      }
    } catch {
      url = null;
      source = null;
    }
    resolved.set(key, { url, source });
    done++;
    if (done % 25 === 0) saveCache(cache);
    if (done % 10 === 0 || done === total) {
      console.log(`[covers] ${done}/${total}`);
    }
  }

  // bounded concurrency
  let idx = 0;
  async function worker() {
    while (idx < unique.length) {
      const i = idx++;
      await processTrack(unique[i]);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  return resolved;
}

export function loadOverrides(): Record<string, string | null> {
  if (!existsSync(COVER_OVERRIDES_PATH)) return {};
  try {
    return JSON.parse(readFileSync(COVER_OVERRIDES_PATH, "utf8")) as Record<string, string | null>;
  } catch {
    return {};
  }
}

/** Apply manual overrides on top of resolved covers. Key = "track|||artist" (lowercased). */
export function applyOverrides(
  resolved: Map<string, CoverResolution>,
  overrides: Record<string, string | null>,
): Map<string, CoverResolution> {
  for (const [key, url] of Object.entries(overrides)) {
    resolved.set(key, { url, source: "override" });
  }
  return resolved;
}
