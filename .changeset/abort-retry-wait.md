---
'@generaltranslation/api': patch
'generaltranslation': patch
---

Aborting a request's signal now also cancels a response body that is still being read. The API adapter's `queryFileData` takes an optional abort signal.
