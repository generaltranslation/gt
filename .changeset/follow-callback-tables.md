---
'gt': patch
---

`gt` now extracts messages from callbacks that a lookup table holds and that are called with a `useGT()` or `getGT()` translator, such as `labels[kind](t)` or `columns.map((column) => column.label(t))`, instead of skipping them with a warning.
