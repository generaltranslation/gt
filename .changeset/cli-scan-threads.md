---
'gt': patch
---

perf(cli): the inline content scan behind `gt validate` and `gt translate` is faster on large projects. It no longer runs its full traversal on files that import no General Translation package and contain no global `t` tagged template, and projects of 2,000 files or more are scanned in up to 4 worker threads unless `enableAutoJsxInjection` or `includeSourceCodeContext` is on. On a 28,000-file Next.js app the scan went from about 30 s to about 5 s with identical output. Set `GT_SCAN_THREADS=0` to scan in the main thread, or to a number to choose the thread count.
