import { describe, it, expect, beforeEach, afterEach } from "vitest";
import Database from "better-sqlite3";
import { importSpotifyJson, parseCutoffToUnixSeconds } from "../importers/spotify-json.js";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

describe("importSpotifyJson", () => {
  let tmpDir: string;
  let dbPath: string;
  let dirPath: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "heavy-rotation-"));
    dbPath = path.join(tmpDir, "listens.db");
    dirPath = path.join(tmpDir, "spotify");
    fs.mkdirSync(dirPath);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true });
  });

  const write = (name: string, data: unknown) => {
    fs.writeFileSync(path.join(dirPath, name), JSON.stringify(data));
  };

  it("reads multiple endsong files and ignores others", () => {
    write("endsong_0.json", [
      { ts: "2016-05-01T12:03:00Z", ms_played: 180500, master_metadata_track_name: "T", master_metadata_album_artist_name: "A", master_metadata_album_album_name: "Alb" },
    ]);
    write("endsong_1.json", [
      { ts: "2016-06-01T12:03:00Z", ms_played: 180500, master_metadata_track_name: "T2", master_metadata_album_artist_name: "A2", master_metadata_album_album_name: "Alb2" },
    ]);
    write("endvideo.json", [{ ts: "2016-05-01T12:03:00Z", ms_played: 180500 }]);
    write("notes.txt", "hi");

    const result = importSpotifyJson(dbPath, dirPath);
    expect(result.filesRead).toBe(2);
    expect(result.totalEntries).toBe(2);
    expect(result.inserted).toBe(2);
  });

  it("converts track end timestamp to start timestamp", () => {
    write("endsong_0.json", [
      { ts: "2016-05-01T12:03:00Z", ms_played: 180500, master_metadata_track_name: "T", master_metadata_album_artist_name: "A", master_metadata_album_album_name: "Alb" },
    ]);
    const result = importSpotifyJson(dbPath, dirPath);
    expect(result.matched).toBe(1);
    const db = new Database(dbPath);
    const row = db.prepare("SELECT listened_at FROM listens").get() as { listened_at: number };
    expect(row.listened_at).toBe(Math.floor(Date.parse("2016-05-01T12:03:00Z") / 1000) - 180);
    db.close();
  });

  it("skips podcasts and null-metadata entries", () => {
    write("endsong_0.json", [
      { ts: "2016-05-01T12:03:00Z", ms_played: 180500, episode_name: "Pod" },
      { ts: "2016-05-01T12:03:00Z", ms_played: 180500 },
      { ts: "2016-05-01T12:03:00Z", ms_played: 180500, master_metadata_track_name: "T", master_metadata_album_artist_name: "A" },
    ]);
    const result = importSpotifyJson(dbPath, dirPath);
    expect(result.excludedNonMusic).toBe(2);
    expect(result.matched).toBe(1);
  });

  it("skips invalid timestamps, non-numeric/negative ms_played, and start_ts <= 0", () => {
    write("endsong_0.json", [
      { ts: null, ms_played: 180500, master_metadata_track_name: "T", master_metadata_album_artist_name: "A" },
      { ts: "2016-05-01T12:03:00Z", ms_played: "x", master_metadata_track_name: "T2", master_metadata_album_artist_name: "A2" },
      { ts: "2016-05-01T12:03:00Z", ms_played: -1, master_metadata_track_name: "T3", master_metadata_album_artist_name: "A3" },
      { ts: "1970-01-01T00:00:01Z", ms_played: 5000, master_metadata_track_name: "T4", master_metadata_album_artist_name: "A4" },
      { ts: "2016-05-01T12:03:00Z", ms_played: 180500, master_metadata_track_name: "OK", master_metadata_album_artist_name: "AOK" },
    ]);
    const result = importSpotifyJson(dbPath, dirPath, { minMs: 0 });
    expect(result.skippedInvalid).toBe(4);
    expect(result.matched).toBe(1);
  });

  it("filters ms_played < minMs and keeps === minMs", () => {
    write("endsong_0.json", [
      { ts: "2016-05-01T12:03:00Z", ms_played: 29999, master_metadata_track_name: "Short", master_metadata_album_artist_name: "A" },
      { ts: "2016-05-01T12:03:00Z", ms_played: 30000, master_metadata_track_name: "Exact", master_metadata_album_artist_name: "A" },
    ]);
    const result = importSpotifyJson(dbPath, dirPath);
    expect(result.skippedTooShort).toBe(1);
    expect(result.matched).toBe(1);
  });

  it("applies exclusive beforeTs cutoff on endTs", () => {
    const before = Math.floor(Date.parse("2016-05-01T12:03:00Z") / 1000);
    write("endsong_0.json", [
      { ts: "2016-05-01T12:02:00Z", ms_played: 180500, master_metadata_track_name: "Before", master_metadata_album_artist_name: "A" },
      { ts: "2016-05-01T12:03:00Z", ms_played: 180500, master_metadata_track_name: "Equal", master_metadata_album_artist_name: "A" },
      { ts: "2016-05-01T12:04:00Z", ms_played: 180500, master_metadata_track_name: "After", master_metadata_album_artist_name: "A" },
    ]);
    const result = importSpotifyJson(dbPath, dirPath, { minMs: 0, beforeTs: before });
    expect(result.skippedAfterCutoff).toBe(2);
    expect(result.matched).toBe(1);
  });

  it("collapses internal duplicates across files", () => {
    write("endsong_0.json", [
      { ts: "2016-05-01T12:03:00Z", ms_played: 180500, master_metadata_track_name: "T", master_metadata_album_artist_name: "A" },
    ]);
    write("endsong_1.json", [
      { ts: "2016-05-01T12:03:00Z", ms_played: 180500, master_metadata_track_name: "t", master_metadata_album_artist_name: "a" },
    ]);
    const result = importSpotifyJson(dbPath, dirPath, { minMs: 0 });
    expect(result.internalDupes).toBe(1);
    expect(result.matched).toBe(1);
  });

  it("stores canonical column values", () => {
    write("endsong_0.json", [
      { ts: "2016-05-01T12:03:00Z", ms_played: 180500, master_metadata_track_name: "  T  ", master_metadata_album_artist_name: "  A  ", master_metadata_album_album_name: "   " },
    ]);
    importSpotifyJson(dbPath, dirPath, { minMs: 0 });
    const db = new Database(dbPath);
    const row = db.prepare("SELECT track_name, artist_name, album_name, track_mbid, artist_mbid, release_mbid, source FROM listens").get() as any;
    expect(row.track_name).toBe("T");
    expect(row.artist_name).toBe("A");
    expect(row.album_name).toBeNull();
    expect(row.track_mbid).toBeNull();
    expect(row.artist_mbid).toBeNull();
    expect(row.release_mbid).toBeNull();
    expect(row.source).toBe("spotify_json");
    db.close();
  });

  it("dry-run creates no DB file", () => {
    write("endsong_0.json", [
      { ts: "2016-05-01T12:03:00Z", ms_played: 180500, master_metadata_track_name: "T", master_metadata_album_artist_name: "A" },
    ]);
    const result = importSpotifyJson(dbPath, dirPath, { minMs: 0, dryRun: true });
    expect(result.matched).toBe(1);
    expect(result.inserted).toBe(0);
    expect(result.skippedDbDedupe).toBe(0);
    expect(fs.existsSync(dbPath)).toBe(false);
    expect(result.minStartTs).not.toBeNull();
    expect(result.samples.length).toBe(1);
  });

  it("is idempotent on re-run", () => {
    write("endsong_0.json", [
      { ts: "2016-05-01T12:03:00Z", ms_played: 180500, master_metadata_track_name: "T", master_metadata_album_artist_name: "A" },
    ]);
    const first = importSpotifyJson(dbPath, dirPath, { minMs: 0 });
    expect(first.inserted).toBe(1);
    const second = importSpotifyJson(dbPath, dirPath, { minMs: 0 });
    expect(second.inserted).toBe(0);
    expect(second.skippedDbDedupe).toBe(1);
  });

  it("throws when no endsong files", () => {
    write("endvideo.json", []);
    expect(() => importSpotifyJson(dbPath, dirPath)).toThrow(/No endsong_\*\.json files found/);
  });
});

describe("parseCutoffToUnixSeconds", () => {
  it("parses ISO UTC, offset, unix seconds", () => {
    expect(parseCutoffToUnixSeconds("1970-01-01T00:00:01Z")).toBe(1);
    expect(parseCutoffToUnixSeconds("1970-01-01T00:00:01+00:00")).toBe(1);
    expect(parseCutoffToUnixSeconds("1")).toBe(1);
  });
  it("rejects invalid and bare date", () => {
    expect(() => parseCutoffToUnixSeconds("nope")).toThrow();
    expect(() => parseCutoffToUnixSeconds("2016-05-01")).toThrow();
    expect(() => parseCutoffToUnixSeconds("")).toThrow();
  });
});
