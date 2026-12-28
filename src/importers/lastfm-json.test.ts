import { describe, it, expect, beforeEach, afterEach } from "vitest";
import Database from "better-sqlite3";
import { importLastfmJson } from "../importers/lastfm-json.js";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const mkTrack = (
  name: string,
  artist: string,
  uts: string,
  album = "Album",
  trackMbid = "track-mbid",
  artistMbid = "artist-mbid",
  albumMbid = "album-mbid",
) => ({
  name,
  artist: { "#text": artist, mbid: artistMbid },
  album: { "#text": album, mbid: albumMbid },
  mbid: trackMbid,
  date: { uts },
});

const mkEntry = (...tracks: any[]) => ({ track: tracks });

const mkNowPlaying = (name: string, artist: string) => ({
  track: [
    {
      name,
      artist: { "#text": artist },
      date: { uts: "9999999999" },
      ["@attr"]: { nowplaying: "true" },
    },
  ],
});

const mkBadTimestamp = (name: string, artist: string) => ({
  track: [
    {
      name,
      artist: { "#text": artist },
      date: { uts: "not-a-number" },
    },
  ],
});

describe("importLastfmJson", () => {
  let tmpDir: string;
  let dbPath: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "heavy-rotation-"));
    dbPath = path.join(tmpDir, "listens.db");
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true });
  });

  it("imports multiple tracks per page (2 pages × 3 tracks = 6 total)", () => {
    const page1 = mkEntry(
      mkTrack("Song A", "Artist A", "1000000"),
      mkTrack("Song B", "Artist B", "2000000"),
      mkTrack("Song C", "Artist C", "3000000"),
    );
    const page2 = mkEntry(
      mkTrack("Song D", "Artist D", "4000000"),
      mkTrack("Song E", "Artist E", "5000000"),
      mkTrack("Song F", "Artist F", "6000000"),
    );
    const filePath = path.join(tmpDir, "lastfm.json");
    fs.writeFileSync(filePath, JSON.stringify([page1, page2]));

    const db = new Database(dbPath);
    const result = importLastfmJson(dbPath, filePath);
    expect(result.inserted).toBe(6);
    expect(result.skipped).toBe(0);

    const count = db
      .prepare("SELECT COUNT(*) AS c FROM listens")
      .get() as { c: number };
    expect(count.c).toBe(6);
    db.close();
  });

  it("handles non-array single entry.track object", () => {
    const filePath = path.join(tmpDir, "lastfm.json");
    fs.writeFileSync(
      filePath,
      JSON.stringify([
        {
          track: mkTrack("Solo Song", "Solo Artist", "7000000"),
        },
      ]),
    );

    const db = new Database(dbPath);
    const result = importLastfmJson(dbPath, filePath);
    expect(result.inserted).toBe(1);
    expect(result.skipped).toBe(0);

    const count = db
      .prepare("SELECT COUNT(*) AS c FROM listens")
      .get() as { c: number };
    expect(count.c).toBe(1);
    db.close();
  });

  it("skips nowplaying entries", () => {
    const data = [
      mkEntry(
        mkTrack("Real Song", "Real Artist", "1000000"),
        mkNowPlaying("Now Playing Song", "Now Playing Artist"),
      ),
    ];
    const filePath = path.join(tmpDir, "lastfm.json");
    fs.writeFileSync(filePath, JSON.stringify(data));

    const db = new Database(dbPath);
    const result = importLastfmJson(dbPath, filePath);
    expect(result.inserted).toBe(1);
    expect(result.skipped).toBe(1);

    const count = db
      .prepare("SELECT COUNT(*) AS c FROM listens")
      .get() as { c: number };
    expect(count.c).toBe(1);
    db.close();
  });

  it("skips invalid timestamps", () => {
    const data = [
      mkEntry(
        mkTrack("Good Song", "Good Artist", "1000000"),
        mkBadTimestamp("Bad Song", "Bad Artist"),
      ),
    ];
    const filePath = path.join(tmpDir, "lastfm.json");
    fs.writeFileSync(filePath, JSON.stringify(data));

    const db = new Database(dbPath);
    const result = importLastfmJson(dbPath, filePath);
    expect(result.inserted).toBe(1);
    expect(result.skipped).toBe(1);

    const db2 = new Database(dbPath);
    const count = db2
      .prepare("SELECT COUNT(*) AS c FROM listens")
      .get() as { c: number };
    expect(count.c).toBe(1);
    db2.close();
  });

  it("trims whitespace from MBIDs", () => {
    const data = [
      mkEntry({
        name: "Song A",
        artist: { "#text": "Artist A", mbid: "  artist-mbid  " },
        album: { "#text": "Album", mbid: "  album-mbid  " },
        mbid: "  track-mbid  ",
        date: { uts: "1000000" },
      }),
    ];
    const filePath = path.join(tmpDir, "lastfm.json");
    fs.writeFileSync(filePath, JSON.stringify(data));

    const db = new Database(dbPath);
    const result = importLastfmJson(dbPath, filePath);
    expect(result.inserted).toBe(1);

    const row = db
      .prepare(
        "SELECT track_mbid, artist_mbid, release_mbid FROM listens WHERE track_name = 'Song A'",
      )
      .get() as {
        track_mbid: string | null;
        artist_mbid: string | null;
        release_mbid: string | null;
      };
    expect(row.track_mbid).toBe("track-mbid");
    expect(row.artist_mbid).toBe("artist-mbid");
    expect(row.release_mbid).toBe("album-mbid");
    db.close();
  });

  it("stores null for whitespace-only MBIDs", () => {
    const data = [
      mkEntry({
        name: "Song A",
        artist: { "#text": "Artist A", mbid: "   " },
        album: { "#text": "Album", mbid: "   " },
        mbid: "   ",
        date: { uts: "1000000" },
      }),
    ];
    const filePath = path.join(tmpDir, "lastfm.json");
    fs.writeFileSync(filePath, JSON.stringify(data));

    const db = new Database(dbPath);
    const result = importLastfmJson(dbPath, filePath);
    expect(result.inserted).toBe(1);

    const row = db
      .prepare(
        "SELECT track_mbid, artist_mbid, release_mbid FROM listens WHERE track_name = 'Song A'",
      )
      .get() as {
        track_mbid: string | null;
        artist_mbid: string | null;
        release_mbid: string | null;
      };
    expect(row.track_mbid).toBeNull();
    expect(row.artist_mbid).toBeNull();
    expect(row.release_mbid).toBeNull();
    db.close();
  });

  it("dedupes duplicate tracks within the same file", () => {
    const dup = mkTrack("Song A", "Artist A", "1000000");
    const data = [mkEntry(dup, dup)];
    const filePath = path.join(tmpDir, "lastfm.json");
    fs.writeFileSync(filePath, JSON.stringify(data));

    const db = new Database(dbPath);
    const result = importLastfmJson(dbPath, filePath);
    expect(result.inserted).toBe(1);
    expect(result.skipped).toBe(1);

    const count = db
      .prepare("SELECT COUNT(*) AS c FROM listens")
      .get() as { c: number };
    expect(count.c).toBe(1);
    db.close();
  });

  it("is idempotent on re-run", () => {
    const data = [mkEntry(mkTrack("Song A", "Artist A", "1000000"))];
    const filePath = path.join(tmpDir, "lastfm.json");
    fs.writeFileSync(filePath, JSON.stringify(data));

    const db = new Database(dbPath);
    const first = importLastfmJson(dbPath, filePath);
    expect(first.inserted).toBe(1);

    const second = importLastfmJson(dbPath, filePath);
    expect(second.inserted).toBe(0);
    expect(second.skipped).toBe(1);

    const count = db
      .prepare("SELECT COUNT(*) AS c FROM listens")
      .get() as { c: number };
    expect(count.c).toBe(1);
    db.close();
  });
});
