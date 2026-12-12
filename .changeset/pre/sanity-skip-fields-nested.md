---
'gt-sanity': patch
---

`skipFields` now keeps the translated document's own value when importing over an existing translation, at any depth. Before, a skipped field nested in an object or array item was removed from the translated document instead of being left alone.
