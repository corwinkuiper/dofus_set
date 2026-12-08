<script lang="ts">
  import Card from "#lib/components/Card.svelte";
  import Icon from "#lib/components/Icon.svelte";
  import ItemPicker from "#lib/components/ItemPicker.svelte";
  import ItemTile from "#lib/components/ItemTile.svelte";
  import type { Item } from "#lib/data/types.ts";
  import { EXCLUDE_GROUPS } from "#lib/state/build.ts";
  import { catalogue } from "#lib/state/catalogue.svelte.ts";
  import { store } from "#lib/state/store.svelte.ts";
  import { toasts } from "#lib/state/toast.svelte.ts";

  let build = $derived(store.active);

  /** For labels: the item's name, or something sensible before the data loads. */
  function nameOf(id: number) {
    return catalogue.get(id)?.name[store.settings.language] ?? (catalogue.ready ? "unknown item" : "item");
  }
  let pickerOpen = $state(false);

  function indexOf(item: Item) {
    return build.excluded.indexOf(item.id);
  }

  function toggle(item: Item) {
    const i = indexOf(item);
    if (i >= 0) build.excluded.splice(i, 1);
    else build.excluded.push(item.id);
  }

  function remove(index: number) {
    const [id] = build.excluded.splice(index, 1);
    const target = build;
    toasts.show(`${nameOf(id)} no longer excluded`, {
      undo: () => target.excluded.splice(Math.min(index, target.excluded.length), 0, id),
    });
  }

  function clearAll() {
    const before = $state.snapshot(build.excluded);
    const target = build;
    build.excluded = [];
    toasts.show("Excluded items cleared", { undo: () => (target.excluded = before) });
  }
</script>

<Card title="Excluded items" id="excluded" description="Never used by the optimiser.">
  {#snippet actions()}
    {#if build.excluded.length > 0}
      <button type="button" class="btn small ghost" onclick={clearAll}>Clear</button>
    {/if}
    <button type="button" class="btn small" onclick={() => (pickerOpen = true)}>
      <Icon name="plus" size={16} /> Add items
    </button>
  {/snippet}

  <fieldset>
    <legend>Groups</legend>
    <div class="chips">
      {#each EXCLUDE_GROUPS as group (group.key)}
        <label class="chip">
          <input type="checkbox" bind:checked={build.excludeGroups[group.key]} />
          {group.label}
        </label>
      {/each}
    </div>
  </fieldset>

  {#if build.excluded.length === 0}
    <p class="empty">No items excluded.</p>
  {:else}
    <div class="grid">
      {#each build.excluded as id, i (id)}
        <ItemTile item={catalogue.get(id)} placeholder={catalogue.ready ? "Unknown item" : "Loading…"}>
          {#snippet actions()}
            <button type="button" class="icon-btn" aria-label="Stop excluding {nameOf(id)}" title="Remove" onclick={() => remove(i)}>
              <Icon name="x" size={16} />
            </button>
          {/snippet}
        </ItemTile>
      {/each}
    </div>
  {/if}
</Card>

<ItemPicker
  bind:open={pickerOpen}
  title="Exclude items"
  multiple
  isChosen={(item) => indexOf(item) >= 0}
  onpick={toggle}
/>

<style>
  fieldset {
    border: none;
    padding: 0;
    margin: 0 0 14px;
  }

  legend {
    font-weight: 550;
    margin-bottom: 8px;
    padding: 0;
  }

  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .empty {
    color: var(--muted);
    font-size: 0.9rem;
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
    gap: 8px;
  }
</style>
