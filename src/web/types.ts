export type DailyData = Record<string, Record<string, number>>;

export interface ChartTrack {
  rank: number;
  plays: number;
  trackName: string;
  artistName: string;
  albumName?: string;
  coverUrl?: string;
  coverSource?: "caa" | "itunes" | "override" | null;
  delta: string;
  weeksOnChart: number;
  consecutiveWeeksAtNo1: number;
  peakRank: number;
}

export interface ChartWeek {
  weekStart: string; // YYYY-MM-DD (Monday)
  weekEnd: string;   // YYYY-MM-DD (Sunday)
  tracks: ChartTrack[];
}

export interface ChartsData {
  weeks: ChartWeek[];
}

export interface LongevityTrack {
  rank: number;
  trackName: string;
  artistName: string;
  albumName?: string;
  coverUrl?: string | null;
  coverSource?: "caa" | "itunes" | "override" | null;
  weeksOnChart: number;
  peakRank: number;
  consecutiveWeeksAtNo1: number;
  firstWeek?: string | null;
  lastWeek?: string | null;
}

export interface LongevityData {
  tracks: LongevityTrack[];
  tracks52weeks: LongevityTrack[];
  generatedAt?: string;
}

export interface ArtistTopTrack {
  rank: number;
  trackName: string;
  artistName: string;
  albumName?: string | null;
  coverUrl?: string | null;
  coverSource?: "caa" | "itunes" | "override" | null;
  plays: number;
  firstPlayed?: string | null;
  lastPlayed?: string | null;
  peakRank?: number | null;
}

export interface ArtistEntry {
  artistKey: string;
  artistName: string;
  artistMbid?: string | null;
  artistImageUrl?: string | null;
  totalPlays: number;
  plays52weeks: number;
  tracks: ArtistTopTrack[];
  tracks52weeks: ArtistTopTrack[];
}

export interface ArtistsData {
  artists: Record<string, ArtistEntry>;
  generatedAt?: string;
}

export interface DayDetail {
  date: string;
  topTrack?: {
    trackName: string;
    artistName: string;
    albumName: string | null;
    releaseMbid: string | null;
    plays: number;
    coverUrl: string | null;
    coverSource: "caa" | "itunes" | "override" | null;
  };
  topArtist?: {
    artistName: string;
    plays: number;
    artistImageUrl: string | null;
    artistMbid?: string | null;
  };
}

export type DailyDetailData = Record<string, DayDetail>;

export type ActiveTab = "beatmap" | "topspin";
