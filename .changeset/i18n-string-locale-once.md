---
'gt-i18n': patch
---

String interpolation resolves a custom locale alias once per message, and skips truncation when no `$maxChars` is set. `mSource` returns literal text without formatting it.
