<script lang="ts">
  import type { Snippet } from "svelte";
  import { tick } from "svelte";

  // Shows `content` next to its anchor on hover, on keyboard focus, and on tap
  // (touch screens have no hover). Positioned against the viewport so it is
  // never clipped by scrolling containers.
  let {
    children,
    content,
    wide = false,
    block = false,
  }: { children: Snippet; content: Snippet; wide?: boolean; block?: boolean } = $props();

  let anchor = $state<HTMLElement>();
  let panel = $state<HTMLElement>();
  let open = $state(false);
  let pos = $state({ top: 0, left: 0 });
  const id = `pop-${Math.random().toString(36).slice(2, 9)}`;

  async function show() {
    open = true;
    await tick();
    place();
  }

  function hide() {
    open = false;
  }

  function place() {
    if (!anchor || !panel) return;
    const a = anchor.getBoundingClientRect();
    const p = panel.getBoundingClientRect();
    const margin = 8;
    let top = a.bottom + margin;
    if (top + p.height > window.innerHeight - margin && a.top - p.height - margin > margin) {
      top = a.top - p.height - margin;
    }
    let left = a.left + a.width / 2 - p.width / 2;
    left = Math.max(margin, Math.min(left, window.innerWidth - p.width - margin));
    pos = { top: Math.max(margin, top), left };
  }

  function onpointerdown(e: PointerEvent) {
    if (e.pointerType === "touch") {
      // Let buttons inside the anchor do their own thing.
      if ((e.target as HTMLElement).closest("button, a, input")) return;
      open ? hide() : show();
    }
  }
</script>

<svelte:window onscroll={() => open && place()} onresize={() => open && place()} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="anchor"
  class:block
  bind:this={anchor}
  onpointerenter={(e) => e.pointerType === "mouse" && show()}
  onpointerleave={(e) => e.pointerType === "mouse" && hide()}
  onfocusin={show}
  onfocusout={hide}
  {onpointerdown}
  onkeydown={(e) => e.key === "Escape" && hide()}
  aria-describedby={open ? id : undefined}
>
  {@render children()}
</div>

{#if open}
  <div
    class="panel"
    class:wide
    role="tooltip"
    {id}
    bind:this={panel}
    style:top="{pos.top}px"
    style:left="{pos.left}px"
  >
    {@render content()}
  </div>
{/if}

<style>
  .anchor {
    display: inline-flex;
    vertical-align: middle;
  }

  .anchor.block {
    display: block;
  }

  .panel {
    position: fixed;
    z-index: 50;
    max-width: min(320px, calc(100vw - 16px));
    padding: 10px 12px;
    border-radius: var(--radius);
    border: 1px solid var(--border-strong);
    background: var(--surface-2);
    box-shadow: var(--shadow);
    pointer-events: none;
    font-size: 0.9rem;
  }

  .panel.wide {
    max-width: min(460px, calc(100vw - 16px));
  }
</style>
