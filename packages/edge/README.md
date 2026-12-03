# gt-edge

Zero-dependency edge runtime for General Translation: build once, splice per-locale JS translation headers on demand, serve live-switch slot payloads at `/_gt/switch`, and negotiate localized SPA documents.

## Entry Points

- `gt-edge` — Core handler (`createGTEdgeHandler`), manifest validation (`defineManifest`, `manifestFromStore`), JS chunk header splicer (`spliceChunk`), locale resolvers (`fromCookie`, `fromAcceptLanguage`, `fromHeader`, `fromPathPrefix`, `resolveLocaleChain`, `createDefaultLocaleResolver`, `isI18nDisabled`), and asset/cache stores (`MemoryAssetStore`, `FetchAssetStore`, `WebCacheAdapter`).
- `gt-edge/vite` — Vite preview plugin (`gtEdgeVitePlugin`), preview middleware (`createVitePreviewMiddleware`), and disk asset store (`createFsAssetStore`).
- `gt-edge/node` — Node `http` and Express/Connect middleware adapter (`createNodeHandler`).
- `gt-edge/cloudflare` — Cloudflare Workers fetch handler (`createCloudflareHandler`) wired to `env.ASSETS`, `caches.default`, and `ctx.waitUntil`.
