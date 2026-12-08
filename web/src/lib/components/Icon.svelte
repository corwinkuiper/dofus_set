<script lang="ts" module>
  // Outline icons drawn on a 24px grid (Tabler style).
  const PATHS = {
    lock: "M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5zM12 15v2",
    unlock: "M7 11V8a5 5 0 0 1 9.6-2M5 11h14v10H5zM12 15v2",
    x: "M18 6 6 18M6 6l12 12",
    plus: "M12 5v14M5 12h14",
    search: "M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-6-6",
    trash: "M4 7h16M10 11v6M14 11v6M5 7l1 13h12l1-13M9 7V4h6v3",
    copy: "M8 8h12v12H8zM16 8V4H4v12h4",
    ban: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM5.7 5.7l12.6 12.6",
    info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 8h.01",
    check: "M5 12l5 5L20 7",
    alert: "M12 9v4M12 17h.01M10.3 3.9 2 18a2 2 0 0 0 1.7 3h16.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
    chevron: "M6 9l6 6 6-6",
    share: "M8.6 13.5l6.8 4M15.4 6.5l-6.8 4M6 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM18 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM18 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
    download: "M4 17v3h16v-3M7 11l5 5 5-5M12 4v12",
    upload: "M4 17v3h16v-3M7 9l5-5 5 5M12 4v12",
    pencil: "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4",
    play: "M7 4v16l13-8z",
    stop: "M6 6h12v12H6z",
    arrowDown: "M12 5v14M6 13l6 6 6-6",
    reset: "M4 4v5h5M5.1 15a8 8 0 1 0 1.4-8.4L4 9",
    pin: "M15 4.5l-4 4-4 1.5-1.5 1.5 7 7 1.5-1.5 1.5-4 4-4M9 15l-4.5 4.5M14.5 4l5.5 5.5",
  } as const;

  export type IconName = keyof typeof PATHS;
</script>

<script lang="ts">
  let { name, size = 18 }: { name: IconName; size?: number } = $props();
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="2"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
  focusable="false"
>
  <path d={PATHS[name]} />
</svg>
