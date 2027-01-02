import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DayDetail, DailyDetailData } from "../web/types.js";
import { config } from "../config.js";
import { openDb } from "../db.js";
import { loadCache, resolveAllCovers, saveCache, loadOverrides, applyOverrides, fetchWithRetry, throttle, type CoverResolution, type CoverCache } from "./covers.js";

const OUT_DIR = join(process.cwd(), "public", "data");
const TOP_N = 10;
const MAX_WEEKS = 52;
const RECENT_ARTIST_WINDOW_DAYS = 14;
const ARTIST_IMAGE_CAP = 300;

const _brisbaneFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: config.timezone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function formatBrisbaneDate(ts: number): string {
  return _brisbaneFmt.format(new Date(ts * 1000));
}

export function getMondayKey(ts: number): string {
  const dateStr = formatBrisbaneDate(ts);
  const d = new Date(`${dateStr}T00:00:00Z`);
  const dayOfWeek = d.getUTCDay();
  const offset = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  d.setUTCDate(d.getUTCDate() - offset);
  return d.toISOString().slice(0, 10);
}

export function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function keyOf(trackName: string, artistName: string): string {
  return `${trackName.toLowerCase()}|||${artistName.toLowerCase()}`;
}

type WeekPlay = {
  weekKey: string;
  trackKey: string;
  trackName: string;
  artistName: string;
  albumName: string | null;
  releaseMbid: string | null;
  plays: number;
  albumCounts: Map<string, { albumName: string | null; releaseMbid: string | null; count: number }>;
};

type RankedTrack = {
  trackName: string;
  artistName: string;
  albumName: string | null;
  releaseMbid: string | null;
  coverUrl: string | null;
  coverSource: "caa" | "itunes" | "override" | null;
  plays: number;
  rank: number;
};

type TrackState = {
  weeksOnChart: number;
  consecutiveWeeksAtNo1: number;
  peakRank: number;
  firstWeek: string | null;
  lastWeek: string | null;
};

type ChartTrack = {
  rank: number;
  plays: number;
  trackName: string;
  artistName: string;
  albumName: string | null;
  releaseMbid: string | null;
  coverUrl: string | null;
  coverSource: "caa" | "itunes" | "override" | null;
  delta: string;
  weeksOnChart: number;
  consecutiveWeeksAtNo1: number;
  peakRank: number;
};

type ChartWeek = {
  weekStart: string;
  weekEnd: string;
  tracks: ChartTrack[];
};

type TrackMeta = {
  trackName: string;
  artistName: string;
  albumName: string | null;
  releaseMbid: string | null;
};

type LongevityTrack = {
  rank: number;
  trackName: string;
  artistName: string;
  albumName: string | null;
  releaseMbid: string | null;
  coverUrl: string | null;
  coverSource: "caa" | "itunes" | "override" | null;
  weeksOnChart: number;
  peakRank: number;
  consecutiveWeeksAtNo1: number;
  firstWeek: string | null;
  lastWeek: string | null;
};

type LongevityData = {
  tracks: LongevityTrack[];
  generatedAt: string;
};

export type ArtistTopTrack = {
  rank: number;
  trackName: string;
  artistName: string;
  albumName: string | null;
  releaseMbid: string | null;
  coverUrl: string | null;
  coverSource: "caa" | "itunes" | "override" | null;
  plays: number;
  firstPlayed: string | null;
  lastPlayed: string | null;
  peakRank: number | null;
};

export type ArtistEntry = {
  artistKey: string;
  artistName: string;
  artistMbid: string | null;
  artistImageUrl: string | null;
  totalPlays: number;
  plays52weeks: number;
  tracks: ArtistTopTrack[];
  tracks52weeks: ArtistTopTrack[];
};

export type ArtistsData = {
  artists: Record<string, ArtistEntry>;
  generatedAt: string;
};

export type BuildChartsInput = {
  listened_at: number;
  track_name: string;
  artist_name: string;
  album_name: string | null;
  release_mbid: string | null;
  track_mbid: string | null;
  artist_mbid?: string | null;
}[];

export function aggregateChartData(
  rows: BuildChartsInput,
  opts: { filterWeeks?: Set<string>; usePeakRankTiebreak?: boolean } = {},
): {
  chartWeeks: ChartWeek[];
  trackState: Map<string, TrackState>;
  trackMeta: Map<string, TrackMeta>;
} {
  const { filterWeeks, usePeakRankTiebreak = false } = opts;

  // Group plays by (weekKey, trackKey)
  const weekPlays = new Map<string, WeekPlay>();

  for (const row of rows) {
    const weekKey = getMondayKey(row.listened_at);
    if (filterWeeks && !filterWeeks.has(weekKey)) continue;
    const trackKey = keyOf(row.track_name, row.artist_name);
    const combinedKey = `${weekKey}|||${trackKey}`;
    const existing = weekPlays.get(combinedKey);
    const albumKey = `${row.album_name ?? ""}|||${row.release_mbid ?? ""}`;
    if (existing) {
      existing.plays++;
      const entry = existing.albumCounts.get(albumKey);
      if (entry) {
        entry.count++;
      } else {
        existing.albumCounts.set(albumKey, {
          albumName: row.album_name,
          releaseMbid: row.release_mbid,
          count: 1,
        });
      }
    } else {
      const albumCounts = new Map();
      albumCounts.set(albumKey, {
        albumName: row.album_name,
        releaseMbid: row.release_mbid,
        count: 1,
      });
      weekPlays.set(combinedKey, {
        weekKey,
        trackKey,
        trackName: row.track_name,
        artistName: row.artist_name,
        albumName: row.album_name,
        releaseMbid: row.release_mbid,
        plays: 1,
        albumCounts,
      });
    }
  }

  // Resolve most-frequent album/release_mbid per (week, track)
  for (const play of weekPlays.values()) {
    let best: { albumName: string | null; releaseMbid: string | null; count: number } | null = null;
    for (const entry of play.albumCounts.values()) {
      if (!best || entry.count > best.count) {
        best = entry;
      }
    }
    if (best) {
      play.albumName = best.albumName;
      play.releaseMbid = best.releaseMbid;
    }
  }

  // Group by weekKey for O(1) lookup
  const playsByWeek = new Map<string, WeekPlay[]>();
  for (const play of weekPlays.values()) {
    const existing = playsByWeek.get(play.weekKey);
    if (existing) {
      existing.push(play);
    } else {
      playsByWeek.set(play.weekKey, [play]);
    }
  }

  const weekKeys = Array.from(playsByWeek.keys()).sort();

  // Build per-week Top N ranked tracks, sorted chronologically by weekKey
  const weekTracks: Record<string, RankedTrack[]> = {};
  const peakRankByTrack = usePeakRankTiebreak ? new Map<string, number>() : null;
  const weeksOnChartByTrack = usePeakRankTiebreak ? new Map<string, number>() : null;
  for (const wk of weekKeys) {
    const tracks = playsByWeek
      .get(wk)!
      .sort(
        (a, b) =>
          b.plays - a.plays ||
          (usePeakRankTiebreak
            ? (peakRankByTrack!.get(a.trackKey) ?? 99999) -
              (peakRankByTrack!.get(b.trackKey) ?? 99999)
            : a.trackName.localeCompare(b.trackName)) ||
          (usePeakRankTiebreak
            ? (weeksOnChartByTrack!.get(b.trackKey) ?? 0) -
              (weeksOnChartByTrack!.get(a.trackKey) ?? 0)
            : 0) ||
          a.trackName.localeCompare(b.trackName),
      )
      .slice(0, TOP_N)
      .map((t, i) => ({
        trackName: t.trackName,
        artistName: t.artistName,
        albumName: t.albumName,
        releaseMbid: t.releaseMbid,
        coverUrl: null,
        coverSource: null,
        plays: t.plays,
        rank: i + 1,
      }));

    if (usePeakRankTiebreak && peakRankByTrack && weeksOnChartByTrack) {
      // Update peak rank and weeks-on-chart from previous weeks for next week's tie-breaking.
      for (const rt of tracks) {
        const tk = keyOf(rt.trackName, rt.artistName);
        const existingPeak = peakRankByTrack.get(tk) ?? 99999;
        peakRankByTrack.set(tk, Math.min(existingPeak, rt.rank));
        const existingWeeks = weeksOnChartByTrack.get(tk) ?? 0;
        weeksOnChartByTrack.set(tk, existingWeeks + 1);
      }
    }
    weekTracks[wk] = tracks;
  }

  // Compute deltas and streaks chronologically.
  const prevRankByWeek = new Map<string, Map<string, number>>();
  const trackState = new Map<string, TrackState>();
  const trackMeta = new Map<string, TrackMeta>();
  const chartWeeks: ChartWeek[] = [];

  for (const wk of weekKeys) {
    const tracks = weekTracks[wk];
    const expectedPrevWeekKey = addDays(wk, -7);
    const prevRankMap = prevRankByWeek.get(expectedPrevWeekKey);

    const weekEntry: ChartWeek = {
      weekStart: wk,
      weekEnd: addDays(wk, 6),
      tracks: [],
    };

    const thisWeekRankMap = new Map<string, number>();

    for (const t of tracks) {
      const tk = keyOf(t.trackName, t.artistName);
      const state = trackState.get(tk) ?? {
        weeksOnChart: 0,
        consecutiveWeeksAtNo1: 0,
        peakRank: 99999,
        firstWeek: null,
        lastWeek: null,
      };

      const prevRank = prevRankMap?.get(tk);
      let delta: string;
      if (prevRank === undefined) {
        const hasAppearedBefore = state.weeksOnChart > 0;
        delta = hasAppearedBefore ? "RE-ENTRY" : "NEW";
      } else if (prevRank === t.rank) {
        delta = "=";
      } else if (prevRank > t.rank) {
        delta = `▲ ${prevRank - t.rank}`;
      } else {
        delta = `▼ ${t.rank - prevRank}`;
      }

      state.weeksOnChart += 1;
      if (t.rank === 1) {
        state.consecutiveWeeksAtNo1 =
          prevRank === 1 ? state.consecutiveWeeksAtNo1 + 1 : 1;
      } else {
        state.consecutiveWeeksAtNo1 = 0;
      }
      state.peakRank = Math.min(state.peakRank, t.rank);
      if (state.firstWeek === null) {
        state.firstWeek = wk;
      }
      state.lastWeek = wk;
      trackState.set(tk, state);

      trackMeta.set(tk, {
        trackName: t.trackName,
        artistName: t.artistName,
        albumName: t.albumName,
        releaseMbid: t.releaseMbid,
      });

      thisWeekRankMap.set(tk, t.rank);

      weekEntry.tracks.push({
        rank: t.rank,
        plays: t.plays,
        trackName: t.trackName,
        artistName: t.artistName,
        albumName: t.albumName,
        releaseMbid: t.releaseMbid,
        coverUrl: t.coverUrl,
        coverSource: t.coverSource,
        delta,
        weeksOnChart: state.weeksOnChart,
        consecutiveWeeksAtNo1: state.consecutiveWeeksAtNo1,
        peakRank: state.peakRank,
      });
    }

    prevRankByWeek.set(wk, thisWeekRankMap);
    chartWeeks.push(weekEntry);
  }

  return { chartWeeks, trackState, trackMeta };
}

export function buildCharts(
  rows: BuildChartsInput,
): { weeks: ChartWeek[] } {
  const { chartWeeks } = aggregateChartData(rows, {
    usePeakRankTiebreak: true,
  });

  // Keep only the most recent MAX_WEEKS weeks
  chartWeeks.reverse();
  const recentWeeks = chartWeeks.slice(0, MAX_WEEKS);
  recentWeeks.reverse();

  return { weeks: recentWeeks };
}

export function buildLongevity(
  rows: BuildChartsInput,
  opts: { window?: "all" | "52weeks" } = {},
): LongevityTrack[] {
  const window = opts.window ?? "all";

  if (window === "all") {
    const { trackState, trackMeta } = aggregateChartData(rows);
    return buildLongevityTracks(trackState, trackMeta);
  }

  // "52weeks": restrict to the last 52 chart weeks
  const { chartWeeks } = aggregateChartData(rows);
  const last52 = chartWeeks.slice(-MAX_WEEKS);
  const last52WeekKeys = new Set(last52.map((w) => w.weekStart));
  const { trackState, trackMeta } = aggregateChartData(rows, {
    filterWeeks: last52WeekKeys,
  });
  return buildLongevityTracks(trackState, trackMeta);
}

function buildLongevityTracks(
  trackState: Map<string, TrackState>,
  trackMeta: Map<string, TrackMeta>,
): LongevityTrack[] {
  const tracks: LongevityTrack[] = [];

  for (const [tk, state] of trackState) {
    const meta = trackMeta.get(tk);
    if (!meta) continue;
    tracks.push({
      rank: 0, // assigned after sort
      trackName: meta.trackName,
      artistName: meta.artistName,
      albumName: meta.albumName,
      releaseMbid: meta.releaseMbid,
      coverUrl: null,
      coverSource: null,
      weeksOnChart: state.weeksOnChart,
      peakRank: state.peakRank,
      consecutiveWeeksAtNo1: state.consecutiveWeeksAtNo1,
      firstWeek: state.firstWeek,
      lastWeek: state.lastWeek,
    });
  }

  tracks.sort(
    (a, b) =>
      b.weeksOnChart - a.weeksOnChart ||
      a.peakRank - b.peakRank ||
      a.trackName.localeCompare(b.trackName),
  );

  for (let i = 0; i < Math.min(TOP_N, tracks.length); i++) {
    tracks[i].rank = i + 1;
  }

  return tracks.slice(0, TOP_N);
}

export function pickMostFrequentString(counts: Map<string, number>, fallback: string): string {
  let best = fallback;
  let bestCount = -1;
  for (const [value, count] of counts) {
    if (count > bestCount || (count === bestCount && value.localeCompare(best) < 0)) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

function buildArtistTopTracks(
  artistRows: BuildChartsInput,
  displayArtistName: string,
): ArtistTopTrack[] {
  type TrackAgg = {
    trackName: string;
    trackNameCounts: Map<string, number>;
    plays: number;
    firstTs: number;
    lastTs: number;
    albumCounts: Map<string, { albumName: string | null; releaseMbid: string | null; count: number }>;
  };

  const byTrack = new Map<string, TrackAgg>();

  for (const row of artistRows) {
    const tk = row.track_name.toLowerCase();
    const albumKey = `${row.album_name ?? ""}|||${row.release_mbid ?? ""}`;
    const existing = byTrack.get(tk);
    if (existing) {
      existing.trackNameCounts.set(row.track_name, (existing.trackNameCounts.get(row.track_name) ?? 0) + 1);
      existing.plays++;
      if (row.listened_at < existing.firstTs) existing.firstTs = row.listened_at;
      if (row.listened_at > existing.lastTs) existing.lastTs = row.listened_at;
      const entry = existing.albumCounts.get(albumKey);
      if (entry) {
        entry.count++;
      } else {
        existing.albumCounts.set(albumKey, {
          albumName: row.album_name,
          releaseMbid: row.release_mbid,
          count: 1,
        });
      }
    } else {
      const albumCounts = new Map<string, { albumName: string | null; releaseMbid: string | null; count: number }>();
      albumCounts.set(albumKey, {
        albumName: row.album_name,
        releaseMbid: row.release_mbid,
        count: 1,
      });
      const tnc = new Map<string, number>();
      tnc.set(row.track_name, 1);
      byTrack.set(tk, {
        trackName: row.track_name,
        trackNameCounts: tnc,
        plays: 1,
        firstTs: row.listened_at,
        lastTs: row.listened_at,
        albumCounts,
      });
    }
  }

  const tracks: ArtistTopTrack[] = [];

  for (const agg of byTrack.values()) {
    agg.trackName = pickMostFrequentString(agg.trackNameCounts, agg.trackName);
    let best: { albumName: string | null; releaseMbid: string | null; count: number } | null = null;
    for (const entry of agg.albumCounts.values()) {
      if (!best || entry.count > best.count) {
        best = entry;
      }
    }
    tracks.push({
      rank: 0,
      trackName: agg.trackName,
      artistName: displayArtistName,
      albumName: best?.albumName ?? null,
      releaseMbid: best?.releaseMbid ?? null,
      coverUrl: null,
      coverSource: null,
      plays: agg.plays,
      firstPlayed: formatBrisbaneDate(agg.firstTs),
      lastPlayed: formatBrisbaneDate(agg.lastTs),
      peakRank: null,
    });
  }

  tracks.sort(
    (a, b) =>
      b.plays - a.plays ||
      a.trackName.localeCompare(b.trackName),
  );

  const top = tracks.slice(0, TOP_N);
  for (let i = 0; i < top.length; i++) {
    top[i].rank = i + 1;
  }
  return top;
}

export type ArtistRegistryEntry = {
  name: string;
  mbid: string | null;
};

/**
 * Computes canonical display name and most-frequent MusicBrainz ID per
 * lowercased artist name across all listen rows.
 */
export function buildArtistRegistry(
  rows: BuildChartsInput,
): Map<string, ArtistRegistryEntry> {
  const byKey = new Map<
    string,
    { nameCounts: Map<string, number>; mbidCounts: Map<string, number> }
  >();

  for (const row of rows) {
    const artistKey = row.artist_name.toLowerCase();
    let bucket = byKey.get(artistKey);
    if (!bucket) {
      bucket = { nameCounts: new Map(), mbidCounts: new Map() };
      byKey.set(artistKey, bucket);
    }
    bucket.nameCounts.set(
      row.artist_name,
      (bucket.nameCounts.get(row.artist_name) ?? 0) + 1,
    );
    if (row.artist_mbid) {
      bucket.mbidCounts.set(
        row.artist_mbid,
        (bucket.mbidCounts.get(row.artist_mbid) ?? 0) + 1,
      );
    }
  }

  const registry = new Map<string, ArtistRegistryEntry>();
  for (const [artistKey, bucket] of byKey) {
    registry.set(artistKey, {
      name: pickMostFrequentString(bucket.nameCounts, artistKey),
      mbid: pickMostFrequentString(bucket.mbidCounts, "") || null,
    });
  }
  return registry;
}

export function buildArtists(
  rows: BuildChartsInput,
  opts: {
    artistKeys?: Set<string>;
    registry?: Map<string, ArtistRegistryEntry>;
  } = {},
): Record<string, ArtistEntry> {
  if (rows.length === 0) return {};

  const registry = opts.registry ?? buildArtistRegistry(rows);

  const weekSet = new Set<string>();
  for (const row of rows) {
    weekSet.add(getMondayKey(row.listened_at));
  }
  const last52WeekKeys = new Set(Array.from(weekSet).sort().slice(-MAX_WEEKS));

  const rowsByArtist = new Map<string, BuildChartsInput>();

  for (const row of rows) {
    const artistKey = row.artist_name.toLowerCase();
    if (opts.artistKeys && !opts.artistKeys.has(artistKey)) continue;

    const bucket = rowsByArtist.get(artistKey);
    if (bucket) {
      bucket.push(row);
    } else {
      rowsByArtist.set(artistKey, [row]);
    }
  }

  const artists: Record<string, ArtistEntry> = {};
  const sortedKeys = Array.from(rowsByArtist.keys()).sort();

  for (const artistKey of sortedKeys) {
    const artistRows = rowsByArtist.get(artistKey)!;
    const reg = registry.get(artistKey);
    const displayArtistName = reg?.name ?? artistRows[0].artist_name;
    const artistRows52 = artistRows.filter((row) => last52WeekKeys.has(getMondayKey(row.listened_at)));

    artists[artistKey] = {
      artistKey,
      artistName: displayArtistName,
      artistMbid: reg?.mbid ?? null,
      artistImageUrl: null,
      totalPlays: artistRows.length,
      plays52weeks: artistRows52.length,
      tracks: buildArtistTopTracks(artistRows, displayArtistName),
      tracks52weeks: buildArtistTopTracks(artistRows52, displayArtistName),
    };
  }

  return artists;
}

export function buildDaily(
  rows: BuildChartsInput,
): Record<string, Record<string, number>> {
  const dailyByYear: Record<string, Record<string, number>> = {};
  for (const row of rows) {
    const date = formatBrisbaneDate(row.listened_at);
    const year = date.slice(0, 4);
    if (!dailyByYear[year]) dailyByYear[year] = {};
    dailyByYear[year][date] = (dailyByYear[year][date] ?? 0) + 1;
  }
  return dailyByYear;
}

export async function lookupArtistImageFanart(mbid: string): Promise<string | null> {
  const key = config.fanartApiKey;
  if (!key) {
    if (!lookupArtistImageFanart.warned) {
      console.warn("[fanart] FANART_API_KEY not set; skipping artist image lookup");
      lookupArtistImageFanart.warned = true;
    }
    return null;
  }
  const url = `${FANART_BASE}/music/${encodeURIComponent(mbid)}?api_key=${encodeURIComponent(key)}`;
  const res = await fetchWithRetry(url);
  if (res.status === 404) return null;
  if (!res.ok) return null;
  const data = (await res.json()) as {
    artistthumb?: Array<{ url?: string }>;
    artistbackground?: Array<{ url?: string }>;
    hdmusiclogo?: Array<{ url?: string }>;
  };
  const pick = (arr?: Array<{ url?: string }>) => (arr && arr.length ? (arr[0].url ?? null) : null);
  return pick(data.artistthumb) ?? pick(data.artistbackground) ?? pick(data.hdmusiclogo);
}
lookupArtistImageFanart.warned = false;

export async function resolveArtistImagesFanart(
  artists: Array<{ mbid: string; name: string }>,
  cache: CoverCache,
  opts: { concurrency?: number } = {},
): Promise<Map<string, string | null>> {
  const concurrency = Math.max(1, opts.concurrency ?? 4);
  const byMbid = new Map<string, { mbid: string; name: string }>();
  for (const a of artists) if (a.mbid) byMbid.set(a.mbid, a);
  const unique = Array.from(byMbid.values());

  const resolved = new Map<string, string | null>();
  let idx = 0;
  let done = 0;
  const total = unique.length;

  async function processOne(artist: { mbid: string; name: string }) {
    const cacheKey = `fanart:artist:${artist.mbid}`;
    if (cacheKey in cache) {
      resolved.set(artist.mbid, cache[cacheKey].url);
      return;
    }
    let url: string | null = null;
    try {
      url = await lookupArtistImageFanart(artist.mbid);
      cache[cacheKey] = { url, fetchedAt: Date.now() };
    } catch {
      url = null;
    }
    resolved.set(artist.mbid, url);
  }

  async function worker() {
    while (idx < unique.length) {
      const artist = unique[idx++];
      await processOne(artist);
      done++;
      if (done % 25 === 0) saveCache(cache);
      if (done % 10 === 0 || done === total) console.log(`[fanart-artist-images] ${done}/${total}`);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return resolved;
}

export interface ArtistImageTarget {
  mbid: string | null;
  name: string;
  isRecent: boolean;
}

export interface ArtistImageResolveStats {
  resolved: number;          // unique mbids with non-null URL after cache + network
  historicalPending: number; // unique uncached mbids with isRecent === false
  settledNull: number;       // unique mbids cached as null prior to retry
  deferred: number;          // unique mbids skipped due to cap
  noMbid: number;            // unique lowercased artist names without an MBID
}

/**
 * Shared cache-first / recent-window / capped artist image resolver for generate().
 * Accepts targets from both dailyDetail and artists so each MBID is resolved at most once.
 */
export async function resolveArtistImagesForGenerate(
  targets: ArtistImageTarget[],
  cache: CoverCache,
  opts: {
    cap?: number;
    resolver?: (
      artists: Array<{ mbid: string; name: string }>,
      cache: CoverCache,
    ) => Promise<Map<string, string | null>>;
  } = {},
): Promise<{ urlsByMbid: Map<string, string | null>; stats: ArtistImageResolveStats }> {
  const cap = opts.cap ?? ARTIST_IMAGE_CAP;
  const resolver = opts.resolver ?? resolveArtistImagesFanart;

  // 1. Deduplicate by mbid. Merge isRecent with OR so a recent appearance
  //    always wins regardless of input order.
  const byMbid = new Map<string, { mbid: string; name: string; isRecent: boolean }>();
  const noMbidNames = new Set<string>();

  for (const target of targets) {
    if (!target.mbid) {
      noMbidNames.add(target.name.toLowerCase());
      continue;
    }
    const existing = byMbid.get(target.mbid);
    if (existing) {
      existing.isRecent = existing.isRecent || target.isRecent;
    } else {
      byMbid.set(target.mbid, {
        mbid: target.mbid,
        name: target.name,
        isRecent: target.isRecent,
      });
    }
  }

  // 2. Partition against existing fanart:artist:* entries in cache.
  const urlsByMbid = new Map<string, string | null>();
  const needing: Array<{ mbid: string; name: string }> = [];
  let settledNull = 0;
  let historicalPending = 0;

  for (const item of byMbid.values()) {
    const cacheKey = `fanart:artist:${item.mbid}`;
    if (cacheKey in cache) {
      const cachedUrl = cache[cacheKey].url;
      urlsByMbid.set(item.mbid, cachedUrl);
      if (cachedUrl === null) {
        settledNull++;
        if (item.isRecent) needing.push({ mbid: item.mbid, name: item.name });
      }
    } else if (item.isRecent) {
      needing.push({ mbid: item.mbid, name: item.name });
    } else {
      historicalPending++;
    }
  }

  // 3. Enforce safety cap and log deferred artists.
  const toResolve = needing.slice(0, cap);
  const deferred = needing.length - toResolve.length;
  if (deferred > 0) {
    const preview = needing
      .slice(cap, cap + 20)
      .map((a) => a.name)
      .join(", ");
    const suffix = deferred > 20 ? `, ... (+${deferred - 20} more)` : "";
    console.log(
      `[generate] artist image cap (${cap}) reached; deferring ${deferred} artist(s) to manual backfill: ${preview}${suffix}`,
    );
  }

  // 4. Fetch allowed cache misses and recent cached-null retries.
  if (toResolve.length > 0) {
    const fresh = await resolver(toResolve, cache);
    for (const [mbid, url] of fresh) {
      urlsByMbid.set(mbid, url);
    }
  }

  // 5. Count unique mbids with a non-null resolved URL.
  let resolved = 0;
  for (const url of urlsByMbid.values()) {
    if (url) resolved++;
  }

  return {
    urlsByMbid,
    stats: {
      resolved,
      historicalPending,
      settledNull,
      deferred,
      noMbid: noMbidNames.size,
    },
  };
}

const FANART_BASE = "https://webservice.fanart.tv/v3.2";
export function buildDailyDetail(
  rows: BuildChartsInput,
  peakMap?: Map<string, { peakRank: number; weeksOnChart: number }>,
  registry?: Map<string, ArtistRegistryEntry>,
): DailyDetailData {
  if (rows.length === 0) return {};

  const artistRegistry = registry ?? buildArtistRegistry(rows);

  type AlbumEntry = { albumName: string | null; releaseMbid: string | null; count: number };

  type TrackAgg = {
    trackNameCounts: Map<string, number>;
    artistNameCounts: Map<string, number>;
    plays: number;
    albumCounts: Map<string, AlbumEntry>;
  };
  type ArtistAgg = {
    plays: number;
  };

  const detail: DailyDetailData = {};
  const rowsByDate = new Map<string, BuildChartsInput>();
  for (const row of rows) {
    const date = formatBrisbaneDate(row.listened_at);
    const bucket = rowsByDate.get(date);
    if (bucket) bucket.push(row);
    else rowsByDate.set(date, [row]);
  }

  for (const [date, dateRows] of rowsByDate) {
    const trackAgg = new Map<string, TrackAgg>();
    const artistAgg = new Map<string, ArtistAgg>();

    for (const row of dateRows) {
      const tk = keyOf(row.track_name, row.artist_name);
      const trackBucket = trackAgg.get(tk);
      if (trackBucket) {
        trackBucket.plays++;
        trackBucket.trackNameCounts.set(row.track_name, (trackBucket.trackNameCounts.get(row.track_name) ?? 0) + 1);
        trackBucket.artistNameCounts.set(row.artist_name, (trackBucket.artistNameCounts.get(row.artist_name) ?? 0) + 1);
        const albumKey = `${row.album_name ?? ""}|||${row.release_mbid ?? ""}`;
        const entry = trackBucket.albumCounts.get(albumKey);
        if (entry) entry.count++;
        else trackBucket.albumCounts.set(albumKey, {
          albumName: row.album_name,
          releaseMbid: row.release_mbid,
          count: 1,
        });
      } else {
        const albumCounts = new Map<string, AlbumEntry>();
        albumCounts.set(`${row.album_name ?? ""}|||${row.release_mbid ?? ""}`, {
          albumName: row.album_name,
          releaseMbid: row.release_mbid,
          count: 1,
        });
        const nameCounts = new Map<string, number>();
        nameCounts.set(row.track_name, 1);
        const artistCounts = new Map<string, number>();
        artistCounts.set(row.artist_name, 1);
        trackAgg.set(tk, {
          trackNameCounts: nameCounts,
          artistNameCounts: artistCounts,
          plays: 1,
          albumCounts,
        });
      }

      const artistKey = row.artist_name.toLowerCase();
      const artistBucket = artistAgg.get(artistKey);
      if (artistBucket) {
        artistBucket.plays++;
      } else {
        artistAgg.set(artistKey, { plays: 1 });
      }
    }

    let bestTrack: { key: string; agg: TrackAgg; state: { peakRank: number; weeksOnChart: number } } | null = null;
    for (const [tk, agg] of trackAgg) {
      const state = peakMap?.get(tk) ?? { peakRank: 99999, weeksOnChart: 0 };
      if (
        !bestTrack ||
        agg.plays > bestTrack.agg.plays ||
        (agg.plays === bestTrack.agg.plays &&
          (state.peakRank < bestTrack.state.peakRank ||
            (state.peakRank === bestTrack.state.peakRank &&
              (state.weeksOnChart > bestTrack.state.weeksOnChart ||
                (state.weeksOnChart === bestTrack.state.weeksOnChart && tk.localeCompare(bestTrack.key) < 0)))))
      ) {
        bestTrack = { key: tk, agg, state };
      }
    }

    let bestArtist: { key: string; agg: ArtistAgg } | null = null;
    for (const [ak, agg] of artistAgg) {
      if (!bestArtist || agg.plays > bestArtist.agg.plays || (agg.plays === bestArtist.agg.plays && ak.localeCompare(bestArtist.key) < 0)) {
        bestArtist = { key: ak, agg };
      }
    }

    const day: DayDetail = { date };
    if (bestTrack) {
      const albumCounts = [...bestTrack.agg.albumCounts.values()];
      let bestAlbum: AlbumEntry | null = null;
      for (const entry of albumCounts) {
        if (!bestAlbum || entry.count > bestAlbum.count) bestAlbum = entry;
      }
      day.topTrack = {
        trackName: pickMostFrequentString(bestTrack.agg.trackNameCounts, bestTrack.key),
        artistName: pickMostFrequentString(bestTrack.agg.artistNameCounts, bestTrack.key),
        albumName: bestAlbum?.albumName ?? null,
        releaseMbid: bestAlbum?.releaseMbid ?? null,
        plays: bestTrack.agg.plays,
        coverUrl: null,
        coverSource: null,
      };
    }
    if (bestArtist) {
      const reg = artistRegistry.get(bestArtist.key);
      day.topArtist = {
        artistName: reg?.name ?? bestArtist.key,
        plays: bestArtist.agg.plays,
        artistImageUrl: null,
        artistMbid: reg?.mbid ?? null,
      };
    }
    detail[date] = day;
  }

  return detail;
}

type CoverableTrack = {
  trackName: string;
  artistName: string;
  coverUrl: string | null;
  coverSource: "caa" | "itunes" | "override" | null;
};

function applyCoverToTrack(
  track: CoverableTrack,
  coverMap: Map<string, CoverResolution>,
): void {
  const key = `${track.trackName.toLowerCase()}|||${track.artistName.toLowerCase()}`;
  const resolved = coverMap.get(key);
  track.coverUrl = resolved?.url ?? null;
  track.coverSource = resolved?.source ?? null;
}

export async function generate(opts: { refreshCovers?: boolean; limit?: number; dryRun?: boolean } = {}): Promise<void> {
  const db = openDb(config.dbPath);
  const t0 = Date.now();
  try {
    let rows = db
      .prepare(
        "SELECT listened_at, track_name, artist_name, album_name, release_mbid, track_mbid, artist_mbid FROM listens ORDER BY listened_at ASC",
      )
      .all() as BuildChartsInput;
    if (opts.limit) rows = rows.slice(0, opts.limit);

    if (rows.length === 0) {
      console.log("No listens to generate from.");
      return;
    }

    const daily = buildDaily(rows);
    const charts = buildCharts(rows);
    const longevity = buildLongevity(rows, { window: "all" });
    const longevity52weeks = buildLongevity(rows, { window: "52weeks" });

    const artistKeys = new Set<string>();
    for (const week of charts.weeks) {
      for (const track of week.tracks) artistKeys.add(track.artistName.toLowerCase());
    }
    for (const track of longevity) artistKeys.add(track.artistName.toLowerCase());
    for (const track of longevity52weeks) artistKeys.add(track.artistName.toLowerCase());

    const artistRegistry = buildArtistRegistry(rows);
    const artists = buildArtists(rows, { artistKeys, registry: artistRegistry });

    const peakByTrack = new Map<string, number>();
    for (const week of charts.weeks) {
      for (const t of week.tracks) {
        const key = `${t.trackName.toLowerCase()}|||${t.artistName.toLowerCase()}`;
        const prev = peakByTrack.get(key);
        if (prev === undefined || t.rank < prev) peakByTrack.set(key, t.rank);
      }
    }
    for (const a of Object.values(artists)) {
      for (const t of [...a.tracks, ...a.tracks52weeks]) {
        t.peakRank = peakByTrack.get(`${t.trackName.toLowerCase()}|||${t.artistName.toLowerCase()}`) ?? null;
      }
    }

    const { trackState } = aggregateChartData(rows, { usePeakRankTiebreak: true });
    const peakMap = new Map<string, { peakRank: number; weeksOnChart: number }>();
    for (const [tk, state] of trackState) {
      peakMap.set(tk, { peakRank: state.peakRank, weeksOnChart: state.weeksOnChart });
    }
    const dailyDetail = buildDailyDetail(rows, peakMap, artistRegistry);

    const allArtistTracks = Object.values(artists).flatMap((a) => [
      ...a.tracks,
      ...a.tracks52weeks,
    ]);

    if (opts.dryRun) {
      console.log(`[generate] dry-run: ${rows.length} listens, ${Object.keys(artists).length} artists, ${allArtistTracks.length} artist tracks`);
      return;
    }

    // Resolve album covers once across weekly charts, longevity, and artist top tracks
    // so every track shares a single deduped coverMap (and longevity tracks outside the
    // 52-week weekly chart actually receive their resolved covers).
    const topTracks = Object.values(dailyDetail).flatMap((d) => (d.topTrack ? [d.topTrack] : []));

    // Resolve album covers once across weekly charts, longevity, artist top tracks,
    // and per-day top tracks so every track shares a single deduped coverMap (and
    // longevity tracks outside the 52-week weekly chart actually receive their
    // resolved covers).
    const cache = loadCache();
    console.log("[generate] resolving covers...");
    const coverMap = await resolveAllCovers(
      [
        ...charts.weeks.flatMap((w) => w.tracks),
        ...longevity,
        ...longevity52weeks,
        ...allArtistTracks,
        ...topTracks,
      ],
      cache,
      { refreshItunes: opts.refreshCovers },
    );
    applyOverrides(coverMap, loadOverrides());
    for (const week of charts.weeks) {
      for (const track of week.tracks) {
        applyCoverToTrack(track, coverMap);
      }
    }
    for (const track of longevity) applyCoverToTrack(track, coverMap);
    for (const track of longevity52weeks) applyCoverToTrack(track, coverMap);
    for (const track of allArtistTracks) applyCoverToTrack(track, coverMap);
    for (const track of topTracks) applyCoverToTrack(track, coverMap);
    saveCache(cache);

    // Artist images (fanart.tv): compute once across dailyDetail and artists
    // using the shared registry + resolver (cache-first, recent window, global cap).
    const latestTs = rows.reduce((max, r) => Math.max(max, r.listened_at), 0);
    const latestDate = formatBrisbaneDate(latestTs);
    const recentCutoff = addDays(latestDate, -(RECENT_ARTIST_WINDOW_DAYS - 1));

    const recentArtistKeys = new Set<string>();
    for (const row of rows) {
      if (formatBrisbaneDate(row.listened_at) >= recentCutoff) {
        recentArtistKeys.add(row.artist_name.toLowerCase());
      }
    }

    const artistImageTargets: ArtistImageTarget[] = [
      ...Object.values(dailyDetail).flatMap((d) =>
        d.topArtist
          ? [{
              mbid: d.topArtist.artistMbid ?? null,
              name: d.topArtist.artistName,
              isRecent: d.date >= recentCutoff,
            }]
          : [],
      ),
      ...Object.values(artists).map((a) => ({
        mbid: a.artistMbid,
        name: a.artistName,
        isRecent: recentArtistKeys.has(a.artistKey),
      })),
    ];

    const { urlsByMbid, stats: artistImageStats } =
      await resolveArtistImagesForGenerate(artistImageTargets, cache, {
        cap: ARTIST_IMAGE_CAP,
      });
    saveCache(cache);

    for (const detail of Object.values(dailyDetail)) {
      if (!detail.topArtist?.artistMbid) continue;
      const url = urlsByMbid.get(detail.topArtist.artistMbid);
      if (url !== undefined) detail.topArtist.artistImageUrl = url;
    }
    for (const artist of Object.values(artists)) {
      if (!artist.artistMbid) continue;
      const url = urlsByMbid.get(artist.artistMbid);
      if (url !== undefined) artist.artistImageUrl = url;
    }

    const daysWithArtistImage = Object.values(dailyDetail).filter(
      (d) => d.topArtist?.artistImageUrl,
    ).length;
    const artistsWithImage = Object.values(artists).filter(
      (a) => a.artistImageUrl,
    ).length;
    console.log(
      `[generate] artist images (fanart): ${artistImageStats.resolved} unique resolved, ` +
        `${artistImageStats.historicalPending} historical pending (backfill), ` +
        `${artistImageStats.settledNull} settled null, ` +
        `${artistImageStats.deferred} deferred by cap, ` +
        `${artistImageStats.noMbid} without MBID ` +
        `(applied: ${daysWithArtistImage} days, ${artistsWithImage}/${Object.keys(artists).length} artists)`,
    );

    console.log(`[generate] build stage ${Date.now()-t0}ms`);
    console.log("[generate] writing output files...");

    mkdirSync(OUT_DIR, { recursive: true });

    writeFileSync(join(OUT_DIR, "daily.json"), JSON.stringify(daily, null, 2));
    writeFileSync(
      join(OUT_DIR, "charts.json"),
      JSON.stringify(charts, null, 2),
    );
    writeFileSync(
      join(OUT_DIR, "longevity.json"),
      JSON.stringify(
        {
          tracks: longevity,
          tracks52weeks: longevity52weeks,
          generatedAt: new Date().toISOString(),
        },
        null,
        2,
      ),
    );
    writeFileSync(
      join(OUT_DIR, "artists.json"),
      JSON.stringify(
        {
          artists,
          generatedAt: new Date().toISOString(),
        },
        null,
        2,
      ),
    );
    writeFileSync(join(OUT_DIR, "daily-detail.json"), JSON.stringify(dailyDetail, null, 2));
    const withTopTrack = Object.values(dailyDetail).filter((d) => d.topTrack).length;
    console.log(
      `Generated daily-detail.json (${Object.keys(dailyDetail).length} days, ${withTopTrack} with top song) in ${OUT_DIR}`,
    );

    console.log(`[generate] total ${Date.now()-t0}ms`);
    const allChartTracks = charts.weeks.flatMap((w) => w.tracks);
    const coverCount = allChartTracks.filter((t) => t.coverUrl).length;
    const sourceCounts = allChartTracks.reduce(
      (acc, t) => {
        const s = t.coverSource ?? "none";
        acc[s] = (acc[s] ?? 0) + 1;
        return acc;
      },
      {} as Record<string, number>,
    );
    const longevityCoverCount = longevity.filter((t) => t.coverUrl).length;
    const longevity52CoverCount = longevity52weeks.filter((t) => t.coverUrl).length;
    const artistCount = Object.keys(artists).length;
    const artistCoverCount = allArtistTracks.filter((t) => t.coverUrl).length;
    console.log(
      `Generated daily.json (${Object.keys(daily).length} years) and charts.json (${charts.weeks.length} weeks, Top ${TOP_N} per week, ${coverCount} covers) in ${OUT_DIR}`,
    );
    console.log(`  cover sources: ${JSON.stringify(sourceCounts)}`);
    console.log(
      `  longevity.json (all: ${longevity.length} tracks, ${longevityCoverCount} covers; 52w: ${longevity52weeks.length} tracks, ${longevity52CoverCount} covers)`,
    );
    console.log(
      `  artists.json (${artistCount} artists, ${allArtistTracks.length} track entries, ${artistCoverCount} covers)`,
    );
  } finally {
    db.close();
  }
}

if (import.meta.main) {
  const refreshCovers = process.argv.includes("--refresh-covers");
  const dryRun = process.argv.includes("--dry-run");
  const limitArg = process.argv.find((a) => a.startsWith("--limit="));
  const limit = limitArg ? Number(limitArg.split("=")[1]) : undefined;
  await generate({ refreshCovers, dryRun, limit });
  process.exit(0);
}
