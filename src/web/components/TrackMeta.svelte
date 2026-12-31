<script lang="ts">
  let {
    trackName,
    artistName,
    albumName,
  }: {
    trackName: string;
    artistName: string;
    albumName?: string;
  } = $props();
</script>

<div class="text-zinc-100 font-medium">{trackName}</div>
<div class="text-sm text-zinc-400">{artistName}</div>
{#if albumName}
  <div class="text-xs text-zinc-500">{albumName}</div>
{/if}
