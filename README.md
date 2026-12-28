# Heavy Rotation 🎧

A personal music listening dashboard built on 10+ years of listening history, with two views:

- **Beatmap** 🟩 — a GitHub-style heatmap of how many songs you played each day.
- **Topspin** 📈 — a weekly Top 30 chart with rank movement, streaks, and peak ranks.

## Stack 🛠️

- **TypeScript** — import/sync scripts + frontend
- **ListenBrainz** — incremental Spotify listening history going forward (seeded from a Last.fm JSON export)
- **SQLite** — canonical local archive of raw listens
- **Svelte + Vite + Tailwind CSS** — static web app

## Setup 🚀

1. Install Node 22 (which provides `npm`) via [mise](https://mise.jdx.dev): `mise install` (then `mise use`/activate your shell so `node`/`npm` resolve)
2. `npm install`
3. Copy `.env.example` → `.env` and add your ListenBrainz username (token optional).
4. `npm run sync`
