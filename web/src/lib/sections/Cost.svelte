<script lang="ts">
  import Card from "#lib/components/Card.svelte";
  import Hint from "#lib/components/Hint.svelte";
  import { resolve } from "$app/paths";
  import { catalogue } from "#lib/state/catalogue.svelte.ts";
  import { pricing } from "#lib/state/pricing.svelte.ts";
  import { store } from "#lib/state/store.svelte.ts";

  let build = $derived(store.active);

  // Work costs out as soon as they're wanted, so the counts below are real.
  $effect(() => {
    if (build.cost.enabled && pricing.status === "idle") void pricing.load();
  });

  const kamas = (n: number) => n.toLocaleString("en").replace(/,/g, " ");

  function setBudget(text: string) {
    const digits = text.replace(/[\s,. ]/g, "");
    if (digits === "") build.cost.budget = null;
    else if (/^\d+$/.test(digits)) build.cost.budget = Number(digits);
  }

  function setWeight(value: number) {
    build.cost.weight = Number.isFinite(value) && value > 0 ? value : 0;
  }
</script>

<Card title="Cost" id="cost">
  <div class="grid">
    <label class="option">
      <input type="checkbox" bind:checked={build.cost.enabled} />
      <span>
        Use item prices
        <span class="help">
          Uses your <a href={resolve("/prices")}>saved prices</a>, buying or crafting, whichever is cheaper. Equipped items
          are free. Items with no price are left out.
        </span>
      </span>
    </label>

    {#if build.cost.enabled}
      <p class="status small" aria-live="polite">
        {#if pricing.status === "loading"}
          <span class="muted">Loading prices…</span>
        {:else if pricing.status === "error"}
          <span class="bad">Couldn't load prices: {pricing.error}</span>
        {:else if pricing.status === "ready"}
          {#if pricing.saved === 0}
            <span class="warn">No prices saved yet: only equipped items can be used.</span>
          {:else}
            <span class="muted">{kamas(pricing.equipmentPriced)} of {kamas(catalogue.all().length)} items have a price.</span>
          {/if}
        {/if}
      </p>

      <div class="row">
        <div class="field">
          <label for="budget">
            Budget
            <Hint label="Budget help" text="Most to spend on items you don't have equipped." />
          </label>
          <div class="with-unit">
            <input
              id="budget"
              type="text"
              inputmode="numeric"
              placeholder="No limit"
              value={build.cost.budget === null ? "" : kamas(build.cost.budget)}
              onchange={(e) => setBudget(e.currentTarget.value)}
            />
            <span class="unit">kamas</span>
          </div>
        </div>

        <div class="field">
          <label for="price-weight">
            Price weight
            <Hint
              label="Price weight help"
              text="How much score an upgrade must add per million kamas to be worth buying. At 0, only the budget limits spending."
            />
          </label>
          <div class="with-unit">
            <input
              id="price-weight"
              type="number"
              min="0"
              step="any"
              value={build.cost.weight}
              onchange={(e) => setWeight(e.currentTarget.valueAsNumber)}
            />
            <span class="unit">per million kamas</span>
          </div>
        </div>
      </div>
    {/if}

    <div class="field">
      <span class="label">
        Stat rolls
        <Hint
          label="Stat rolls help"
          text="Bought and crafted items usually roll near the middle of each range. Best roll assumes perfect items."
        />
      </span>
      <div class="segmented" role="radiogroup" aria-label="Stat rolls">
        <label><input type="radio" name="rolls" value={false} bind:group={build.averageStats} /> Best roll</label>
        <label><input type="radio" name="rolls" value={true} bind:group={build.averageStats} /> Average roll</label>
      </div>
    </div>
  </div>
</Card>

<style>
  .grid {
    display: grid;
    gap: 16px;
  }

  .row {
    display: flex;
    flex-wrap: wrap;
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

  .with-unit {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .with-unit input {
    width: 150px;
  }

  .unit {
    color: var(--muted);
    font-size: 0.85rem;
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

  .help {
    display: block;
    font-size: 0.85rem;
    color: var(--muted);
    font-weight: 400;
  }

  .status {
    margin: 0;
  }

  .segmented {
    display: inline-flex;
    gap: 14px;
  }

  .segmented label {
    display: flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
  }

  .warn {
    color: var(--warn);
  }

  .bad {
    color: var(--bad);
  }
</style>
