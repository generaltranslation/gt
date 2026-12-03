---
'@generaltranslation/format': patch
'gt-i18n': patch
---

Cap the shared Intl instance cache and the number of Accept-Language entries read per request, so request-supplied locale strings can no longer grow server memory without bound.
