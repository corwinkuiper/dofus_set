<script lang="ts">
  import { assetUrl } from "$lib/data/stats";
  import type { Item } from "$lib/data/types";
  import { store } from "$lib/state/store.svelte";
  import type { Snippet } from "svelte";
  import Icon from "./Icon.svelte";
  import Popover from "./Popover.svelte";
  import StatList from "./StatList.svelte";

  let {
    item,
    placeholder,
    placeholderIcon,
    warning,
    badge,
    highlight = false,
    actions,
    onempty,
  }: {
    item: Item | undefined | null;
    /** Shown when there is no item, e.g. the slot name. */
    placeholder?: string;
    placeholderIcon?: string;
    warning?: string;
    badge?: string;
    highlight?: boolean;
    actions?: Snippet;
    /** Makes the empty tile a button. */
    onempty?: () => void;
  } = $props();

  let lang = $derived(store.settings.language);
  // Some items in the data have no artwork; show the slot icon instead.
  let broken = $state(false);
  $effect(() => {
    void item?.imageUrl;
    broken = false;
  });
</script>

{#if item}
  <div class="tile" class:highlight class:warn={!!warning}>
    <Popover block wide>
      <div class="body">
        <img class="art" class:ghost={broken} src={broken ? placeholderIcon : assetUrl(item.imageUrl)} alt="" width="44" height="44" loading="lazy" onerror={() => (broken = true)} />
        <div class="text">
          <span class="name">{item.name[lang]}</span>
          <span class="meta">
            Lv {item.level} · {item.itemType}
            {#if badge}<span class="badge">{badge}</span>{/if}
          </span>
          {#if warning}
            <span class="warning"><Icon name="alert" size={13} /> {warning}</span>
          {/if}
        </div>
      </div>
      {#snippet content()}
        <div class="pop">
          <strong>{item.name[lang]}</strong>
          <span class="muted">
            Level {item.level} {item.itemType}{#if item.setName}{" · "}{item.setName[lang]}{/if}
          </span>
          <StatList stats={item.characteristics} />
        </div>
      {/snippet}
    </Popover>
    {#if actions}<div class="actions">{@render actions()}</div>{/if}
  </div>
{:else if onempty}
  <div class="tile empty">
    <button type="button" class="body empty-btn" onclick={onempty}>
      {#if placeholderIcon}<img class="art ghost" src={placeholderIcon} alt="" width="44" height="44" />{/if}
      <span class="text">
        <span class="name">{placeholder}</span>
        <span class="meta">Empty</span>
      </span>
    </button>
    {#if actions}<div class="actions">{@render actions()}</div>{/if}
  </div>
{:else}
  <div class="tile empty">
    <div class="body">
      {#if placeholderIcon}<img class="art ghost" src={placeholderIcon} alt="" width="44" height="44" />{/if}
      <span class="text">
        <span class="name">{placeholder}</span>
        <span class="meta">Empty</span>
      </span>
    </div>
    {#if actions}<div class="actions">{@render actions()}</div>{/if}
  </div>
{/if}

<style>
  .tile {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    padding: 6px;
    border-radius: var(--radius);
    border: 1px solid var(--border);
    background: var(--surface-2);
  }

  .tile.highlight {
    border-color: rgb(233 182 92 / 0.55);
  }

  .tile.warn {
    border-color: rgb(239 116 112 / 0.6);
  }

  .tile.empty {
    border-style: dashed;
    background: transparent;
  }

  .tile > :global(.anchor) {
    flex: 1;
    min-width: 0;
  }

  .body {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    flex: 1;
  }

  .empty-btn {
    font: inherit;
    color: inherit;
    text-align: left;
    background: none;
    border: none;
    padding: 0;
    cursor: pointer;
    border-radius: var(--radius-sm);
  }

  .empty-btn:hover .name {
    color: var(--accent);
  }

  .art {
    width: 44px;
    height: 44px;
    flex-shrink: 0;
    border-radius: var(--radius-sm);
    background: var(--bg);
    padding: 3px;
    object-fit: contain;
  }

  .art.ghost {
    opacity: 0.35;
  }

  .text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .name {
    font-weight: 550;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .meta,
  .warning {
    font-size: 0.82rem;
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .warning {
    color: var(--bad);
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .badge {
    margin-left: 4px;
    padding: 0 6px;
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--accent-ink);
    background: var(--accent);
  }

  .actions {
    display: flex;
    flex-shrink: 0;
  }

  .pop {
    display: grid;
    gap: 6px;
  }
</style>
