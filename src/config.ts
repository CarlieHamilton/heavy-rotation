import "dotenv/config";

export const config = {
  listenbrainzUsername: process.env.LISTENBRAINZ_USERNAME ?? "",
  listenbrainzUserToken: process.env.LISTENBRAINZ_USER_TOKEN ?? "",
  dbPath: process.env.DB_PATH ?? "./data/listens.db",
  timezone: process.env.TIMEZONE ?? "Australia/Brisbane",
  fanartApiKey: process.env.FANART_API_KEY ?? "",
};
