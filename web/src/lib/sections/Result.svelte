<script lang="ts">
  import Icon from "$lib/components/Icon.svelte";
  import ItemTile from "$lib/components/ItemTile.svelte";
  import Popover from "$lib/components/Popover.svelte";
  import StatList from "$lib/components/StatList.svelte";
  import { SLOT_ROWS, SLOTS } from "$lib/data/slots";
  import { CHARACTERISTIC_POINTS, formatStat, STAT_GROUPS, statIcon, statIndex, statLabel } from "$lib/data/stats";
  import type { Item, OptimiseResult } from "$lib/data/types";
  import { catalogue, toRef } from "$lib/state/catalogue.svelte";
  import { requestKey, runner } from "$lib/state/runner.svelte";
  import { store } from "$lib/state/store.svelte";
  import { toasts } from "$lib/state/toast.svelte";

  let build = $derived(store.active);
  let lang = $derived(store.settings.language);
  let saved = $derived(runner.results[build.id]);
  let live = $derived(runner.running && runner.buildId === build.id ? runner.live : undefined);
  let result: OptimiseResult | undefined = $derived(live ?? saved?.result);
  let previous = $derived(live ? saved?.result : saved?.previous);
  let stale = $derived(!live && saved && catalogue.ready && requestKey(build) !== saved.key);
  let spellNames = $derived(live ? build.spells.map((s) => s.name) : (saved?.spellNames ?? []));

  let rowsByStat = $derived(new Map(build.stats.map((r) => [r.stat, r])));

  let groups = $derived(
    result
      ? STAT_GROUPS.map((g) => ({
          name: g.name,
          stats: g.stats.filter((s) => result!.overallCharacteristics[s] !== 0 || rowsByStat.has(s)),
        })).filter((g) => g.stats.length > 0)
      : []
  );

  let unmetItems = $derived(
    result ? result.items.flatMap((item, slot) => (item && result!.unmetConditions?.[slot] ? [item] : [])) : []
  );

  function delta(stat: number) {
    if (!previous || !result) return 0;
    return result.overallCharacteristics[stat] - previous.overallCharacteristics[stat];
  }

  function isNew(slot: number) {
    if (!previous || !result) return false;
    return (result.items[slot]?.dofusId ?? null) !== (previous.items[slot]?.dofusId ?? null);
  }

  function isExcluded(item: Item) {
    return build.excluded.some((r) => catalogue.resolve(r)?.dofusId === item.dofusId);
  }

  function lockIn(item: Item, slot: number) {
    const before = $state.snapshot(build.slots[slot]);
    const target = build;
    build.slots[slot] = { item: toRef(item), locked: true };
    toasts.show(`${item.name[lang]} locked`, { undo: () => (target.slots[slot] = before) });
  }

  function exclude(item: Item) {
    if (isExcluded(item)) return;
    const target = build;
    const ref = toRef(item);
    build.excluded.push(ref);
    toasts.show(`${item.name[lang]} excluded`, {
      // Stored objects are proxies, so compare by name rather than identity.
      undo: () => {
        const i = target.excluded.findIndex((r) => r.name === ref.name);
        if (i >= 0) target.excluded.splice(i, 1);
      },
    });
  }

  function useAsEquipment() {
    if (!result) return;
    const before = $state.snapshot(build.slots);
    const target = build;
    build.slots = result.items.map((item, slot) => {
      if (!item) return before[slot]?.locked ? before[slot] : null;
      return { item: toRef(item), locked: before[slot]?.locked ?? false };
    });
    toasts.show("Copied to equipment", { undo: () => (target.slots = before) });
  }

  function timeAgo(ms: number) {
    const s = Math.round((Date.now() - ms) / 1000);
    if (s < 60) return "just now";
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    return new Date(ms).toLocaleDateString();
  }
</script>

<section class="result" aria-labelledby="result-title">
  {#if !result}
    <div class="empty">
      <h2 id="result-title">Result</h2>
      <p class="muted">{runner.running && runner.buildId === build.id ? "Running…" : "No result yet."}</p>
    </div>
  {:else}
    <header>
      <div>
        <h2 id="result-title">{live ? "Result (running)" : "Result"}</h2>
        <p class="muted small">
          Score <span class="num">{Math.round(result.score).toLocaleString()}</span>
          {#if previous && Math.round(result.score) !== Math.round(previous.score)}
            <span class:up={result.score > previous.score} class:down={result.score < previous.score}>
              ({result.score > previous.score ? "+" : ""}{Math.round(result.score - previous.score).toLocaleString()})
            </span>
          {/if}
          {#if saved && !live}· {timeAgo(saved.finishedAt)}{/if}
        </p>
      </div>
      {#if !live}
        <button type="button" class="btn small" onclick={useAsEquipment} title="Copy these items to your equipment, keeping lock states">
          Copy to equipment
        </button>
      {/if}
    </header>

    {#if stale}
      <div class="banner info">
        <Icon name="info" size={16} />
        <span>Build changed since this result.</span>
      </div>
    {/if}

    {#if !result.valid}
      <div class="banner warn" role="alert">
        <Icon name="alert" size={16} />
        <div>
          <strong>Invalid set</strong>
          <ul>
            {#each result.unmetMinimums ?? [] as stat (stat)}
              <li>
                {statLabel(stat)}: {result.overallCharacteristics[stat]} (min {rowsByStat.get(stat)?.min ?? "?"})
              </li>
            {/each}
            {#each unmetItems as item (item.dofusId)}
              <li>{item.name[lang]}: conditions not met</li>
            {/each}
          </ul>
        </div>
      </div>
    {/if}

    {#each SLOT_ROWS as row (row.name)}
      <div class="items">
        {#each row.slots as slot (slot)}
          {@const item = result.items[slot] ?? undefined}
          <ItemTile
            {item}
            placeholder={SLOTS[slot].label}
            placeholderIcon={SLOTS[slot].icon}
            badge={isNew(slot) ? "New" : undefined}
            warning={result.unmetConditions?.[slot] ? "Conditions not met" : undefined}
          >
            {#snippet actions()}
              {#if item && !live}
                {@const locked = build.slots[slot]?.locked && catalogue.resolve(build.slots[slot]?.item)?.dofusId === item.dofusId}
                <button
                  type="button"
                  class="icon-btn"
                  aria-pressed={!!locked}
                  disabled={!!locked}
                  aria-label="Lock {item.name[lang]} in equipment"
                  title={locked ? "Locked in equipment" : "Lock in equipment"}
                  onclick={() => lockIn(item, slot)}
                >
                  <Icon name="lock" size={16} />
                </button>
                <button
                  type="button"
                  class="icon-btn"
                  aria-label="Exclude {item.name[lang]}"
                  title={isExcluded(item) ? "Excluded" : "Exclude"}
                  disabled={isExcluded(item)}
                  onclick={() => exclude(item)}
                >
                  <Icon name="ban" size={16} />
                </button>
              {/if}
            {/snippet}
          </ItemTile>
        {/each}
      </div>
    {/each}

    <div class="columns">
      <div>
        <h3>Stats</h3>
        {#each groups as group (group.name)}
          <h4>{group.name}</h4>
          <ul class="stats">
            {#each group.stats as stat (stat)}
              {@const value = result.overallCharacteristics[stat]}
              {@const row = rowsByStat.get(stat)}
              {@const d = delta(stat)}
              {@const short = row?.min != null && value < row.min}
              <li class:short class:wanted={!!row}>
                <img src={statIcon(stat)} alt="" width="15" height="15" />
                <span class="num value">{formatStat(stat, value)}</span>
                {#if d !== 0}<span class="num delta" class:up={d > 0} class:down={d < 0}>{d > 0 ? "+" : ""}{d}</span>{/if}
                {#if row?.min != null}<span class="limit" class:bad={short}>min {row.min}</span>{/if}
                {#if row?.cap != null}<span class="limit">cap {row.cap}</span>{/if}
              </li>
            {/each}
          </ul>
        {/each}
      </div>

      <div>
        {#if build.considerCharacteristics && result.characteristics.some((p) => p > 0)}
          <h3>Characteristic points</h3>
          <table class="points">
            <thead>
              <tr><th scope="col">Stat</th><th scope="col">Points</th><th scope="col">Bonus</th></tr>
            </thead>
            <tbody>
              {#each CHARACTERISTIC_POINTS as cp, i (cp.stat)}
                {#if result.characteristics[i] > 0}
                  <tr>
                    <td><img src={statIcon(statIndex(cp.stat))} alt="" width="15" height="15" /> {cp.stat}</td>
                    <td class="num">{result.characteristics[i]}</td>
                    <td class="num">+{cp.gained(result.characteristics[i])}</td>
                  </tr>
                {/if}
              {/each}
            </tbody>
          </table>
        {/if}

        {#if result.damagingMoveAverageBaseDamage.length > 0}
          <h3>Average spell damage</h3>
          <ul class="list">
            {#each result.damagingMoveAverageBaseDamage as dmg, i (i)}
              {@const before = previous?.damagingMoveAverageBaseDamage[i]}
              <li>
                <span>{spellNames[i] || `Spell ${i + 1}`}</span>
                <span class="num">
                  {Math.round(dmg).toLocaleString()}
                  {#if before !== undefined && Math.round(dmg) !== Math.round(before)}
                    <span class="delta" class:up={dmg > before} class:down={dmg < before}>
                      {dmg > before ? "+" : ""}{Math.round(dmg - before)}
                    </span>
                  {/if}
                </span>
              </li>
            {/each}
          </ul>
          <p class="small muted">Average per cast including crits, before resistances.</p>
        {/if}

        {#if result.setBonuses.length > 0}
          <h3>Set bonuses</h3>
          <ul class="list">
            {#each result.setBonuses as bonus (bonus.name.en)}
              <li>
                <Popover>
                  <span class="set" tabindex="0" role="button">{bonus.name[lang]}</span>
                  {#snippet content()}
                    <strong>{bonus.name[lang]} · {bonus.numberOfItems} items</strong>
                    <StatList stats={bonus.characteristics} />
                  {/snippet}
                </Popover>
                <span class="muted">{bonus.numberOfItems} items</span>
              </li>
            {/each}
          </ul>
        {/if}
      </div>
    </div>
  {/if}
</section>

<style>
  .result {
    display: grid;
    gap: 14px;
  }

  .empty {
    border: 1px dashed var(--border-strong);
    border-radius: var(--radius);
    padding: 32px 20px;
    text-align: center;
    display: grid;
    gap: 8px;
  }

  header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
  }

  h2 {
    font-size: 1.15rem;
  }

  h3 {
    font-size: 0.95rem;
    margin: 4px 0 8px;
  }

  h3:not(:first-child) {
    margin-top: 18px;
  }

  h4 {
    font-size: 0.75rem;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--faint);
    margin: 10px 0 4px;
    font-weight: 600;
  }

  .small {
    font-size: 0.85rem;
  }

  .banner {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    padding: 10px 12px;
    border-radius: var(--radius-sm);
    font-size: 0.9rem;
  }

  .banner :global(svg) {
    flex-shrink: 0;
    margin-top: 2px;
  }

  .banner.info {
    background: rgb(121 180 255 / 0.1);
    border: 1px solid rgb(121 180 255 / 0.35);
  }

  .banner.warn {
    background: rgb(239 116 112 / 0.1);
    border: 1px solid rgb(239 116 112 / 0.4);
  }

  .banner ul {
    margin: 4px 0;
    padding-left: 18px;
  }

  .items {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
    gap: 6px;
  }

  .columns {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
    gap: 8px 28px;
    margin-top: 6px;
  }

  .stats {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 3px;
  }

  .stats li {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 0.92rem;
    color: var(--muted);
  }

  .stats li.wanted {
    color: var(--text);
    font-weight: 500;
  }

  .stats li.short .value {
    color: var(--bad);
  }

  .delta {
    font-size: 0.8rem;
    font-weight: 600;
  }

  .up {
    color: var(--good);
  }

  .down {
    color: var(--bad);
  }

  .limit {
    font-size: 0.75rem;
    padding: 0 6px;
    border-radius: 999px;
    border: 1px solid var(--border-strong);
    color: var(--muted);
    font-weight: 500;
  }

  .limit.bad {
    border-color: var(--bad);
    color: var(--bad);
  }

  .points {
    border-collapse: collapse;
    width: 100%;
    font-size: 0.92rem;
  }

  .points th {
    text-align: left;
    font-size: 0.75rem;
    text-transform: uppercase;
    color: var(--faint);
    font-weight: 600;
    padding: 2px 0;
  }

  .points td {
    padding: 3px 0;
  }

  .points td img {
    display: inline-block;
    vertical-align: -2px;
    margin-right: 4px;
  }

  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 4px;
    font-size: 0.92rem;
  }

  .list li {
    display: flex;
    justify-content: space-between;
    gap: 12px;
  }

  .set {
    border-bottom: 1px dotted var(--faint);
    cursor: help;
  }
</style>
