---
'gt': patch
---

Extract messages from TypeScript files that use decorators, such as NestJS controllers. These files failed to parse and were skipped, as was anything a scanned file imported from one.

`gt validate` now reports a source file it scans and cannot parse as an error under that file, and exits with an error. It used to log the parse error and pass. A file it only reaches through an import is still skipped.

Thanks to @EthanThatOneKid for the original fix in #2823.
