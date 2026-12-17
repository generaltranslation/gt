---
'gt': patch
---

Save local edits to large GT JSON files. The stored translation is now compared in the sorted key order a download writes, so only real edits are diffed, and an edit whose diff cannot be computed is reported instead of silently skipped.
