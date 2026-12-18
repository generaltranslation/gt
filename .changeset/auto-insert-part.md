---
'@generaltranslation/react-core-linter': minor
---

Set `autoInsertPart: true` on the `static-branch` rule to let `eslint --fix` insert `part` and its import for inline `plural()` and `ordinal()` branches that interpolate only the imported `n`. Automatic fixes are off by default.
