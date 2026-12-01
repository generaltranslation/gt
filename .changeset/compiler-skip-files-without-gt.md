---
'@generaltranslation/compiler': patch
'generaltranslation': patch
---

The bundler plugin reads less of an app that it has nothing to do in.

- A file that names no GT package is no longer parsed. Every pass starts from an import of one, so such a file had nothing for them. A file whose import names its package through an escape, as in `'gt\x2dreact'`, is still parsed.
- A file that imports no `<T>`, only helpers such as `useGT` or `msg`, components such as `<Var>`, or types, skips the passes that compile `<T>` and the copy of the file they read.

What the plugin writes is unchanged. With `enableAutoJsxInjection`, every file is still read in full, since its JSX is translated without an import.
