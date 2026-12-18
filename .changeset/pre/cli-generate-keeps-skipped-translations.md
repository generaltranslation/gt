---
'gt': patch
'@generaltranslation/python-extractor': minor
---

`gt generate` no longer removes translations when it could not parse a source file. A file with a syntax error, or with syntax the scanner does not read, is skipped, and the messages in it used to be removed from the source file and from every locale's file, hand-written translations included. Now, when a file was skipped, every message and translation already saved is kept, and a warning names the files. Pass `--ignore-errors` to remove what was not found anyway.

This covers a file the scan reads, a file a `useGT()` or `getGT()` tag is followed into, a file a function called inside `<Derive>` is imported from, a JSON dictionary that is not valid JSON, and a Python file with a syntax error, including a module that `derive()` reads a function or a value from. While a file is skipped, a locale file that is new gets every kept message, and a source translation file that is not valid JSON stops the run, since its messages could not be kept.

The Python extractor exports `getIncompleteFiles()`: the files that could not be fully parsed, among those given to `extractFromPythonSource()` and the modules read for them, so that calls may be missing from what was extracted. It also exports `startExtraction()`, which starts a scan of a project afresh: a module read by an earlier scan in the same process is read again.
