---
'gt-edge': minor
'gt-tanstack-start': minor
'@generaltranslation/compiler': minor
---

Serve spliced translations from server-rendered and static frameworks.

- `gt-edge` adds `gt-edge/tanstack-start` (`createTanStackStartProxy()`, which wraps TanStack Start's `fetch` and points a document rendered under a locale prefix at that locale's chunks, plus `localizeAssetUrl()`, `rewriteSsrAssetTags()` and `wrapHtmlResponse()`; it imports no Node.js built-in), `gt-edge/astro` (`createAstroMiddleware()`, which imports no Node.js built-in), `gt-edge/astro/integration` (the `gtEdgeAstro()` integration, which localizes prerendered pages in static mode and moves the headers outside `dist/client` in SSR mode, and `createAstroNodeMiddleware()`, which reads the build from disk), `gt-edge/gatsby` (`createGatsbyPlugin()`) and `gt-edge/vite` (`gtEdgeVite()` for `vite preview`, with `headersRoot` to move the headers out of the client build). `createSplitAssetStore()` reads chunks and headers from separate stores, as `createTanStackStartProxy({ headersStore })` does. Manifests gain `passthroughChunks`: chunks and JavaScript assets without translations, served unchanged under each locale's hash so relative URLs between localized chunks resolve.
- `gtTanstackStart()` passes `experimentalCompilerOptions.delivery` to the compiler and keeps every plugin the compiler returns. `{ mode: 'splice' }` defaults to `hashStrategy: 'locale'`, `documents: false` and `routing: 'path'`.
- With `delivery: { mode: 'splice' }`, `@generaltranslation/compiler` splices only the client environment of a Vite build, so a TanStack Start build's server bundle keeps looking translations up. With `hashStrategy: 'locale'` it lists untranslated chunks and JavaScript assets in `passthroughChunks` and makes client chunks load JavaScript relative to their own URL.
