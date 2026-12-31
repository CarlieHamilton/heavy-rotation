import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { openDb } from "../db.js";

export const DEFAULT_SPOTIFY_DIR = "data/spotify-past-data";
export const DEFAULT_MIN_MS = 30_000;
export const DEFAULT_BEFORE_ISO = "2018-11-17T05:11:34Z";

export interface SpotifyHistoryEntry {
  ts?: string | null;
  ms_played?: number | null;
  master_metadata_track_name?: string | null;
  master_metadata_album_artist_name?: string | null;
  master_metadata_album_album_name?: string | null;
}

export interface SpotifyImportOptions {
  minMs?: number;
  beforeTs?: number;
  dryRun?: boolean;
}

export interface SpotifyListenRow {
  listened_at: number;
  track_name: string;
  artist_name: string;
  album_name: string | null;
}

export interface SpotifyImportResult {
  filesRead: number;
  totalEntries: number;
  excludedNonMusic: number;
  skippedInvalid: number;
  skippedAfterCutoff: number;
  skippedTooShort: number;
  internalDupes: number;
  skippedDbDedupe: number;
  inserted: number;
  matched: number;
  minStartTs: number | null;
  maxStartTs: number | null;
  byYear: Record<string, number>;
  samples: SpotifyListenRow[];
}

function isIsoWithTimezone(value: string): boolean {
  return /[Zz]$|[+-]\d{2}:?\d{2}$/.test(value);
}

export function parseCutoffToUnixSeconds(value: string): number {
  if (!value || typeof value !== "string") {
    throw new Error("Cutoff value must be a non-empty string");
  }
  if (/^\d+$/.test(value)) {
    const n = Number(value);
    if (!Number.isSafeInteger(n) || n <= 0) {
      throw new Error(`Invalid unix timestamp: ${value}`);
    }
    return n;
  }
  if (!isIsoWithTimezone(value)) {
    throw new Error(
      `Cutoff must include a timezone (e.g. ...Z or ±HH:MM); got: ${value}`
    );
  }
  const ms = Date.parse(value);
  if (!Number.isFinite(ms) || ms <= 0) {
    throw new Error(`Invalid ISO date: ${value}`);
  }
  return Math.floor(ms / 1000);
}

export function importSpotifyJson(
  dbPath: string,
  dirPath: string,
  options: SpotifyImportOptions = {}
): SpotifyImportResult {
  const minMs = options.minMs ?? DEFAULT_MIN_MS;
  const beforeTs = options.beforeTs;
  const dryRun = options.dryRun ?? false;

  if (!Number.isFinite(minMs) || minMs < 0) {
    throw new Error("minMs must be a finite number >= 0");
  }
  if (beforeTs !== undefined) {
    if (!Number.isFinite(beforeTs) || !Number.isInteger(beforeTs) || beforeTs <= 0) {
      throw new Error("beforeTs must be a finite integer > 0");
    }
  }

  const files = readdirSync(dirPath)
    .filter((f) => /^endsong_.*\.json$/.test(f))
    .sort();

  if (files.length === 0) {
    throw new Error(`No endsong_*.json files found in ${dirPath}`);
  }

  const seen = new Set<string>();
  const rows: SpotifyListenRow[] = [];

  let filesRead = 0;
  let totalEntries = 0;
  let excludedNonMusic = 0;
  let skippedInvalid = 0;
  let skippedAfterCutoff = 0;
  let skippedTooShort = 0;
  let internalDupes = 0;

  for (const file of files) {
    const raw = readFileSync(join(dirPath, file), "utf8");
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      throw new Error(`Expected array in ${file}`);
    }
    filesRead++;
    for (const r of parsed as SpotifyHistoryEntry[]) {
      totalEntries++;
      const trackName = (r?.master_metadata_track_name ?? "").trim();
      const artistName = (r?.master_metadata_album_artist_name ?? "").trim();
      if (!trackName || !artistName) {
        excludedNonMusic++;
        continue;
      }

      if (!r?.ts || typeof r.ts !== "string") {
        skippedInvalid++;
        continue;
      }
      const endMs = Date.parse(r.ts);
      if (!Number.isFinite(endMs) || endMs <= 0) {
        skippedInvalid++;
        continue;
      }
      const endTs = Math.floor(endMs / 1000);

      if (typeof r.ms_played !== "number" || !Number.isFinite(r.ms_played) || r.ms_played < 0) {
        skippedInvalid++;
        continue;
      }

      if (beforeTs !== undefined && endTs >= beforeTs) {
        skippedAfterCutoff++;
        continue;
      }

      if (r.ms_played < minMs) {
        skippedTooShort++;
        continue;
      }

      const listenedAt = endTs - Math.floor(r.ms_played / 1000);
      if (!Number.isInteger(listenedAt) || listenedAt <= 0) {
        skippedInvalid++;
        continue;
      }

      const dedupeKey = `${listenedAt}|${artistName.toLowerCase()}|${trackName.toLowerCase()}`;
      if (seen.has(dedupeKey)) {
        internalDupes++;
        continue;
      }
      seen.add(dedupeKey);

      const albumName = (r.master_metadata_album_album_name ?? "").trim() || null;

      rows.push({
        listened_at: listenedAt,
        track_name: trackName,
        artist_name: artistName,
        album_name: albumName,
      });
    }
  }

  rows.sort((a, b) => a.listened_at - b.listened_at);

  const minStartTs = rows.length ? rows[0].listened_at : null;
  const maxStartTs = rows.length ? rows[rows.length - 1].listened_at : null;

  const byYear: Record<string, number> = {};
  for (const row of rows) {
    const y = String(new Date(row.listened_at * 1000).getUTCFullYear());
    byYear[y] = (byYear[y] ?? 0) + 1;
  }

  const samples = rows.slice(0, 5);

  const matched = rows.length;

  if (dryRun) {
    return {
      filesRead,
      totalEntries,
      excludedNonMusic,
      skippedInvalid,
      skippedAfterCutoff,
      skippedTooShort,
      internalDupes,
      skippedDbDedupe: 0,
      inserted: 0,
      matched,
      minStartTs,
      maxStartTs,
      byYear,
      samples,
    };
  }

  const db = openDb(dbPath);
  let inserted = 0;
  let skippedDbDedupe = 0;
  try {
    const stmt = db.prepare(
      "INSERT OR IGNORE INTO listens (listened_at, track_name, artist_name, album_name, track_mbid, artist_mbid, release_mbid, source) VALUES (?, ?, ?, ?, NULL, NULL, NULL, 'spotify_json')"
    );
    const tx = db.transaction(() => {
      for (const row of rows) {
        const info = stmt.run(row.listened_at, row.track_name, row.artist_name, row.album_name);
        if (info.changes > 0) inserted++;
        else skippedDbDedupe++;
      }
    });
    tx();
  } finally {
    db.close();
  }

  return {
    filesRead,
    totalEntries,
    excludedNonMusic,
    skippedInvalid,
    skippedAfterCutoff,
    skippedTooShort,
    internalDupes,
    skippedDbDedupe,
    inserted,
    matched,
    minStartTs,
    maxStartTs,
    byYear,
    samples,
  };
}
