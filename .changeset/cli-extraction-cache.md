---
'gt': minor
---

`gt translate`, `stage`, `generate`, `validate`, `download`, `enqueue` and `setup` keep what they extracted from each source file in `gt-lock.json` and rescan only the files that changed or whose imports changed; `--no-extraction-cache` scans every file.
