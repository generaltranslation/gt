---
'@generaltranslation/web': patch
'gt-react': patch
---

Fix Vessel browser builds by moving `getRequestLocaleCandidates` from `@generaltranslation/web/server` to `@generaltranslation/web/client`. Apps still import `parseLocale()` from `gt-react` and get the same locale selection.
