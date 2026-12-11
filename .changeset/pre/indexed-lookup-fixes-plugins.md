---
'gt-payload': patch
'gt-sanity': patch
'gt-vue': patch
---

More fixes found by checking every array and record lookup (`noUncheckedIndexedAccess`):

- `gt-payload`: a translation whose inline tag has a negative number, such as `data-gt-link--1`, is reported as an unknown link or text style, on an element without text too. It passed validation and produced a node with no type.
- `gt-sanity`: an array member whose HTML holds no block, such as an empty `<div></div>`, is left out like any other member that cannot be read; it became a block with no children. A translation status the API does not return counts as not found.
- `gt-vue`: a `<Branch>` or `<Plural>` option named like an `Object.prototype` member, such as `constructor`, no longer reads the inherited value.
