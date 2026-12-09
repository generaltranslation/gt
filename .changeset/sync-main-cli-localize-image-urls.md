---
'gt': minor
---

From `main` (gt 2.29.0): `experimentalLocalizeStaticUrls` now points image references in translated md/mdx files at the translated image. A root-relative URL of an image configured under an image `files` key is rewritten to the locale's translated file when that file exists, and left on the source image otherwise. A translated image downloaded after its pages updates the pages already on disk, and an image URL that `excludeStaticUrls` matches is left as it is (#3145).
