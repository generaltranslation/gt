---
'@generaltranslation/vue-extractor': patch
---

`gt generate` no longer drops the messages of a Vue single-file component it cannot read. A `.vue` file that opens with a comment or block tag and never closes it, such as an unterminated `<!--` or a `<template` with no `>`, used to be classified as an ordinary script module, so the Vue extractor skipped it without an error and `gt generate` removed its messages from the source file and from every locale's file, hand-written translations included. Such a file is now reported with its parse error, and generation stops instead of writing an incomplete catalog. The same classification also looped forever on a truncated block tag; it now ends.
