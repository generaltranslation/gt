---
'gt': minor
---

`gt validate` now fails for every source file the scan could not read, as `gt generate --check` does. That adds a file reached through an import: a function a `t` tag is passed to, or one that `<Derive>` or `derive()` reads. Without file arguments, it also adds a JSON dictionary that is not valid JSON; `gt validate <files>` reads no dictionary, as before. Each is listed as an error under its file, `getValidateJson()` reports it with `level: 'error'`, and the command exits with code 1. It used to exit 0, with at most a warning.

In a `gt-flask` or `gt-fastapi` project, the `gt validate` command also fails for a Python file with a syntax error. `getValidateJson()` does not take those libraries.

A function that `derive()` reads from a file that cannot be parsed is now reported under that file as `File could not be parsed`, with the parser's message. `getValidateJson()` used to key it under the file name followed by ` (file read/parse error`.
