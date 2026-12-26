---
'@generaltranslation/web': patch
'gt-react': patch
---

Fix Vessel browser builds by moving the shared header parsers from `@generaltranslation/web/server` to `@generaltranslation/web/request`. Apps still import `parseLocale()` from `gt-react` and get the same locale selection.
