---
'gt-edge': minor
'gt-tanstack-start': minor
'@generaltranslation/compiler': minor
---

Serve spliced translations from server-rendered and static frameworks.

- `gt-edge` adds `gt-edge/tanstack-start` (`createTanStackStartProxy()`, which wraps TanStack Start's `fetch` and points a document rendered under a locale prefix at that locale's chunks, plus `localizeAssetUrl()`, `rewriteSsrAssetTags()` and `wrapHtmlResponse()`; it imports no Node.js built-in), `gt-edge/astro` (`createAstroMiddleware()` and the `gtEdgeAstro()` integration, which keeps the headers outside `dist/client` in SSR mode), `gt-edge/gatsby` (`createGatsbyPlugin()`) and `gt-edge/vite` (`gtEdgeVite()` for `vite preview`). Manifests gain `passthroughChunks`: chunks without translations, served unchanged under each locale's hash so relative imports between localized chunks resolve.
- `gtTanstackStart()` passes `experimentalCompilerOptions.delivery` to the compiler, for example `{ mode: 'splice', hashStrategy: 'locale', routing: 'path', documents: false }`, and keeps every plugin the compiler returns.
- With `delivery: { mode: 'splice' }`, `@generaltranslation/compiler` splices only the client environment of a Vite build, so a TanStack Start build's server bundle keeps looking translations up. With `hashStrategy: 'locale'` it lists untranslated chunks in `passthroughChunks` and makes chunks preload relative to their own URL.
