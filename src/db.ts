import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export function openDb(dbPath: string): Database.Database {
  mkdirSync(dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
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
