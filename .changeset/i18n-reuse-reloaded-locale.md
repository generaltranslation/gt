---
'gt-i18n': patch
---

Reloading a locale whose custom `loadTranslations()` returns the same object it returned last time for that locale no longer deep-copies its translations: the locale keeps the translations it already holds, as if it had not expired, including runtime translations cached since. This makes each server read cheaper with a large locale and `cacheExpiryTime: 0`, which gt-next uses under `cacheComponents`. A loader that returns a new object is copied as before, so change a memoized table by returning a new object rather than by editing it in place. To tell the two apart, gt-i18n holds the object a custom loader last returned for each locale until the next load, so a custom loader that returns a new object every time keeps one more copy of each loaded locale in memory. Translations loaded through `projectId` or `cacheUrl` are not affected.
