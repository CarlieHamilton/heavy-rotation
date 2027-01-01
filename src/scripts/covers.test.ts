import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  loadCache,
  saveCache,
  resolveAllCovers,
  applyOverrides,
  type CoverLookupInput,
} from "./covers.js";

let tempDir: string;
let tempCachePath: string;

beforeEach(() => {
  vi.restoreAllMocks();
  tempDir = mkdtempSync(join(tmpdir(), "covers-test-"));
  tempCachePath = join(tempDir, "cover-cache.json");
  process.env.COVER_CACHE_PATH = tempCachePath;
});

afterEach(() => {
  delete process.env.COVER_CACHE_PATH;
  try {
    rmSync(tempDir, { recursive: true, force: true });
  } catch {
    // ignore
  }
});
const baseTrack: CoverLookupInput & { coverUrl: string | null } = {
  trackName: "Song A",
  artistName: "Artist X",
  albumName: null,
  releaseMbid: null,
  coverUrl: null,
};

describe("cover cache", () => {
  it("loadCache returns {} when file missing", () => {
    expect(loadCache()).toEqual({});
  });

  it("saveCache then loadCache roundtrips", () => {
    const cache = { "caa:abc": { url: "https://example.com/cover.jpg", fetchedAt: 123 } };
    saveCache(cache);
    expect(loadCache()).toEqual(cache);
  });
});

describe("resolveAllCovers", () => {
  it("returns cached URL without calling fetch", async () => {
    const fetchMock = vi.fn(() => {
      throw new Error("fetch should not be called");
    });
    vi.stubGlobal("fetch", fetchMock);

    const cache = {
      "itunes:artist x|||song a": { url: "https://example.com/cached.jpg", fetchedAt: 1 },
    };
    const tracks = [{ ...baseTrack }];
    const result = await resolveAllCovers(tracks, cache);

    expect(result.get("song a|||artist x")?.url).toBe("https://example.com/cached.jpg");
    expect(result.get("song a|||artist x")?.source).toBe("itunes");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("CAA by release_mbid returns URL on 200", async () => {
    const fetchMock = vi.fn(async () => ({
      status: 200,
      ok: true,
      headers: new Headers(),
    } as Response));
    vi.stubGlobal("fetch", fetchMock);

    const tracks = [{ ...baseTrack, releaseMbid: "mbid-123" }];
    const result = await resolveAllCovers(tracks, {});

    expect(result.get("song a|||artist x")?.url).toBe(
      "https://coverartarchive.org/release/mbid-123/front-500",
    );
    expect(result.get("song a|||artist x")?.source).toBe("caa");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("CAA 404 returns null", async () => {
    const fetchMock = vi.fn(async () => ({
      status: 404,
      ok: false,
      headers: new Headers(),
    } as Response));
    vi.stubGlobal("fetch", fetchMock);

    const tracks = [{ ...baseTrack, releaseMbid: "mbid-missing" }];
    const result = await resolveAllCovers(tracks, {});

    expect(result.get("song a|||artist x")?.url).toBeNull();
    expect(result.get("song a|||artist x")?.source).toBeNull();
  });

  it("iTunes fallback returns artwork URL when track+artist match", async () => {
    const fetchMock = vi.fn(async () => ({
      status: 200,
      ok: true,
      headers: new Headers(),
      json: async () => ({
        results: [
          { trackName: "Different Song", artistName: "Other Artist", artworkUrl100: "https://is1-ssl.mzstatic.com/image/thumb/other/100x100.jpg" },
          { trackName: "Song A", artistName: "Artist X", collectionName: "Album Y", artworkUrl100: "https://is1-ssl.mzstatic.com/image/thumb/100x100.jpg" },
        ],
      }),
    } as unknown as Response));
    vi.stubGlobal("fetch", fetchMock);

    const tracks = [{ ...baseTrack, albumName: "Album Y" }];
    const result = await resolveAllCovers(tracks, {});

    expect(result.get("song a|||artist x")?.url).toBe(
      "https://is1-ssl.mzstatic.com/image/thumb/500x500.jpg",
    );
    expect(result.get("song a|||artist x")?.source).toBe("itunes");
  });

  it("iTunes fallback returns null when no matching track", async () => {
    const fetchMock = vi.fn(async () => ({
      status: 200,
      ok: true,
      headers: new Headers(),
      json: async () => ({
        results: [{ trackName: "Totally Different", artistName: "Nobody", artworkUrl100: "https://is1-ssl.mzstatic.com/image/thumb/100x100.jpg" }],
      }),
    } as unknown as Response));
    vi.stubGlobal("fetch", fetchMock);

    const tracks = [{ ...baseTrack }];
    const result = await resolveAllCovers(tracks, {});

    expect(result.get("song a|||artist x")?.url).toBeNull();
    expect(result.get("song a|||artist x")?.source).toBeNull();
  });

  it("iTunes fallback prefers the matching album when multiple results", async () => {
    const fetchMock = vi.fn(async () => ({
      status: 200,
      ok: true,
      headers: new Headers(),
      json: async () => ({
        results: [
          { trackName: "Song A", artistName: "Artist X", collectionName: "Wrong Album", artworkUrl100: "https://is1-ssl.mzstatic.com/image/thumb/wrong/100x100.jpg" },
          { trackName: "Song A", artistName: "Artist X", collectionName: "Album Y", artworkUrl100: "https://is1-ssl.mzstatic.com/image/thumb/right/100x100.jpg" },
        ],
      }),
    } as unknown as Response));
    vi.stubGlobal("fetch", fetchMock);

    const tracks = [{ ...baseTrack, albumName: "Album Y" }];
    const result = await resolveAllCovers(tracks, {});

    expect(result.get("song a|||artist x")?.url).toBe(
      "https://is1-ssl.mzstatic.com/image/thumb/right/500x500.jpg",
    );
  });

  it("iTunes fallback returns null when no results", async () => {
    const fetchMock = vi.fn(async () => ({
      status: 200,
      ok: true,
      headers: new Headers(),
      json: async () => ({ results: [] }),
    } as unknown as Response));
    vi.stubGlobal("fetch", fetchMock);

    const tracks = [{ ...baseTrack }];
    const result = await resolveAllCovers(tracks, {});

    expect(result.get("song a|||artist x")?.url).toBeNull();
    expect(result.get("song a|||artist x")?.source).toBeNull();
  });

  it("dedupes duplicate tracks resolving once", async () => {
    let calls = 0;
    const fetchMock = vi.fn(async () => {
      calls++;
      return {
        status: 200,
        ok: true,
        headers: new Headers(),
        json: async () => ({ results: [{ artworkUrl100: "https://example.com/a.jpg" }] }),
      } as unknown as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    const tracks = [
      { ...baseTrack },
      { ...baseTrack },
      { ...baseTrack },
    ];
    const result = await resolveAllCovers(tracks, {});

    expect(calls).toBe(1);
    expect(result.size).toBe(1);
  });
});
