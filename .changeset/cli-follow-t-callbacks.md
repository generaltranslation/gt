---
'gt': patch
---

Extract `t` calls that the translation function reaches through callbacks in the same file: closures in lookup tables (`labels[kind](t)`), label fields called in `.map()` or `for...of`, object arguments (`render({ t })`), local hooks or helpers that return `{ t }`, callbacks a helper calls with `t`, and aliases in nested functions. These strings were missing from the extracted catalog and stayed untranslated.
