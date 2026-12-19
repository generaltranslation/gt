---
'@generaltranslation/react-core': patch
---

Omit a locale from the translations snapshot when its load fails, so hydration retries instead of caching an empty catalog.
