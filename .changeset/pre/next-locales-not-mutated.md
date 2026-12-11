---
'gt-next': patch
---

`withGTConfig()` no longer changes the `locales` array you pass it, and a second `withGTConfig()` call in the same process no longer includes the default locale of the first. When `gt.config.json` sets no `locales`, `locales: undefined` now behaves like leaving `locales` out.
