---
'gt-i18n': patch
'@generaltranslation/react-core': patch
'gt-next': patch
---

The `Locale` type exported from `gt-i18n/internal` is renamed `LocaleKey`. It is still a plain `string`: the key a translation cache, a snapshot or a dictionary is stored under.
