---
'@generaltranslation/compiler': patch
---

With `enableAutoJsxInjection`, leave `<T>`, `<Var>`, `<Num>`, `<Branch>` and the other GT components alone when they are written through a namespace import, such as `import * as GT from 'gt-react'` with `<GT.T>`, as it already did for named imports. The compiler used to wrap their content in its own inner `<T>`, so a `<GT.T context>` lost its `context`, and its hashes did not match what `gt` extracts.
