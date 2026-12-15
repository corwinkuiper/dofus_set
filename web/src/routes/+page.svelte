<script lang="ts">
  import BuildMenu from "#lib/sections/BuildMenu.svelte";
  import Character from "#lib/sections/Character.svelte";
  import Cost from "#lib/sections/Cost.svelte";
  import Equipment from "#lib/sections/Equipment.svelte";
  import Exclusions from "#lib/sections/Exclusions.svelte";
  import Result from "#lib/sections/Result.svelte";
  import RunBar from "#lib/sections/RunBar.svelte";
  import Search from "#lib/sections/Search.svelte";
  import Spells from "#lib/sections/Spells.svelte";
  import Stats from "#lib/sections/Stats.svelte";
  import { decodeBuild } from "#lib/state/build.ts";
  import { catalogue } from "#lib/state/catalogue.svelte.ts";
  import { runner } from "#lib/state/runner.svelte.ts";
  import { store } from "#lib/state/store.svelte.ts";
  import { toasts } from "#lib/state/toast.svelte.ts";
  import { onMount } from "svelte";

  let resultEl = $state<HTMLElement>();

  onMount(() => {
    catalogue.load();
    const match = location.hash.match(/^#build=(.+)$/);
    if (match) {
      history.replaceState(null, "", location.pathname + location.search);
      decodeBuild(match[1])
        .then((b) => {
          b.name = store.uniqueName(b.name);
          store.add(b);
          toasts.show(`${b.name} added`);
        })
        .catch(() => toasts.show("Invalid share link", { tone: "error" }));
    }
  });

  // On small screens the result sits below the form, so bring it into view
  // when a run finishes.
  let wasRunning = false;
  $effect(() => {
    const running = runner.running;
    if (wasRunning && !running && resultEl && window.matchMedia("(max-width: 1023px)").matches) {
      resultEl.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    wasRunning = running;
  });
</script>

<svelte:head>
  <title>{store.active.name} · Dofus Set Optimiser</title>
</svelte:head>

<div class="layout">
  <div class="form">
    <div class="build-bar">
      <BuildMenu />
    </div>
    <Character />
    <Stats />
    <Spells />
    <Equipment />
    <Cost />
    <Exclusions />
    <Search />
  </div>

  <aside class="side" aria-label="Optimise">
    <div class="run card">
      <RunBar />
    </div>
    <div class="card" bind:this={resultEl}>
      <Result />
    </div>
  </aside>
</div>

{#if catalogue.status === "error"}
  <p class="load-error" role="alert">
    Failed to load items: {catalogue.error}
    <button class="btn" onclick={() => catalogue.load()}>Retry</button>
  </p>
{/if}

<style>
  .layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(420px, 0.95fr);
    gap: 20px;
    align-items: start;
  }

  .form {
    display: grid;
    gap: 16px;
    min-width: 0;
  }

  .build-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  .side {
    position: sticky;
    top: 68px;
    max-height: calc(100vh - 84px);
    overflow-y: auto;
    display: grid;
    gap: 12px;
    align-content: start;
    scrollbar-gutter: stable;
  }

  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 16px;
    scroll-margin-top: 72px;
  }

  .load-error {
    margin-top: 16px;
    color: var(--bad);
  }

  @media (max-width: 1023px) {
    .layout {
      grid-template-columns: minmax(0, 1fr);
    }

    .side {
      position: static;
      max-height: none;
      overflow: visible;
    }

    /* Keep the run button in reach while editing. */
    .run {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 15;
      border-radius: 0;
      border-width: 1px 0 0;
      padding: 10px 12px;
      box-shadow: 0 -8px 24px rgb(0 0 0 / 0.35);
    }

    .layout {
      padding-bottom: 110px;
    }
  }
</style>
