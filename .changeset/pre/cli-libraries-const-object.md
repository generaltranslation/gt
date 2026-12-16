---
'gt': major
'gtx-cli': major
---

**Breaking:** `Libraries`, exported from `gt/functions` and `gtx-cli/functions`, is an `as const` object instead of a TypeScript `enum`. Reading a member, as in `Libraries.GT_REACT`, is unchanged, and a plain `'gt-react'` is now accepted wherever a member was expected.

`getValidateJson()` passes its `pkg` argument on as given; it no longer reads an unlisted package as `gt-react`.

Migration:

- A member used as a type: `Libraries.GT_REACT` → `typeof Libraries.GT_REACT`.
- `Libraries` used as a type: `lib: Libraries` → `lib: InlineLibrary`, from the same entry.
