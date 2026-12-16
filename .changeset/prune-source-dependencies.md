---
'gt': patch
'@generaltranslation/svelte-extractor': patch
---

`gt generate` and `gt validate` now bound recursive source scans when multiple links point to the same directory or form a cycle. The CLI follows explicitly selected linked roots and applies recursive exclusions such as `!**/test/**` to sources reached through `../`.

Broad JavaScript and TypeScript source globs can include dependency files. To exclude them, add `!**/node_modules/**` to `src`. Svelte component discovery keeps its existing default exclusions.
