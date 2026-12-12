---
'@generaltranslation/compiler': patch
---

Speed up bundler transforms for files with Unicode escapes or text such as `required`. The compiler skips the search for CommonJS components when Babel finds no global `require`.
