<script lang="ts">
  // Matches chat lines like: "1 x [Gelano] (1,250,000 kamas)"
  const LINE = /(\d+)\s[x×]\s\[([^\]]+)\]\s\(([\d,.\s  ]+)\skamas\)/g;
  const EXAMPLE = "12:31 - You have bought 1 x [Gelano] (1,250,000 kamas).\n12:32 - You have bought 2 x [Ruby Dofus] (40,000 kamas).";

  let input = $state("");

  let purchases = $derived(
    [...input.matchAll(LINE)].map((m) => ({
      quantity: Number(m[1]),
      name: m[2],
      kamas: Number(m[3].replace(/[^\d]/g, "")),
    }))
  );

  let total = $derived(purchases.reduce((sum, p) => sum + p.kamas, 0));

  const fmt = (n: number) => n.toLocaleString("en").replace(/,/g, " ");
</script>

<svelte:head>
  <title>Item costs · Dofus Set Optimiser</title>
</svelte:head>

<div class="page">
  <h1>Item costs</h1>
  <p class="muted">
    Paste chat log lines from buying items to total their cost.
  </p>

  <label for="log" class="label">Chat log</label>
  <textarea id="log" bind:value={input} placeholder={EXAMPLE} spellcheck="false"></textarea>

  <div class="summary" aria-live="polite">
    {#if input.trim() === ""}
      <p class="muted">No purchases.</p>
    {:else if purchases.length === 0}
      <p class="warn">
        No purchases found. Expected format: <code>1 x [Item name] (1,250,000 kamas)</code>
      </p>
    {:else}
      <p class="total">
        <span class="muted">Total</span>
        <strong class="num">{fmt(total)} kamas</strong>
        <span class="muted">({purchases.length} purchase{purchases.length === 1 ? "" : "s"})</span>
      </p>
      <table>
        <thead>
          <tr><th scope="col">Item</th><th scope="col">Qty</th><th scope="col">Kamas</th></tr>
        </thead>
        <tbody>
          {#each purchases as p, i (i)}
            <tr><td>{p.name}</td><td class="num">{p.quantity}</td><td class="num">{fmt(p.kamas)}</td></tr>
          {/each}
        </tbody>
      </table>
    {/if}
  </div>
</div>

<style>
  .page {
    max-width: 760px;
    margin: 0 auto;
    display: grid;
    gap: 12px;
  }

  h1 {
    font-size: 1.5rem;
  }

  .label {
    font-weight: 550;
    margin-top: 8px;
  }

  textarea {
    min-height: 12rem;
    resize: vertical;
    font-family: ui-monospace, monospace;
    font-size: 0.88rem;
  }

  .summary {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 16px;
  }

  .total {
    display: flex;
    align-items: baseline;
    gap: 10px;
    flex-wrap: wrap;
    margin-bottom: 12px;
  }

  .total strong {
    font-size: 1.4rem;
    color: var(--accent);
  }

  .warn {
    color: var(--warn);
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.92rem;
  }

  th {
    text-align: left;
    font-size: 0.78rem;
    text-transform: uppercase;
    color: var(--faint);
    font-weight: 600;
  }

  th:not(:first-child),
  td:not(:first-child) {
    text-align: right;
  }

  td,
  th {
    padding: 5px 0;
    border-bottom: 1px solid var(--border);
  }
</style>
