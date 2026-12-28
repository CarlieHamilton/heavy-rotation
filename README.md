# Heavy Rotation 🎧

A personal music listening dashboard built on 10+ years of scrobbles. Two views:

- **Beatmap** — a GitHub-style heatmap of how many songs you played each day.
- **Topspin** — a weekly Top 30 chart with rank movement, streaks, and peak ranks.

## Stack

- TypeScript (sync scripts + frontend)
- ListenBrainz (free, open listening history — imports your Last.fm past + Spotify going forward)
- SQLite (raw listens, local/private)
- Svelte + Vite + Tailwind (static web app)

## Status

🚧 Planning / scaffolding. Nothing built yet. Phase 1 (data pipeline) is next.

## Setup (for when you're ready)

1. Install Node 22 via [mise](https://mise.jdx.dev): `mise install`
2. `npm install`
3. Copy `.env.example` → `.env` and add your ListenBrainz username (token optional).
4. `npm run sync` (coming soon)

## License

Personal project. Do whatever you want with it.
