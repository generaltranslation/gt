---
'gt-node': patch
---

`withGT()` matches its locale against your configured locales once, when the scope starts, and every translation inside the scope reads that locale without matching it again. A custom `AsyncLocalStorage` passed to `AsyncConditionStore` (from `gt-node/internal`) must now hold a configured locale: its locale is returned as written.
