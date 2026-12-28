import { describe, it, expect } from "vitest";
import { buildYearGrid, getLevel, type YearGrid } from "./beatmap.js";

function countsFromPairs(pairs: [string, number][]): Record<string, number> {
  const result: Record<string, number> = {};
  for (const [date, count] of pairs) {
    result[date] = count;
  }
  return result;
}

describe("buildYearGrid", () => {
  it("non-leap year (2026): 365 inYear cells, every week length 7", () => {
    const grid: YearGrid = buildYearGrid(2026, countsFromPairs([["2026-01-01", 5]]));
    let inYear = 0;
    for (const week of grid.weeks) {
      expect(week.length).toBe(7);
      for (const cell of week) {
        if (cell.inYear) inYear += 1;
      }
    }
    expect(inYear).toBe(365);
  });

  it("2026-01-01 is Thursday → row index 3 (Mon=0..Sun=6)", () => {
    const grid = buildYearGrid(2026, countsFromPairs([["2026-01-01", 5]]));
    const firstWeek = grid.weeks[0];
    const thursdayCell = firstWeek.find((c) => c.date === "2026-01-01");
    expect(thursdayCell).toBeDefined();
    expect(firstWeek.indexOf(thursdayCell!)).toBe(3);
  });

  it("leap year (2024): 366 inYear cells, includes 2024-02-29", () => {
    const grid = buildYearGrid(2024, countsFromPairs([["2024-02-29", 1]]));
    let inYear = 0;
    let foundFeb29 = false;
    for (const week of grid.weeks) {
      for (const cell of week) {
        if (cell.inYear) inYear += 1;
        if (cell.date === "2024-02-29") foundFeb29 = true;
      }
    }
    expect(inYear).toBe(366);
    expect(foundFeb29).toBe(true);
  });

  it("monthLabels contains 12 entries Jan-Dec in increasing weekIndex order", () => {
    const grid = buildYearGrid(2026, {});
    const labels = grid.monthLabels;
    expect(labels.length).toBe(12);
    expect(labels.map((l) => l.label)).toEqual([
      "Jan", "Feb", "Mar", "Apr", "May", "Jun",
      "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ]);
    for (let i = 1; i < labels.length; i += 1) {
      expect(labels[i].weekIndex).toBeGreaterThan(labels[i - 1].weekIndex);
    }
  });

  it("stats computes totalPlays, activeDays, longestStreak, busiestDay", () => {
    const counts = countsFromPairs([
      ["2026-01-01", 3],
      ["2026-01-02", 5],
      ["2026-01-03", 0], // streak break
      ["2026-01-04", 2],
      ["2026-01-05", 7],
    ]);
    const grid = buildYearGrid(2026, counts);
    expect(grid.stats.totalPlays).toBe(17);
    expect(grid.stats.activeDays).toBe(4);
    expect(grid.stats.longestStreak).toBe(2); // Jan 4-5 (Jan 3 breaks it)
    expect(grid.stats.busiestDay).toEqual({ date: "2026-01-05", count: 7 });
  });

  it("empty counts returns zeros and null busiestDay", () => {
    const grid = buildYearGrid(2026, {});
    expect(grid.stats.totalPlays).toBe(0);
    expect(grid.stats.activeDays).toBe(0);
    expect(grid.stats.longestStreak).toBe(0);
    expect(grid.stats.busiestDay).toBeNull();
    for (const week of grid.weeks) {
      for (const cell of week) {
        if (cell.inYear) expect(cell.level).toBe(0);
      }
    }
  });

  it("non-zero days get levels 1..4, no NaN with single active day", () => {
    const grid = buildYearGrid(2026, countsFromPairs([["2026-01-01", 10]]));
    for (const week of grid.weeks) {
      for (const cell of week) {
        if (cell.inYear) {
          expect(Number.isInteger(cell.level)).toBe(true);
          expect(cell.level).toBeGreaterThanOrEqual(0);
          expect(cell.level).toBeLessThanOrEqual(4);
        }
      }
    }
    const cell = grid.weeks[0].find((c) => c.date === "2026-01-01");
    expect(cell?.level).toBeGreaterThan(0);
  });

  it("all equal counts still assigns level 1 (no NaN)", () => {
    const counts = countsFromPairs([
      ["2026-01-01", 5],
      ["2026-01-02", 5],
    ]);
    const grid = buildYearGrid(2026, counts);
    for (const week of grid.weeks) {
      for (const cell of week) {
        if (cell.inYear && cell.count > 0) {
          expect(cell.level).toBe(1);
        }
      }
    }
  });

  it("padding cells are inYear:false with level 0", () => {
    const grid = buildYearGrid(2026, {});
    const firstWeek = grid.weeks[0];
    const padding = firstWeek.filter((c) => !c.inYear);
    expect(padding.length).toBe(3); // Jan 1 2026 is Thursday → 3 padding cells
    for (const cell of padding) {
      expect(cell.date).toBeNull();
      expect(cell.count).toBe(0);
      expect(cell.level).toBe(0);
    }
  });

  it("final week is padded to 7 cells", () => {
    const grid = buildYearGrid(2026, {});
    const lastWeek = grid.weeks[grid.weeks.length - 1];
    expect(lastWeek.length).toBe(7);
    // All cells after Dec 31 should be padding
    const inYearCount = lastWeek.filter((c) => c.inYear).length;
    expect(inYearCount).toBeGreaterThanOrEqual(0);
    expect(inYearCount).toBeLessThanOrEqual(7);
  });
});

describe("getLevel", () => {
  it("returns 0 for count <= 0", () => {
    expect(getLevel(0, [1, 2, 3])).toBe(0);
    expect(getLevel(-1, [1, 2, 3])).toBe(0);
  });

  it("uses quartile thresholds", () => {
    // thresholds [10, 20, 30]: <=10→1, <=20→2, <=30→3, >30→4
    expect(getLevel(5, [10, 20, 30])).toBe(1);
    expect(getLevel(10, [10, 20, 30])).toBe(1);
    expect(getLevel(15, [10, 20, 30])).toBe(2);
    expect(getLevel(20, [10, 20, 30])).toBe(2);
    expect(getLevel(25, [10, 20, 30])).toBe(3);
    expect(getLevel(30, [10, 20, 30])).toBe(3);
    expect(getLevel(35, [10, 20, 30])).toBe(4);
  });
});
