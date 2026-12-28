import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  loadCache,
  saveCache,
  resolveAllCovers,
  type CoverLookupInput,
} from "./covers.js";

const COVER_CACHE_PATH = "data/cover-cache.json";

const baseTrack: CoverLookupInput & { coverUrl: string | null } = {
  trackName: "Song A",
  artistName: "Artist X",
  albumName: null,
  releaseMbid: null,
  coverUrl: null,
};

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  try {
    // eslint-disable-next-line no-eval
    void require("node:fs").rmSync(COVER_CACHE_PATH, { force: true });
  } catch {
    // ignore
  }
});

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

    expect(result.get("song a|||artist x")).toBe("https://example.com/cached.jpg");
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

    expect(result.get("song a|||artist x")).toBe(
      "https://coverartarchive.org/release/mbid-123/front-500",
    );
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

    expect(result.get("song a|||artist x")).toBeNull();
  });

  it("iTunes fallback returns artwork URL", async () => {
    const fetchMock = vi.fn(async () => ({
      status: 200,
      ok: true,
      headers: new Headers(),
      json: async () => ({
        results: [{ artworkUrl100: "https://is1-ssl.mzstatic.com/image/thumb/100x100.jpg" }],
      }),
    } as unknown as Response));
    vi.stubGlobal("fetch", fetchMock);

    const tracks = [{ ...baseTrack }];
    const result = await resolveAllCovers(tracks, {});

    expect(result.get("song a|||artist x")).toBe(
      "https://is1-ssl.mzstatic.com/image/thumb/500x500.jpg",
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

    expect(result.get("song a|||artist x")).toBeNull();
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
