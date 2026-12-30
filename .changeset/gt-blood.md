---
"gt": minor
---

Add support for native Blood projects. The CLI extracts English messages and finite variants, translates GT message trees, and generates typed Blood functions. Provide `t.Intl` once at the app root, write `t"Hello, $name!"`, and use `t.plural(n, one: "One file", other: t.part"${t.COUNT} files")` for a localized count. Rich text supports typed actions. Set `blood.mode` to `packs` for per-feature locale packs. Run `gt blood --watch` to compile local catalogs and locate dynamic wording, formats, or metadata as you edit. Apps build for macOS, Linux, Windows, iOS, Android and WebAssembly. Use `gt blood --check --strict` and `blood check` together in CI.
