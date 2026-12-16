---
'gt': minor
---

Use `gt generate --source-only --metadata` to export source content and entry metadata for an external translator. Both flags require `files.gt.output` and work independently.

- `--source-only` skips target locale files, including during `--check` and `--dry-run`.
- `--metadata [path]` writes a JSON file keyed by source hash. For `en.json`, the default is `en.metadata.json`. Each entry includes `dataFormat` and, when available, `id`, `context`, `maxChars`, `requiresReview`, `filePaths`, and `sourceCode`. Entries with the same hash combine file paths and source snippets. When multiple IDs share a hash, `ids` lists all distinct IDs in sorted order and `id` holds the first. The CLI exports `requiresReview: false` only when every use explicitly opts out.

Dictionary entries now include the dictionary path in `filePaths`.
