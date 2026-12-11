---
'gt-next': patch
---

When `apiKey` or `devApiKey` differs between `gt.config.json` and `withGTConfig()`, the build error now names the setting without printing either value, so the keys do not end up in build logs.
