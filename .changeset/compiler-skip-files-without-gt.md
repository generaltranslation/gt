---
'@generaltranslation/compiler': patch
'generaltranslation': patch
---

The bundler plugin reads less of an app that it has nothing to do in.

- A file that names no GT package is no longer parsed. Every pass starts from an import of one, so such a file had nothing for them.
- A file that imports no GT component (`<T>`, `<Var>`, `<Plural>` and the others), only helpers such as `useGT` or `msg`, skips the passes that compile components and the copy of the file they read.

What the plugin writes is unchanged. With `enableAutoJsxInjection`, every file is still read in full, since its JSX is translated without an import.
