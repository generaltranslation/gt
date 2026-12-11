---
'gt-next': patch
---

Where React has the server `cache` function, server components in one render now share the request locale: gt-next reads the headers and cookies, or calls your custom `getLocale`, once per render instead of once per component. A locale set with `registerLocale()` still takes precedence. The locale gt-next detects from the request is no longer matched a second time; a custom `getLocale` result is still checked and falls back to the default locale with a warning when it is not supported.
