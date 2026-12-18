---
'gt-vue': patch
---

`gt-vue` imports `HTML_CONTENT_PROPS` from the `@generaltranslation/format` root, because the types-only subpaths are removed. Bundlers can still tree-shake the import. Code that runs in plain Node without a bundler, such as unbundled SSR, now loads the `@generaltranslation/format` root module when it imports `gt-vue`.
