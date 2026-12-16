---
'gt': minor
---

Add `gt generate --source-only`, which writes only the source locale's translation file, and `gt generate --metadata <path>`, which also writes each message's source, data format, id, context, maxChars, and source file paths keyed by hash. Export `extract()` from `gt/functions`, which returns the same entries without writing files, so translation pipelines no longer need the CLI's internal modules.
