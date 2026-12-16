---
'@generaltranslation/api': patch
'generaltranslation': patch
'gt': patch
---

Sync the SDK with the current GT API contract, so it matches the published OpenAPI specification.

- `FileFormat` gains `GIF`, `MP3` and `WEBM`. `isBinaryFileFormat()` is true for them, and the CLI writes them as `.gif`, `.mp3` and `.webm`. They are not file types that `gt.config.json` translates.
- The config schema's `transformationFormat` now lists only the formats that a supported file type can be written as. It no longer offers `GTJSON`, `SVG` and `MP4`, which the CLI rejected for every file type.
- Each translation in a file status response has `reviews`, its review tasks; a translation found by a file query has it too.
- Adds the internal Webflow panel operations. Their 401 and 404 error types carry the `linked`, `linkUrl` and `connected` fields those responses send.
