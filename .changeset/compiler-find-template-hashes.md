---
'@generaltranslation/compiler': minor
---

`@generaltranslation/compiler/internal` also exports `findTemplateHashes`, which lists the hash of each `t` template that gt-next's SWC plugin marks with `$_t` and of each precomputed `t` in code a bundler wrote, with the text its message starts with; `findPinnedHashes`, which lists every other `$_hash`, such as a `msg`'s; and `findMessageReaders`, which lists the text of every string and of every tagged template's start in that code.
