# Heavy Rotation — Agent Instructions

## Important rule
**Do not commit or push changes without the user explicitly asking first.** Always inspect `git status`, `git diff`, and recent log before suggesting a commit, and wait for the user's go-ahead.

## Project
Personal music listening dashboard on 10+ years of listening history.
- Data source: **ListenBrainz** (free) + seed from `data/` .json file (~100 MB, gitignored)
- Language: TypeScript (sync scripts + frontend)
- SQLite (raw listens, local/private, `data/` folder gitignored)
- Frontend: Svelte + Vite + Tailwind CSS
- Node 22 via `mise` (see `.mise.toml`)

## Repo structure
```
docs/plan.md          # planning doc (gitignored)
.env / .env.example   # env vars (gitignored)
.gitignore
mise.toml
package.json / package-lock.json
tsconfig.json
src/
  config.ts           # env-driven config
  db.ts               # canonical SQLite schema (listens table + dedupe index)
  importers/lastfm-json.ts   # one-time Last.fm JSON -> SQLite importer
  scripts/import.ts           # `npm run import` entrypoint
  scripts/sync.ts             # `npm run sync` — incremental ListenBrainz sync
  scripts/generate.ts         # `npm run generate` — daily.json + charts.json
```

## Environment (`.env`)
- `LISTENBRAINZ_USERNAME=` (your ListenBrainz username)
- `LISTENBRAINZ_USER_TOKEN=` (optional, only for submitting/importing listens)
- `DB_PATH=./data/listens.db`
- `TIMEZONE=Australia/Brisbane`

## Scripts
- `npm run import` — seed `data/lastfm-export-20261228.json` into SQLite
- `npm run typecheck` — `tsc --noEmit`
- `npm run test` — `vitest run` 
- `npm run sync` — incremental ListenBrainz sync (`npm run sync`)
- `npm run generate` — `daily.json` + `charts.json` generators (`npm run generate`)

## Conventions
- Source-agnostic canonical schema in `listens` table: `listened_at`, `track_name`, `artist_name`, `album_name`, `track_mbid`, `artist_mbid`, `release_mbid`, `source`
- Dedupe via unique index on `(listened_at, artist_name COLLATE NOCASE, track_name COLLATE NOCASE)`
- No image URLs stored in `listens` (keep schema clean; resolve artwork later via Cover Art Archive / iTunes)
- Typecheck must pass before any build step

## Docs & Plan
- `docs/plan.md` — append-only planning doc. Never erase past plans/decisions. When work is completed or a decision changes, add a new dated entry under "Build History" at the end of the file. Do not delete or rewrite earlier entries.
