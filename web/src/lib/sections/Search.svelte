<script lang="ts">
  import Card from "#lib/components/Card.svelte";
  import Hint from "#lib/components/Hint.svelte";
  import { DEFAULT_SETTINGS, store } from "#lib/state/store.svelte.ts";
  import { toasts } from "#lib/state/toast.svelte.ts";

  let settings = $derived(store.settings);

  const PRESETS = [
    { label: "Quick", iterations: 1_000_000, help: "1M iterations per run." },
    { label: "Normal", iterations: 10_000_000, help: "10M iterations per run." },
    { label: "Thorough", iterations: 50_000_000, help: "50M iterations per run." },
  ];

  let preset = $derived(PRESETS.find((p) => p.iterations === settings.iterations));

  function resetBuild() {
    const undo = store.resetActive();
    toasts.show(`${store.active.name} reset`, { undo });
  }
</script>

<Card title="Search" id="search">
  <div class="field">
    <span class="label" id="effort-label">Effort</span>
    <div class="segmented" role="radiogroup" aria-labelledby="effort-label">
      {#each PRESETS as p (p.label)}
        <label class:selected={preset === p}>
          <input type="radio" name="effort" checked={preset === p} onchange={() => (settings.iterations = p.iterations)} />
          {p.label}
        </label>
      {/each}
    </div>
    <p class="help">
      {preset?.help ?? `${settings.iterations.toLocaleString()} iterations per run.`} One run per CPU core; the best result is kept.
    </p>
  </div>

  <details>
    <summary>Advanced</summary>
    <div class="expert">
      <label>
        Iterations per run
        <input type="number" min="1000" step="1000000" bind:value={settings.iterations} />
      </label>
      <label>
        <span>
          Starting temperature
          <Hint label="Temperature help" text="Higher values accept worse sets more often early in a run." />
        </span>
        <input type="number" min="1" step="any" bind:value={settings.temperature} />
      </label>
      <button
        type="button"
        class="btn small"
        onclick={() => {
          settings.iterations = DEFAULT_SETTINGS.iterations;
          settings.temperature = DEFAULT_SETTINGS.temperature;
        }}>Restore defaults</button
      >
    </div>
  </details>

  <div class="danger">
    <div>
      <strong>Reset build</strong>
      <p class="help">Restore all settings on this page to their defaults.</p>
    </div>
    <button type="button" class="btn danger" onclick={resetBuild}>Reset</button>
  </div>
</Card>

<style>
  .field {
    display: grid;
    gap: 6px;
  }

  .label {
    font-weight: 550;
  }

  .help {
    font-size: 0.85rem;
    color: var(--muted);
  }

  .segmented {
    display: inline-flex;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    overflow: hidden;
    width: fit-content;
  }

  .segmented label {
    padding: 6px 14px;
    cursor: pointer;
    font-weight: 500;
    background: var(--surface-2);
  }

  .segmented label + label {
    border-left: 1px solid var(--border-strong);
  }

  .segmented label.selected {
    background: rgb(233 182 92 / 0.15);
    color: var(--accent);
  }

  .segmented label:has(input:focus-visible) {
    outline: 2px solid var(--focus);
    outline-offset: -2px;
  }

  .segmented input {
    position: absolute;
    opacity: 0;
    pointer-events: none;
  }

  details {
    margin-top: 16px;
  }

  summary {
    cursor: pointer;
    color: var(--muted);
    font-weight: 500;
  }

  .expert {
    display: flex;
    flex-wrap: wrap;
    gap: 12px 20px;
    align-items: flex-end;
    margin-top: 10px;
  }

  .expert label {
    display: grid;
    gap: 4px;
    font-size: 0.9rem;
  }

  .expert input {
    width: 170px;
  }

  .danger {
    margin-top: 20px;
    padding-top: 16px;
    border-top: 1px solid var(--border);
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 16px;
    flex-wrap: wrap;
  }
</style>
