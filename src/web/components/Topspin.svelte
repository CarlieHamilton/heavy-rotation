<script lang="ts">
  import { formatWeekRange, toggleButtonClass } from "../lib/format.js";
  import type { ChartsData, LongevityData } from "../types.js";
  import TopspinWeekly from "./TopspinWeekly.svelte";
  import TopspinLongevity from "./TopspinLongevity.svelte";

  let { data, longevity }: { data: ChartsData; longevity?: LongevityData } = $props();

  let view = $state<"weekly" | "longevity">("weekly");
  let subView = $state<"all" | "52weeks">("52weeks");

  const weeks = $derived(data.weeks);
  let selectedIndex = $state<number>(-1);
  const activeIndex = $derived(
    weeks.length === 0
      ? -1
      : selectedIndex >= 0 && selectedIndex < weeks.length
        ? selectedIndex
        : weeks.length - 1
  );

  const currentWeek = $derived(activeIndex >= 0 ? weeks[activeIndex] : undefined);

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
    if (activeIndex >= 0 && activeIndex < weeks.length - 1) selectedIndex = activeIndex + 1;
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
          class={toggleButtonClass(view === "weekly")}
          onclick={() => { view = "weekly"; }}
        >
          Weekly
        </button>
        <button
          class={toggleButtonClass(view === "longevity")}
          onclick={() => { view = "longevity"; }}
        >
          Longevity
        </button>
      </div>

      {#if view === "weekly"}
        <div class="flex items-center gap-2 flex-wrap">
          <button
            disabled={activeIndex <= 0}
            class="px-3 py-1.5 rounded-lg border border-zinc-800 bg-zinc-900/50 text-zinc-400 disabled:opacity-50 hover:bg-zinc-800/50 hover:text-zinc-200 transition-colors"
            onclick={prevWeek}
          >
            ←
          </button>

          <select
            value={activeIndex}
            disabled={weeks.length === 0}
            onchange={(e) => { selectedIndex = Number(e.currentTarget.value); }}
            class="bg-zinc-900/50 border border-zinc-800 rounded-lg px-3 py-1.5 text-sm text-zinc-100 focus:outline-none focus:border-emerald-500 disabled:opacity-50"
          >
            {#each weekOptions as option}
              <option value={option.index}>{option.label}</option>
            {/each}
          </select>

          <button
            disabled={activeIndex < 0 || activeIndex >= weeks.length - 1}
            class="px-3 py-1.5 rounded-lg border border-zinc-800 bg-zinc-900/50 text-zinc-400 disabled:opacity-50 hover:bg-zinc-800/50 hover:text-zinc-200 transition-colors"
            onclick={nextWeek}
          >
            →
          </button>
        </div>
      {:else}
        <div class="flex items-center gap-2 flex-wrap">
          <button
            class={toggleButtonClass(subView === "all")}
            onclick={() => { subView = "all"; }}
          >
            All Time
          </button>
          <button
            class={toggleButtonClass(subView === "52weeks")}
            onclick={() => { subView = "52weeks"; }}
          >
            Last 52 Weeks
          </button>
        </div>
      {/if}
    </div>
  </div>

  {#if view === "weekly"}
    <TopspinWeekly week={currentWeek} />
  {:else}
    <TopspinLongevity tracks={activeLongevityTracks} />
  {/if}
</div>
