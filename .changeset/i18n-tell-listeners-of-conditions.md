---
'gt-i18n': patch
---

`onLocaleChange()` listeners are also told when the region changes or translation is turned on or off, since what `t` and `m` render may have changed. Setting what is already set tells nobody, and neither does a `setLocale()` that the condition store did not take.

`gt-i18n/internal` has `setRegion()`, `setEnableI18n()` and `markStartedInSource()`, for a package built on `gt-i18n` whose setup cannot wait for its starting locale to load. Listeners of a store marked that way hear once, when the cache has that locale's translations, whoever loaded them.
