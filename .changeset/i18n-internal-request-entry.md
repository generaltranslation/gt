---
'gt-i18n': patch
'gt-next': patch
'gt-react': patch
'gt-node': patch
'gt-tanstack-start': patch
---

Move `parseAcceptLanguage` from `gt-i18n/internal` to `gt-i18n/internal/request` and update internal callers. `gt-next/middleware` no longer loads `gt-i18n/internal`, `generaltranslation/runtime`, `@generaltranslation/api`, or `@generaltranslation/icu`, cutting middleware bundle size by ~42–46%.
