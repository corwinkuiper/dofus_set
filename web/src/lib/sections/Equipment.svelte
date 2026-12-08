<script lang="ts">
  import Card from "#lib/components/Card.svelte";
  import Icon from "#lib/components/Icon.svelte";
  import ItemPicker from "#lib/components/ItemPicker.svelte";
  import ItemTile from "#lib/components/ItemTile.svelte";
  import { SLOT_ROWS, SLOTS } from "#lib/data/slots.ts";
  import type { Item } from "#lib/data/types.ts";
  import { catalogue } from "#lib/state/catalogue.svelte.ts";
  import { store } from "#lib/state/store.svelte.ts";
  import { toasts } from "#lib/state/toast.svelte.ts";

  let build = $derived(store.active);

  /** For labels: the item's name, or something sensible before the data loads. */
  function nameOf(id: number) {
    return catalogue.get(id)?.name[store.settings.language] ?? (catalogue.ready ? "unknown item" : "item");
  }
  let pickerOpen = $state(false);
  let pickerSlot = $state(0);

  let filled = $derived(build.slots.filter((s) => s !== null).length);
  let allLocked = $derived(filled > 0 && build.slots.every((s) => s === null || s.locked));

  function choose(slot: number) {
    pickerSlot = slot;
    pickerOpen = true;
  }

  function pick(item: Item) {
    const current = build.slots[pickerSlot];
    build.slots[pickerSlot] = { item: item.id, locked: current?.locked ?? false };
  }

  function clear(slot: number) {
    const before = build.slots[slot];
    const target = build;
    build.slots[slot] = null;
    if (before) {
      toasts.show(`Removed ${nameOf(before.item)}`, { undo: () => (target.slots[slot] = before) });
    }
  }

  function clearAll() {
    const before = $state.snapshot(build.slots);
    const target = build;
    build.slots = build.slots.map(() => null);
    toasts.show("Equipment cleared", { undo: () => (target.slots = before) });
  }

  function setAllLocked(locked: boolean) {
    for (const s of build.slots) if (s) s.locked = locked;
  }
</script>

<Card
  title="Equipment"
  id="equipment"
  description="Locked items are kept. Unlocked items are a starting point and may be replaced."
>
  {#snippet actions()}
    {#if filled > 0}
      <button type="button" class="btn small" onclick={() => setAllLocked(!allLocked)}>
        <Icon name={allLocked ? "unlock" : "lock"} size={15} />
        {allLocked ? "Unlock all" : "Lock all"}
      </button>
      <button type="button" class="btn small ghost" onclick={clearAll}>Clear</button>
    {/if}
  {/snippet}

  {#each SLOT_ROWS as row (row.name)}
    <h3>{row.name}</h3>
    <div class="grid">
      {#each row.slots as slot (slot)}
        {@const entry = build.slots[slot]}
        {@const item = catalogue.get(entry?.item)}
        {@const def = SLOTS[slot]}
        {#if entry && !item && catalogue.ready}
          <ItemTile item={null} placeholder="Unknown item" placeholderIcon={def.icon} warning="No longer in the game">
            {#snippet actions()}
              <button type="button" class="icon-btn" aria-label="Remove {nameOf(entry.item)}" onclick={() => clear(slot)}>
                <Icon name="x" size={16} />
              </button>
            {/snippet}
          </ItemTile>
        {:else}
          <ItemTile
            {item}
            placeholder={entry ? nameOf(entry.item) : def.label}
            placeholderIcon={def.icon}
            highlight={entry?.locked}
            warning={item && item.level > build.level ? `Needs level ${item.level}` : undefined}
            onempty={() => choose(slot)}
          >
            {#snippet actions()}
              {#if entry}
                <button
                  type="button"
                  class="icon-btn"
                  aria-pressed={entry.locked}
                  aria-label="{entry.locked ? 'Unlock' : 'Lock'} {nameOf(entry.item)}"
                  title={entry.locked ? "Locked" : "Unlocked"}
                  onclick={() => (entry.locked = !entry.locked)}
                >
                  <Icon name={entry.locked ? "lock" : "unlock"} size={16} />
                </button>
                <button type="button" class="icon-btn" aria-label="Change {def.label}" title="Change" onclick={() => choose(slot)}>
                  <Icon name="search" size={16} />
                </button>
                <button type="button" class="icon-btn" aria-label="Remove {nameOf(entry.item)}" title="Remove" onclick={() => clear(slot)}>
                  <Icon name="x" size={16} />
                </button>
              {/if}
            {/snippet}
          </ItemTile>
        {/if}
      {/each}
    </div>
  {/each}
</Card>

<ItemPicker
  bind:open={pickerOpen}
  title="Choose {SLOTS[pickerSlot].label.toLowerCase()}"
  slot={pickerSlot}
  maxLevel={build.level}
  isChosen={(item) => build.slots[pickerSlot]?.item === item.id}
  onpick={pick}
/>

<style>
  h3 {
    font-size: 0.8rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--muted);
    margin: 4px 0 8px;
  }

  h3:not(:first-of-type) {
    margin-top: 16px;
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
    gap: 8px;
  }
</style>
