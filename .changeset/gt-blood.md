---
"gt": minor
---

Add support for native Blood projects. The CLI extracts English messages and finite variants, translates GT message trees, and generates typed Blood functions. Provide `t.Intl` once at the app root, write `t"Hello, $name!"`, and use `t.plural(n, one: "One file", other: t.part"${t.COUNT} files")` for a localized count. Rich text supports typed actions. Set `blood.mode` to `packs` for per-feature locale packs. Run `gt blood` to compile local catalogs or `gt blood --check --strict` to verify them in CI.
