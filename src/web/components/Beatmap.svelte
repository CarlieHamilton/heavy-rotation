<script lang="ts">
  import { buildYearGrid, type GridCell } from "../lib/beatmap.js";
  import type { DailyData, DailyDetailData } from "../types.js";
  import CoverArt from "./CoverArt.svelte";
  import TrackMeta from "./TrackMeta.svelte";
  import { formatDate } from "../lib/format.js";

  let {
    data,
    dayDetail,
  }: {
    data: DailyData;
    dayDetail: DailyDetailData;
  } = $props();

  const years = $derived(Object.keys(data).sort((a, b) => b.localeCompare(a)));
  let selectedYear = $state<string>("");
  $effect(() => {
    if (!selectedYear && years.length > 0) selectedYear = years[0];
  });

  const grid = $derived(selectedYear ? buildYearGrid(Number(selectedYear), data[selectedYear]) : null);
  const stats = $derived(grid?.stats ?? { totalPlays: 0, activeDays: 0, longestStreak: 0, busiestDay: null });

  // Month labels aligned to week columns (index matches grid.weeks).
  const columnMonths = $derived.by(() => {
    if (!grid) return [];
    const map = new Map(grid.monthLabels.map((l) => [l.weekIndex, l.label]));
    return grid.weeks.map((_, i) => map.get(i) ?? "");
  });

  const dayLabels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

  type TooltipData = {
  date: string;
  count: number;
  topTrack?: DailyDetailData[string]["topTrack"];
  topArtist?: DailyDetailData[string]["topArtist"];
} | null;

  let tooltip = $state<TooltipData>(null);

  function showTooltip(cell: GridCell) {
    if (cell.inYear && cell.date) {
      const detail = dayDetail[cell.date];
      tooltip = {
        date: cell.date,
        count: cell.count,
        topTrack: detail?.topTrack,
        topArtist: detail?.topArtist,
      };
    } else {
      tooltip = null;
    }
  }

  function hideTooltip() {
    tooltip = null;
  }

  const levelColors = [
    "bg-zinc-800/70",
    "bg-emerald-900/70",
    "bg-emerald-700",
    "bg-emerald-500",
    "bg-emerald-300",
  ];

  function cellClass(cell: GridCell) {
    if (!cell.inYear) return "bg-transparent";
    return levelColors[cell.level];
  }

  function dayCellClass(cell: GridCell) {
    return "w-4 h-4 rounded-[3px] " + cellClass(cell);
  }

  function yearButtonClass(y: string) {
    if (selectedYear === y) {
      return "px-3 py-1.5 rounded-lg text-sm transition-colors border bg-zinc-800 text-zinc-100 border-zinc-600";
    }
    return "px-3 py-1.5 rounded-lg text-sm transition-colors border bg-zinc-900/50 text-zinc-400 border-zinc-800/50 hover:bg-zinc-800/50 hover:text-zinc-200";
  }
</script>

<div class="max-w-6xl mx-auto px-4 sm:px-6 py-8">
  <div class="mb-8">
    <h1 class="text-2xl font-semibold text-zinc-100">Beatmap</h1>
    <p class="text-zinc-400 text-sm mt-1">
      Daily listening heatmap — each square is one day, colored by play count.
    </p>
    <p class="text-zinc-500 text-xs mt-2">
      Gap years show blank squares — data is bucketed in Australia/Brisbane time.
    </p>
  </div>

  <div class="mb-6">
    <span class="text-zinc-400 text-sm font-medium mr-4">Year</span>
    <div class="flex flex-wrap gap-2">
      {#each years as y}
        <button class={yearButtonClass(y)} onclick={() => { selectedYear = y; }}>
          {y}
        </button>
      {/each}
    </div>
  </div>

  {#if grid && stats}
    <div class="grid grid-cols-1 md:grid-cols-4 gap-4 mb-8">
      <div class="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-4">
        <div class="text-zinc-500 text-xs uppercase tracking-wider mb-1">Total listens</div>
        <div class="text-2xl font-mono tabular-nums text-zinc-100">{stats.totalPlays}</div>
      </div>
      <div class="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-4">
        <div class="text-zinc-500 text-xs uppercase tracking-wider mb-1">Active days</div>
        <div class="text-2xl font-mono tabular-nums text-zinc-100">{stats.activeDays}</div>
      </div>
      <div class="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-4">
        <div class="text-zinc-500 text-xs uppercase tracking-wider mb-1">Longest streak</div>
        <div class="text-2xl font-mono tabular-nums text-zinc-100">{stats.longestStreak} days</div>
      </div>
      <div class="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-4">
        <div class="text-zinc-500 text-xs uppercase tracking-wider mb-1">Busiest day</div>
        <div class="text-lg font-mono tabular-nums text-zinc-100">
          {stats.busiestDay ? stats.busiestDay.count + " plays" : "—"}
        </div>
        <div class="text-zinc-500 text-xs mt-1">
          {stats.busiestDay ? formatDate(stats.busiestDay.date) : ""}
        </div>
      </div>
    </div>

    <div class="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-4">
      <div class="mb-2 flex">
        <div class="w-6 shrink-0"></div>
        <div class="flex gap-[3px]">
          {#each columnMonths as label}
            <div class="w-4 shrink-0 text-zinc-500 text-[10px] leading-3">
              {label}
            </div>
          {/each}
        </div>
      </div>

      <div class="flex gap-[3px]">
        <div class="flex w-6 shrink-0 flex-col gap-[3px]">
          {#each dayLabels as dayLabel}
            <div class="h-4 text-[9px] leading-4 text-zinc-500 flex items-center justify-end pr-0.5">
              {dayLabel}
            </div>
          {/each}
        </div>
        {#each grid.weeks as week}
          <div class="flex w-4 shrink-0 flex-col gap-[3px]">
            {#each dayLabels as _, rowIdx}
              <div
                role="button"
                class={dayCellClass(week[rowIdx])}
                onmouseenter={() => showTooltip(week[rowIdx])}
                onmouseleave={hideTooltip}
                onfocus={() => showTooltip(week[rowIdx])}
                onblur={hideTooltip}
                tabindex={week[rowIdx].inYear ? 0 : -1}
                aria-label={week[rowIdx].inYear
                  ? week[rowIdx].date + ": " + week[rowIdx].count + (week[rowIdx].count === 1 ? " play" : " plays")
                  : undefined}
              ></div>
            {/each}
          </div>
        {/each}
      </div>

      <div class="flex items-center justify-end mt-3 text-xs text-zinc-500">
        <span>Less</span>
        <span class="w-4 h-4 rounded-[3px] bg-zinc-800/70 ml-1.5"></span>
        {#each [1, 2, 3, 4] as level}
          <span
            class={["ml-1", "w-4", "h-4", "rounded-[3px]", levelColors[level]].join(" ")}
          ></span>
        {/each}
        <span class="ml-1.5">More</span>
      </div>

      <div class="mt-2 min-h-[72px] p-3 bg-zinc-800 border border-zinc-700 rounded-lg text-sm">
        {#if tooltip}
          <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <div class="text-zinc-100 font-medium">{formatDate(tooltip.date)}</div>
              <div class="text-zinc-400 text-xs">
                {tooltip.count} play{tooltip.count === 1 ? "" : "s"}
              </div>
            </div>
            {#if tooltip.topTrack}
              <div>
                <div class="flex gap-3">
                  <CoverArt
                    coverUrl={tooltip.topTrack.coverUrl}
                    alt={tooltip.topTrack.trackName}
                  />
                  <div class="min-w-0 flex-1">
                    <TrackMeta
                      trackName={tooltip.topTrack.trackName}
                      artistName={tooltip.topTrack.artistName}
                      albumName={tooltip.topTrack.albumName}
                    />
                    <div class="text-xs font-mono tabular-nums text-zinc-400 mt-1">
                      {tooltip.topTrack.plays} play{tooltip.topTrack.plays === 1 ? "" : "s"}
                    </div>
                  </div>
                </div>
              </div>
            {/if}
            {#if tooltip.topArtist}
              <div>
                <div class="flex gap-3">
                  <CoverArt
                    coverUrl={tooltip.topArtist.artistImageUrl}
                    alt={tooltip.topArtist.artistName}
                  />
                  <div class="min-w-0 flex-1">
                    <div class="text-zinc-100 font-medium">{tooltip.topArtist.artistName}</div>
                    <div class="text-xs font-mono tabular-nums text-zinc-400 mt-1">
                      {tooltip.topArtist.plays} play{tooltip.topArtist.plays === 1 ? "" : "s"}
                    </div>
                  </div>
                </div>
              </div>
            {/if}
          </div>
        {:else}
          <div class="text-zinc-500 text-xs">Hover a day to see its play count</div>
        {/if}
      </div>
    </div>
  {/if}
</div>
