---
'gt': major
---

URL localization no longer generates heading IDs. Remove `options.experimentalAddHeaderAnchorIds`. On Mintlify, set `options.headingIds` to `{ "format": "mintlify", "mode": "generate" }` to keep source links working, or use `"preserve"` to restore only authored IDs. Omit the option to disable processing. There is no generic `"default"` format.
