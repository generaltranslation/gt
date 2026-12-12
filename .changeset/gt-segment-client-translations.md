---
'gt-next': minor
'gt-react': minor
'gt-react-native': minor
'@generaltranslation/react-core': minor
---

Add `<GTSegment translations>`, which sends client components a chosen set of translations for its subtree, such as one route's, on top of those its `<GTProvider>` holds. In gt-next it reads the current locale itself; render it from a server component, such as a route's `layout.tsx`, so its translations come with the page. gt-next's App Router `<GTProvider disableProviderStreaming>` sends client components none of the locale's hash-keyed translations (dictionaries are still sent), so each `<GTSegment>` sends only its own; server components still read every translation. On the server, client components render only what their provider and segments hold, and in the browser they no longer render translations that another provider on the page holds (code outside React, such as `getGT()`, still reads every provider's), so the HTML matches what the browser hydrates. Give each route its own `<GTSegment>`; for routes that need the whole catalog, render one in a layout they share, cached with `'use cache'` when `cacheComponents` and locale routing are on, so the browser downloads the catalog once.
