---
'gt-i18n': major
---

**Breaking:** when a custom `loadTranslations()` returns the same object it returned last time for a locale, gt-i18n no longer copies it again. A reloaded locale still starts from the loader's translations, without the runtime translations or snapshots added since the last load, but edits made in place to a table the loader returned earlier are no longer picked up. This makes each server read cheaper with a large locale and `cacheExpiryTime: 0`, which gt-next uses under `cacheComponents`.

To change a memoized table, return a new object:

```ts
// Before
translations.fr[hash] = 'Salut';
// After
translations.fr = { ...translations.fr, [hash]: 'Salut' };
```

gt-i18n holds the object a custom loader last returned for each locale until the next load, so the previous table of a custom loader that returns a new object every time stays in memory until then. Translations loaded through `projectId` or `cacheUrl`, and locales that never expire (`cacheExpiryTime: null`), are not affected.
