---
'@generaltranslation/compiler': minor
---

`@generaltranslation/compiler/internal` also exports `findTemplateHashes`, which lists the hash of each `t({ $_hash })` template in code a bundler wrote with the text that starts its template, and `findUnhashedTemplateHeads`, which lists the text that starts every other template literal in that code.
