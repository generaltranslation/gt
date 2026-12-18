---
'gt': patch
---

The CLI now finds the translator in calls like `getLabel(...args, t)` when `args` is a local `const` array literal used only in spreads, including tuples declared with `as const`.
