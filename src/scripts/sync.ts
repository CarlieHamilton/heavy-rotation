import { config } from "../config.js";
import { openDb } from "../db.js";

const LISTENBRAINZ_BASE = "https://api.listenbrainz.org/1";

export interface ListensPayload {
  count: number;
  listens: Array<{
    listened_at: string | number;
    track_metadata: {
      track_name?: string;
      artist_name?: string;
      release_name?: string;
      mbid_mapping?: {
        recording_mbid?: string;
        artist_mbids?: string[];
        release_mbid?: string;
      };
      additional_info?: Record<string, unknown>;
    };
  }>;
}

export interface SyncBatchRow {
  listened_at: number;
  track_name: string;
  artist_name: string;
  album_name: string | null;
  track_mbid: string | null;
  artist_mbid: string | null;
  release_mbid: string | null;
}

export async function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export async function fetchPage(
  username: string,
  maxTs?: number,
  token?: string,
): Promise<ListensPayload> {
  const url = new URL(`${LISTENBRAINZ_BASE}/user/${encodeURIComponent(username)}/listens`);
  url.searchParams.set("count", "100");
  if (maxTs !== undefined) {
    url.searchParams.set("max_ts", String(maxTs));
  }

  const headers: Record<string, string> = {
    "User-Agent": "heavy-rotation/0.1.0 (https://github.com/CarlieHamilton/heavy-rotation)",
  };
  if (token) {
    headers["Authorization"] = `Token ${token}`;
  }

  let retries = 0;
  const maxRetries = 3;

  while (true) {
    const res = await fetch(url, { headers });

    const remaining = res.headers.get("X-RateLimit-Remaining");
    const resetIn = res.headers.get("X-RateLimit-Reset-In");

    if (res.status === 429 && retries < maxRetries) {
      const waitMs = Number(resetIn ?? 5) * 1000;
      console.log(`Rate limited (429). Waiting ${waitMs}ms before retry ${retries + 1}/${maxRetries}...`);
      await sleep(waitMs);
      retries++;
      continue;
    }

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`ListenBrainz API error ${res.status}: ${body}`);
    }

    // Enforce rate limit: if remaining hits 0, sleep before returning
    if (remaining !== null && Number(remaining) === 0) {
      const waitMs = Number(resetIn ?? 5) * 1000;
      console.log(`Rate limit remaining is 0. Waiting ${waitMs}ms before next page...`);
      await sleep(waitMs);
    }

    const json = await res.json();

    return {
      count: json.payload?.count ?? 0,
      listens: json.payload?.listens ?? [],
    };
  }
}

export function buildBatchRows(
  listens: ListensPayload["listens"],
  stopAtTs: number,
): { rows: SyncBatchRow[]; oldestTs: number; skipped: number } {
  const rows: SyncBatchRow[] = [];
  let oldestTs = Number.MAX_SAFE_INTEGER;
  let skipped = 0;

  for (const l of listens) {
    const listenedAt = Number(l.listened_at);
    if (!Number.isInteger(listenedAt) || listenedAt <= 0) {
      skipped++;
      continue;
    }

    if (listenedAt < oldestTs) oldestTs = listenedAt;

    if (listenedAt < stopAtTs) {
      continue;
    }

    const md = l.track_metadata ?? {};
    const trackName = md.track_name?.trim();
    const artistName = md.artist_name?.trim();
    if (!trackName || !artistName) {
      skipped++;
      continue;
    }

    const mbidMapping = md.mbid_mapping ?? {};
    const additionalInfo = md.additional_info ?? {};

    let trackMbid: string | null =
      mbidMapping.recording_mbid ??
      (additionalInfo?.["recording_mbid"] as string | null) ??
      (additionalInfo?.["track_mbid"] as string | null) ??
      null;
    let artistMbid: string | null =
      (Array.isArray(mbidMapping.artist_mbids)
        ? mbidMapping.artist_mbids[0]
        : null) ??
      (Array.isArray(additionalInfo?.["artist_mbids"])
        ? (additionalInfo["artist_mbids"] as string[])[0]
        : null) ??
      null;
    let releaseMbid: string | null =
      mbidMapping.release_mbid ??
      (additionalInfo?.["release_mbid"] as string | null) ??
      null;

    trackMbid = trackMbid?.trim() || null;
    artistMbid = artistMbid?.trim() || null;
    releaseMbid = releaseMbid?.trim() || null;

    rows.push({
      listened_at: listenedAt,
      track_name: trackName,
      artist_name: artistName,
      album_name: md.release_name?.trim() || null,
      track_mbid: trackMbid,
      artist_mbid: artistMbid,
      release_mbid: releaseMbid,
    });

    if (listenedAt < oldestTs) oldestTs = listenedAt;
  }

  return { rows, oldestTs, skipped };
}

export async function sync(): Promise<void> {
  if (!config.listenbrainzUsername) {
    console.error("ERROR: LISTENBRAINZ_USERNAME is not set in .env");
    process.exit(1);
  }

  const db = openDb(config.dbPath);
  try {
    const row = db
      .prepare("SELECT MAX(listened_at) AS maxTs FROM listens")
      .get() as { maxTs: number | null };
    const stopAtTs = row.maxTs ?? 0;

    if (stopAtTs === 0) {
      console.warn(
        "WARNING: SQLite is empty. Deep-paginating ListenBrainz /listens is discouraged for large histories. " +
          "Seed from JSON export first (npm run import) if you have 10+ years of history.",
      );
    }

    console.log(
      `Syncing ListenBrainz listens for ${config.listenbrainzUsername}; stopping at listened_at >= ${stopAtTs}...`,
    );

    const insert = db.prepare(`
      INSERT OR IGNORE INTO listens
        (listened_at, track_name, artist_name, album_name, track_mbid, artist_mbid, release_mbid, source)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const tx = db.transaction((rows: SyncBatchRow[]) => {
      let inserted = 0;
      let skipped = 0;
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
        else skipped++;
      }
      return { inserted, skipped };
    });

    let totalInserted = 0;
    let totalSkipped = 0;
    let currentMaxTs: number | undefined;
    let page = 0;

    while (true) {
      page++;
      const payload = await fetchPage(
        config.listenbrainzUsername,
        currentMaxTs,
        config.listenbrainzUserToken || undefined,
      );

      const listens = payload.listens;
      if (listens.length === 0) {
        console.log("No more listens returned.");
        break;
      }

      const { rows, oldestTs, skipped: batchSkipped } = buildBatchRows(
        listens,
        stopAtTs,
      );

      const { inserted, skipped } = tx(rows);
      totalInserted += inserted;
      totalSkipped += batchSkipped + skipped;

      console.log(
        `Page ${page}: ${inserted} inserted, ${batchSkipped + skipped} skipped (oldest_ts_in_page=${oldestTs})`,
      );

      // Stop conditions
      if (
        listens.length < 100 ||
        oldestTs <= stopAtTs ||
        (currentMaxTs !== undefined && oldestTs >= currentMaxTs)
      ) {
        break;
      }

      currentMaxTs = oldestTs;

      await new Promise((r) => setTimeout(r, 500));
    }

    console.log(
      `Sync complete: ${totalInserted} total inserted, ${totalSkipped} total skipped.`,
    );
  } finally {
    db.close();
  }
}

if (import.meta.main) {
  sync().catch((err) => {
    console.error("Sync failed:", err);
    process.exit(1);
  });
}
