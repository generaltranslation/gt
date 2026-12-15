---
'gt-next': patch
---

The gt-next SWC plugin now writes the hash the CLI gives a `<T>` in two more cases, so the `<T>` renders its translation. A `<T>` with `derive()` in its `context`, with `<Derive>` in its children, or with dynamic content under autoderive gets `_hash: null`, and the runtime hashes it. Before, it got `_hash: ""` and rendered its source text. A `<T>` with a bare `requiresReview` or `requiresReview={true}` now includes `requiresReview` in its hash. Before, it rendered the translation of the same `<T>` without `requiresReview`.

The SWC plugin also recognizes `GT.derive()` and named imports under local aliases. For example, `Derive as D` still leaves the hash to the runtime, and `Num as Amount` uses the same hash as `Num`.
