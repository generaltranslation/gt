---
'@generaltranslation/react-core': minor
---

Add `InternalTranslationsSeed`, `useSeededTranslations` and `useHasProvider` to `@generaltranslation/react-core/components`, for framework packages: the seed adds translations to those of the `GTProvider` above it, and a `GTProvider` below it that takes its translations from `useSeededTranslations()` adds its own over them. `useHasProvider()` tells whether a `GTProvider` above gives the component its translations. `InternalGTProvider` is unchanged, so an app that renders no seed loads none of this code.
