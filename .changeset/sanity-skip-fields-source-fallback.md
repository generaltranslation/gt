---
'gt-sanity': patch
---

`skipFields` now copies the source document's value when the translated document has none, such as on a new translation or a newly added block, instead of leaving the field empty.
