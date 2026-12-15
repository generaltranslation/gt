---
'gt-next': minor
'gt': minor
---

Opt in to per-route translation catalogs with `experimentalSplitTranslations: 'segments'` in `withGTConfig`. In production Turbopack builds, a handwritten `<GTSegment experimentalScope="route">` in a server page or nested layout adds that route's translations to those supplied by `<GTSegment experimentalScope="root">`. Messages declared with `msg` stay at the root so they can be rendered on any route. Install the matching `gt` CLI as a development dependency and set `disableProviderStreaming` on the enclosing `GTProvider`.
