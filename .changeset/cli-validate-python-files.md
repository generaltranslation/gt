---
'gt': patch
---

`gt validate <files>` reads the files of a `gt-flask` or `gt-fastapi` project with the Python extractor, as `gt validate` without arguments does. It used to scan them as JavaScript, so it found no messages and passed whatever the files held.

Of the named files it reads those that end in `.py`, so a list that also names other files, as a changed-files check passes, is accepted. A file named exactly is read even where a default exclude such as `**/tests/**` would skip it; a glob still leaves those out.
