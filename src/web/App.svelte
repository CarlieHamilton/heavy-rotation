<script lang="ts">
  import { onMount } from "svelte";
  import Beatmap from "./components/Beatmap.svelte";
  import Topspin from "./components/Topspin.svelte";
  import type { DailyData, ChartsData, ActiveTab, LongevityData, ArtistsData, DailyDetailData } from "./types.js";
  import { artistRouteHash, parseArtistKeyFromHash } from "./lib/format.js";

  let tab = $state<ActiveTab>("beatmap");

  let daily = $state<DailyData | null>(null);
  let charts = $state<ChartsData | null>(null);
  let longevity = $state<LongevityData | null>(null);
  let artists = $state<ArtistsData | null>(null);
  let dayDetail = $state<DailyDetailData>({});
  let selectedArtistKey = $state<string | null>(null);
  let loading = $state(true);
  let error = $state<string | null>(null);

  function setTabFromHash() {
    const hash = window.location.hash;
    if (hash.startsWith("#/topspin")) {
      tab = "topspin";
      selectedArtistKey = parseArtistKeyFromHash(hash);
    } else {
      tab = "beatmap";
      selectedArtistKey = null;
    }
  }

  async function loadData() {
    try {
      loading = true;
      error = null;
      const [dailyRes, chartsRes, longevityRes, artistsRes] = await Promise.all([
        fetch(`${import.meta.env.BASE_URL}data/daily.json`),
        fetch(`${import.meta.env.BASE_URL}data/charts.json`),
        fetch(`${import.meta.env.BASE_URL}data/longevity.json`),
        fetch(`${import.meta.env.BASE_URL}data/artists.json`),
      ]);
      if (!dailyRes.ok || !chartsRes.ok || !longevityRes.ok) {
        throw new Error("Failed to load data — run `npm run generate` first");
      }
      daily = await dailyRes.json();
      charts = await chartsRes.json();
      longevity = await longevityRes.json();
      if (artistsRes.ok) artists = await artistsRes.json();
      // daily-detail.json is optional; degrade to {} so the tooltip stays plays-only.
      try {
        const detailRes = await fetch(`${import.meta.env.BASE_URL}data/daily-detail.json`);
        dayDetail = detailRes.ok ? await detailRes.json() : {};
      } catch {
        dayDetail = {};
      }
    } catch (err) {
      error = err instanceof Error ? err.message : "Unknown error";
    } finally {
      loading = false;
    }
  }

  function beatmapTabClass() {
    if (tab === "beatmap") {
      return "px-4 py-1.5 rounded-lg text-sm font-medium bg-zinc-800 text-zinc-100 border-zinc-600";
    }
    return "px-4 py-1.5 rounded-lg text-sm font-medium bg-transparent text-zinc-400 hover:bg-zinc-800/30 hover:text-zinc-200";
  }

  function topspinTabClass() {
    if (tab === "topspin") {
      return "px-4 py-1.5 rounded-lg text-sm font-medium bg-zinc-800 text-zinc-100 border-zinc-600";
    }
    return "px-4 py-1.5 rounded-lg text-sm font-medium bg-transparent text-zinc-400 hover:bg-zinc-800/30 hover:text-zinc-200";
  }

  onMount(() => {
    setTabFromHash();
    loadData();
    window.addEventListener("hashchange", setTabFromHash);
    return () => {
      window.removeEventListener("hashchange", setTabFromHash);
    };
  });
</script>

<div class="min-h-screen bg-zinc-950 text-zinc-100">
  <header class="border-b border-zinc-800/50 bg-zinc-900/80 backdrop-blur sticky top-0 z-10">
    <div class="max-w-6xl mx-auto px-4 sm:px-6 py-4">
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-2">
          <span class="text-xl">🎧</span>
          <span class="font-bold text-xl tracking-tight">Heavy Rotation</span>
        </div>
        <div class="flex gap-1">
          <button class={beatmapTabClass()} onclick={() => { tab = "beatmap"; window.location.hash = "#/beatmap"; }}>
            Beatmap
          </button>
          <button class={topspinTabClass()} onclick={() => { tab = "topspin"; window.location.hash = "#/topspin"; }}>
            Topspin
          </button>
        </div>
      </div>
    </div>
  </header>

  <main class="max-w-6xl mx-auto px-4 sm:px-6 py-8">
    {#if error}
      <div class="bg-rose-500/10 border border-rose-500/20 rounded-xl p-4 text-rose-200 text-sm">
        {error}
      </div>
    {:else if loading}
      <div class="flex items-center justify-center py-10">
        <p class="text-zinc-400">Loading listening data…</p>
      </div>
    {:else}
      {#if tab === "beatmap"}
        <Beatmap data={daily!} dayDetail={dayDetail} />
      {:else}
        <Topspin
          data={charts!}
          longevity={longevity ?? undefined}
          artists={artists ?? undefined}
          {selectedArtistKey}
          onSelectArtist={(artistName) => { window.location.hash = artistRouteHash(artistName); }}
          onCloseArtist={() => { window.location.hash = "#/topspin"; }}
        />
      {/if}
    {/if}
  </main>

  <footer class="border-t border-zinc-800/50 bg-zinc-900/80 mt-auto py-4">
    <div class="max-w-6xl mx-auto px-4 sm:px-6">
      <p class="text-zinc-500 text-xs text-center">
        Carlie's awesome music stats
      </p>
    </div>
  </footer>
</div>
