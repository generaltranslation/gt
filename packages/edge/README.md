# gt-edge

Zero-dependency edge runtime for General Translation: build once, splice per-locale JS translation headers on demand, serve live-switch slot payloads at `/_gt/switch`, and negotiate localized SPA documents.

## Entry Points

- `gt-edge` — Core handler (`createGTEdgeHandler`), manifest validation (`defineManifest`, `manifestFromStore`), JS chunk header splicer (`spliceChunk`), locale resolvers (`fromCookie`, `fromAcceptLanguage`, `fromHeader`, `fromPathPrefix`, `resolveLocaleChain`, `createDefaultLocaleResolver`, `isI18nDisabled`), and asset/cache stores (`MemoryAssetStore`, `FetchAssetStore`, `WebCacheAdapter`).
- `gt-edge/vite` — Vite preview plugin (`gtEdgeVitePlugin`), preview middleware (`createVitePreviewMiddleware`), and disk asset store (`createFsAssetStore`).
- `gt-edge/node` — Node `http` and Express/Connect middleware adapter (`createNodeHandler`).
- `gt-edge/cloudflare` — Cloudflare Workers fetch handler (`createCloudflareHandler`) wired to `env.ASSETS`, `caches.default`, and `ctx.waitUntil`.

## Cloudflare Workers Setup

Cloudflare Workers Static Assets defaults to asset-first routing, which would serve `index.html` without locale negotiation and expose files under `/_gt/headers/*` directly. Configure `assets.run_worker_first` so the Worker intercepts negotiated documents and all `/_gt/*` routes (including protected headers, live switch, and spliced chunks) before static asset serving:

```jsonc
{
  "name": "my-gt-app",
  "main": "src/worker.ts",
  "compatibility_date": "2026-01-01",
  "assets": {
    "directory": "./dist",
    "binding": "ASSETS",
    "not_found_handling": "none",
    "run_worker_first": ["/", "/index.html", "/_gt/*"],
  },
}
```

If you customize `chunkPrefix`, `headersPrefix`, `liveSwitch.switchPath`, or serve additional static HTML files directly, include those paths in `run_worker_first` as well (or set `"run_worker_first": true` to route every request through the Worker first).

Under `chunkPrefix`, `gt-edge` serves chunks declared in `manifest.chunks` and redirects non-chunk assets explicitly allowlisted in `manifest.publicAssets` (for `new URL(..., import.meta.url)` lookups) to their canonical static URL so origin range/ETag handling stays intact while unlisted store files return `404`; localized HTML documents should include an `<script type="importmap">` mapping relative ES module imports from translated chunks to their canonical URLs so shared untranslated modules load once.
