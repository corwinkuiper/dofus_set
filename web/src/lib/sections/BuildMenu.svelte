<script lang="ts">
  import Icon from "#lib/components/Icon.svelte";
  import { encodeBuild, exportable, sanitiseBuild } from "#lib/state/build.ts";
  import { store } from "#lib/state/store.svelte.ts";
  import { toasts } from "#lib/state/toast.svelte.ts";
  import { tick } from "svelte";

  let renaming = $state(false);
  let nameInput = $state<HTMLInputElement>();
  let draft = $state("");
  let menu = $state<HTMLElement>();
  let menuButton = $state<HTMLButtonElement>();
  let fileInput = $state<HTMLInputElement>();
  let menuPos = $state({ top: 0, right: 0 });

  async function startRename() {
    draft = store.active.name;
    renaming = true;
    await tick();
    nameInput?.select();
  }

  function finishRename(save: boolean) {
    if (!renaming) return;
    renaming = false;
    const name = draft.trim();
    if (save && name) store.active.name = name.slice(0, 80);
  }

  function closeMenu() {
    menu?.hidePopover();
  }

  function placeMenu() {
    if (!menuButton) return;
    const r = menuButton.getBoundingClientRect();
    menuPos = { top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) };
  }

  function remove() {
    closeMenu();
    const name = store.active.name;
    const undo = store.removeActive();
    toasts.show(`${name} deleted`, { undo });
  }

  async function share() {
    closeMenu();
    const code = await encodeBuild($state.snapshot(store.active));
    const url = `${location.origin}${location.pathname}#build=${code}`;
    try {
      await navigator.clipboard.writeText(url);
      toasts.show("Link copied");
    } catch {
      window.prompt("Share link", url);
    }
  }

  function exportFile() {
    closeMenu();
    const data = { format: "dofus-set-build", version: 1, build: exportable($state.snapshot(store.active)) };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${store.active.name.replace(/[^\w\- ]+/g, "").trim() || "build"}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function importFile(e: Event & { currentTarget: HTMLInputElement }) {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = "";
    if (!file) return;
    try {
      const raw = JSON.parse(await file.text());
      const build = sanitiseBuild(raw?.build ?? raw, false);
      build.name = store.uniqueName(build.name);
      store.add(build);
      toasts.show(`${build.name} imported`);
    } catch {
      toasts.show("Invalid build file", { tone: "error" });
    }
  }
</script>

<div class="builds">
  {#if renaming}
    <input
      bind:this={nameInput}
      bind:value={draft}
      class="rename"
      aria-label="Build name"
      maxlength="80"
      onkeydown={(e) => {
        if (e.key === "Enter") finishRename(true);
        if (e.key === "Escape") finishRename(false);
      }}
      onblur={() => finishRename(true)}
    />
  {:else}
    <label class="select">
      <span class="visually-hidden">Current build</span>
      <select value={store.activeId} onchange={(e) => store.select(e.currentTarget.value)}>
        {#each store.builds as b (b.id)}
          <option value={b.id}>{b.name}</option>
        {/each}
      </select>
    </label>
    <button type="button" class="icon-btn" aria-label="Rename build" title="Rename" onclick={startRename}>
      <Icon name="pencil" size={16} />
    </button>
  {/if}

  <button type="button" class="btn small" onclick={() => store.create()}>
    <Icon name="plus" size={16} /> New
  </button>

  <button
    type="button"
    class="btn small"
    bind:this={menuButton}
    popovertarget="build-menu"
    aria-haspopup="menu"
    aria-label="More build actions"
  >
    More <Icon name="chevron" size={14} />
  </button>

  <div
    id="build-menu"
    popover
    role="menu"
    bind:this={menu}
    class="menu"
    style:top="{menuPos.top}px"
    style:right="{menuPos.right}px"
    ontoggle={(e) => (e as ToggleEvent).newState === "open" && placeMenu()}
  >
    <button type="button" role="menuitem" onclick={() => (closeMenu(), store.duplicate())}>
      <Icon name="copy" size={16} /> Duplicate
    </button>
    <button type="button" role="menuitem" onclick={share}><Icon name="share" size={16} /> Share link</button>
    <button type="button" role="menuitem" onclick={exportFile}><Icon name="download" size={16} /> Export</button>
    <button type="button" role="menuitem" onclick={() => (closeMenu(), fileInput?.click())}>
      <Icon name="upload" size={16} /> Import
    </button>
    <hr />
    <button type="button" role="menuitem" class="danger" onclick={remove}><Icon name="trash" size={16} /> Delete</button>
  </div>

  <input bind:this={fileInput} type="file" accept="application/json,.json" hidden onchange={importFile} />
</div>

<style>
  .builds {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .select select,
  .rename {
    max-width: 220px;
    font-weight: 600;
  }

  .menu {
    position: fixed;
    inset: auto;
    margin: 0;
    padding: 6px;
    min-width: 200px;
    border-radius: var(--radius);
    border: 1px solid var(--border-strong);
    background: var(--surface-2);
    color: var(--text);
    box-shadow: var(--shadow);
  }

  .menu button {
    font: inherit;
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 8px 10px;
    border: none;
    border-radius: var(--radius-sm);
    background: none;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }

  .menu button:hover,
  .menu button:focus-visible {
    background: var(--surface-3);
  }

  .menu .danger {
    color: var(--bad);
  }

  hr {
    border: none;
    border-top: 1px solid var(--border);
    margin: 4px 0;
  }

  @media (max-width: 520px) {
    .select select {
      max-width: 130px;
    }
  }
</style>
