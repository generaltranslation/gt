---
'gt': patch
---

fix(cli): a helper function that receives a translation function is now scanned once per kind of hook that calls it. Previously, when the same helper was called with the functions of both `useGT` and `useMessages`, only the first caller scanned was extracted, so the result depended on file order.
