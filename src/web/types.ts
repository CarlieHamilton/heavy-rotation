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

export type ActiveTab = "beatmap" | "topspin";
