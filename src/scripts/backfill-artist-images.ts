import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { loadCache, saveCache, type CoverCache } from "./covers.js";
import { resolveArtistImagesFanart } from "./generate.js";
import type { DailyDetailData } from "../web/types.js";

const DETAIL_PATH = join(process.cwd(), "public", "data", "daily-detail.json");
const FANART_CACHE_PREFIX = "fanart:artist:";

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

interface PendingArtist {
  mbid: string;
  name: string;
}

interface PendingResult {
  pending: Map<string, PendingArtist>;
  settledNulls: number;
  nullArtists: number;
  noMbid: number;
}

function collectPending(
  detail: DailyDetailData,
  cache: CoverCache,
  retryNulls: boolean,
): PendingResult {
  const pending = new Map<string, PendingArtist>();
  let settledNulls = 0;
  let nullArtists = 0;
  let noMbid = 0;

  for (const day of Object.values(detail)) {
    const artist = day.topArtist;
    if (!artist || artist.artistImageUrl !== null) continue;
    nullArtists++;

    const mbid = artist.artistMbid;
    if (!mbid) { noMbid++; continue; }

    const cacheKey = `${FANART_CACHE_PREFIX}${mbid}`;
    const cached = cache[cacheKey];
    if (cached && cached.url === null) {
      settledNulls++;
      if (retryNulls) pending.set(mbid, { mbid, name: artist.artistName });
    } else if (!cached) {
      pending.set(mbid, { mbid, name: artist.artistName });
    }
  }

  return { pending, settledNulls, nullArtists, noMbid };
}

async function main(): Promise<void> {
  const { dryRun, retryNulls, chunkSize, maxChunks } = parseArgs();

  if (!existsSync(DETAIL_PATH)) {
    console.error(`Missing ${DETAIL_PATH}. Run "npm run generate" first so it reflects the current cache.`);
    process.exit(1);
  }

  const detail = JSON.parse(readFileSync(DETAIL_PATH, "utf8")) as DailyDetailData;
  const cache = loadCache();
  const { pending, settledNulls, nullArtists, noMbid } = collectPending(detail, cache, retryNulls);

  console.log(`[backfill] top artists with null image: ${nullArtists} (${noMbid} without MBID, skipped)`);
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

  const entries = Array.from(pending.values());
  const size = Math.max(1, Math.floor(chunkSize));
  const totalChunks = Math.ceil(entries.length / size);
  const runCount = Math.min(totalChunks, maxChunks);
  const runLimit = runCount * size;
  let done = 0;
  let withImage = 0;
  let stillNull = 0;

  for (let i = 0; i < runLimit; i += size) {
    const chunk = entries.slice(i, i + size);
    console.log(
      `[backfill] chunk ${i / size + 1}/${runCount} (${chunk.length} artist${chunk.length === 1 ? "" : "s"})`,
    );
    const results = await resolveArtistImagesFanart(chunk, cache);
    saveCache(cache);
    for (const url of results.values()) {
      if (url) withImage++;
      else stillNull++;
    }
    done += chunk.length;
    console.log(`[backfill] progress: ${done}/${entries.length} (with image: ${withImage}, still null: ${stillNull})`);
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