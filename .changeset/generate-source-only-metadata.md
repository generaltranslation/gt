---
'gt': minor
---

Add `--source-only` and `--metadata` flags to `gt generate` so projects using external translation workflows can export the default-locale source catalog without creating or modifying target-locale files, and optionally emit an adjacent `<source>.metadata.json` companion keyed by the same content hashes.
