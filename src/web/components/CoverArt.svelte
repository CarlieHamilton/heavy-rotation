<script lang="ts">
  let { coverUrl, alt = "" }: { coverUrl?: string | null; alt?: string } = $props();
</script>

{#if coverUrl}
  <img
    src={coverUrl}
    {alt}
    class="w-16 h-16 rounded object-cover border border-zinc-700 bg-zinc-800"
  />
{:else}
  <div
    class="w-16 h-16 rounded bg-zinc-800 border border-zinc-700 flex items-center justify-center text-zinc-500 text-base"
    aria-hidden="true"
  >
    ♪
  </div>
{/if}
