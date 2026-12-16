---
'gt': minor
---

Use `gt generate --source-only --metadata` to export source content and entry metadata for an external translator. Both flags require `files.gt.output` and work independently.

- `--source-only` skips target locale files, including during `--check` and `--dry-run`.
- `--metadata [path]` writes a JSON file keyed by source hash. For `en.json`, the default is `en.metadata.json`. Each entry includes `dataFormat` and, when available, `id`, `context`, `maxChars`, `requiresReview`, `filePaths`, and `sourceCode`. Entries with the same hash keep the first entry's ID and review flag and combine file paths and source snippets.

Dictionary entries now include the dictionary path in `filePaths`.
