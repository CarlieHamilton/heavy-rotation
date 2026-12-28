# Heavy Rotation 🎧

A personal music listening dashboard built on 10+ years of listening history

**[🔗 Live site](https://carliehamilton.github.io/heavy-rotation/)**

## Features

| Beatmap 🟩 | Topspin 📈 |
|---|---
| ![Beatmap heatmap](public/screenshots/beatmap.png) | ![Topspin weekly chart](public/screenshots/topspin.png) |

- **Beatmap** — a GitHub-style heatmap of how many songs you played each day.
- **Topspin** — a weekly Top 30 chart with rank movement, streaks, and peak ranks, plus album cover art.

## Stack 🛠️

- **TypeScript** — import/sync scripts + frontend
- **ListenBrainz** — captures all my listening data
- **SQLite** — canonical local archive of raw listens
- **Svelte + Vite + Tailwind CSS** — static web app

## Setup 🚀

1. Install Node 22 (which provides `npm`) via [mise](https://mise.jdx.dev): `mise install` (then `mise use`/activate your shell so `node`/`npm` resolve)
2. `npm install`
3. Copy `.env.example` → `.env` and add your ListenBrainz username (token optional).
4. `npm run sync`
