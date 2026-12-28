---
"gt": minor
---

Add support for native Blood projects. The CLI extracts English messages and finite variants, translates GT message trees, and generates typed Blood functions. Provide `t.For(locale)` at the root of a view, write `t"Hello, $name!"`, use checked plural branches and typed actions, and opt into per-feature locale packs with `blood.mode` set to `packs`. Run `gt blood` to compile local catalogs or `gt blood --check --strict` to verify them in CI.
