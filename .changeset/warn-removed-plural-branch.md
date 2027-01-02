---
'gt': patch
'generaltranslation': patch
'@generaltranslation/compiler': patch
---

`gt` and the compiler now warn when a `<T>` uses the v11 `singular`, `dual` or `plural` props of `<Plural>`, or a v11 `<Branch>`. These props and the branches of `<Branch>` were dropped silently. Any other prop of `<Plural>` or `<Ordinal>` that is not a branch is reported too.
