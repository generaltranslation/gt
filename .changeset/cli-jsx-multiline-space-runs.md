---
'gt': patch
---

fix(cli): keep runs of spaces inside a line of multi-line `<T>` text. `gt generate` collapsed them to one space while the JSX transforms keep them, so the extracted hash differed from the one computed at run time and the source text was rendered.
