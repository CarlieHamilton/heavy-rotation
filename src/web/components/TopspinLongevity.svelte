<script lang="ts">
  import { rowClass, wkLabel } from "../lib/format.js";
  import type { LongevityTrack } from "../types.js";
  import CoverArt from "./CoverArt.svelte";
  import TrackMeta from "./TrackMeta.svelte";

  let {
    tracks,
    onSelectArtist,
  }: {
    tracks: LongevityTrack[];
    onSelectArtist?: (artistName: string) => void;
  } = $props();
</script>

{#if tracks.length > 0}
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
          {#each tracks as track}
            <tr class={rowClass(track.rank)}>
              <td class="py-4 px-4 font-mono tabular-nums text-zinc-100 text-center">
                <div class="font-bold">{track.rank}</div>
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
