# Heavy Rotation — Agent Instructions

## Important rule
**Do not commit or push changes without the user explicitly asking first.** Always inspect `git status`, `git diff`, and recent log before suggesting a commit, and wait for the user's go-ahead.

## Project
Personal music listening dashboard on 10+ years of listening history.
- Data source: **ListenBrainz** (free) + seed from `data/` .json file (~100 MB, gitignored)
- Language: TypeScript (sync scripts + frontend)
- SQLite (raw listens, local/private, `data/` folder gitignored)
- Frontend: Svelte 5 + Vite + Tailwind CSS v4
- Node 22 via `mise` (see `.mise.toml`)

## Two-repo setup
- `heavy-rotation` (public, this repo): code + aggregated output (`daily.json`, `charts.json`) → deployed static site on GitHub Pages.
- `heavy-rotation-backend` (private): raw `listens.db` + `cover-cache.json` (+ `cover-overrides.json`). Remote: `git@github.com:CarlieHamilton/heavy-rotation-backend.git`

All code stays in `heavy-rotation`; the backend repo holds only private data files. A GitHub Actions workflow pulls/pushes data between them via an SSH deploy key.

## Repo structure
```
  docs/00-plan.md          # legacy planning doc (gitignored, initial plan, do not update)
  docs/03-deploy-key-setup.md  # deploy key setup instructions (local, gitignored)
  docs/04-future-ideas.md  # future ideas + Done section
.env / .env.example   # env vars (gitignored)
.gitignore
mise.toml
package.json / package-lock.json
tsconfig.json         # Node backend (excludes src/web/**)
tsconfig.web.json     # Svelte/frontend
vite.config.ts        # Vite + Svelte + Tailwind v4; base=/ for dev, /heavy-rotation/ for Pages
svelte.config.js
vitest.config.ts
index.html
src/
  config.ts           # env-driven config (LISTENBRAINZ_USERNAME, LISTENBRAINZ_USER_TOKEN, DB_PATH, TIMEZONE)
  db.ts               # canonical SQLite schema (listens table + dedupe index)
  importers/lastfm-json.ts   # one-time Last.fm JSON -> SQLite importer
  importers/lastfm-json.test.ts
  scripts/import.ts           # `npm run import` entrypoint
  scripts/sync.ts             # `npm run sync` — incremental ListenBrainz sync
  scripts/sync.test.ts
  scripts/generate.ts         # `npm run generate` — daily.json + charts.json (+ cover enrichment)
  scripts/generate.test.ts
  scripts/covers.ts           # cover-art resolver: Cover Art Archive (release_mbid) -> iTunes fallback
  scripts/covers.test.ts
  web/
    App.svelte           # hash routing (#/beatmap, #/topspin), fetches /data/daily.json + /data/charts.json
    components/
      Beatmap.svelte     # GitHub-style daily heatmap grid, year switcher, tooltip
      Topspin.svelte     # weekly Top 30 with deltas, streaks, cover column, placeholders
    lib/
      beatmap.ts         # pure UTC calendar grid + stats helpers
      beatmap.test.ts
      format.ts          # date range + badge styling helpers
    types.ts             # DailyData, ChartsData, ChartWeek, ChartTrack
public/
  data/           # gitignored — generated daily.json + charts.json
assets/
  screenshots/    # README screenshots (beatmap.png, topspin.png)
.github/
  workflows/deploy.yml  # scheduled + manual deploy: sync -> generate -> build -> Pages -> push DB+cache to backend
```

## Environment (`.env`)
- `LISTENBRAINZ_USERNAME=` (your ListenBrainz username)
- `LISTENBRAINZ_USER_TOKEN=` (optional, only for submitting/importing listens)
- `DB_PATH=./data/listens.db`
- `TIMEZONE=Australia/Brisbane`

## Scripts
- `npm run import` — seed `data/lastfm-export-20261228.json` into SQLite
- `npm run sync` — incremental ListenBrainz sync
- `npm run generate` — `daily.json` + `charts.json` generators (with cover enrichment). Use `--refresh-covers` to bypass iTunes cache.
- `npm run typecheck` — `tsc --noEmit`
- `npm run check` — `svelte-check` (frontend)
- `npm run test` — `vitest run` (65 tests across 5 files)
- `npm run build` — Vite build to `dist/`

## Conventions
- Source-agnostic canonical schema in `listens` table: `listened_at`, `track_name`, `artist_name`, `album_name`, `track_mbid`, `artist_mbid`, `release_mbid`, `source`
- Dedupe via unique index on `(listened_at, artist_name COLLATE NOCASE, track_name COLLATE NOCASE)`
- No image URLs stored in `listens` (keep schema clean; resolve artwork later via Cover Art Archive / iTunes)
- Typecheck must pass before any build step
- Cover art: CAA-first by `release_mbid`, iTunes Search fallback, 1 req/s throttling, 429 retries (max 3), 15s timeout, disk cache at `data/cover-cache.json`. iTunes requires track+artist match + album preference; returns null on no confident match.
- Most-frequent album/release_mbid aggregation per (week, track) in `generate.ts`.
- Svelte 5 runes only (`$state`, `$derived`, `$props`, `mount()`). No router/chart/icon libs. `onclick={...}` not `on:click={...}`.
- Pure UTC calendar math for all date grid calculations (`new Date(\`${dateStr}T00:00:00Z\`)` and `getUTC*` / `setUTCDate`). Never parse `YYYY-MM-DD` without `Z`.
- `CHANGELOG.md` is public and git-tracked — add a new dated release-log entry summarizing each completed feature. Do **not** update `docs/00-plan.md`.

## GitHub Actions (`.github/workflows/deploy.yml`)
- Schedule: daily at 18:00 UTC + `workflow_dispatch` manual trigger
- Steps: checkout -> setup Node 22 -> npm ci -> setup SSH deploy key -> pull `listens.db` + `cover-cache.json` from backend repo -> `npm run sync` -> `npm run generate` -> `npm run build` -> deploy `dist/` to GitHub Pages -> push updated `listens.db` + `cover-cache.json` back to backend repo
- Secrets needed on `heavy-rotation`: `BACKEND_DEPLOY_KEY`, `LISTENBRAINZ_USERNAME`, `LISTENBRAINZ_USER_TOKEN`
- Deploy key needed on `heavy-rotation-backend`: public key of `BACKEND_DEPLOY_KEY` with **write access**
- Live site: `https://carliehamilton.github.io/heavy-rotation/`

## Docs & Plan
- `CHANGELOG.md` — public, git-tracked release log at the repo root (newest first). Add a dated entry when a feature is completed; keep entries high-level and free of private/local details.
- `docs/00-plan.md` — legacy planning doc (historical reference only — do **not** update).
- `docs/04-future-ideas.md` — parking lot for ideas + ✅ Done section of completed features.
- `docs/plan-template.md` — template for new plans. Copy it to `docs/NN-<slug>.md` (next free number), fill in the metadata and sections, then delete the template guidance before sharing.
- New work plans in `docs/` incrementally start with a number (e.g. `15-foo.md`) so they stay ordered; the template itself is unnumbered.
