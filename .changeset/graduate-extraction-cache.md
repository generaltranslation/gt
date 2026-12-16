---
'gt': major
---

Replace `--experimental-extraction-cache` with `--extraction-cache` in CLI commands and CI scripts. Caching remains opt-in and uses the same `gt-lock.json` entries.

In TypeScript, rename `Options.experimentalExtractionCache` to `Options.extractionCache` and `TranslateFlags.experimentalExtractionCache` to `TranslateFlags.extractionCache`.
