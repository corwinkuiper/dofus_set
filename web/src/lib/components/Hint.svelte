<script lang="ts">
  import Icon from "./Icon.svelte";
  import Popover from "./Popover.svelte";

  let { text, label = "Help" }: { text: string; label?: string } = $props();
</script>

<Popover>
  <button type="button" class="hint" aria-label={label}><Icon name="info" size={15} /></button>
  {#snippet content()}
    <p>{text}</p>
  {/snippet}
</Popover>

<style>
  .hint {
    display: inline-grid;
    place-items: center;
    padding: 2px;
    border: none;
    background: none;
    color: var(--faint);
    cursor: help;
    border-radius: 50%;
    vertical-align: middle;
  }

  .hint:hover,
  .hint:focus-visible {
    color: var(--text);
  }
</style>
