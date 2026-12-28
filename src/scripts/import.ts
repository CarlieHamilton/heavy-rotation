import { config } from "../config.js";
import { importLastfmJson } from "../importers/lastfm-json.js";

const filePath = process.argv[2] ?? "data/lastfm-export-20261228.json";

const { inserted, skipped } = importLastfmJson(config.dbPath, filePath);
console.log(`Imported: ${inserted} inserted, ${skipped} skipped (dupes/invalid).`);
