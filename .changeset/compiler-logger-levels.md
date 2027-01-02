---
'@generaltranslation/compiler': patch
---

The compiler prints its warnings and errors again. The published build threw `TypeError: Cannot read properties of undefined (reading 'warn')` in their place, so a warning also failed the build.
