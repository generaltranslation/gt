---
'gt-i18n': patch
---

Reuse the message tree and catalog key of a call site that holds helpers. A template with `plural()`, `select()`, `ordinal()`, `part` or `n` was built into a tree and hashed again on every render. It is now built once for each shape of its holes (the helpers, their branches and the names they bind), and later renders bind only the values. A shape with an unnamed value, or a `num()`, `date()`, `time()`, `derive()` or `dyn()` helper, is still built on every render.

`` msg`…` `` reuses the tree and key of its call site the same way `t` does, and `m('Save')` hashes the same text once. Hashing runs SHA-256 in JavaScript, which without a JIT, as in Hermes, took most of the render time of apps that call these on every render.
