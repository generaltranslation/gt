---
'@generaltranslation/compiler': patch
---

Share the compiler's tagged template reader with the Vue and Svelte extractors. It builds the same message trees and hashes for single-file components, including finite `derive()` variants. The compiler also detects precomputed message support in apps using `gt-vue` or `gt-svelte` and their `/spa` entries.
