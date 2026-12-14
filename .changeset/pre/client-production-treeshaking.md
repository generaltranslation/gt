---
'gt-react': minor
'@generaltranslation/react-core': major
'gt-react-native': patch
'gt-next': patch
'gt-tanstack-start': minor
'gt-i18n': major
'generaltranslation': patch
'@generaltranslation/format': patch
'@generaltranslation/icu': patch
---

React production clients read translation snapshots instead of creating a runtime translation cache and store. The browser loads a locale on demand, shares pending loads and picks up translations that arrive in chunks. Servers, React Native and dictionary integrations still use the cache. No new app configuration is required.

The ICU, format, core and i18n packages preserve module boundaries in their ESM builds so bundlers can leave out the parser and runtime translation code that an app does not use.

For callers of `InternalGTProvider`, replace `translations={{}} i18nStore={sourceOnlyI18nStore}` with `translations={null}` and remove the `sourceOnlyI18nStore` import from `@generaltranslation/react-core/pure`. On the public `GTProvider`, omit `translations` and pass a `fallback` as before.

For callers of `gt-i18n/internal`:

- Replace `await config.getTranslationRuntime()` with `new GTRuntime(getTranslationRuntimeParams(config))`. Import `GTRuntime` from `generaltranslation/runtime` and `getTranslationRuntimeParams` from `gt-i18n/internal`.
- Replace `config.isDevHotReloadEnabled()` with `isDevHotReloadEnabled(config)` and `cache.getVersionId()` with `config.getVersionId()`.
- Pass `lookupTranslation` to `createGT` and `createMessages`. Use `lookupCachedTranslation` for the previous cache behavior.
