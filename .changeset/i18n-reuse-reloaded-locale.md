---
'gt-i18n': patch
---

When a custom `loadTranslations()` returns the same object it returned last time for a locale, gt-i18n reuses its copy instead of copying it again, which makes each server read cheaper with `cacheExpiryTime: 0` (gt-next under `cacheComponents`). A reloaded locale still starts from the loader's translations. To change a memoized table, return a new object rather than editing it in place.
