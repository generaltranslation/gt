---
'gt-next': minor
---

`experimentalSplitTranslations` now sends translations with pages and layouts in a build with Cache Components (`cacheComponents`, `experimental.useCache`) too. Before, such a build wrapped none of them, and every translation that client components use came from the root layout's `GTProvider`.

The wrapper around a page or layout no longer waits for the request's locale, which under Cache Components failed the prerender of a page or layout that reads it only inside a `<Suspense>`. It passes its translations to the client as a promise. Below a `GTProvider` they are awaited where that provider already waits, so a static shell stays as it was; above every `GTProvider`, as around a layout that renders one inside its own `<Suspense>`, nothing waits, and the `GTProvider` below takes them.
