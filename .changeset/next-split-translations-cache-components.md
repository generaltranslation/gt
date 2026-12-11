---
'gt-next': minor
---

`experimentalSplitTranslations` now sends translations with pages and layouts in a build with Cache Components (`cacheComponents`, `experimental.useCache`) too. Before, such a build wrapped none of them, and every translation that client components use came from the root layout's `GTProvider`. The wrapper does not wait for the request's locale, so it fails no prerender of a page or layout that reads the locale only inside a `<Suspense>`.
