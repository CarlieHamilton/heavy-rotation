export function formatDate(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  return d.toLocaleDateString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function formatWeekRange(start: string, end: string): string {
  const startDate = new Date(`${start}T00:00:00Z`);
  const endDate = new Date(`${end}T00:00:00Z`);

  const startStr = startDate.toLocaleDateString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
  });
  const endStr = endDate.toLocaleDateString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
  });

  const startYear = startDate.getUTCFullYear();
  const endYear = endDate.getUTCFullYear();

  if (startYear === endYear) {
    return `${startStr} – ${endStr} ${startYear}`;
  }
  return `${startStr} ${startYear} – ${endStr} ${endYear}`;
}

export function deltaBadgeClass(delta: string): string {
  if (delta.startsWith("▲")) {
    return "bg-emerald-500/15 text-emerald-300 border-emerald-500/30";
  }
  if (delta.startsWith("▼")) {
    return "bg-rose-500/15 text-rose-300 border-rose-500/30";
  }
  if (delta === "NEW") {
    return "bg-amber-500/15 text-amber-300 border-amber-500/30";
  }
  if (delta === "RE-ENTRY") {
    return "bg-sky-500/15 text-sky-300 border-sky-500/30";
  }
  return "bg-zinc-800/80 text-zinc-400 border-zinc-700/60";
}

export function wkLabel(n: number): string {
  return n === 1 ? "wk" : "wks";
}

export function rowClass(rank: number): string {
  if (rank === 1) {
    return "border-b border-zinc-800/50 hover:bg-zinc-800/30 transition-colors bg-emerald-500/5";
  }
  return "border-b border-zinc-800/50 hover:bg-zinc-800/30 transition-colors";
}

export function toggleButtonClass(active: boolean): string {
  if (active) {
    return "px-4 py-1.5 rounded-lg text-sm font-medium bg-zinc-800 text-zinc-100 border border-zinc-600";
  }
  return "px-4 py-1.5 rounded-lg text-sm font-medium bg-transparent text-zinc-400 border border-transparent hover:bg-zinc-800/30 hover:text-zinc-200";
}

const ARTIST_HASH_PREFIX = "#/topspin/artist/";

export function artistKeyOf(artistName: string): string {
  return artistName.toLowerCase();
}

export function artistRouteHash(artistName: string): string {
  return `${ARTIST_HASH_PREFIX}${encodeURIComponent(artistKeyOf(artistName))}`;
}

export function parseArtistKeyFromHash(hash: string): string | null {
  if (!hash.startsWith(ARTIST_HASH_PREFIX)) return null;
  const raw = hash.slice(ARTIST_HASH_PREFIX.length);
  if (!raw) return null;
  try {
    return decodeURIComponent(raw).toLowerCase();
  } catch {
    return null;
  }
}
