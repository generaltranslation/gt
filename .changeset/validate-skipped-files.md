---
'gt': patch
---

`gt validate` fails when it could not parse a source file, and names the file. Before, it skipped the file and reported success for the rest. `gt validate <file>` in a gt-flask or gt-fastapi project now reads the file as Python.
