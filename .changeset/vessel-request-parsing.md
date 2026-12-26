---
'@generaltranslation/web': patch
'gt-react': patch
---

Fix Vessel browser builds by letting `gt-react` import the shared request parser from `@generaltranslation/web/client`. Existing imports of `parseLocale()` and `@generaltranslation/web/server` continue to work.
