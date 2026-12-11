---
'gt': minor
---

`gt translate`, `stage`, `generate`, `validate`, `download`, `enqueue` and `setup` take `--experimental-extraction-cache`, which keeps what they extracted from each source file in `gt-lock.json` and rescans only the files that changed or whose imports changed.
