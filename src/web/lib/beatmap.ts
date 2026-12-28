export interface GridCell {
  date: string | null;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
  inYear: boolean;
}

export interface MonthLabel {
  label: string;
  weekIndex: number;
}

export interface YearStats {
  totalPlays: number;
  activeDays: number;
  longestStreak: number;
  busiestDay: { date: string; count: number } | null;
}

export interface YearGrid {
  weeks: GridCell[][];
  monthLabels: MonthLabel[];
  stats: YearStats;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const rank = (p / 100) * (sorted.length - 1);
  const lower = Math.floor(rank);
  const upper = Math.ceil(rank);
  const frac = rank - lower;
  if (lower === upper) return sorted[lower];
  return sorted[lower] + frac * (sorted[upper] - sorted[lower]);
}

export function getLevel(count: number, thresholds: number[]): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0;
  const [q1, q2, q3] = thresholds;
  if (count <= q1) return 1;
  if (count <= q2) return 2;
  if (count <= q3) return 3;
  return 4;
}

function computeThresholds(counts: number[]): number[] {
  const nonZero = counts.filter((c) => c > 0).sort((a, b) => a - b);
  if (nonZero.length === 0) return [0, 0, 0];
  if (nonZero.length === 1) return [nonZero[0], nonZero[0], nonZero[0]];
  return [
    percentile(nonZero, 25),
    percentile(nonZero, 50),
    percentile(nonZero, 75),
  ];
}

export function buildYearGrid(
  year: number,
  counts: Record<string, number>,
): YearGrid {
  const thresholds = computeThresholds(Object.values(counts));
  const weeks: GridCell[][] = [];
  const monthLabels: MonthLabel[] = [];

  let currentWeek: GridCell[] = [];
  let weekIndex = 0;

  const start = new Date(`${year}-01-01T00:00:00Z`);
  const monIndex = (start.getUTCDay() + 6) % 7;

  // Prepend padding cells for the first week
  for (let i = 0; i < monIndex; i++) {
    currentWeek.push({ date: null, count: 0, level: 0, inYear: false });
  }

  let d = new Date(start);
  let totalPlays = 0;
  let activeDays = 0;
  let longestStreak = 0;
  let currentStreak = 0;
  let busiestDay: { date: string; count: number } | null = null;

  while (d.getUTCFullYear() === year) {
    const dateStr = d.toISOString().slice(0, 10);
    const count = counts[dateStr] ?? 0;
    const level = getLevel(count, thresholds);
    const inYear = true;

    currentWeek.push({ date: dateStr, count, level, inYear });

    if (count > 0) {
      totalPlays += count;
      activeDays += 1;
      currentStreak += 1;
      if (currentStreak > longestStreak) longestStreak = currentStreak;
      if (!busiestDay || count > busiestDay.count) {
        busiestDay = { date: dateStr, count };
      }
    } else {
      currentStreak = 0;
    }

    if (d.getUTCDate() === 1) {
      const monthNames = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun",
        "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
      ];
      monthLabels.push({
        label: monthNames[d.getUTCMonth()],
        weekIndex: weeks.length,
      });
    }

    const dayOfWeek = (d.getUTCDay() + 6) % 7; // 0=Mon..6=Sun

    if (dayOfWeek === 6) {
      // End of week (Sunday) — push current week and start a new one
      while (currentWeek.length < 7) {
        currentWeek.push({ date: null, count: 0, level: 0, inYear: false });
      }
      weeks.push(currentWeek);
      currentWeek = [];
      weekIndex += 1;
    }

    d.setUTCDate(d.getUTCDate() + 1);
  }

  // Pad final partial week
  if (currentWeek.length > 0) {
    while (currentWeek.length < 7) {
      currentWeek.push({ date: null, count: 0, level: 0, inYear: false });
    }
    weeks.push(currentWeek);
  }

  return { weeks, monthLabels, stats: { totalPlays, activeDays, longestStreak, busiestDay } };
}
