<script lang="ts">
  import { deltaBadgeClass, rowClass, wkLabel } from "../lib/format.js";
  import type { ChartWeek } from "../types.js";
  import CoverArt from "./CoverArt.svelte";
  import TrackMeta from "./TrackMeta.svelte";

  let {
    week,
    onSelectArtist,
  }: {
    week?: ChartWeek;
    onSelectArtist?: (artistName: string) => void;
  } = $props();
</script>

{#if week && week.tracks.length > 0}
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
          {#each week.tracks as track}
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
                  {#if onSelectArtist}
                    <button
                      type="button"
                      class="block leading-none cursor-pointer bg-transparent border-0 p-0 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                      aria-label={`View top tracks for ${track.artistName}`}
                      onclick={() => onSelectArtist(track.artistName)}
                    >
                      <CoverArt coverUrl={track.coverUrl} />
                    </button>
                  {:else}
                    <CoverArt coverUrl={track.coverUrl} />
                  {/if}
                </div>
              </td>
              <td class="py-4 px-4">
                {#if onSelectArtist}
                  <button
                    type="button"
                    class="block w-full text-left cursor-pointer bg-transparent border-0 p-0 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                    aria-label={`View top tracks for ${track.artistName}`}
                    onclick={() => onSelectArtist(track.artistName)}
                  >
                    <TrackMeta
                      trackName={track.trackName}
                      artistName={track.artistName}
                      albumName={track.albumName}
                    />
                  </button>
                {:else}
                  <TrackMeta
                    trackName={track.trackName}
                    artistName={track.artistName}
                    albumName={track.albumName}
                  />
                {/if}
              </td>
              <td class="py-4 px-4 font-mono tabular-nums text-zinc-100 text-right border-l border-zinc-800/50">
                {track.plays}
              </td>
              <td class="py-4 px-4 text-sm border-l border-zinc-800/50">
                <div class="flex items-center gap-2 text-zinc-400 text-xs whitespace-nowrap">
                  <span>Peak #{track.peakRank}</span>
                  <span>·</span>
                  <span>{track.weeksOnChart} {wkLabel(track.weeksOnChart)}</span>
                </div>
                {#if track.rank === 1}
                  <span class="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-medium">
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
