---
'@generaltranslation/icu': patch
---

Reduce browser bundle size for `isMessageTree`, `isMsg` and `m()` by letting bundlers omit diagnostics only `validateMessageTree` returns. All tree checks still run.
