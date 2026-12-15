<script lang="ts">
  import "../app.css";
  import { page } from "$app/state";
  import { resolve } from "$app/paths";
  import Toasts from "#lib/components/Toasts.svelte";
  import { catalogue } from "#lib/state/catalogue.svelte.ts";
  import { store } from "#lib/state/store.svelte.ts";

  let { children } = $props();

  const links = [
    { href: resolve("/"), label: "Set optimiser" },
    { href: resolve("/cost"), label: "Item costs" },
    { href: resolve("/prices"), label: "Prices" },
  ];
</script>

<a class="skip" href="#main">Skip to content</a>

<header class="top">
  <div class="inner">
    <a class="brand" href={resolve("/")}>Dofus Set Optimiser</a>
    <nav aria-label="Main">
      {#each links as link (link.href)}
        <a href={link.href} aria-current={page.url.pathname === link.href ? "page" : undefined}>{link.label}</a>
      {/each}
    </nav>
    <label class="lang">
      <span class="visually-hidden">Item name language</span>
      <select bind:value={store.settings.language} title="Item name language">
        <option value="en">English</option>
        <option value="fr">Français</option>
      </select>
    </label>
  </div>
</header>

<main id="main">
  {@render children()}
</main>

<footer class="bottom">
  <div class="inner">
    <span>
      Item data from <a href="https://dofusdu.de" target="_blank" rel="noreferrer">dofusdu.de</a>{#if catalogue.version}, game version {catalogue.version}{#if catalogue.offline}{" "}(saved copy: dofusdu.de is unreachable){/if}{/if}.
    </span>
  </div>
</footer>

<Toasts />

<style>
  .bottom {
    color: var(--muted);
    font-size: 0.8125rem;
  }

  .bottom .inner {
    padding-block: 16px 24px;
  }

  .skip {
    position: absolute;
    left: -9999px;
    top: 8px;
    z-index: 100;
    padding: 8px 12px;
    background: var(--surface-3);
    border-radius: var(--radius-sm);
  }

  .skip:focus {
    left: 8px;
  }

  .top {
    position: sticky;
    top: 0;
    z-index: 20;
    background: rgb(17 20 27 / 0.92);
    backdrop-filter: blur(8px);
    border-bottom: 1px solid var(--border);
  }

  .inner {
    max-width: 1440px;
    margin: 0 auto;
    padding: 10px 20px;
    display: flex;
    align-items: center;
    gap: 24px;
  }

  .brand {
    font-weight: 700;
    color: var(--text);
    text-decoration: none;
    white-space: nowrap;
  }

  nav {
    display: flex;
    gap: 4px;
    flex: 1;
  }

  nav a {
    color: var(--muted);
    text-decoration: none;
    padding: 6px 10px;
    border-radius: var(--radius-sm);
    font-weight: 500;
    white-space: nowrap;
  }

  nav a:hover {
    color: var(--text);
    background: var(--surface-2);
  }

  nav a[aria-current="page"] {
    color: var(--text);
    background: var(--surface-2);
  }

  main {
    max-width: 1440px;
    margin: 0 auto;
    padding: 20px;
  }

  @media (max-width: 640px) {
    .inner {
      gap: 10px;
      padding: 8px 12px;
      flex-wrap: wrap;
    }

    .brand {
      flex: 1;
    }

    nav {
      order: 3;
      flex-basis: 100%;
    }

    main {
      padding: 12px;
    }
  }
</style>
