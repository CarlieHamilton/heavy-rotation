<script lang="ts">
  import { formatWeekRange, deltaBadgeClass } from "../lib/format.js";
  import type { ChartsData, LongevityData } from "../types.js";

  let { data, longevity }: { data: ChartsData; longevity?: LongevityData } = $props();

  let view = $state<"weekly" | "longevity">("weekly");
  let subView = $state<"all" | "52weeks">("52weeks");

  const weeks = $derived(data.weeks);
  let selectedIndex = $state<number>(-1);
  const activeIndex = $derived(selectedIndex >= 0 ? selectedIndex : weeks.length - 1);

  const currentWeek = $derived(weeks[activeIndex]);

  const weekOptions = $derived(
    weeks.map((w, i) => ({ index: i, label: formatWeekRange(w.weekStart, w.weekEnd) }))
  );

  const longevityTracks = $derived(longevity?.tracks ?? []);
  const longevity52weeksTracks = $derived(longevity?.tracks52weeks ?? []);
  const activeLongevityTracks = $derived(
    subView === "52weeks" ? longevity52weeksTracks : longevityTracks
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

  function viewClass(name: "weekly" | "longevity"): string {
    if (view === name) {
      return "px-4 py-1.5 rounded-lg text-sm font-medium bg-zinc-800 text-zinc-100 border-zinc-600";
    }
    return "px-4 py-1.5 rounded-lg text-sm font-medium bg-transparent text-zinc-400 hover:bg-zinc-800/30 hover:text-zinc-200";
  }

  function subViewClass(name: "all" | "52weeks"): string {
    if (subView === name) {
      return "px-4 py-1.5 rounded-lg text-sm font-medium bg-zinc-800 text-zinc-100 border-zinc-600";
    }
    return "px-4 py-1.5 rounded-lg text-sm font-medium bg-transparent text-zinc-400 hover:bg-zinc-800/30 hover:text-zinc-200";
  }

  function streakLabel(track: { consecutiveWeeksAtNo1: number; rank: number }): string {
    return track.rank === 1
      ? `#1 · ${track.consecutiveWeeksAtNo1} ${wkLabel(track.consecutiveWeeksAtNo1)}`
      : "";
  }
</script>

<div class="max-w-6xl mx-auto px-4 sm:px-6 py-8">
  <div class="mb-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
    <div>
      <h1 class="text-2xl font-semibold text-zinc-100">Topspin</h1>
      <p class="text-zinc-400 text-sm mt-1">
        {view === "weekly" ? "Weekly Top 10 Tracks" : "Longevity — Tracks on chart the longest"}
      </p>
    </div>

    <div class="flex flex-col gap-2 items-end">
      <div class="flex items-center gap-2 flex-wrap">
        <button
          class={viewClass("weekly")}
          onclick={() => { view = "weekly"; }}
        >
          Weekly
        </button>
        <button
          class={viewClass("longevity")}
          onclick={() => { view = "longevity"; }}
        >
          Longevity
        </button>
      </div>

      {#if view === "weekly"}
        <div class="flex items-center gap-2 flex-wrap">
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
      {:else}
        <div class="flex items-center gap-2 flex-wrap">
          <button
            class={subViewClass("all")}
            onclick={() => { subView = "all"; }}
          >
            All Time
          </button>
          <button
            class={subViewClass("52weeks")}
            onclick={() => { subView = "52weeks"; }}
          >
            Last 52 Weeks
          </button>
        </div>
      {/if}
    </div>
  </div>

  {#if view === "weekly"}
    {#if currentWeek && currentWeek.tracks.length > 0}
      <div class="bg-zinc-900/70 border border-zinc-800 rounded-2xl overflow-x-auto">
        <div class="min-w-full">
          <table class="w-full text-left border-collapse">
          <thead>
            <tr class="border-b border-zinc-800">
              <th class="w-32 text-zinc-500 text-xs uppercase tracking-wider py-4 px-4 text-center">#</th>
              <th class="w-20 text-zinc-500 text-xs uppercase tracking-wider py-4 px-4 text-center">Cover</th>
              <th class="text-zinc-500 text-xs uppercase tracking-wider py-4 px-4">Track</th>
              <th class="w-24 text-zinc-500 text-xs uppercase tracking-wider py-4 px-4 text-right">Plays</th>
              <th class="w-44 text-zinc-500 text-xs uppercase tracking-wider py-4 px-4">Chart Info</th>
            </tr>
          </thead>
          <tbody>
            {#each currentWeek.tracks as track}
              <tr class={rowClass(track.rank)}>
                <td class="py-4 px-4 font-mono tabular-nums text-zinc-100 text-center">
                  <div class="flex flex-col items-center gap-1">
                    <div class="font-bold">{track.rank}</div>
                    <div class="flex items-center justify-center w-full">
                      <span class="px-2 py-0.5 rounded whitespace-nowrap text-[10px] font-medium border {deltaBadgeClass(track.delta)}">
                        {track.delta}
                      </span>
                    </div>
                  </div>
                </td>
                <td class="py-4 px-2 text-center align-middle">
                  <div class="flex items-center justify-center">
                    {#if track.coverUrl}
                      <img
                        src={track.coverUrl}
                        alt=""
                        class="w-16 h-16 rounded object-cover border border-zinc-700 bg-zinc-800"
                      />
                    {:else}
                      <div class="w-16 h-16 rounded bg-zinc-800 border border-zinc-700 flex items-center justify-center text-zinc-500 text-base">
                        ♪
                      </div>
                    {/if}
                  </div>
                </td>
                <td class="py-4 px-4">
                  <div class="text-zinc-100 font-medium">{track.trackName}</div>
                  <div class="text-sm text-zinc-400">{track.artistName}</div>
                  {#if track.albumName}
                    <div class="text-xs text-zinc-500">{track.albumName}</div>
                  {/if}
                </td>
                <td class="py-4 px-4 font-mono tabular-nums text-zinc-100 text-right border-l border-zinc-800/50">{track.plays}</td>
                <td class="py-4 px-4 text-sm border-l border-zinc-800/50">
                   <div class="flex items-center gap-2 text-zinc-400 text-xs whitespace-nowrap">
                    <span>Peak #{track.peakRank}</span>
                    <span>·</span>
                    <span>{track.weeksOnChart} {wkLabel(track.weeksOnChart)}</span>
                  </div>
                  {#if track.rank === 1}
                    <span class="block mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border-amber-500/30 text-[10px] font-medium">
                      #1 · {track.consecutiveWeeksAtNo1} {wkLabel(track.consecutiveWeeksAtNo1)}
                    </span>
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
        </div>
      </div>
    {:else}
      <div class="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-8 text-center">
        <p class="text-zinc-400">No chart data available.</p>
      </div>
    {/if}
  {:else}
    {#if activeLongevityTracks.length > 0}
      <div class="bg-zinc-900/70 border border-zinc-800 rounded-2xl overflow-x-auto">
        <div class="min-w-full">
          <table class="w-full text-left border-collapse">
          <thead>
            <tr class="border-b border-zinc-800">
              <th class="w-32 text-zinc-500 text-xs uppercase tracking-wider py-4 px-4 text-center">#</th>
              <th class="w-20 text-zinc-500 text-xs uppercase tracking-wider py-4 px-4 text-center">Cover</th>
              <th class="text-zinc-500 text-xs uppercase tracking-wider py-4 px-4">Track</th>
              <th class="w-24 text-zinc-500 text-xs uppercase tracking-wider py-4 px-4 text-right">Weeks</th>
              <th class="w-52 text-zinc-500 text-xs uppercase tracking-wider py-4 px-4">Chart Info</th>
            </tr>
          </thead>
          <tbody>
            {#each activeLongevityTracks as track}
              <tr class={rowClass(track.rank)}>
                <td class="py-4 px-4 font-mono tabular-nums text-zinc-100 text-center">
                  <div class="font-bold">{track.rank}</div>
                </td>
                <td class="py-4 px-2 text-center align-middle">
                  <div class="flex items-center justify-center">
                    {#if track.coverUrl}
                      <img
                        src={track.coverUrl}
                        alt=""
                        class="w-16 h-16 rounded object-cover border border-zinc-700 bg-zinc-800"
                      />
                    {:else}
                      <div class="w-16 h-16 rounded bg-zinc-800 border border-zinc-700 flex items-center justify-center text-zinc-500 text-base">
                        ♪
                      </div>
                    {/if}
                  </div>
                </td>
                <td class="py-4 px-4">
                  <div class="text-zinc-100 font-medium">{track.trackName}</div>
                  <div class="text-sm text-zinc-400">{track.artistName}</div>
                  {#if track.albumName}
                    <div class="text-xs text-zinc-500">{track.albumName}</div>
                  {/if}
                </td>
                <td class="py-4 px-4 font-mono tabular-nums text-zinc-100 text-right border-l border-zinc-800/50">
                  {track.weeksOnChart}
                </td>
                <td class="py-4 px-4 text-sm border-l border-zinc-800/50">
                   <div class="flex items-center gap-2 text-zinc-400 text-xs whitespace-nowrap">
                    <span>Peak #{track.peakRank}</span>
                    {#if track.consecutiveWeeksAtNo1 > 0}
                      <span>·</span>
                      <span>#1 · {track.consecutiveWeeksAtNo1} {wkLabel(track.consecutiveWeeksAtNo1)}</span>
                    {/if}
                  </div>
                  {#if track.firstWeek && track.lastWeek}
                    <div class="mt-1 text-xs text-zinc-500 whitespace-nowrap">
                      {track.firstWeek} → {track.lastWeek}
                    </div>
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
        </div>
      </div>
    {:else}
      <div class="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-8 text-center">
        <p class="text-zinc-400">No longevity data available.</p>
      </div>
    {/if}
  {/if}
</div>
