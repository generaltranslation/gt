---
'gt-next': minor
---

The Next.js SWC plugin now adds translation hashes to static tagged templates from `useGT()` when `compileTimeHash` is enabled. It follows local aliases and helpers when it can verify the tag in the same file. Other templates continue to use runtime hashing.
