---
'gt': patch
---

`gt generate` and `gt validate` now skip workspace dependency links under `node_modules` unless a source pattern names that directory explicitly. Recursive exclusions such as `!**/*.test.ts` also apply to sources reached through `../`.
