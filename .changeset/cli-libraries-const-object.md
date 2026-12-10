---
'gt': patch
---

`Libraries`, exported from `gt/functions`, is an `as const` object instead of a TypeScript `enum`. `Libraries.GT_REACT` reads as before, and the `Libraries` type is now the union of its strings, so a plain `'gt-react'` is accepted wherever a `Libraries` is expected. `getValidateJson()` passes its `pkg` argument on as given; it no longer reads an unlisted package as `gt-react`.
