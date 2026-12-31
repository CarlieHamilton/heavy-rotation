<script lang="ts">
  let {
    trackName,
    artistName,
    albumName,
  }: {
    trackName: string;
    artistName: string;
    albumName?: string | null;
  } = $props();
</script>

<span class="block text-zinc-100 font-medium">{trackName}</span>
<span class="block text-sm text-zinc-400">{artistName}</span>
{#if albumName}
  <span class="block text-xs text-zinc-500">{albumName}</span>
{/if}
