---
'@generaltranslation/api': patch
'generaltranslation': patch
'gt': patch
---

Sync the SDK with the current GT API contract, so it matches the published OpenAPI specification.

- `FileFormat` gains `GIF`, `MP3` and `WEBM`. `isBinaryFileFormat()` is true for them, the CLI writes them as `.gif`, `.mp3` and `.webm`, and `transformationFormat` in `gt.config.json` accepts them.
- Each translation in a file status response has `reviews`, its review tasks; a translation found by a file query has it too.
- Adds the internal Webflow panel operations.
