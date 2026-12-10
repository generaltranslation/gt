---
'gt-sanity': minor
---

`ignoreFields` no longer resets a field to the source document's value when importing over an existing translation: the translated document keeps the value it has, and the source's value is copied only where it has none, such as on a new translation or a newly added block. The new `preserveFields` option keeps the previous behavior and copies the source's value on every import.
