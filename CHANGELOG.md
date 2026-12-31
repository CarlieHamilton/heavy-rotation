# Changelog

Notable features and updates to Heavy Rotation, newest first.

## 2026-12-31
- Added Topspin Artist View: clicking a cover or track in Weekly/Longevity opens a per-artist Top 10 (All Time and Last 52 Weeks by play count) with hash routing for special-character artist names
- Added Spotify Extended Streaming History importer — imports pre-cutoff listening history with track start-time normalization, duplicate filtering, and `--dry-run` support

## 2026-12-30
- Chart ranking now based on peak ranking and number of weeks on chart (vs alphabetical order)

## 2026-12-29
- Added longevity chart (Topspin) — all-time track stats with weeks on chart, peak rank, and first→last week
- Switched weekly charts from Top 30 to Top 10
- Added GitHub Actions deploy workflow with GitHub Pages base path

## 2026-12-28
- Added album cover art resolution via Cover Art Archive with iTunes fallback
- Improved cover matching to be album-aware, aggregating most-frequent release per track
- Built website frontend (Beatmap heatmap + Topspin chart)
- ListenBrainz sync, daily/charts JSON generation, SQLite schema, Last.fm JSON importer, and test suite
