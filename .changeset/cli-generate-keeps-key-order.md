---
'gt': patch
---

`gt generate` now keeps the key order of each translation file it rewrites, and puts a new message after the message before it in the scan. Before, it wrote every file in the order it read source files, which differs between operating systems: Windows lists a directory without regard to case, and macOS and Linux sort it by byte. Adding one message on Windows to files generated on macOS rewrote every translation file in a new order. Files with no saved version still take the scan's order (#3277).
