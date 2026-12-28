import { readFileSync } from "node:fs";
import { openDb } from "../db.js";

interface LastfmAttr {
  nowplaying?: string;
}

interface LastfmTrack {
  artist?: { "#text"?: string; mbid?: string };
  album?: { "#text"?: string; mbid?: string };
  name?: string;
  mbid?: string;
  date?: { uts?: string };
  ["@attr"]?: LastfmAttr;
}

interface LastfmEntry {
  track?: LastfmTrack | LastfmTrack[];
}

export function importLastfmJson(dbPath: string, filePath: string): { inserted: number; skipped: number } {
  const raw = readFileSync(filePath, "utf8");
  const entries = JSON.parse(raw) as LastfmEntry[];
  const db = openDb(dbPath);

  const insert = db.prepare(`
    INSERT OR IGNORE INTO listens
      (listened_at, track_name, artist_name, album_name, track_mbid, artist_mbid, release_mbid, source)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  let inserted = 0;
  let skipped = 0;

  const tx = db.transaction(() => {
    for (const entry of entries) {
      const tracks = Array.isArray(entry.track)
        ? entry.track
        : entry.track
          ? [entry.track]
          : [];
      for (const t of tracks) {
        if (t["@attr"]?.nowplaying === "true") {
          skipped++;
          continue;
        }
        const uts = t.date?.uts;
        const trackName = t.name?.trim();
        const artistName = t.artist?.["#text"]?.trim();
        if (!uts || !trackName || !artistName) {
          skipped++;
          continue;
        }
        const listenedAt = Number(uts);
        if (!Number.isInteger(listenedAt) || listenedAt <= 0) {
          skipped++;
          continue;
        }
        const result = insert.run(
          listenedAt,
          trackName,
          artistName,
          t.album?.["#text"]?.trim() || null,
          t.mbid?.trim() || null,
          t.artist?.mbid?.trim() || null,
          t.album?.mbid?.trim() || null,
          "lastfm_json",
        );
        if (result.changes > 0) inserted++;
        else skipped++;
      }
    }
  });
  try {
    tx();
  } finally {
    db.close();
  }
  return { inserted, skipped };
}
