---
'gt': patch
---

The inline content scan behind `gt validate`, `gt generate` and `gt translate` takes less memory and no longer peaks at twice its usual size in some runs. It empties Babel's path and scope caches before each file, and each scan thread keeps a small young generation. On a 2,000-file React Native app, `gt validate` peaked at about 365 MB instead of about 650 MB, below the 500 MB it took before the scan ran in worker threads.
