---
'@generaltranslation/auth': patch
---

`login` takes a `utm` option, such as `{ source: 'inlang', medium: 'cli' }`, and adds it to the sign-in URLs as `utm_*` parameters, so sign-ups can be attributed to the tool that started them.
