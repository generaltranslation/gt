---
'gt': patch
---

The inline content scan behind `gt validate`, `gt generate` and `gt translate` takes less memory. It returns to the event loop before it parses each file, as it did before it could run in worker threads, so Node collects the previous file's syntax tree instead of growing the heap around it. On a 2,000-file React Native app, `gt validate` peaked at about 650 MB instead of about 820 MB, in the same time.
