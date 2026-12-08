// Everything runs in the browser (the optimiser is WebAssembly in workers),
// so pages are served as a static shell.
export const prerender = true;
export const ssr = false;
