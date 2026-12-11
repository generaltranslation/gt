---
'@generaltranslation/api': patch
'generaltranslation': patch
'gt': patch
---

Add `PDF` to the SDK’s `FileFormat`. The client preserves base64-encoded PDF bytes on upload and download, and the CLI maps the API’s `PDF` format to `.pdf`. This does not add PDF to the file types you can configure in `gt.config.json`.
