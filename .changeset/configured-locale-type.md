---
'gt-i18n': patch
'@generaltranslation/react-core': patch
'gt-react': patch
'gt-next': patch
'gt-tanstack-start': patch
---

A condition store's `setLocale()`, and `updateLocale()` on the browser store, are now typed to take a locale the config has matched. Passing a raw string to the store that `createOrUpdateBrowserConditionStore()` returns is a type error; call `setLocale()` from `gt-react`, which matches it. Inside gt-next and gt-tanstack-start, the locale registered for a request and the locale a link is prefixed with are typed the same way. Everything an app passes in or reads back (`setLocale()`, `getLocale()`, `getDefaultLocale()`, the hooks) is still a plain `string`.
