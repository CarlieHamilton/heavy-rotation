import { readFileSync } from "node:fs";
import { openDb } from "../db.js";

interface LastfmTrack {
  artist?: { "#text"?: string; mbid?: string };
  album?: { "#text"?: string; mbid?: string };
  name?: string;
  mbid?: string;
  date?: { uts?: string };
}

interface LastfmEntry {
  track?: LastfmTrack | LastfmTrack[];
}

export function importLastfmJson(dbPath: string, filePath: string): { inserted: number; skipped: number } {
  const db = openDb(dbPath);
  const raw = readFileSync(filePath, "utf8");
  const entries = JSON.parse(raw) as LastfmEntry[];

  const insert = db.prepare(`
    INSERT OR IGNORE INTO listens
      (listened_at, track_name, artist_name, album_name, track_mbid, artist_mbid, release_mbid, source)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  let inserted = 0;
  let skipped = 0;

  const tx = db.transaction(() => {
    for (const entry of entries) {
      const t = Array.isArray(entry.track) ? entry.track[0] : entry.track;
      if (!t) {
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
      const result = insert.run(
        Number(uts),
        trackName,
        artistName,
        t.album?.["#text"]?.trim() || null,
        t.mbid || null,
        t.artist?.mbid || null,
        t.album?.mbid || null,
        "lastfm_json",
      );
      if (result.changes > 0) inserted++;
      else skipped++;
    }
  });
  tx();
  db.close();
  return { inserted, skipped };
}
