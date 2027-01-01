import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { loadCache, saveCache, type CoverCache } from "./covers.js";
import { resolveArtistImages } from "./generate.js";
import type { DailyDetailData } from "../web/types.js";

const DETAIL_PATH = join(process.cwd(), "public", "data", "daily-detail.json");
const ARTIST_CACHE_PREFIX = "itunes:artist:";

interface Args {
  dryRun: boolean;
  retryNulls: boolean;
  chunkSize: number;
  maxChunks: number;
}

function parseArgs(): Args {
  const args = process.argv.slice(2);
const valueOf = (flag: string): string | undefined => {
    const inline = args.find((a) => a.startsWith(`${flag}=`));
    if (inline) return inline.slice(flag.length + 1);
    const idx = args.indexOf(flag);
    if (idx !== -1 && idx + 1 < args.length && !args[idx + 1].startsWith("--")) {
      return args[idx + 1];
    }
    return undefined;
  };
  const chunkArg = valueOf("--chunk-size");
  const maxChunksArg = valueOf("--max-chunks");
  return {
    dryRun: args.includes("--dry-run"),
    retryNulls: args.includes("--retry-nulls"),
    chunkSize: chunkArg ? Number(chunkArg) : 50,
    maxChunks: maxChunksArg ? Number(maxChunksArg) : Number.POSITIVE_INFINITY,
  };
}

interface PendingResult {
  pending: Map<string, string>;
  settledNulls: number;
  nullArtists: number;
}

function collectPending(
  detail: DailyDetailData,
  cache: CoverCache,
  retryNulls: boolean,
): PendingResult {
  const pending = new Map<string, string>();
  let settledNulls = 0;
  let nullArtists = 0;

  for (const day of Object.values(detail)) {
    const artist = day.topArtist;
    if (!artist || artist.artistImageUrl !== null) continue;
    nullArtists++;

    const key = artist.artistName.toLowerCase();
    const cached = cache[`${ARTIST_CACHE_PREFIX}${key}`];
    if (cached && cached.url === null) {
      settledNulls++;
      if (retryNulls) pending.set(key, artist.artistName);
    } else if (!cached) {
      pending.set(key, artist.artistName);
    }
  }

  return { pending, settledNulls, nullArtists };
}

async function main(): Promise<void> {
  const { dryRun, retryNulls, chunkSize, maxChunks } = parseArgs();

  if (!existsSync(DETAIL_PATH)) {
    console.error(`Missing ${DETAIL_PATH}. Run "npm run generate" first so it reflects the current cache.`);
    process.exit(1);
  }

  const detail = JSON.parse(readFileSync(DETAIL_PATH, "utf8")) as DailyDetailData;
  const cache = loadCache();
  const { pending, settledNulls, nullArtists } = collectPending(detail, cache, retryNulls);

  console.log(`[backfill] top artists with null image: ${nullArtists}`);
  console.log(
    `[backfill] pending (not in cache): ${pending.size}${retryNulls ? " (includes cached nulls via --retry-nulls)" : ""}`,
  );
  console.log(`[backfill] settled nulls (cached, skipped): ${settledNulls}`);

  if (dryRun) {
    console.log("[backfill] dry-run: no lookups performed.");
    return;
  }
  if (pending.size === 0) {
    console.log("[backfill] nothing to fetch.");
    return;
  }

  const keys = Array.from(pending.keys());
  const size = Math.max(1, Math.floor(chunkSize));
  const chunks = Math.ceil(keys.length / size);
  let done = 0;
  let withImage = 0;
  let stillNull = 0;

  for (let i = 0; i < keys.length; i += size) {
    const chunkKeys = keys.slice(i, i + size);
    const names = chunkKeys.map((k) => pending.get(k)!);
    console.log(
      `[backfill] chunk ${i / size + 1}/${chunks} (${chunkKeys.length} artist${chunkKeys.length === 1 ? "" : "s"})`,
    );
    const results = await resolveArtistImages(names, cache);
    saveCache(cache);
    for (const res of results.values()) {
      if (res.url) withImage++;
      else stillNull++;
    }
    done += chunkKeys.length;
    console.log(`[backfill] progress: ${done}/${keys.length} (with image: ${withImage}, still null: ${stillNull})`);
  }

  const remaining = collectPending(detail, loadCache(), retryNulls).pending.size;
  console.log(`[backfill] done. remaining pending: ${remaining}`);
  if (remaining > 0) {
    console.log('[backfill] re-run to continue, then run "npm run generate" and publish data/cover-cache.json to heavy-rotation-backend.');
  } else {
    console.log('[backfill] pending reached 0. Run "npm run generate" so daily-detail.json picks up the cached images, then publish the cache to heavy-rotation-backend.');
  }
}

if (import.meta.main) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}