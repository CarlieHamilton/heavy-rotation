import { describe, it, expect } from "vitest";
import {
  formatBrisbaneDate,
  getMondayKey,
  addDays,
  buildCharts,
  buildDaily,
  buildLongevity,
  buildArtists,
  buildDailyDetail,
  buildArtistRegistry,
  resolveArtistImagesForGenerate,
  keyOf,
  type BuildChartsInput,
} from "./generate.js";
import type { CoverCache } from "./covers.js";

// ---- date logic ----

describe("getMondayKey", () => {
  it("maps Monday-morning Brisbane listen to that Monday", () => {
    // 2026-01-05 01:00 Brisbane = 2026-01-04 15:00 UTC
    const uts = Math.floor(new Date("2026-01-04T15:00:00Z").getTime() / 1000);
    expect(getMondayKey(uts)).toBe("2026-01-05");
  });

  it("maps Saturday Brisbane listen to that week's Monday", () => {
    // 2026-01-10 10:00 Brisbane = Saturday -> week starting Monday 2026-01-05
    const uts = Math.floor(new Date("2026-01-10T00:00:00Z").getTime() / 1000);
    expect(getMondayKey(uts)).toBe("2026-01-05");
  });

  it("maps Sunday Brisbane listen to that week's Monday (week started 6 days prior)", () => {
    // 2026-01-11 00:30 Brisbane = Sunday -> week starting Monday 2026-01-05
    const uts = Math.floor(new Date("2026-01-10T14:30:00Z").getTime() / 1000);
    expect(getMondayKey(uts)).toBe("2026-01-05");
  });

  it("pre-midnight Brisbane boundary: 23:59:59 Brisbane still same week", () => {
    // 2026-01-04T13:59:59Z = 2026-01-04 23:59:59 Brisbane -> week 2025-12-29
    const uts = Math.floor(new Date("2026-01-04T13:59:59Z").getTime() / 1000);
    expect(getMondayKey(uts)).toBe("2025-12-29");
  });

  it("1 second later flips to next week", () => {
    // 2026-01-04T14:00:00Z = 2026-01-05 00:00:00 Brisbane -> week 2026-01-05
    const uts = Math.floor(new Date("2026-01-04T14:00:00Z").getTime() / 1000);
    expect(getMondayKey(uts)).toBe("2026-01-05");
  });
});

describe("addDays", () => {
  it("adds days correctly across month boundaries", () => {
    expect(addDays("2026-01-28", 5)).toBe("2026-02-02");
  });

  it("subtracts days correctly", () => {
    expect(addDays("2026-01-05", -7)).toBe("2025-12-29");
  });
});

// ---- buildCharts ----

const mkRow = (
  listened_at: number,
  track_name: string,
  artist_name: string,
): BuildChartsInput[number] => ({
  listened_at,
  track_name,
  artist_name,
  album_name: null,
  release_mbid: null,
  track_mbid: null,
});

describe("buildCharts Top 10 cutoff", () => {
  it("excludes #31 and beyond", () => {
    const monday = Math.floor(new Date("2026-01-05T00:00:00Z").getTime() / 1000);
    const rows: BuildChartsInput = [];
    // 35 tracks with descending play counts so ranks are deterministic
    for (let i = 1; i <= 35; i++) {
      // Track 1 gets most plays, Track 35 gets least
      const plays = 36 - i;
      for (let j = 0; j < plays; j++) {
        rows.push(mkRow(monday + i, `Track ${i}`, "Artist"));
      }
    }
    const { weeks } = buildCharts(rows);
    expect(weeks.length).toBe(1);
    expect(weeks[0].tracks.length).toBe(10);
    expect(weeks[0].tracks[0].trackName).toBe("Track 1");
    expect(weeks[0].tracks[9].trackName).toBe("Track 10");
    const trackNames = weeks[0].tracks.map((t) => t.trackName);
    expect(trackNames).not.toContain("Track 11");
    expect(trackNames).not.toContain("Track 35");
  });

  it("tracks #11 → #10 as NEW (weeksOnChart: 1)", () => {
    const wk1 = Math.floor(new Date("2026-01-05T00:00:00Z").getTime() / 1000);
    const wk2 = Math.floor(new Date("2026-01-12T00:00:00Z").getTime() / 1000);

    // Week 1: Song A is #11 (not in Top 10, so not on chart at all)
    // Week 2: Song A is #10 (enters Top 10)
    const rows = [
      // Week 1: 30 tracks ahead of Song A, plus Song A at #31
      ...Array.from({ length: 10 }, (_, i) =>
        mkRow(wk1 + i, `Blocker ${i}`, "Artist"),
      ),
      mkRow(wk1 + 10, "Song A", "Artist X"),
      // Week 2: Song A jumps to #10
      mkRow(wk2, "Song A", "Artist X"),
    ];

    const { weeks } = buildCharts(rows);
    const w2 = weeks.find((w) => w.weekStart === "2026-01-12")!;
    const songA = w2.tracks.find((t) => t.trackName === "Song A")!;
    expect(songA.delta).toBe("NEW");
    expect(songA.weeksOnChart).toBe(1);
  });

  it("tracks #10 → #31 → #10 as RE-ENTRY (weeksOnChart: 2)", () => {
    const wk1 = Math.floor(new Date("2026-01-05T00:00:00Z").getTime() / 1000);
    const wk2 = Math.floor(new Date("2026-01-12T00:00:00Z").getTime() / 1000);
    const wk3 = Math.floor(new Date("2026-01-19T00:00:00Z").getTime() / 1000);

    const rows = [
      // Week 1: Song A at #10
      mkRow(wk1, "Song A", "Artist X"),
      // Week 2: Song A drops to #31 (off chart)
      mkRow(wk2, "Song B", "Artist Y"),
      // Week 3: Song A returns to #10 -> RE-ENTRY
      mkRow(wk3, "Song A", "Artist X"),
    ];

    const { weeks } = buildCharts(rows);
    const w3 = weeks.find((w) => w.weekStart === "2026-01-19")!;
    const songA = w3.tracks.find((t) => t.trackName === "Song A")!;
    expect(songA.delta).toBe("RE-ENTRY");
    expect(songA.weeksOnChart).toBe(2);
  });

  it("computes ▲ N and ▼ N deltas when tracks swap positions", () => {
    const wk1 = Math.floor(new Date("2026-01-05T00:00:00Z").getTime() / 1000);
    const wk2 = Math.floor(new Date("2026-01-12T00:00:00Z").getTime() / 1000);

    const rows = [
      // Week 1: Song A #1 (3 plays), Song B #2 (2 plays)
      mkRow(wk1, "Song A", "Artist X"),
      mkRow(wk1 + 1, "Song A", "Artist X"),
      mkRow(wk1 + 2, "Song A", "Artist X"),
      mkRow(wk1 + 3, "Song B", "Artist Y"),
      mkRow(wk1 + 4, "Song B", "Artist Y"),
      // Week 2: Song B #1 (3 plays), Song A #2 (2 plays) — swapped
      mkRow(wk2, "Song B", "Artist Y"),
      mkRow(wk2 + 1, "Song B", "Artist Y"),
      mkRow(wk2 + 2, "Song B", "Artist Y"),
      mkRow(wk2 + 3, "Song A", "Artist X"),
      mkRow(wk2 + 4, "Song A", "Artist X"),
    ];

    const { weeks } = buildCharts(rows);
    const w1 = weeks.find((w) => w.weekStart === "2026-01-05")!;
    const w2 = weeks.find((w) => w.weekStart === "2026-01-12")!;

    expect(w1.tracks.find((t) => t.trackName === "Song A")?.delta).toBe("NEW");
    expect(w1.tracks.find((t) => t.trackName === "Song B")?.delta).toBe("NEW");
    expect(w2.tracks.find((t) => t.trackName === "Song A")?.delta).toBe("▼ 1");
    expect(w2.tracks.find((t) => t.trackName === "Song B")?.delta).toBe("▲ 1");
  });

  it("tracks #1 → #2 → #1 reset of consecutiveWeeksAtNo1", () => {
    const wk1 = Math.floor(new Date("2026-01-05T00:00:00Z").getTime() / 1000);
    const wk2 = Math.floor(new Date("2026-01-12T00:00:00Z").getTime() / 1000);
    const wk3 = Math.floor(new Date("2026-01-19T00:00:00Z").getTime() / 1000);

    const rows = [
      mkRow(wk1, "Song A", "Artist X"),
      mkRow(wk2, "Song B", "Artist Y"),
      mkRow(wk3, "Song A", "Artist X"),
    ];

    const { weeks } = buildCharts(rows);
    const w1 = weeks.find((w) => w.weekStart === "2026-01-05")!;
    const w2 = weeks.find((w) => w.weekStart === "2026-01-12")!;
    const w3 = weeks.find((w) => w.weekStart === "2026-01-19")!;

    expect(w1.tracks.find((t) => t.trackName === "Song A")?.consecutiveWeeksAtNo1).toBe(1);
    expect(w2.tracks.find((t) => t.trackName === "Song B")?.consecutiveWeeksAtNo1).toBe(1);
    expect(w3.tracks.find((t) => t.trackName === "Song A")?.consecutiveWeeksAtNo1).toBe(1);
  });

  it("increments consecutiveWeeksAtNo1 across back-to-back #1 weeks", () => {
    const wk1 = Math.floor(new Date("2026-01-05T00:00:00Z").getTime() / 1000);
    const wk2 = Math.floor(new Date("2026-01-12T00:00:00Z").getTime() / 1000);

    const rows = [
      mkRow(wk1, "Song A", "Artist X"),
      mkRow(wk2, "Song A", "Artist X"),
    ];

    const { weeks } = buildCharts(rows);
    const w2 = weeks.find((w) => w.weekStart === "2026-01-12")!;
    expect(w2.tracks.find((t) => t.trackName === "Song A")?.consecutiveWeeksAtNo1).toBe(2);
  });

  it("returns RE-ENTRY (not NEW) across empty-week gaps", () => {
    const wk2008 = Math.floor(new Date("2008-12-29T00:00:00Z").getTime() / 1000);
    const wk2018 = Math.floor(new Date("2018-01-01T00:00:00Z").getTime() / 1000);

    const rows = [
      mkRow(wk2008, "Old Song", "Old Artist"),
      mkRow(wk2018, "Old Song", "Old Artist"),
    ];

    const { weeks } = buildCharts(rows);
    const w2018 = weeks.find((w) => w.weekStart === "2018-01-01")!;
    expect(w2018.tracks.find((t) => t.trackName === "Old Song")?.delta).toBe("RE-ENTRY");
  });

  it("breaks ties deterministically alphabetically", () => {
    const wk = Math.floor(new Date("2026-01-05T00:00:00Z").getTime() / 1000);
    const rows = [
      mkRow(wk, "Zebra Track", "Artist A"),
      mkRow(wk, "Alpha Track", "Artist A"),
      mkRow(wk, "Mid Track", "Artist A"),
    ];

    const { weeks } = buildCharts(rows);
    const names = weeks[0].tracks.map((t) => t.trackName);
    expect(names).toEqual(["Alpha Track", "Mid Track", "Zebra Track"]);
    expect(weeks[0].tracks.map((t) => t.rank)).toEqual([1, 2, 3]);
  });

  it("keeps peakRank at best rank achieved (#1 → #5 still peakRank: 1)", () => {
    const wk1 = Math.floor(new Date("2026-01-05T00:00:00Z").getTime() / 1000);
    const wk2 = Math.floor(new Date("2026-01-12T00:00:00Z").getTime() / 1000);

    const rows = [
      mkRow(wk1, "Song A", "Artist X"),
      mkRow(wk2, "Song B", "Artist Y"),
      // Week 2: Song A drops to #5 (needs 4 other tracks ahead)
      ...Array.from({ length: 4 }, (_, i) => mkRow(wk2 + i, `Blocker ${i}`, "Artist")),
      mkRow(wk2 + 4, "Song A", "Artist X"),
    ];

    const { weeks } = buildCharts(rows);
    const w2 = weeks.find((w) => w.weekStart === "2026-01-12")!;
    const songA = w2.tracks.find((t) => t.trackName === "Song A")!;
    expect(songA.peakRank).toBe(1);
    expect(songA.weeksOnChart).toBe(2);
  });

  it("MAX_WEEKS = 52 truncation keeps latest 52 weeks", () => {
    const base = Math.floor(new Date("2005-01-03T00:00:00Z").getTime() / 1000);
    const rows: BuildChartsInput = [];
    // 60 weeks of one track each
    for (let i = 0; i < 60; i++) {
      const wkTs = base + i * 7 * 24 * 60 * 60;
      rows.push(mkRow(wkTs, `Song ${i}`, "Artist"));
    }

    const { weeks } = buildCharts(rows);
    expect(weeks.length).toBe(52);
    // 60 weeks -> keep latest 52 -> skip first 8 -> week 8 = 2005-02-28
    expect(weeks[0].weekStart).toBe("2005-02-28");
  });

  it("empty inputs return empty results", () => {
    expect(buildCharts([]).weeks).toEqual([]);
    expect(buildDaily([])).toEqual({});
  });
});

describe("buildLongevity", () => {
  const wk1 = Math.floor(new Date("2026-01-05T00:00:00Z").getTime() / 1000);
  const wk2 = Math.floor(new Date("2026-01-12T00:00:00Z").getTime() / 1000);
  const wk3 = Math.floor(new Date("2026-01-19T00:00:00Z").getTime() / 1000);

  it("returns empty array for empty input", () => {
    expect(buildLongevity([])).toEqual([]);
  });

  it("caps at Top 10 sorted by weeksOnChart desc", () => {
    const rows: BuildChartsInput = [];
    for (let i = 1; i <= 35; i++) {
      const plays = 36 - i;
      for (let j = 0; j < plays; j++) {
        rows.push(mkRow(wk1, `Track ${i}`, "Artist"));
      }
    }
    const result = buildLongevity(rows);
    expect(result.length).toBe(10);
    expect(result[0].trackName).toBe("Track 1");
    expect(result[0].weeksOnChart).toBe(1);
    expect(result[9].trackName).toBe("Track 10");
    expect(result.map((t) => t.trackName)).not.toContain("Track 11");
    expect(result.map((t) => t.trackName)).not.toContain("Track 35");
    // ranks assigned 1..30
    expect(result.map((t) => t.rank)).toEqual(Array.from({ length: 10 }, (_, i) => i + 1));
  });

  it("tie-breaks by weeksOnChart desc → peakRank asc → trackName asc", () => {
    const rows: BuildChartsInput = [
      // wk1: Track A #1 (3 plays), Track B #2 (2 plays), Track C #3 (1 play)
      mkRow(wk1, "Track A", "Artist"),
      mkRow(wk1 + 1, "Track A", "Artist"),
      mkRow(wk1 + 2, "Track A", "Artist"),
      mkRow(wk1 + 3, "Track B", "Artist"),
      mkRow(wk1 + 4, "Track B", "Artist"),
      mkRow(wk1 + 5, "Track C", "Artist"),
      // wk2: Track A #1 (3 plays), Track B #2 (2 plays)
      mkRow(wk2, "Track A", "Artist"),
      mkRow(wk2 + 1, "Track A", "Artist"),
      mkRow(wk2 + 2, "Track A", "Artist"),
      mkRow(wk2 + 3, "Track B", "Artist"),
      mkRow(wk2 + 4, "Track B", "Artist"),
      // wk3: Track A #1 (3 plays), Track B #2 (2 plays), Track C #3 (1 play)
      mkRow(wk3, "Track A", "Artist"),
      mkRow(wk3 + 1, "Track A", "Artist"),
      mkRow(wk3 + 2, "Track A", "Artist"),
      mkRow(wk3 + 3, "Track B", "Artist"),
      mkRow(wk3 + 4, "Track B", "Artist"),
      mkRow(wk3 + 5, "Track C", "Artist"),
    ];

    const result = buildLongevity(rows);
    // Track A: 3 wks, peak 1  |  Track B: 3 wks, peak 2  |  Track C: 2 wks, peak 3
    expect(result.map((t) => t.trackName)).toEqual(["Track A", "Track B", "Track C"]);
    expect(result[0].weeksOnChart).toBe(3);
    expect(result[0].peakRank).toBe(1);
    expect(result[1].weeksOnChart).toBe(3);
    expect(result[1].peakRank).toBe(2);
    expect(result[2].weeksOnChart).toBe(2);
    expect(result[2].peakRank).toBe(3);
  });

  it("accumulates weeksOnChart across re-entries", () => {
    // wk1: Track A #1; wk2: Track A off chart (#11 behind 10 blockers); wk3: Track A #1
    const rows: BuildChartsInput = [
      mkRow(wk1, "Track A", "Artist"),
      // wk2: 10 blockers ahead of Track A
      ...Array.from({ length: 10 }, (_, i) => mkRow(wk2 + i, `Blocker ${i}`, "Artist")),
      mkRow(wk2 + 10, "Track A", "Artist"),
      mkRow(wk3, "Track A", "Artist"),
    ];

    const result = buildLongevity(rows);
    const trackA = result.find((t) => t.trackName === "Track A")!;
    expect(trackA.weeksOnChart).toBe(2);
    expect(trackA.firstWeek).toBe("2026-01-05");
    expect(trackA.lastWeek).toBe("2026-01-19");
  });

  it("52-week window excludes tracks from older weeks", () => {
    const startDate = Math.floor(new Date("2026-01-05T00:00:00Z").getTime() / 1000);
    const rows: BuildChartsInput = [];

    for (let w = 0; w < 53; w++) {
      const weekTs = startDate + w * 7 * 24 * 60 * 60;
      // Track A in every week
      rows.push(mkRow(weekTs, "Track A", "Artist"));
      if (w === 0) {
        // Extra play for Track A in week 1 (so it's #1)
        rows.push(mkRow(weekTs + 1, "Track A", "Artist"));
        // Old Track only in week 1
        rows.push(mkRow(weekTs + 2, "Old Track", "Artist"));
      }
    }

    const allTime = buildLongevity(rows, { window: "all" });
    const fiftyTwo = buildLongevity(rows, { window: "52weeks" });

    // All-time: Track A = 53 weeks, Old Track = 1 week
    const trackAAll = allTime.find((t) => t.trackName === "Track A")!;
    expect(trackAAll.weeksOnChart).toBe(53);
    const oldAll = allTime.find((t) => t.trackName === "Old Track")!;
    expect(oldAll).toBeDefined();
    expect(oldAll.weeksOnChart).toBe(1);

    // 52-week: Track A = 52 weeks, Old Track absent
    const trackA52 = fiftyTwo.find((t) => t.trackName === "Track A")!;
    expect(trackA52.weeksOnChart).toBe(52);
    expect(fiftyTwo.find((t) => t.trackName === "Old Track")).toBeUndefined();
  });

  it("52-week window returns empty for empty input", () => {
    expect(buildLongevity([], { window: "52weeks" })).toEqual([]);
  });

  it("default window is all-time", () => {
    const rows: BuildChartsInput = [mkRow(wk1, "Song A", "Artist X")];
    const defaultResult = buildLongevity(rows);
    const allResult = buildLongevity(rows, { window: "all" });
    expect(defaultResult).toEqual(allResult);
  });
});

describe("buildArtists", () => {
  const mkAlbumRow = (
    listened_at: number,
    track_name: string,
    artist_name: string,
    album_name: string | null = null,
    release_mbid: string | null = null,
  ): BuildChartsInput[number] => ({
    listened_at,
    track_name,
    artist_name,
    album_name,
    release_mbid,
    track_mbid: null,
  });

  const wk1 = Math.floor(new Date("2026-01-05T00:00:00Z").getTime() / 1000);

  it("returns {} for empty input", () => {
    expect(buildArtists([])).toEqual({});
  });

  it("caps at Top 10 by plays desc with alphabetical tie-break", () => {
    const rows: BuildChartsInput = [];
    for (let i = 1; i <= 12; i++) {
      const plays = 13 - i;
      for (let j = 0; j < plays; j++) {
        rows.push(mkRow(wk1 + i * 100 + j, `Track ${String(i).padStart(2, "0")}`, "Artist A"));
      }
    }
    const result = buildArtists(rows);
    const entry = result["artist a"];
    expect(entry.totalPlays).toBe(78);
    expect(entry.tracks.length).toBe(10);
    expect(entry.tracks[0].trackName).toBe("Track 01");
    expect(entry.tracks[0].plays).toBe(12);
    expect(entry.tracks[9].trackName).toBe("Track 10");
    expect(entry.tracks.map((t) => t.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(entry.tracks.map((t) => t.trackName)).not.toContain("Track 11");
  });

  it("breaks play-count ties alphabetically", () => {
    const rows: BuildChartsInput = [
      mkRow(wk1, "Zebra", "Artist A"),
      mkRow(wk1 + 1, "Alpha", "Artist A"),
      mkRow(wk1 + 2, "Middle", "Artist A"),
    ];
    const result = buildArtists(rows);
    expect(result["artist a"].tracks.map((t) => t.trackName)).toEqual([
      "Alpha",
      "Middle",
      "Zebra",
    ]);
  });

  it("groups artist names case-insensitively and uses most-frequent casing", () => {
    const rows: BuildChartsInput = [
      mkRow(wk1, "Song 1", "Artist A"),
      mkRow(wk1 + 1, "Song 1", "Artist A"),
      mkRow(wk1 + 2, "Song 2", "artist a"),
    ];
    const result = buildArtists(rows);
    expect(Object.keys(result)).toEqual(["artist a"]);
    expect(result["artist a"].artistName).toBe("Artist A");
    expect(result["artist a"].totalPlays).toBe(3);
  });

  it("respects artistKeys filter", () => {
    const rows: BuildChartsInput = [
      mkRow(wk1, "Song 1", "Artist A"),
      mkRow(wk1 + 1, "Song 2", "Artist B"),
    ];
    const result = buildArtists(rows, { artistKeys: new Set(["artist b"]) });
    expect(Object.keys(result)).toEqual(["artist b"]);
  });

  it("excludes listens older than the last 52 chart weeks from tracks52weeks", () => {
    const startDate = Math.floor(new Date("2025-01-06T00:00:00Z").getTime() / 1000);
    const rows: BuildChartsInput = [];
    for (let w = 0; w < 53; w++) {
      const weekTs = startDate + w * 7 * 24 * 60 * 60;
      rows.push(mkRow(weekTs, "Ongoing", "Artist A"));
      if (w === 0) {
        rows.push(mkRow(weekTs + 1, "Old Song", "Artist A"));
      }
    }
    const entry = buildArtists(rows)["artist a"];
    expect(entry.totalPlays).toBe(54);
    expect(entry.plays52weeks).toBe(52);
    expect(entry.tracks.map((t) => t.trackName)).toContain("Old Song");
    expect(entry.tracks52weeks.map((t) => t.trackName)).not.toContain("Old Song");
  });

  it("records Brisbane firstPlayed and lastPlayed dates", () => {
    const first = Math.floor(new Date("2026-01-04T15:00:00Z").getTime() / 1000);
    const last = Math.floor(new Date("2026-01-10T14:30:00Z").getTime() / 1000);
    const rows: BuildChartsInput = [
      mkRow(first, "Song 1", "Artist A"),
      mkRow(last, "Song 1", "Artist A"),
    ];
    const track = buildArtists(rows)["artist a"].tracks[0];
    expect(track.firstPlayed).toBe("2026-01-05");
    expect(track.lastPlayed).toBe("2026-01-11");
  });

  it("picks the most-frequent albumName and releaseMbid per track", () => {
    const rows: BuildChartsInput = [
      mkAlbumRow(wk1, "Song 1", "Artist A", "Single", "mbid-single"),
      mkAlbumRow(wk1 + 1, "Song 1", "Artist A", "Album", "mbid-album"),
      mkAlbumRow(wk1 + 2, "Song 1", "Artist A", "Album", "mbid-album"),
    ];
    const track = buildArtists(rows)["artist a"].tracks[0];
    expect(track.albumName).toBe("Album");
    expect(track.releaseMbid).toBe("mbid-album");
  });

  it("takes artistMbid and artistImageUrl from the optional registry", () => {
    const rows: BuildChartsInput = [
      { ...mkRow(wk1, "Song 1", "Artist A"), artist_mbid: "mbid-1" },
      { ...mkRow(wk1 + 1, "Song 2", "artist a"), artist_mbid: null },
    ];
    const registry = buildArtistRegistry(rows);
    const entry = buildArtists(rows, { registry })["artist a"];
    expect(entry.artistMbid).toBe("mbid-1");
    expect(entry.artistImageUrl).toBeNull();
  });
});

describe("buildDailyDetail", () => {
  const ts = Math.floor(new Date("2026-01-05T12:00:00Z").getTime() / 1000);
  const ts2 = Math.floor(new Date("2026-01-06T12:00:00Z").getTime() / 1000);

  const mkRowWithAlbum = (
    listened_at: number,
    track_name: string,
    artist_name: string,
    album_name: string | null,
    release_mbid: string | null,
  ): BuildChartsInput[number] => ({
    listened_at,
    track_name,
    artist_name,
    album_name,
    release_mbid,
    track_mbid: null,
  });

  it("returns {} for empty input", () => {
    expect(buildDailyDetail([])).toEqual({});
  });

  it("emits only dates that have plays", () => {
    const rows: BuildChartsInput = [
      mkRow(ts, "Song A", "Artist X"),
      mkRow(ts2, "Song B", "Artist Y"),
    ];
    const detail = buildDailyDetail(rows);
    expect(Object.keys(detail).sort()).toEqual(["2026-01-05", "2026-01-06"]);
    // 2026-01-07 has no rows, so it must not be emitted
    expect(detail["2026-01-07"]).toBeUndefined();
  });

  it("picks the most-played track and most-played artist for the date", () => {
    const rows: BuildChartsInput = [
      mkRow(ts, "Song A", "Artist X"),
      mkRow(ts, "Song A", "Artist X"),
      mkRow(ts, "Song A", "Artist X"),
      mkRow(ts, "Song B", "Artist Y"),
      mkRow(ts, "Song C", "Artist X"),
    ];
    const day = buildDailyDetail(rows)["2026-01-05"];
    expect(day.topTrack?.trackName).toBe("Song A");
    expect(day.topTrack?.plays).toBe(3);
    expect(day.topArtist?.artistName).toBe("Artist X");
    expect(day.topArtist?.plays).toBe(4);
  });

  it("preserves original artist casing via most-frequent spelling", () => {
    const rows: BuildChartsInput = [
      mkRow(ts, "Song 1", "Artist A"),
      mkRow(ts, "Song 2", "Artist A"),
      mkRow(ts, "Song 3", "artist a"),
    ];
    const day = buildDailyDetail(rows)["2026-01-05"];
    expect(day.topArtist?.artistName).toBe("Artist A");
  });

  it("picks the most-frequent albumName and releaseMbid per track", () => {
    const rows: BuildChartsInput = [
      mkRowWithAlbum(ts, "Song 1", "Artist A", "Single", "mbid-single"),
      mkRowWithAlbum(ts, "Song 1", "Artist A", "Album", "mbid-album"),
      mkRowWithAlbum(ts, "Song 1", "Artist A", "Album", "mbid-album"),
    ];
    const day = buildDailyDetail(rows)["2026-01-05"];
    expect(day.topTrack?.albumName).toBe("Album");
    expect(day.topTrack?.releaseMbid).toBe("mbid-album");
  });

  it("tie-breaks songs by peak rank → weeks on chart → alphabetically", () => {
    const rows: BuildChartsInput = [
      mkRow(ts, "Alpha", "Artist"),
      mkRow(ts, "Alpha", "Artist"),
      mkRow(ts, "Zulu", "Artist"),
      mkRow(ts, "Zulu", "Artist"),
      mkRow(ts, "Beta", "Artist"),
      mkRow(ts, "Beta", "Artist"),
      mkRow(ts, "Beta", "Artist"),
      mkRow(ts, "Gamma", "Artist"),
      mkRow(ts, "Gamma", "Artist"),
      mkRow(ts, "Gamma", "Artist"),
    ];

    // Beta and Gamma tied on plays and peak; Beta wins on more weeksOnChart.
    // Alpha/Zulu have fewer plays so are irrelevant.
    const peakMap = new Map([
      [keyOf("Beta", "Artist"), { peakRank: 1, weeksOnChart: 5 }],
      [keyOf("Gamma", "Artist"), { peakRank: 1, weeksOnChart: 2 }],
    ]);
    const day = buildDailyDetail(rows, peakMap)["2026-01-05"];
    expect(day.topTrack?.trackName).toBe("Beta");
    expect(day.topTrack?.plays).toBe(3);
  });

  it("falls back to alphabetical when play, peak and weeks all tie", () => {
    const rows: BuildChartsInput = [
      mkRow(ts, "Zulu", "Artist"),
      mkRow(ts, "Zulu", "Artist"),
      mkRow(ts, "Alpha", "Artist"),
      mkRow(ts, "Alpha", "Artist"),
    ];
    const peakMap = new Map([
      [keyOf("Alpha", "Artist"), { peakRank: 99999, weeksOnChart: 0 }],
      [keyOf("Zulu", "Artist"), { peakRank: 99999, weeksOnChart: 0 }],
    ]);
    const day = buildDailyDetail(rows, peakMap)["2026-01-05"];
    expect(day.topTrack?.trackName).toBe("Alpha");
  });

  it("prefers a charted track over a non-charted one on a tie", () => {
    const rows: BuildChartsInput = [
      mkRow(ts, "NonCharted", "Artist"),
      mkRow(ts, "NonCharted", "Artist"),
      mkRow(ts, "Charted", "Artist"),
      mkRow(ts, "Charted", "Artist"),
    ];
    const peakMap = new Map([[keyOf("Charted", "Artist"), { peakRank: 3, weeksOnChart: 1 }]]);
    const day = buildDailyDetail(rows, peakMap)["2026-01-05"];
    expect(day.topTrack?.trackName).toBe("Charted");
  });

  it("tie-breaks artists by plays then alphabetically", () => {
    const rows: BuildChartsInput = [
      mkRow(ts, "Song 1", "Zebra"),
      mkRow(ts, "Song 2", "Zebra"),
      mkRow(ts, "Song 3", "Alpha"),
      mkRow(ts, "Song 4", "Alpha"),
    ];
    const day = buildDailyDetail(rows)["2026-01-05"];
    expect(day.topArtist?.artistName).toBe("Alpha");
    expect(day.topArtist?.plays).toBe(2);
  });

  it("leaves cover fields null on the generated payload", () => {
    const rows: BuildChartsInput = [mkRow(ts, "Song A", "Artist X")];
    const day = buildDailyDetail(rows)["2026-01-05"];
    expect(day.topTrack?.coverUrl).toBeNull();
    expect(day.topTrack?.coverSource).toBeNull();
    expect(day.topArtist?.artistImageUrl).toBeNull();
  });

  it("inherits artistMbid from the registry when a day row has null", () => {
    const rows: BuildChartsInput = [
      { ...mkRow(ts, "Song A", "Artist A"), artist_mbid: null },
      { ...mkRow(ts2, "Song B", "Artist A"), artist_mbid: "mbid-1" },
    ];
    const registry = buildArtistRegistry(rows);
    const day = buildDailyDetail(rows, undefined, registry)["2026-01-05"];
    expect(day.topArtist?.artistMbid).toBe("mbid-1");
  });
});

describe("buildArtistRegistry", () => {
  const ts = Math.floor(new Date("2026-01-05T12:00:00Z").getTime() / 1000);

  it("returns an empty Map for empty input", () => {
    expect(buildArtistRegistry([]).size).toBe(0);
  });

  it("picks most-frequent casing and most-frequent non-null MBID", () => {
    const rows: BuildChartsInput = [
      { ...mkRow(ts, "Song 1", "Artist A"), artist_mbid: "mbid-b" },
      { ...mkRow(ts + 1, "Song 2", "artist a"), artist_mbid: "mbid-a" },
      { ...mkRow(ts + 2, "Song 3", "Artist A"), artist_mbid: "mbid-a" },
      { ...mkRow(ts + 3, "Song 4", "Artist A"), artist_mbid: null },
    ];
    const registry = buildArtistRegistry(rows);
    expect(registry.get("artist a")).toEqual({ name: "Artist A", mbid: "mbid-a" });
  });

  it("returns mbid null when no row has an MBID", () => {
    const rows: BuildChartsInput = [mkRow(ts, "Song 1", "Artist A")];
    expect(buildArtistRegistry(rows).get("artist a")).toEqual({ name: "Artist A", mbid: null });
  });

  it("breaks MBID frequency ties alphabetically", () => {
    const rows: BuildChartsInput = [
      { ...mkRow(ts, "Song 1", "Artist A"), artist_mbid: "mbid-b" },
      { ...mkRow(ts + 1, "Song 2", "Artist A"), artist_mbid: "mbid-a" },
    ];
    expect(buildArtistRegistry(rows).get("artist a")?.mbid).toBe("mbid-a");
  });
});

describe("resolveArtistImagesForGenerate", () => {
  const cache = (): CoverCache => ({});
  const entry = (url: string | null) => ({ url, fetchedAt: 0 });
  const resolverThatReturns = (
    map: Record<string, string | null>,
  ) => async (artists: Array<{ mbid: string; name: string }>) =>
    new Map(artists.map((a) => [a.mbid, map[a.mbid] ?? null]));

  it("deduplicates by MBID and merges isRecent with OR", async () => {
    const calls: string[] = [];
    const resolver = async (artists: Array<{ mbid: string }>) => {
      calls.push(...artists.map((a) => a.mbid));
      return new Map(artists.map((a) => [a.mbid, "url" as string | null]));
    };
    const { urlsByMbid, stats } = await resolveArtistImagesForGenerate(
      [
        { mbid: "m1", name: "Old", isRecent: false },
        { mbid: "m1", name: "Old", isRecent: true },
      ],
      cache(),
      { resolver },
    );
    expect(calls).toEqual(["m1"]);
    expect(urlsByMbid.get("m1")).toBe("url");
    expect(stats.resolved).toBe(1);
    expect(stats.historicalPending).toBe(0);
  });

  it("reads cached non-null URLs without calling the resolver", async () => {
    const c = cache();
    c["fanart:artist:m1"] = entry("cached-url");
    const resolver = async () => {
      throw new Error("resolver should not be called");
    };
    const { urlsByMbid, stats } = await resolveArtistImagesForGenerate(
      [{ mbid: "m1", name: "Artist", isRecent: false }],
      c,
      { resolver },
    );
    expect(urlsByMbid.get("m1")).toBe("cached-url");
    expect(stats.resolved).toBe(1);
    expect(stats.historicalPending).toBe(0);
  });

  it("skips uncached historical MBIDs and counts them as pending", async () => {
    const resolver = async () => {
      throw new Error("resolver should not be called");
    };
    const { stats } = await resolveArtistImagesForGenerate(
      [{ mbid: "m1", name: "Artist", isRecent: false }],
      cache(),
      { resolver },
    );
    expect(stats.historicalPending).toBe(1);
    expect(stats.resolved).toBe(0);
  });

  it("retries recent cached nulls and counts them as settled nulls", async () => {
    const c = cache();
    c["fanart:artist:m1"] = entry(null);
    const resolver = resolverThatReturns({ m1: "fresh-url" });
    const { urlsByMbid, stats } = await resolveArtistImagesForGenerate(
      [{ mbid: "m1", name: "Artist", isRecent: true }],
      c,
      { resolver },
    );
    expect(urlsByMbid.get("m1")).toBe("fresh-url");
    expect(stats.settledNull).toBe(1);
    expect(stats.resolved).toBe(1);
  });

  it("enforces the cap and reports deferred artists", async () => {
    const resolver = resolverThatReturns({ m1: "u1", m2: "u2" });
    const { urlsByMbid, stats } = await resolveArtistImagesForGenerate(
      [
        { mbid: "m1", name: "A", isRecent: true },
        { mbid: "m2", name: "B", isRecent: true },
        { mbid: "m3", name: "C", isRecent: true },
        { mbid: "m4", name: "D", isRecent: true },
      ],
      cache(),
      { cap: 2, resolver },
    );
    expect(urlsByMbid.get("m1")).toBe("u1");
    expect(urlsByMbid.get("m2")).toBe("u2");
    expect(urlsByMbid.has("m3")).toBe(false);
    expect(stats.deferred).toBe(2);
  });

  it("counts unique lowercased names without an MBID", async () => {
    const { stats } = await resolveArtistImagesForGenerate(
      [
        { mbid: null, name: "No MBID", isRecent: true },
        { mbid: null, name: "no mbid", isRecent: false },
      ],
      cache(),
    );
    expect(stats.noMbid).toBe(1);
  });
});
