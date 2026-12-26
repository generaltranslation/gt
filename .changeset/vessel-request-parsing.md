---
'@generaltranslation/web': patch
'gt-react': patch
---

Fix browser builds in Vessel by letting `parseLocale()` read request headers without importing a server module. Existing imports and locale selection stay the same.
