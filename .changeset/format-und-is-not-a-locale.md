---
'@generaltranslation/format': patch
---

`isValidLocale('und')` is false on every runtime. On Node 26 `new Intl.Locale('und').language` is `und`, where Node 24 gives none, so the tag of no language was a valid locale there and an invalid one on Node 24.
