<script lang="ts">
  import Icon from "#lib/components/Icon.svelte";
  import { runner } from "#lib/state/runner.svelte.ts";
  import { store } from "#lib/state/store.svelte.ts";

  let build = $derived(store.active);
  let runningHere = $derived(runner.running && runner.buildId === build.id);
  let runningElsewhere = $derived(runner.running && runner.buildId !== build.id);
  let nothingToAimFor = $derived(
    build.stats.every((r) => !r.weight && r.min === null) && build.spells.every((s) => !s.weight)
  );

  function seconds(ms: number) {
    const s = Math.floor(ms / 1000);
    return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
  }

  function onclick() {
    if (runner.running) runner.stop();
    else runner.start(build, store.settings);
  }
</script>

<div class="bar">
  <div class="main">
    <button
      type="button"
      class="btn run"
      class:primary={!runner.running}
      class:stop={runner.running}
      disabled={!runner.running && nothingToAimFor}
      {onclick}
    >
      <Icon name={runner.running ? "stop" : "play"} size={16} />
      {runner.running ? "Stop" : "Optimise"}
    </button>

    <label class="keep">
      <input type="checkbox" bind:checked={store.settings.keepSearching} />
      Run continuously
    </label>
  </div>

  {#if runner.running}
    <div class="status" aria-live="polite">
      <div
        class="progress"
        role="progressbar"
        aria-label="Search progress"
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow={Math.round(runner.progress * 100)}
      >
        <div class="fill" style:width="{runner.progress * 100}%"></div>
      </div>
      <span class="muted num">
        {#if runningElsewhere}
          Running another build ·
        {/if}
        {Math.round(runner.progress * 100)}%{#if store.settings.keepSearching}{" "}· round {runner.round}{/if}
        · {seconds(runner.elapsed)}
        {#if runningHere && runner.live}· best {Math.round(runner.live.score).toLocaleString()}{/if}
      </span>
    </div>
  {:else if nothingToAimFor}
    <p class="muted small">Set a weight on at least one stat or spell.</p>
  {:else if runner.error}
    <p class="error small" role="alert"><Icon name="alert" size={15} /> {runner.error}</p>
  {/if}
</div>

<style>
  .bar {
    display: grid;
    gap: 10px;
  }

  .main {
    display: flex;
    align-items: center;
    gap: 16px;
    flex-wrap: wrap;
  }

  .run {
    font-size: 1rem;
    padding: 10px 20px;
    min-width: 170px;
  }

  .run.stop {
    border-color: var(--bad);
    color: var(--bad);
  }

  .keep {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--muted);
    font-size: 0.9rem;
    cursor: pointer;
  }

  .status {
    display: grid;
    gap: 6px;
  }

  .progress {
    height: 6px;
    border-radius: 999px;
    background: var(--surface-3);
    overflow: hidden;
  }

  .fill {
    height: 100%;
    background: var(--accent);
    transition: width 0.2s linear;
  }

  .small {
    font-size: 0.88rem;
  }

  .error {
    color: var(--bad);
    display: flex;
    gap: 6px;
    align-items: center;
  }
</style>
