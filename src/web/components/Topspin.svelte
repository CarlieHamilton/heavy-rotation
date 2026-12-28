<script lang="ts">
  import { formatWeekRange, deltaBadgeClass } from "../lib/format.js";
  import type { ChartsData } from "../types.js";

  let { data }: { data: ChartsData } = $props();

  const weeks = $derived(data.weeks);
  let selectedIndex = $state<number>(-1);
  const activeIndex = $derived(selectedIndex >= 0 ? selectedIndex : weeks.length - 1);

  const currentWeek = $derived(weeks[activeIndex]);

  const weekOptions = $derived(
    weeks.map((w, i) => ({ index: i, label: formatWeekRange(w.weekStart, w.weekEnd) }))
  );

  function prevWeek() {
    if (activeIndex > 0) selectedIndex = activeIndex - 1;
  }

  function nextWeek() {
    if (activeIndex < weeks.length - 1) selectedIndex = activeIndex + 1;
  }

  function wkLabel(n: number): string {
    return n === 1 ? "wk" : "wks";
  }

  function rowClass(rank: number): string {
    if (rank === 1) return "border-b border-zinc-800/50 hover:bg-zinc-800/30 transition-colors bg-emerald-500/5";
    return "border-b border-zinc-800/50 hover:bg-zinc-800/30 transition-colors";
  }
</script>

<div class="max-w-6xl mx-auto px-4 sm:px-6 py-8">
  <div class="mb-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
    <div>
      <h1 class="text-2xl font-semibold text-zinc-100">Topspin</h1>
      <p class="text-zinc-400 text-sm mt-1">Weekly Top 30 Tracks</p>
    </div>

    <div class="flex items-center gap-4">
      <button
        disabled={activeIndex === 0}
        class="px-3 py-1.5 rounded-lg border border-zinc-800 bg-zinc-900/50 text-zinc-400 disabled:opacity-50 hover:bg-zinc-800/50 hover:text-zinc-200 transition-colors"
        onclick={prevWeek}
      >
        ←
      </button>

      <select
        bind:value={selectedIndex}
        class="bg-zinc-900/50 border border-zinc-800 rounded-lg px-3 py-1.5 text-sm text-zinc-100 focus:outline-none focus:border-emerald-500"
      >
        {#each weekOptions as option}
          <option value={option.index}>{option.label}</option>
        {/each}
      </select>

      <button
        disabled={activeIndex === weeks.length - 1}
        class="px-3 py-1.5 rounded-lg border border-zinc-800 bg-zinc-900/50 text-zinc-400 disabled:opacity-50 hover:bg-zinc-800/50 hover:text-zinc-200 transition-colors"
        onclick={nextWeek}
      >
        →
      </button>
    </div>
  </div>

  {#if currentWeek && currentWeek.tracks.length > 0}
    <div class="bg-zinc-900/70 border border-zinc-800 rounded-2xl overflow-x-auto">
      <table class="w-full text-left border-collapse">
        <thead>
          <tr class="border-b border-zinc-800">
            <th class="w-8 text-zinc-500 text-xs uppercase tracking-wider pb-2">#</th>
            <th class="w-12 text-zinc-500 text-xs uppercase tracking-wider pb-2">Cover</th>
            <th class="w-16 text-zinc-500 text-xs uppercase tracking-wider pb-2">Move</th>
            <th class="text-zinc-500 text-xs uppercase tracking-wider pb-2">Track</th>
            <th class="w-20 text-zinc-500 text-xs uppercase tracking-wider pb-2 text-right">Plays</th>
            <th class="w-40 text-zinc-500 text-xs uppercase tracking-wider pb-2">Chart Info</th>
          </tr>
        </thead>
        <tbody>
          {#each currentWeek.tracks as track}
            <tr class={rowClass(track.rank)}>
              <td class="py-2 font-mono tabular-nums text-zinc-100">
                {#if track.rank <= 3}
                  <span class="font-bold">{track.rank}</span>
                {:else}
                  {track.rank}
                {/if}
              </td>
              <td class="py-2 px-2">
                {#if track.coverUrl}
                  <img
                    src={track.coverUrl}
                    alt=""
                    class="w-8 h-8 rounded object-cover border border-zinc-700 bg-zinc-800"
                  />
                {:else}
                  <div class="w-8 h-8 rounded bg-zinc-800 border border-zinc-700 flex items-center justify-center text-zinc-500 text-xs">
                    ♪
                  </div>
                {/if}
              </td>
              <td class="py-2">
                <span class="px-2 py-0.5 rounded text-[10px] font-medium border {deltaBadgeClass(track.delta)}">
                  {track.delta}
                </span>
              </td>
              <td class="py-2">
                <div class="text-zinc-100 font-medium">{track.trackName}</div>
                <div class="text-sm text-zinc-400">{track.artistName}</div>
              </td>
              <td class="py-2 font-mono tabular-nums text-zinc-100 text-right">{track.plays}</td>
              <td class="py-2 text-sm">
                {#if track.rank === 1}
                  <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border-amber-500/30 text-[10px] font-medium">
                    #1 · {track.consecutiveWeeksAtNo1} {wkLabel(track.consecutiveWeeksAtNo1)}
                  </span>
                {/if}
                <div class="mt-1 flex items-center gap-2 text-zinc-500 text-[10px]">
                  <span>Peak #{track.peakRank}</span>
                  <span>·</span>
                  <span>{track.weeksOnChart} {wkLabel(track.weeksOnChart)}</span>
                </div>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {:else}
    <div class="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-8 text-center">
      <p class="text-zinc-400">No chart data available.</p>
    </div>
  {/if}
</div>
