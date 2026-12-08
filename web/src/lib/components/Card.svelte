<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    title,
    description,
    id,
    actions,
    children,
  }: {
    title: string;
    description?: string;
    id?: string;
    actions?: Snippet;
    children: Snippet;
  } = $props();

  const headingId = `h-${Math.random().toString(36).slice(2, 9)}`;
</script>

<section class="card" {id} aria-labelledby={headingId}>
  <header>
    <div>
      <h2 id={headingId}>{title}</h2>
      {#if description}<p class="muted">{description}</p>{/if}
    </div>
    {#if actions}<div class="actions">{@render actions()}</div>{/if}
  </header>
  {@render children()}
</section>

<style>
  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 18px;
    scroll-margin-top: 72px;
  }

  header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
    margin-bottom: 14px;
  }

  h2 {
    font-size: 1.05rem;
  }

  header p {
    font-size: 0.9rem;
    margin-top: 2px;
    max-width: 62ch;
  }

  .actions {
    display: flex;
    gap: 6px;
    flex-shrink: 0;
  }

  @media (max-width: 560px) {
    header {
      flex-wrap: wrap;
    }
  }
</style>
