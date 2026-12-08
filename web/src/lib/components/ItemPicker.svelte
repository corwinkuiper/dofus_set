<script lang="ts">
  import { formatStat, statIcon } from "#lib/data/stats.ts";
  import type { Item } from "#lib/data/types.ts";
  import { catalogue } from "#lib/state/catalogue.svelte.ts";
  import { store } from "#lib/state/store.svelte.ts";
  import { tick } from "svelte";
  import Icon from "./Icon.svelte";

  let {
    open = $bindable(false),
    title,
    slot,
    maxLevel,
    multiple = false,
    isChosen,
    onpick,
  }: {
    open: boolean;
    title: string;
    /** Only show items that fit this slot. */
    slot?: number;
    maxLevel?: number;
    /** Keep the dialog open after a pick, for adding several items. */
    multiple?: boolean;
    isChosen?: (item: Item) => boolean;
    onpick: (item: Item) => void;
  } = $props();

  let dialog = $state<HTMLDialogElement>();
  let input = $state<HTMLInputElement>();
  let list = $state<HTMLElement>();
  let query = $state("");
  let withinLevel = $state(true);
  let active = $state(0);
  const listId = `picker-${Math.random().toString(36).slice(2, 9)}`;

  let results = $derived.by(() => {
    if (!catalogue.ready) return [];
    return catalogue.search(query, {
      slot,
      maxLevel: withinLevel ? maxLevel : undefined,
      language: store.settings.language,
      limit: 80,
    });
  });

  $effect(() => {
    if (open && dialog && !dialog.open) {
      query = "";
      active = 0;
      catalogue.load();
      dialog.showModal();
      tick().then(() => input?.focus());
    } else if (!open && dialog?.open) {
      dialog.close();
    }
  });

  $effect(() => {
    // Reset the highlight when the results change.
    void results;
    active = 0;
  });

  function pick(item: Item) {
    onpick(item);
    if (!multiple) open = false;
  }

  async function move(delta: number) {
    if (results.length === 0) return;
    active = (active + delta + results.length) % results.length;
    await tick();
    list?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      move(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      move(-1);
    } else if (e.key === "Enter" && results[active]) {
      e.preventDefault();
      pick(results[active]);
    }
  }

  function hideBroken(e: Event) {
    (e.currentTarget as HTMLImageElement).style.visibility = "hidden";
  }

  function topStats(item: Item) {
    return item.characteristics
      .flatMap((value, index) => (value !== 0 ? [{ index, value }] : []))
      .slice(0, 6);
  }
</script>

<dialog
  bind:this={dialog}
  onclose={() => (open = false)}
  onclick={(e) => e.target === dialog && (open = false)}
  aria-labelledby="{listId}-title"
>
  <div class="frame">
    <header>
      <h2 id="{listId}-title">{title}</h2>
      <button type="button" class="icon-btn" onclick={() => (open = false)} aria-label="Close">
        <Icon name="x" />
      </button>
    </header>

    <div class="controls">
      <label class="search">
        <Icon name="search" size={16} />
        <span class="visually-hidden">Search items</span>
        <input
          bind:this={input}
          bind:value={query}
          {onkeydown}
          type="search"
          placeholder="Search (English or French)"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={results[active] ? `${listId}-${active}` : undefined}
          autocomplete="off"
        />
      </label>
      {#if maxLevel !== undefined}
        <label class="chip">
          <input type="checkbox" bind:checked={withinLevel} />
          Max level {maxLevel}
        </label>
      {/if}
    </div>

    <div class="results" bind:this={list}>
      {#if catalogue.status === "error"}
        <p class="state">Failed to load items: {catalogue.error}</p>
      {:else if !catalogue.ready}
        <p class="state">{catalogue.step === "downloading" ? "Downloading item data…" : "Loading items…"}</p>
      {:else if results.length === 0}
        <p class="state">No matching items.</p>
      {:else}
        <ul id={listId} role="listbox" aria-label="Items">
          {#each results as item, i (item.id)}
            {@const chosen = isChosen?.(item) ?? false}
            <li
              id="{listId}-{i}"
              data-index={i}
              role="option"
              aria-selected={i === active}
              class:active={i === active}
              onclick={() => pick(item)}
              onpointermove={() => (active = i)}
              onkeydown={() => {}}
            >
              <img src={item.image} alt="" width="40" height="40" loading="lazy" onerror={hideBroken} />
              <div class="info">
                <span class="name">
                  {item.name[store.settings.language]}
                  {#if chosen}<span class="chosen"><Icon name="check" size={14} /> {multiple ? "Excluded" : "Current"}</span>{/if}
                </span>
                <span class="meta">Lv {item.level} · {item.typeName[store.settings.language]}{#if item.set}{" · "}{item.set.name[store.settings.language]}{/if}</span>
                <span class="stats">
                  {#each topStats(item) as s (s.index)}
                    <span class:neg={s.value < 0}><img src={statIcon(s.index)} alt="" width="12" height="12" />{formatStat(s.index, s.value)}</span>
                  {/each}
                </span>
              </div>
            </li>
          {/each}
        </ul>
      {/if}
    </div>

    <footer class="muted">
      <span><kbd>↑</kbd><kbd>↓</kbd> navigate <kbd>Enter</kbd> select <kbd>Esc</kbd> close</span>
      {#if multiple}<button type="button" class="btn" onclick={() => (open = false)}>Done</button>{/if}
    </footer>
  </div>
</dialog>

<style>
  dialog {
    padding: 0;
    border: 1px solid var(--border-strong);
    border-radius: 14px;
    background: var(--surface);
    color: var(--text);
    width: min(640px, calc(100vw - 24px));
    max-height: min(720px, calc(100vh - 48px));
    box-shadow: var(--shadow);
  }

  dialog::backdrop {
    background: rgb(5 7 12 / 0.65);
  }

  .frame {
    display: flex;
    flex-direction: column;
    max-height: min(720px, calc(100vh - 48px));
  }

  header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 14px 16px 8px;
  }

  h2 {
    font-size: 1.05rem;
  }

  .controls {
    display: flex;
    gap: 10px;
    align-items: center;
    flex-wrap: wrap;
    padding: 0 16px 12px;
    border-bottom: 1px solid var(--border);
  }

  .search {
    flex: 1 1 260px;
    display: flex;
    align-items: center;
    gap: 8px;
    padding-left: 10px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--bg);
    color: var(--muted);
  }

  .search:focus-within {
    border-color: var(--focus);
    box-shadow: 0 0 0 3px rgb(121 180 255 / 0.25);
  }

  .search input {
    flex: 1;
    border: none;
    background: none;
    box-shadow: none !important;
    padding: 9px 10px 9px 0;
  }

  .results {
    overflow-y: auto;
    flex: 1;
    min-height: 200px;
  }

  .state {
    padding: 32px 16px;
    text-align: center;
    color: var(--muted);
  }

  ul {
    list-style: none;
    margin: 0;
    padding: 6px;
  }

  li {
    display: flex;
    gap: 12px;
    align-items: center;
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    cursor: pointer;
  }

  li.active {
    background: var(--surface-3);
  }

  li > img {
    width: 40px;
    height: 40px;
    object-fit: contain;
    flex-shrink: 0;
  }

  .info {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .name {
    font-weight: 550;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .chosen {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-size: 0.78rem;
    color: var(--good);
    font-weight: 600;
  }

  .meta {
    font-size: 0.82rem;
    color: var(--muted);
  }

  .stats {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 12px;
    font-size: 0.8rem;
    color: var(--muted);
    margin-top: 2px;
  }

  .stats span {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .stats .neg {
    color: var(--bad);
  }

  footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    padding: 10px 16px;
    border-top: 1px solid var(--border);
    font-size: 0.82rem;
  }

  kbd {
    font: inherit;
    font-size: 0.78rem;
    padding: 0 5px;
    margin: 0 2px;
    border: 1px solid var(--border-strong);
    border-radius: 4px;
    background: var(--surface-2);
  }

  @media (pointer: coarse) {
    footer span {
      display: none;
    }
  }
</style>
