---
'@generaltranslation/compiler': minor
---

`precomputeMessages` in `@generaltranslation/compiler/babel` now also injects build-time `_hash` props on static `<T>` components (including `gt-react-native`), matching the bundler plugin and CLI extractor while leaving dynamic, `<Derive>`, spread, or pre-hashed `<T>` components for runtime.
