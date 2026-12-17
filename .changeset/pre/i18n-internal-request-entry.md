---
'gt-i18n': patch
'gt-next': patch
'gt-react': patch
'gt-node': patch
'gt-tanstack-start': patch
---

Move `parseAcceptLanguage` from `gt-i18n/internal` to `@generaltranslation/web/request` and update internal callers. `gt-next/middleware` no longer loads `gt-i18n/internal`, `generaltranslation/runtime` or `@generaltranslation/api`, which makes it about 40% smaller.
