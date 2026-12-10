---
'gt-i18n': patch
---

Reloading a locale whose `loadTranslations()` returns the same object as last time no longer deep-copies its translations: the locale keeps the translations it already holds, as if it had not expired, including runtime translations cached since. This makes each server read cheaper with a large locale and `cacheExpiryTime: 0`, which gt-next uses under `cacheComponents`. A loader that returns a new object is copied as before, so change a memoized table by returning a new object rather than by editing it in place.
