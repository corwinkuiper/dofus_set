<script lang="ts">
  import Card from "#lib/components/Card.svelte";
  import Hint from "#lib/components/Hint.svelte";
  import Icon from "#lib/components/Icon.svelte";
  import { STAT_GROUPS, statIcon, statLabel } from "#lib/data/stats.ts";
  import { store } from "#lib/state/store.svelte.ts";
  import { toasts } from "#lib/state/toast.svelte.ts";

  let build = $derived(store.active);
  let used = $derived(new Set(build.stats.map((r) => r.stat)));

  function add(e: Event & { currentTarget: HTMLSelectElement }) {
    const stat = Number(e.currentTarget.value);
    e.currentTarget.value = "";
    if (!Number.isInteger(stat) || used.has(stat)) return;
    build.stats.push({ stat, weight: 1, min: null, cap: null });
    // Focus the new row's weight so it can be typed straight away.
    requestAnimationFrame(() => document.getElementById(`weight-${stat}`)?.focus());
  }

  function remove(index: number) {
    const [row] = build.stats.splice(index, 1);
    const target = build;
    toasts.show(`Removed ${statLabel(row.stat)}`, {
      undo: () => target.stats.splice(Math.min(index, target.stats.length), 0, row),
    });
  }

  function optional(e: Event & { currentTarget: HTMLInputElement }) {
    const v = e.currentTarget.valueAsNumber;
    return Number.isFinite(v) ? Math.round(v) : null;
  }
</script>

<Card
  title="Stat priorities"
  id="stats"
  description="Score = sum of stat × weight, plus spell damage × weight."
>
  {#if build.stats.length > 0}
    <div class="table" role="table" aria-label="Stat priorities">
      <div class="row head" role="row">
        <span role="columnheader">Stat</span>
        <span role="columnheader">
          Weight
          <Hint label="Weight help" text="Score per point. Only the ratios between weights matter: AP 100 and Vitality 0.01 makes 1 AP worth 10,000 Vitality." />
        </span>
        <span role="columnheader">
          Min
          <Hint label="Min help" text="Optional. Sets below this are invalid." />
        </span>
        <span role="columnheader">
          Cap
          <Hint label="Cap help" text="Optional. Points above this add nothing to the score." />
        </span>
        <span role="columnheader"><span class="visually-hidden">Remove</span></span>
      </div>
      {#each build.stats as row, i (row.stat)}
        {@const label = statLabel(row.stat)}
        <div class="row" role="row">
          <span class="stat" role="cell">
            <img src={statIcon(row.stat)} alt="" width="18" height="18" />
            {label}
          </span>
          <span role="cell">
            <input
              id="weight-{row.stat}"
              type="number"
              step="any"
              bind:value={row.weight}
              aria-label="{label} weight"
            />
          </span>
          <span role="cell">
            <input
              type="number"
              step="1"
              value={row.min ?? ""}
              oninput={(e) => (row.min = optional(e))}
              aria-label="{label} minimum"
            />
          </span>
          <span role="cell">
            <input
              type="number"
              step="1"
              value={row.cap ?? ""}
              oninput={(e) => (row.cap = optional(e))}
              aria-label="{label} cap"
            />
          </span>
          <span role="cell">
            <button type="button" class="icon-btn" aria-label="Remove {label}" onclick={() => remove(i)}>
              <Icon name="x" size={16} />
            </button>
          </span>
          {#if row.min !== null && row.cap !== null && row.min > row.cap}
            <div class="warning" role="cell">Min is above cap.</div>
          {/if}
        </div>
      {/each}
    </div>
  {:else}
    <p class="empty">No stats.</p>
  {/if}

  <label class="add">
    <Icon name="plus" size={16} />
    <span class="visually-hidden">Add a stat</span>
    <select onchange={add} value="">
      <option value="" disabled>Add stat</option>
      {#each STAT_GROUPS as group (group.name)}
        <optgroup label={group.name}>
          {#each group.stats.filter((s) => !used.has(s)) as stat (stat)}
            <option value={stat}>{statLabel(stat)}</option>
          {/each}
        </optgroup>
      {/each}
    </select>
  </label>
</Card>

<style>
  .table {
    display: grid;
    grid-template-columns: minmax(150px, 1.6fr) minmax(90px, 1fr) minmax(70px, 0.8fr) minmax(70px, 0.8fr) 32px;
    gap: 6px 10px;
    align-items: center;
  }

  .row {
    display: contents;
  }

  .head span {
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--muted);
    text-transform: uppercase;
    letter-spacing: 0.03em;
    display: flex;
    align-items: center;
    gap: 2px;
  }

  .stat {
    display: flex;
    align-items: center;
    gap: 8px;
    font-weight: 500;
  }

  .row input {
    width: 100%;
  }

  .warning {
    grid-column: 1 / -1;
    color: var(--warn);
    font-size: 0.85rem;
    margin-top: -4px;
  }

  .empty {
    color: var(--muted);
    padding: 8px 0;
  }

  .add {
    margin-top: 14px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--muted);
  }

  .add select {
    min-width: 200px;
  }

  @media (max-width: 560px) {
    .table {
      grid-template-columns: 1fr 1fr 1fr 32px;
    }

    .stat {
      grid-column: 1 / -1;
      margin-top: 6px;
    }

    .head span:first-child {
      display: none;
    }
  }
</style>
