---
'@generaltranslation/compiler': minor
'gt-i18n': minor
'@generaltranslation/react-core': minor
'gt-react': minor
---

Add `delivery: 'splice'` ("build once, splice per locale") to `@generaltranslation/compiler` with `gt-edge` manifest/header emission, static materialization (`emit: 'static'`), and build verification (`verifyBuildOutput`), plus zero-lookup spliced message fast paths in `gt-i18n` and `@generaltranslation/react-core`, and unified `gtReact(options)` Vite plugin support in `gt-react/vite`.
