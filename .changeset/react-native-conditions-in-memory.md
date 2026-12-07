---
'gt-react-native': patch
---

On Android, a locale change no longer waits for native storage. Native storage is written asynchronously there, and the locale was read back from it right after each write, so `<GTProvider>` could render the previous locale after `setLocale()` or a new `locale` prop. It is now kept in memory, and native storage only persists it between launches.

`<GTProvider>` also renders the locale it loaded translations for, not the one a setter just asked for:

- With a `locale` prop, calling `useSetLocale()`'s setter no longer changes what `useLocale()` returns.
