<script lang="ts">
  import { toasts } from "#lib/state/toast.svelte.ts";
  import Icon from "./Icon.svelte";
</script>

<div class="region" role="status" aria-live="polite">
  {#each toasts.list as toast (toast.id)}
    <div class="toast" class:error={toast.tone === "error"}>
      <span>{toast.message}</span>
      {#if toast.undo}
        <button
          type="button"
          class="btn small"
          onclick={() => {
            toast.undo?.();
            toasts.dismiss(toast.id);
          }}>Undo</button
        >
      {/if}
      <button type="button" class="icon-btn" aria-label="Dismiss" onclick={() => toasts.dismiss(toast.id)}>
        <Icon name="x" size={16} />
      </button>
    </div>
  {/each}
</div>

<style>
  .region {
    position: fixed;
    left: 50%;
    bottom: 20px;
    transform: translateX(-50%);
    z-index: 60;
    display: grid;
    gap: 8px;
    width: max-content;
    max-width: calc(100vw - 24px);
  }

  @media (max-width: 1023px) {
    /* Clear the run bar pinned to the bottom of the screen. */
    .region {
      bottom: 110px;
    }
  }

  .toast {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 8px 8px 8px 16px;
    border-radius: var(--radius);
    background: var(--surface-3);
    border: 1px solid var(--border-strong);
    box-shadow: var(--shadow);
  }

  .toast.error {
    border-color: var(--bad);
  }
</style>
