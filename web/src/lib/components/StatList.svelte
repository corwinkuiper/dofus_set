<script lang="ts">
  import { formatStat, statIcon } from "#lib/data/stats.ts";

  // Non-zero stats of an item or bonus, one per line.
  let { stats, limit }: { stats: number[]; limit?: number } = $props();

  let shown = $derived(
    stats.flatMap((value, index) => (value !== 0 ? [{ index, value }] : [])).slice(0, limit)
  );
</script>

{#if shown.length === 0}
  <p class="muted">No stats</p>
{:else}
  <ul>
    {#each shown as s (s.index)}
      <li class:negative={s.value < 0}>
        <img src={statIcon(s.index)} alt="" width="14" height="14" />
        <span class="num">{formatStat(s.index, s.value)}</span>
      </li>
    {/each}
  </ul>
{/if}

<style>
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 2px;
  }

  li {
    display: flex;
    align-items: center;
    gap: 7px;
    white-space: nowrap;
  }

  .negative {
    color: var(--bad);
  }
</style>
