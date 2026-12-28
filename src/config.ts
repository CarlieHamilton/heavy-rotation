import "dotenv/config";

export const config = {
  lastfmUsername: process.env.LASTFM_USERNAME ?? "",
  lastfmApiKey: process.env.LASTFM_API_KEY ?? "",
  dbPath: process.env.DB_PATH ?? "./data/scrobbles.db",
  timezone: process.env.TIMEZONE ?? "Australia/Brisbane",
};
