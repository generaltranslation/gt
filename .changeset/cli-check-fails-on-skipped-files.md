---
'gt': patch
---

`gt generate --check` now exits with code 1 when a source file could not be parsed, and names the files. Before, it compared the translation files with the messages already saved for those files, so a message removed from the source, or one left only in a locale's file, could pass the check. A passing check now means every source file was read and every translation file holds exactly the messages found in the source. With `--ignore-errors`, the check compares the translation files with the messages the scan returned despite the errors; in a Vue project, a component that could not be parsed leaves the scan with no messages from Vue components, while dictionary entries still count. `gt generate` without `--check` still keeps every saved message and translation when a source file could not be parsed, and warns.
