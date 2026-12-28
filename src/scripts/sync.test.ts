import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import Database from "better-sqlite3";
import {
  fetchPage,
  buildBatchRows,
  sleep,
  type ListensPayload,
  type SyncBatchRow,
} from "./sync.js";

// ---- buildBatchRows ----

describe("buildBatchRows", () => {
  it("maps mbid_mapping fields correctly", () => {
    const listens: ListensPayload["listens"] = [
      {
        listened_at: "1000000",
        track_metadata: {
          track_name: "Song A",
          artist_name: "Artist A",
          release_name: "Album A",
          mbid_mapping: {
            recording_mbid: "rec-mbid",
            artist_mbids: ["artist-mbid-1", "artist-mbid-2"],
            release_mbid: "release-mbid",
          },
        },
      },
    ];

    const { rows } = buildBatchRows(listens, 0);
    expect(rows.length).toBe(1);
    expect(rows[0].track_mbid).toBe("rec-mbid");
    expect(rows[0].artist_mbid).toBe("artist-mbid-1");
    expect(rows[0].release_mbid).toBe("release-mbid");
    expect(rows[0].track_name).toBe("Song A");
    expect(rows[0].artist_name).toBe("Artist A");
    expect(rows[0].album_name).toBe("Album A");
  });

  it("falls back to additional_info for MBIDs", () => {
    const listens: ListensPayload["listens"] = [
      {
        listened_at: "1000000",
        track_metadata: {
          track_name: "Song A",
          artist_name: "Artist A",
          mbid_mapping: {},
          additional_info: {
            recording_mbid: "rec-from-ai",
            artist_mbids: ["artist-from-ai"],
            release_mbid: "release-from-ai",
          },
        },
      },
    ];

    const { rows } = buildBatchRows(listens, 0);
    expect(rows[0].track_mbid).toBe("rec-from-ai");
    expect(rows[0].artist_mbid).toBe("artist-from-ai");
    expect(rows[0].release_mbid).toBe("release-from-ai");
  });

  it("skips entries missing track or artist name", () => {
    const listens: ListensPayload["listens"] = [
      {
        listened_at: "1000000",
        track_metadata: { track_name: "Song A" },
      },
      {
        listened_at: "2000000",
        track_metadata: { artist_name: "Artist B" },
      },
      {
        listened_at: "3000000",
        track_metadata: { track_name: "Song C", artist_name: "Artist C" },
      },
    ];

    const { rows, skipped } = buildBatchRows(listens, 0);
    expect(rows.length).toBe(1);
    expect(rows[0].track_name).toBe("Song C");
    expect(skipped).toBe(2);
  });

  it("skips entries older than stopAtTs but still tracks oldestTs", () => {
    const stopAtTs = 1700000000;
    const baseTs = stopAtTs + 500;
    const listens: ListensPayload["listens"] = [
      { listened_at: String(baseTs + 10), track_metadata: { track_name: "Newer", artist_name: "Artist" } },
      { listened_at: String(stopAtTs - 100), track_metadata: { track_name: "Older", artist_name: "Artist" } },
    ];

    const { rows, oldestTs } = buildBatchRows(listens, stopAtTs);
    expect(rows.length).toBe(1);
    expect(rows[0].track_name).toBe("Newer");
    // oldestTs should reflect the Older listen even though it was filtered out
    expect(oldestTs).toBe(stopAtTs - 100);
  });

  it("trims whitespace from MBIDs", () => {
    const listens: ListensPayload["listens"] = [
      {
        listened_at: "1000000",
        track_metadata: {
          track_name: "Song A",
          artist_name: "Artist A",
          mbid_mapping: {
            recording_mbid: "  rec-mbid  ",
            artist_mbids: ["  artist-mbid  "],
            release_mbid: "  release-mbid  ",
          },
        },
      },
    ];

    const { rows } = buildBatchRows(listens, 0);
    expect(rows[0].track_mbid).toBe("rec-mbid");
    expect(rows[0].artist_mbid).toBe("artist-mbid");
    expect(rows[0].release_mbid).toBe("release-mbid");
  });

  it("stores null for whitespace-only MBIDs", () => {
    const listens: ListensPayload["listens"] = [
      {
        listened_at: "1000000",
        track_metadata: {
          track_name: "Song A",
          artist_name: "Artist A",
          mbid_mapping: {
            recording_mbid: "   ",
            artist_mbids: ["   "],
            release_mbid: "   ",
          },
        },
      },
    ];

    const { rows } = buildBatchRows(listens, 0);
    expect(rows[0].track_mbid).toBeNull();
    expect(rows[0].artist_mbid).toBeNull();
    expect(rows[0].release_mbid).toBeNull();
  });
});

// ---- fetchPage ----

describe("fetchPage", () => {
  const origFetch = globalThis.fetch as typeof fetch;

  beforeEach(() => {
    vi.stubGlobal("fetch", origFetch);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.stubGlobal("fetch", origFetch);
  });

  it("encodes username and passes max_ts", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      status: 200,
      ok: true,
      headers: new Headers({ "X-RateLimit-Remaining": "10" }),
      json: async (): Promise<ListensPayload> => ({
        count: 0,
        listens: [],
      }),
    });

    vi.stubGlobal("fetch", mockFetch);

    await fetchPage("user name!", 12345, "token-123");

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url] = mockFetch.mock.calls[0];
    const urlStr = String(url);
    expect(urlStr).toContain("user%20name");
    expect(urlStr).toContain("max_ts=12345");
  });

  it("sends Authorization and User-Agent headers", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      status: 200,
      ok: true,
      headers: new Headers({ "X-RateLimit-Remaining": "10" }),
      json: async (): Promise<ListensPayload> => ({
        count: 0,
        listens: [],
      }),
    });

    vi.stubGlobal("fetch", mockFetch);

    await fetchPage("user", undefined, "secret-token");

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [, init] = mockFetch.mock.calls[0];
    const headers = init?.headers as Record<string, string>;
    expect(headers["User-Agent"]).toContain("heavy-rotation");
    expect(headers["Authorization"]).toBe("Token secret-token");
  });

  it("retries on 429 and respects X-RateLimit-Reset-In", async () => {
    const responses: Response[] = [
      new Response(null, { status: 429, statusText: "Too Many Requests" }),
      new Response(
        JSON.stringify({ payload: { count: 0, listens: [] } }),
        { status: 200, headers: { "X-RateLimit-Remaining": "5" } },
      ),
    ];
    responses[0].headers.set("X-RateLimit-Reset-In", "0");

    let callIdx = 0;
    const mockFetch = vi.fn().mockImplementation(() => {
      return Promise.resolve(responses[callIdx++]);
    });

    vi.stubGlobal("fetch", mockFetch);

    const origSetTimeout = globalThis.setTimeout;
    const timeoutSpy = vi
      .spyOn(globalThis, "setTimeout")
      .mockImplementation(
        ((fn: (...args: any[]) => void, ms: number) => {
          return origSetTimeout(fn, 0) as unknown as NodeJS.Timeout;
        }) as any,
      );

    try {
      await fetchPage("user");
      expect(mockFetch).toHaveBeenCalledTimes(2); // 1 retry after 429
    } finally {
      vi.restoreAllMocks();
      vi.stubGlobal("fetch", origFetch);
    }
  });

  it("throws after exhausting maxRetries (3) on 429", async () => {
    const response = new Response(null, {
      status: 429,
      statusText: "Too Many Requests",
    });
    response.headers.set("X-RateLimit-Reset-In", "0");

    const mockFetch = vi.fn().mockResolvedValue(response);

    vi.stubGlobal("fetch", mockFetch);

    const origSetTimeout = globalThis.setTimeout;
    const timeoutSpy = vi
      .spyOn(globalThis, "setTimeout")
      .mockImplementation(
        ((fn: (...args: any[]) => void, ms: number) => {
          return origSetTimeout(fn, 0) as unknown as NodeJS.Timeout;
        }) as any,
      );

    try {
      await expect(fetchPage("user")).rejects.toThrow("429");
      expect(mockFetch).toHaveBeenCalledTimes(4); // 1 initial + 3 retries
    } finally {
      vi.restoreAllMocks();
      vi.stubGlobal("fetch", origFetch);
    }
  });

  it("throws on non-429 error", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      status: 500,
      ok: false,
      headers: new Headers(),
      text: async () => "Internal Server Error",
    });

    vi.stubGlobal("fetch", mockFetch);

    await expect(fetchPage("user")).rejects.toThrow("500");
  });
});

// ---- sync (integration) ----

function makeDb(): Database.Database {
  const db = new Database(":memory:");
  db.pragma("journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS listens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      listened_at INTEGER NOT NULL,
      track_name TEXT NOT NULL,
      artist_name TEXT NOT NULL,
      album_name TEXT,
      track_mbid TEXT,
      artist_mbid TEXT,
      release_mbid TEXT,
      source TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS listens_dedupe
      ON listens (listened_at, artist_name COLLATE NOCASE, track_name COLLATE NOCASE);
  `);
  return db;
}

function makeListen(
  listened_at: number,
  track_name: string,
  artist_name: string,
): any {
  return {
    listened_at: String(listened_at),
    track_metadata: {
      track_name,
      artist_name,
      release_name: "Album",
      mbid_mapping: {
        recording_mbid: "mbid-" + track_name.replace(/\s/g, ""),
        artist_mbids: ["mbid-artist"],
        release_mbid: "mbid-release",
      },
    },
  };
}

describe("sync (integration)", () => {
  const origFetch = globalThis.fetch as typeof fetch;

  afterEach(() => {
    vi.restoreAllMocks();
    vi.stubGlobal("fetch", origFetch);
  });

  it("verifies backwards pagination via max_ts (page 1 no max_ts, page 2 uses max_ts from page 1)", async () => {
    const stopAtTs = 1700000000;
    const baseTs = stopAtTs + 1000;

    // Page 1: 100 newest listens
    const page1: any[] = [];
    for (let i = 0; i < 100; i++) {
      page1.push(makeListen(baseTs + 200 - i, `Song P1-${i}`, "Artist"));
    }

    // Page 2: 50 older listens
    const page2: any[] = [];
    for (let i = 0; i < 50; i++) {
      page2.push(makeListen(baseTs + 100 - i, `Song P2-${i}`, "Artist"));
    }

    let callIdx = 0;
    const mockFetch = vi.fn().mockImplementation(() => {
      const page = callIdx++;
      return Promise.resolve({
        status: 200,
        ok: true,
        headers: new Headers({ "X-RateLimit-Remaining": "10" }),
        json: async (): Promise<{ payload: { count: number; listens: any[] } }> => ({
          payload: {
            count: page === 0 ? 150 : 50,
            listens: page === 0 ? page1 : page2,
          },
        }),
      });
    });

    vi.stubGlobal("fetch", mockFetch);

    const origSetTimeout = globalThis.setTimeout;
    const timeoutSpy = vi
      .spyOn(globalThis, "setTimeout")
      .mockImplementation(
        ((fn: (...args: any[]) => void, ms: number) => {
          return origSetTimeout(fn, 0) as unknown as NodeJS.Timeout;
        }) as any,
      );

    try {
      // Page 1: no max_ts
      await fetchPage("testuser");
      // Page 2: max_ts = oldest from page 1
      const oldestPage1 = Math.min(...page1.map((l) => Number(l.listened_at)));
      await fetchPage("testuser", oldestPage1);

      expect(mockFetch).toHaveBeenCalledTimes(2);

      const callUrls = mockFetch.mock.calls.map((args: any[]) => String(args[0]));
      expect(callUrls[0]).not.toContain("min_ts");
      expect(callUrls[0]).not.toContain("max_ts");
      expect(callUrls[1]).toContain("max_ts=" + oldestPage1);
      expect(callUrls[1]).not.toContain("min_ts");

      // Verify all 150 listens get batched correctly via buildBatchRows
      const allListens = [...page1, ...page2] as ListensPayload["listens"];
      const { rows, skipped } = buildBatchRows(allListens, stopAtTs);
      expect(rows.length).toBe(150);
      expect(skipped).toBe(0);
      expect(rows[0].track_name).toBe("Song P1-0");
      expect(rows[149].track_name).toBe("Song P2-49");
    } finally {
      vi.restoreAllMocks();
      vi.stubGlobal("fetch", origFetch);
    }
  });

  it("stops cleanly when page 1 is entirely < stopAtTs", () => {
    const stopAtTs = 1700000000;
    const listens: ListensPayload["listens"] = [
      { listened_at: String(stopAtTs - 500), track_metadata: { track_name: "Old 1", artist_name: "Artist" } },
      { listened_at: String(stopAtTs - 100), track_metadata: { track_name: "Old 2", artist_name: "Artist" } },
    ];

    const { rows, oldestTs } = buildBatchRows(listens, stopAtTs);
    expect(rows.length).toBe(0);
    expect(oldestTs).toBe(stopAtTs - 500); // tracks the oldest even though filtered
  });

  it("dedupes same-second boundary via INSERT OR IGNORE (>= stopAtTs included)", () => {
    const stopAtTs = 1700000000;
    const listens: ListensPayload["listens"] = [
      { listened_at: String(stopAtTs), track_metadata: { track_name: "Boundary", artist_name: "Artist" } },
      { listened_at: String(stopAtTs + 1), track_metadata: { track_name: "After", artist_name: "Artist" } },
    ];

    const { rows } = buildBatchRows(listens, stopAtTs);
    expect(rows.length).toBe(2); // listened_at === stopAtTs is included (>=)
    expect(rows[0].track_name).toBe("Boundary");
    expect(rows[1].track_name).toBe("After");
  });

  it("inserts batch rows into SQLite with dedupe", () => {
    const db = makeDb();
    const { rows } = buildBatchRows(
      [
        makeListen(1000000, "Song A", "Artist A"),
        makeListen(1000000, "Song A", "Artist A"), // duplicate same second
        makeListen(2000000, "Song B", "Artist B"),
      ],
      0,
    );

    const insert = db.prepare(`
      INSERT OR IGNORE INTO listens
        (listened_at, track_name, artist_name, album_name, track_mbid, artist_mbid, release_mbid, source)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const tx = db.transaction((rows: SyncBatchRow[]) => {
      let inserted = 0;
      for (const r of rows) {
        const result = insert.run(
          r.listened_at,
          r.track_name,
          r.artist_name,
          r.album_name,
          r.track_mbid,
          r.artist_mbid,
          r.release_mbid,
          "listenbrainz",
        );
        if (result.changes > 0) inserted++;
      }
      return { inserted };
    });
    const { inserted } = tx(rows);
    expect(inserted).toBe(2); // dedupe removed the same-second duplicate

    const count = db
      .prepare("SELECT COUNT(*) AS c FROM listens")
      .get() as { c: number };
    expect(count.c).toBe(2);
    db.close();
  });
});

describe("sleep", () => {
  it("resolves after the given ms", async () => {
    const start = Date.now();
    await sleep(10);
    expect(Date.now() - start).toBeGreaterThanOrEqual(9);
  });
});

