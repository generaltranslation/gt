---
'gt': patch
---

`gt translate` and `gt download` now exit with code 1 when any locale fails to translate, times out or is missing from the download, so CI no longer treats a partial run as a success. Completed translations are still downloaded, and translations awaiting review approval are still skipped without failing.
