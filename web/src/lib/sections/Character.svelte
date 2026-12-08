<script lang="ts">
  import Card from "#lib/components/Card.svelte";
  import Hint from "#lib/components/Hint.svelte";
  import { statIcon, statIndex } from "#lib/data/stats.ts";
  import { store } from "#lib/state/store.svelte.ts";

  let build = $derived(store.active);

  const exos = [
    { key: "ap", label: "AP exo", stat: statIndex("AP") },
    { key: "mp", label: "MP exo", stat: statIndex("MP") },
    { key: "range", label: "Range exo", stat: statIndex("Range") },
  ] as const;

  function setLevel(value: number) {
    if (Number.isFinite(value)) build.level = Math.round(Math.min(200, Math.max(1, value)));
  }
</script>

<Card title="Character" id="character">
  <div class="grid">
    <div class="field">
      <label for="level">Level</label>
      <div class="level">
        <input
          id="level"
          type="number"
          min="1"
          max="200"
          value={build.level}
          onchange={(e) => setLevel(e.currentTarget.valueAsNumber)}
        />
        <input
          type="range"
          min="1"
          max="200"
          aria-label="Level slider"
          value={build.level}
          oninput={(e) => setLevel(e.currentTarget.valueAsNumber)}
        />
      </div>
      <p class="help">Items above this level are excluded. {(build.level - 1) * 5} characteristic points.</p>
    </div>

    <div class="field">
      <span class="label">
        Exos
        <Hint label="Exos help" text="Adds 1 to the stat. AP, MP and Range are still capped at 12, 6 and 6." />
      </span>
      <div class="chips">
        {#each exos as exo (exo.key)}
          <label class="chip">
            <input type="checkbox" bind:checked={build.exos[exo.key]} />
            <img src={statIcon(exo.stat)} alt="" />
            {exo.label}
          </label>
        {/each}
      </div>
    </div>

    <div class="field">
      <span class="label">Options</span>
      <div class="options">
        <label class="option">
          <input type="checkbox" bind:checked={build.considerCharacteristics} />
          <span>
            Spend characteristic points
            <span class="help">Optimise characteristic points as well as items.</span>
          </span>
        </label>
        <label class="option">
          <input type="checkbox" bind:checked={build.multiElement} />
          <span>
            Multi-element
            <span class="help">Only the lowest weighted element, and the lowest spell damage, count towards the score.</span>
          </span>
        </label>
      </div>
    </div>
  </div>
</Card>

<style>
  .grid {
    display: grid;
    gap: 18px;
  }

  .field {
    display: grid;
    gap: 6px;
  }

  label[for],
  .label {
    font-weight: 550;
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .level {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .level input[type="number"] {
    width: 80px;
  }

  .level input[type="range"] {
    flex: 1;
    accent-color: var(--accent);
    max-width: 360px;
  }

  .help {
    display: block;
    font-size: 0.85rem;
    color: var(--muted);
    font-weight: 400;
  }

  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .options {
    display: grid;
    gap: 10px;
  }

  .option {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    cursor: pointer;
  }

  .option input {
    margin-top: 3px;
  }
</style>
