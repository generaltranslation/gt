---
'gt-i18n': patch
---

`select()` accepts an `other` branch when every value of a finite union already has a branch, as a fallback for a value outside the declared type, such as data from a server: `select({ method }, { merge: 'Merge', squash: 'Squash', other: 'Update' })`. This includes a typed branch map whose `other` is optional. Before, TypeScript rejected that `other` as never used, so the message rendered no text for such a value. Leaving `other` out stays valid, and a `select()` over any string still needs it. Messages without `other` keep their hashes, as does `other: ''`, the empty branch the message tree adds when `other` is left out; a nonempty `other` changes the message, so its hash and translations change. A branch typed as a string with values or a `part`, such as `string | Part`, is now a type error in `select()`, `plural()` and `ordinal()`, like a string with values alone, because its hash would depend on runtime text.
