---
'gt': patch
---

`gt generate` and `gt validate` now extract messages from a translator passed after a spread of a local tuple that itself spreads other local tuples, such as `const args = [1, ...[2] as const] as const; render(...args, t)`.
