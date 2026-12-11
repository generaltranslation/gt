---
'generaltranslation': major
'gt-i18n': major
'gt-node': major
'@generaltranslation/react-core': major
'gt-react': major
'gt-react-native': major
'gt-next': major
'gt-tanstack-start': major
'gt-vue': major
'gt-svelte': major
'gt-sanity': major
---

**Breaking:** a config has to name its `defaultLocale`. GT no longer assumes that source text is written in English when the config says nothing.

- `initializeGT()` of every package, `initializeGTSPA()`, `createGT()` of `gt-vue` and `gtPlugin()` of `gt-sanity` throw an error that says so when the config has no `defaultLocale`. Their types require it, and so does the `GTConfig` type and the schema of `gt.config.json`.
- `withGTConfig()` of `gt-next` takes it from its options or from `gt.config.json`, and fails the build when neither names it. A module that imports `gt-next` outside a build that went through `withGTConfig()`, as a unit test does, is no longer set up with English: what needs a locale there says that GT is not initialized.
- `mSource()` formats in the config's default locale, so it needs GT set up first. A message can still be written with `msg()` before that.
- The `/testing` entries of `gt-react` and `gt-react-native` no longer set themselves up when they are imported. Call their `initializeGT({ defaultLocale })` once, in the setup file of the tests.
- The Babel plugin of `gt-react-native` adds no `Intl` polyfill when it finds no locale to add the data of. It used to add them with the data of English.
- `gtPlugin()` of `gt-sanity` requires `sourceLocale` or `defaultLocale` in its type too.
- A config file that lacks a required key is reported as `key: Required, but missing`.

To migrate, add `"defaultLocale"`, the locale your source text is written in, to `gt.config.json` or to the config you pass in.
