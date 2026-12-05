---
'gt': patch
---

Extract `<T>` written through a namespace import, such as `import * as GT from 'gt-next'` with `<GT.T>`, including the `<GT.Var>`, `<GT.Num>` and `<GT.Branch>` inside it, and `<T>` imported under another name, such as `import { T as Translate }`. Both are extracted under the hash the runtime and the compiler compute, with or without `enableAutoJsxInjection`.
