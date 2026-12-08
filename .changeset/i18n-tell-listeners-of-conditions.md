---
'gt-i18n': patch
---

`onLocaleChange()` listeners are not told of a `setLocale()` that the condition store did not take.

`gt-i18n/internal` has `markStartedInSource()`, for a package built on `gt-i18n` whose setup cannot wait for its starting locale to load. Listeners of a store marked that way hear once, when the cache has that locale's translations, whoever loaded them.
