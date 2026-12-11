---
'gt': patch
---

Extract `t` templates that the tag from `useGT()` or `getGT()` reaches through values in the same file: closures in lookup tables (`labels[kind](t)`), label fields called in `.map()` or `for...of`, object arguments (`render({ t })`), hooks or helpers that return `{ t }`, and callbacks a helper or component calls with `t`. These messages were skipped with an untracked-tag warning and stayed untranslated.
