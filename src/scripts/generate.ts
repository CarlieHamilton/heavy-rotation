import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { config } from "../config.js";
import { openDb } from "../db.js";
import { loadCache, resolveAllCovers, saveCache, loadOverrides, applyOverrides } from "./covers.js";

const OUT_DIR = join(process.cwd(), "public", "data");
const TOP_N = 30;
const MAX_WEEKS = 52;

export function formatBrisbaneDate(ts: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: config.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ts * 1000));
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

export type BuildChartsInput = {
  listened_at: number;
  track_name: string;
  artist_name: string;
  album_name: string | null;
  release_mbid: string | null;
  track_mbid: string | null;
}[];

export function buildCharts(
  rows: BuildChartsInput,
): { weeks: ChartWeek[] } {
  // Group plays by (weekKey, trackKey)
  const weekPlays = new Map<string, WeekPlay>();

  for (const row of rows) {
    const weekKey = getMondayKey(row.listened_at);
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

  // Build per-week Top 30 ranked tracks, sorted chronologically by weekKey
  const weekTracks: Record<string, RankedTrack[]> = {};
  for (const wk of weekKeys) {
    const tracks = playsByWeek
      .get(wk)!
      .sort(
        (a, b) =>
          b.plays - a.plays ||
          a.trackName.localeCompare(b.trackName) ||
          a.artistName.localeCompare(b.artistName),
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
    weekTracks[wk] = tracks;
  }

  // Compute deltas and streaks chronologically.
  const prevRankByWeek = new Map<string, Map<string, number>>();
  const trackState = new Map<string, TrackState>();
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
      trackState.set(tk, state);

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

  // Keep only the most recent MAX_WEEKS weeks
  chartWeeks.reverse();
  const recentWeeks = chartWeeks.slice(0, MAX_WEEKS);
  recentWeeks.reverse();

  return { weeks: recentWeeks };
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

export async function generate(opts: { refreshCovers?: boolean } = {}): Promise<void> {
  const db = openDb(config.dbPath);
  try {
    const rows = db
      .prepare(
        "SELECT listened_at, track_name, artist_name, album_name, release_mbid, track_mbid FROM listens ORDER BY listened_at ASC",
      )
      .all() as BuildChartsInput;

    if (rows.length === 0) {
      console.log("No listens to generate from.");
      return;
    }

    const daily = buildDaily(rows);
    const charts = buildCharts(rows);

    // Resolve album covers for unique tracks across all chart weeks
    const cache = loadCache();
    const coverMap = await resolveAllCovers(
      charts.weeks.flatMap((w) => w.tracks),
      cache,
      { refreshItunes: opts.refreshCovers },
    );
    applyOverrides(coverMap, loadOverrides());
    for (const week of charts.weeks) {
      for (const track of week.tracks) {
        const key = `${track.trackName.toLowerCase()}|||${track.artistName.toLowerCase()}`;
        const resolved = coverMap.get(key);
        track.coverUrl = resolved?.url ?? null;
        track.coverSource = resolved?.source ?? null;
      }
    }
    saveCache(cache);

    mkdirSync(OUT_DIR, { recursive: true });

    writeFileSync(join(OUT_DIR, "daily.json"), JSON.stringify(daily, null, 2));
    writeFileSync(
      join(OUT_DIR, "charts.json"),
      JSON.stringify(charts, null, 2),
    );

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
    console.log(
      `Generated daily.json (${Object.keys(daily).length} years) and charts.json (${charts.weeks.length} weeks, Top ${TOP_N} per week, ${coverCount} covers) in ${OUT_DIR}`,
    );
    console.log(`  cover sources: ${JSON.stringify(sourceCounts)}`);
  } finally {
    db.close();
  }
}

if (import.meta.main) {
  const refreshCovers = process.argv.includes("--refresh-covers");
  await generate({ refreshCovers });
  process.exit(0);
}
