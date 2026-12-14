---
"gt": patch
"@generaltranslation/compiler": patch
---

Resolve JSX tags from their bindings, including direct CommonJS imports and namespace members such as `<GT.T>`, so local components and reassigned names produce the same translation content and hashes in the CLI and compiler.
