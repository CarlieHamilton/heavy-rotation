import { config } from "../config.js";
import {
  DEFAULT_BEFORE_ISO,
  DEFAULT_MIN_MS,
  DEFAULT_SPOTIFY_DIR,
  importSpotifyJson,
  parseCutoffToUnixSeconds,
} from "../importers/spotify-json.js";

function parseArgs(argv: string[]): {
  dir: string;
  before: string;
  minMs: number;
  dryRun: boolean;
} {
  let dir = DEFAULT_SPOTIFY_DIR;
  let before = DEFAULT_BEFORE_ISO;
  let minMs = DEFAULT_MIN_MS;
  let dryRun = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") {
      dryRun = true;
      continue;
    }
    if (arg === "--dir" || arg === "--before" || arg === "--min-ms") {
      const value = argv[i + 1];
      if (value === undefined) {
        console.error(`Missing value for ${arg}`);
        process.exit(1);
      }
      i++;
      if (arg === "--dir") dir = value;
      else if (arg === "--before") before = value;
      else {
        const n = Number(value);
        if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0) {
          console.error(`--min-ms must be a non-negative integer, got: ${value}`);
          process.exit(1);
        }
        minMs = n;
      }
      continue;
    }
    console.error(`Unknown flag: ${arg}`);
    process.exit(1);
  }

  return { dir, before, minMs, dryRun };
}

const { dir, before, minMs, dryRun } = parseArgs(process.argv.slice(2));
const beforeTs = parseCutoffToUnixSeconds(before);

const result = importSpotifyJson(config.dbPath, dir, { minMs, beforeTs, dryRun });

const mode = dryRun ? "DRY RUN" : "IMPORTED";
console.log(`Mode: ${mode}`);
console.log(`dbPath: ${config.dbPath}`);
console.log(`dirPath: ${dir}`);
console.log(`minMs: ${minMs}`);
console.log(`cutoff: ${before} (${beforeTs})`);
console.log(`filesRead: ${result.filesRead}`);
console.log(`totalEntries: ${result.totalEntries}`);
console.log(`excludedNonMusic: ${result.excludedNonMusic}`);
console.log(`skippedInvalid: ${result.skippedInvalid}`);
console.log(`skippedAfterCutoff: ${result.skippedAfterCutoff}`);
console.log(`skippedTooShort: ${result.skippedTooShort}`);
console.log(`internalDupes: ${result.internalDupes}`);
console.log(`matched: ${result.matched}`);
console.log(`inserted: ${result.inserted}`);
console.log(`skippedDbDedupe: ${result.skippedDbDedupe}`);

const toIso = (ts: number | null) =>
  ts === null ? null : new Date(ts * 1000).toISOString();

console.log(`minStart: ${toIso(result.minStartTs)}`);
console.log(`maxStart: ${toIso(result.maxStartTs)}`);

console.log("byYear:");
const years = Object.keys(result.byYear).sort();
for (const y of years) {
  console.log(`  ${y}: ${result.byYear[y]}`);
}

console.log("samples:");
for (const s of result.samples) {
  console.log(
    `  ${new Date(s.listened_at * 1000).toISOString()} — ${s.artist_name} — ${s.track_name} (${s.album_name})`
  );
}
