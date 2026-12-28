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

export type ActiveTab = "beatmap" | "topspin";
