---
'gt-next': patch
---

A variable inside a server-rendered `<T>`, such as `<Num>`, now formats in the language the message renders in. When a translation is missing, `<T>` shows the source text and its numbers, dates and currencies now use the source language's format instead of the visitor's. A standalone `<Num>` still formats in the visitor's locale.
