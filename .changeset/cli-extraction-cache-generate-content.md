---
'gt': patch
---

`gt generate --experimental-extraction-cache` now reads the content of unchanged files from the source locale's translation file it wrote on the previous run, so it skips them without API credentials. Each entry read from that file must reproduce its hash, or the file is scanned again.
