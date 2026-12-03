---
'gt': patch
---

perf(cli): the inline content scan behind `gt validate` and `gt translate` is faster on large projects. It no longer parses files whose text names no General Translation package and never uses the global `t` tag, nor runs its full traversal on files that turn out to import none, and projects of 2,000 files or more are scanned in up to 4 worker threads unless `enableAutoJsxInjection` or `includeSourceCodeContext` is on. On a 28,000-file Next.js app the scan went from about 30 s to about 6 s with identical output. Set `GT_SCAN_THREADS=0` to scan in the main thread, or to a number to choose the thread count. A skipped file that fails to parse no longer logs a parse error. An error found more than once in a scan is reported once.
