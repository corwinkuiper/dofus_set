<script lang="ts">
  import Card from "#lib/components/Card.svelte";
  import Hint from "#lib/components/Hint.svelte";
  import Icon from "#lib/components/Icon.svelte";
  import { ELEMENTS } from "#lib/data/stats.ts";
  import { newId, newSpell, type Spell } from "#lib/state/build.ts";
  import { store } from "#lib/state/store.svelte.ts";
  import { toasts } from "#lib/state/toast.svelte.ts";

  let build = $derived(store.active);

  function add() {
    const spell = newSpell(`Spell ${build.spells.length + 1}`);
    build.spells.push(spell);
    requestAnimationFrame(() => {
      const el = document.getElementById(`spell-name-${spell.id}`) as HTMLInputElement | null;
      el?.focus();
      el?.select();
    });
  }

  function duplicate(index: number) {
    const copy: Spell = { ...$state.snapshot(build.spells[index]), id: newId() };
    copy.name = `${copy.name} (copy)`;
    build.spells.splice(index + 1, 0, copy);
  }

  function remove(index: number) {
    const [spell] = build.spells.splice(index, 1);
    const target = build;
    toasts.show(`Removed ${spell.name || "spell"}`, {
      undo: () => target.spells.splice(Math.min(index, target.spells.length), 0, spell),
    });
  }
</script>

<Card
  title="Spells"
  id="spells"
  description="Optional. Average damage × weight is added to the score."
>
  {#snippet actions()}
    {#if build.spells.length > 0}
      <button type="button" class="btn small" onclick={add}><Icon name="plus" size={16} /> Add spell</button>
    {/if}
  {/snippet}

  {#if build.spells.length === 0}
    <div class="empty">
      <button type="button" class="btn" onclick={add}><Icon name="plus" size={16} /> Add spell</button>
    </div>
  {:else}
    <div class="list">
      {#each build.spells as spell, i (spell.id)}
        <article class="spell" aria-label={spell.name || `Spell ${i + 1}`}>
          <div class="top">
            <input
              id="spell-name-{spell.id}"
              class="name"
              type="text"
              bind:value={spell.name}
              placeholder="Spell name"
              aria-label="Spell name"
            />
            <button type="button" class="icon-btn" aria-label="Duplicate {spell.name}" title="Duplicate" onclick={() => duplicate(i)}>
              <Icon name="copy" size={16} />
            </button>
            <button type="button" class="icon-btn" aria-label="Remove {spell.name}" title="Remove" onclick={() => remove(i)}>
              <Icon name="trash" size={16} />
            </button>
          </div>

          <table>
            <caption class="visually-hidden">Base damage of {spell.name} by element</caption>
            <thead>
              <tr>
                <th scope="col">
                  <span class="visually-hidden">Hit</span>
                  <Hint label="Base damage help" text="(min + max) / 2 from the spell description." />
                </th>
                {#each ELEMENTS as el (el.name)}
                  <th scope="col"><img src={el.icon} alt="" width="15" height="15" /><span>{el.name}</span></th>
                {/each}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Normal</th>
                {#each ELEMENTS as el, e (el.name)}
                  <td><input type="number" step="any" min="0" bind:value={spell.normal[e]} aria-label="{el.name} normal damage" /></td>
                {/each}
              </tr>
              <tr>
                <th scope="row">Critical</th>
                {#each ELEMENTS as el, e (el.name)}
                  <td><input type="number" step="any" min="0" bind:value={spell.crit[e]} aria-label="{el.name} critical damage" /></td>
                {/each}
              </tr>
            </tbody>
          </table>

          <div class="bottom">
            <label>
              Base crit chance
              <span class="suffix"><input type="number" min="0" max="100" step="1" bind:value={spell.critChance} />%</span>
            </label>
            <label class="check">
              <input type="checkbox" bind:checked={spell.critModifiable} />
              Crit chance affected by gear
            </label>
            <label>
              Weight
              <Hint label="Spell weight help" text="Score per point of average damage." />
              <input type="number" step="any" bind:value={spell.weight} class="weight" />
            </label>
          </div>
        </article>
      {/each}
    </div>
  {/if}
</Card>

<style>
  .empty {
    display: grid;
    gap: 12px;
    justify-items: start;
    color: var(--muted);
  }

  .list {
    display: grid;
    gap: 12px;
  }

  .spell {
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface-2);
    padding: 12px;
    display: grid;
    gap: 10px;
  }

  .top {
    display: flex;
    gap: 4px;
    align-items: center;
  }

  .name {
    flex: 1;
    font-weight: 600;
    background: transparent;
    border-color: transparent;
    padding-left: 4px;
  }

  .name:hover {
    border-color: var(--border-strong);
  }

  table {
    border-collapse: collapse;
    width: 100%;
    table-layout: fixed;
  }

  th {
    font-weight: 500;
    font-size: 0.82rem;
    color: var(--muted);
    text-align: left;
    padding: 2px 4px;
  }

  thead th {
    text-align: center;
  }

  thead th:first-child {
    width: 74px;
    text-align: left;
  }

  thead img {
    display: inline-block;
    vertical-align: -3px;
    margin-right: 4px;
  }

  td {
    padding: 2px 3px;
  }

  td input {
    width: 100%;
    text-align: center;
  }

  .bottom {
    display: flex;
    flex-wrap: wrap;
    gap: 10px 20px;
    align-items: center;
    font-size: 0.9rem;
  }

  .bottom label {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .suffix {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .suffix input {
    width: 64px;
  }

  .weight {
    width: 72px;
  }

  @media (max-width: 560px) {
    thead th span {
      display: none;
    }

    thead img {
      margin: 0 auto;
      display: block;
    }
  }
</style>
