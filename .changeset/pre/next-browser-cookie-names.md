---
'gt-next': patch
---

The App Router now reads the locale routing cookie and writes the referrer locale cookie under the names passed to `withGTConfig()` in `headersAndCookies`, so the browser and the middleware agree on custom `localeRoutingEnabledCookieName` and `referrerLocaleCookieName` values.
