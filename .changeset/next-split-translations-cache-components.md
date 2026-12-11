---
'gt-next': minor
---

`experimentalSplitTranslations` now sends translations with pages and layouts in a build with Cache Components (`cacheComponents`, `experimental.useCache`) too. Before, such a build wrapped none of them, and every translation that client components use came from the root layout's `GTProvider`. The wrapper adds no wait of its own: a page or layout's translations are read where the `GTProvider` above it is.

A page whose `GTProvider` reads no request data while `getLocale()` does, such as a client `GTProvider` given a fixed locale, fails its prerender with the Next.js error about uncached data outside `<Suspense>`; render the `GTProvider` that gt-next exports for server components inside the `<Suspense>` that covers the locale read, or turn `experimentalSplitTranslations` off.
