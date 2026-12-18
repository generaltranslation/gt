# gt-sanity

## 12.0.0

### Major Changes

- [#3135](https://github.com/generaltranslation/gt/pull/3135) [`9c0ad37`](https://github.com/generaltranslation/gt/commit/9c0ad378c2d91a285b89aa975ef7328357430964) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** a config has to name its `defaultLocale`. GT no longer assumes that source text is written in English when the config says nothing.

  - `initializeGT()` of every package, `initializeGTSPA()` and `gtPlugin()` of `gt-sanity` throw an error that says so when the config has no `defaultLocale`. Their types require it, and so does the `GTConfig` type and the schema of `gt.config.json`.
  - `withGTConfig()` of `gt-next` takes it from its options or from `gt.config.json`, and fails the build when neither names it. A module that imports `gt-next` outside a build that went through `withGTConfig()`, as a unit test does, is no longer set up with English: what needs a locale there says that GT is not initialized.
  - `mSource()` formats in the config's default locale, so it needs GT set up first. A message can still be written with `msg()` before that.
  - The `/testing` entries of `gt-react` and `gt-react-native` no longer set themselves up when they are imported. Call their `initializeGT({ defaultLocale })` once, in the setup file of the tests.
  - The Babel plugin of `gt-react-native` adds no `Intl` polyfill when it finds no locale to add the data of. It used to add them with the data of English.
  - `gtPlugin()` of `gt-sanity` requires `sourceLocale` or `defaultLocale` in its type too.
  - A config file that lacks a required key is reported as `key: Required, but missing`.

  To migrate, add `"defaultLocale"`, the locale your source text is written in, to `gt.config.json` or to the config you pass in.

- [#2485](https://github.com/generaltranslation/gt/pull/2485) [`831d39f`](https://github.com/generaltranslation/gt/commit/831d39f89ecddd8d7448c33540829bfe39d878c9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove the remaining backward compatibility:

  - The `internationalizedArray` plugin option is removed; use `fieldLevelLocalization`.
  - The legacy object-keyed `'field'` translation level is removed: `BaseDocumentSerializer(schema).serializeDocument(doc, stopTypes?, serializers?)` no longer takes `translationLevel` or `baseLang`, and `BaseDocumentMerger.fieldLevelMerge` and `languageObjectFieldFilter` are removed. Use `translationLevel: 'internationalizedArray'`.
  - The Translations Tab types `Adapter`, `ExportForTranslation`, `ImportTranslation`, and `TranslationsTabConfigOptions` are no longer exported, and the unused Translations Tab adapter and configuration modules are removed.
  - The warning for the field-level options removed in 3.0.0 (`typePrefix`, `includeCompatibilityTypes`, `components`) is removed.
  - `GTPluginConfig` no longer accepts `devApiKey`, `apiKey`, `userTokenProvider`, `baseUrl`, or `targetLocale`; the API key comes from the Studio secrets, and the others had no effect.
  - `GTPluginConfig` no longer accepts `projectId`, which had no effect; the project comes from the Studio secrets. Each request builds a project-scoped `new GeneralTranslation({ apiKey: secrets.secret, projectId: secrets.project })`; a missing API key secret fails with a gt-sanity error. Locale labels use a credential-free `GTIntl`.

- [#3280](https://github.com/generaltranslation/gt/pull/3280) [`52ba58f`](https://github.com/generaltranslation/gt/commit/52ba58f82c751d1d28a8208930e283218b770fbb) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - **Breaking:** gt-sanity supports Sanity Studio v6 and v7. It needs `sanity` `^6.27.0 || ^7.0.0`, with `@sanity/schema` in the same range, and React `^19.2.2`. Studio 6.9 to 6.26 is no longer supported. The package stays ESM-only and needs Node.js 22.21 or later. Studio v7 itself needs React `^19.3.1` and styled-components `^6.7.0`.

  - `@sanity/document-internationalization` 7 and `sanity-plugin-internationalized-array` 6 replace 6 and 5, the first majors that install in a Studio v7 project. gt-sanity re-exports both; their APIs did not change. `@sanity/language-filter` 6, which `sanity-plugin-internationalized-array` needs, is now a dependency and installs with gt-sanity.
  - `@sanity/ui` and `@sanity/icons` are dependencies instead of peer dependencies.
  - The Translations tool loads when it is first opened, so the Studio's first load no longer includes it.

- [#3272](https://github.com/generaltranslation/gt/pull/3272) [`d933cfb`](https://github.com/generaltranslation/gt/commit/d933cfb58cdd949f6cee0ac7f47317b627610209) Thanks [@eoinest](https://github.com/eoinest)! - Every General Translation package now releases under one shared version number, starting at 12.0.0. A package whose number jumps, such as `gt` from 3 to 12, has no extra changes because of the jump.

### Minor Changes

- [#3274](https://github.com/generaltranslation/gt/pull/3274) [`a1be5fc`](https://github.com/generaltranslation/gt/commit/a1be5fc4cf4b23b4f6e614dcfbdf5f502a7ebb69) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - `ignoreFields` no longer resets a field to the source document's value when importing over an existing translation: the translated document keeps the value it has, and the source's value is copied only where it has none, such as on a new translation or a newly added block. The new `preserveFields` option keeps the previous behavior and copies the source's value on every import.

### Patch Changes

- [#2564](https://github.com/generaltranslation/gt/pull/2564) [`ea429a2`](https://github.com/generaltranslation/gt/commit/ea429a2735d3bc7364db9254b8efc4bd1f2cf1c5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Locale options now take their types from `GTConfig` or `LocaleConfig` instead of repeating them: `VueCompilerOptions`, gt-vue's `InitializeGTOptions` and `InitializeGTSPAOptions`, gt-sanity's `GTPluginConfig`, gt-payload's `GtPluginOptions` and the gt-react-native plugin's `config` option. The accepted values are unchanged. gt-sanity links to the dashboard URL from `generaltranslation`.

- [#3242](https://github.com/generaltranslation/gt/pull/3242) [`4e78cca`](https://github.com/generaltranslation/gt/commit/4e78ccaafcbe82866eff24857f08730618cf6e32) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Declare the type packages that the published declarations import. The React packages list `@types/react` as an optional peer dependency, from the oldest version their declarations and client components type-check with: 18.2.8 for `gt-react`, `gt-next`, `gt-tanstack-start` and `@generaltranslation/react-core`, 18.2.6 for `gt-rrweb`, and 19.0.0 for `gt-react-native` and `gt-payload`. In a pnpm workspace with `hoist=false` where only the app, not the workspace root, depends on `@types/react`, TypeScript could not find React's types from inside these packages, and with `skipLibCheck` on, component props silently became `any`. `GTProvider` from `gt-react/testing` and `gt-react-native/testing` returns `ReactElement`, where its inferred type needed `@types/react` 19.1. `gt-react-native` lists `@types/babel__core` as a dependency, for the types of `gt-react-native/plugin`. `gt-remark` lists `unified` and `@types/mdast` as dependencies, like other remark plugins. `gt-react` no longer lists `react-dom` as a peer dependency, because it does not import it. No public API changes.

- [#3211](https://github.com/generaltranslation/gt/pull/3211) [`67eeb1d`](https://github.com/generaltranslation/gt/commit/67eeb1d720d272e5b138d1c45f815ce24f8e1f45) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - More fixes found by checking every array and record lookup (`noUncheckedIndexedAccess`):

  - `gt-payload`: a translation whose inline tag has a negative number, such as `data-gt-link--1`, is reported as an unknown link or text style, on an element without text too. It passed validation and produced a node with no type.
  - `gt-sanity`: an array member whose HTML holds no block, such as an empty `<div></div>`, is left out like any other member that cannot be read; it became a block with no children. A translation status the API does not return counts as not found.
  - `gt-vue`: a `<Branch>` or `<Plural>` option named like an `Object.prototype` member, such as `constructor`, no longer reads the inherited value.

- [#2701](https://github.com/generaltranslation/gt/pull/2701) [`e29f6f9`](https://github.com/generaltranslation/gt/commit/e29f6f991145fb02691ecdd98514844f131e212c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Resolve option defaults once, where the options are accepted, and pass required values to the code below. No behaviour change for apps.

  - `@generaltranslation/api` exports `DEFAULT_TIMEOUT_MS`, the default request timeout.
  - `gt-i18n/internal`: `I18nConfig`'s `resolveSupportedLocale(candidates)` no longer takes a config override and uses the configuration GT was initialized with. `determineSupportedLocale(candidates)` is removed; use `determineLocale(candidates)`, which matches the same way. `LocaleResolverConfig` is no longer exported.
  - `gt-i18n/internal/compat`: `new DictionaryManager()` takes a config with `dictionary`, `loadDictionary` and `cacheExpiryTime` all set. `initializeDictionaryManager()` still accepts the optional params and fills in the defaults.

- [#2485](https://github.com/generaltranslation/gt/pull/2485) [`831d39f`](https://github.com/generaltranslation/gt/commit/831d39f89ecddd8d7448c33540829bfe39d878c9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Use canonical GT operations. Report upload failures in Studio and the console, and exclude failed source uploads from translation and existing-translation uploads. Synchronize the project's default locale with the configured source locale after uploading; warn and continue if the API key lacks the permission to update it. Studio toasts show the API's error message, followed by a hint for billing, locale, plan, permission and API key errors instead of advice to retry. Checking translation status reads only failures that may clear as no translations ready yet, and downloading translations leaves retries to the API transport; both report other errors instead of showing no translations. Studio uses the project's existing default branch and no longer renames it to `main`.

- [#2570](https://github.com/generaltranslation/gt/pull/2570) [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Import `LocaleConfig`, format types, and API types from `@generaltranslation/format` and `@generaltranslation/api` instead of through `generaltranslation` (`GTIntl` still comes from `generaltranslation`, which fills in its defaults), and re-export the document internationalization plugin directly from `@sanity/document-internationalization`. gt-sanity now depends directly on `@generaltranslation/format` and `@generaltranslation/api`. No public API change.

- [#3235](https://github.com/generaltranslation/gt/pull/3235) [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Update `@portabletext/to-html` to 6 and `@portabletext/block-tools` to 6. Nested list items serialize and deserialize as before. The package manifest no longer has a `module` field, and its `exports` map drops the redundant `import` condition. Import paths are unchanged.

- [#3253](https://github.com/generaltranslation/gt/pull/3253) [`e4eac56`](https://github.com/generaltranslation/gt/commit/e4eac56806fc9ddbe7dad35ac90bbd4c96fec2af) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - `skipFields` now keeps the translated document's own value when importing over an existing translation, at any depth. Before, a skipped field nested in an object or array item was removed from the translated document instead of being left alone.

- [#3332](https://github.com/generaltranslation/gt/pull/3332) [`20222d5`](https://github.com/generaltranslation/gt/commit/20222d5ca9e6f5a196fa17a1cdd9cb1e5264d808) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Clarify parameter, option and component prop descriptions and defaults in IntelliSense and the v12 SDK reference. Runtime behavior is unchanged.

- [#2920](https://github.com/generaltranslation/gt/pull/2920) [`ea9a12e`](https://github.com/generaltranslation/gt/commit/ea9a12ef489acc9f36e7bb2c2c6afaa8ce3dc408) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - From `main` (gt-sanity 4.0.36): the Translate dialog on a document has a **Retranslate** button that translates the selected locales again from scratch, even when the document has not changed ([#2899](https://github.com/generaltranslation/gt/issues/2899)). Retranslating no longer risks importing the translation it replaces when a retry follows a failed retranslation, or when one starts before the dialog has finished loading ([#2901](https://github.com/generaltranslation/gt/issues/2901)).

- [#3199](https://github.com/generaltranslation/gt/pull/3199) [`1754055`](https://github.com/generaltranslation/gt/commit/17540550bcc88a0c8fd563085ca35350da8728c0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - From `main` (gt-sanity 4.0.38): saving local edits no longer marks changed content as already translated. **Save Local Edits** (the button and the toggle) now only replaces a finished translation General Translation already holds for the same source, and skips locales that have not been translated from the current source yet. Uploading documents together with translations made elsewhere is now a separate **Upload Existing** button ([#3015](https://github.com/generaltranslation/gt/issues/3015)).

- [#2668](https://github.com/generaltranslation/gt/pull/2668) [`cf23e00`](https://github.com/generaltranslation/gt/commit/cf23e0084160dbe3a98f0f7dc91b0224b8a5dc08) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - From `main` (gt-sanity 4.0.33): `previewUrl` resolvers get the Sanity language id of the page as a second argument, `resolve(doc, { language })`, so each locale links to its own page, and imported translations send their page as their preview URL ([#2653](https://github.com/generaltranslation/gt/issues/2653)). Save Local Edits sends each uploaded translation's page as its preview URL ([#2656](https://github.com/generaltranslation/gt/issues/2656)).

- [#2573](https://github.com/generaltranslation/gt/pull/2573) [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Import types and helpers from their single owning entry now that the types-only subpaths are removed. No public API change.
- Updated dependencies [[`346b23e`](https://github.com/generaltranslation/gt/commit/346b23eedf321946521c98a9e8e4c0eab50a0b27), [`2c3f4f6`](https://github.com/generaltranslation/gt/commit/2c3f4f63d93b5427ee39c007f12add558597ffd5), [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752), [`8f82244`](https://github.com/generaltranslation/gt/commit/8f822443ec1e91fa3fddde0e9ddca92178a13ecf), [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752), [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752), [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752), [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752), [`8ba23e5`](https://github.com/generaltranslation/gt/commit/8ba23e52c746727c4213253198833e3e555adbee), [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b), [`3b0eeea`](https://github.com/generaltranslation/gt/commit/3b0eeeadf2bd3edd99161c5a9dc486750f2c481a), [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07), [`568b308`](https://github.com/generaltranslation/gt/commit/568b3082c06eabf60565a865bbaf1a43c86f493e), [`8525f79`](https://github.com/generaltranslation/gt/commit/8525f79a1cced1f57ab7a1e6e383d56a9f1f96df), [`0a1d1aa`](https://github.com/generaltranslation/gt/commit/0a1d1aa169049e6e5a5f08a7fd9ce6476df239b4), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`fcf06f1`](https://github.com/generaltranslation/gt/commit/fcf06f1fa1ca79e5e28b464fa1824dee124b701d), [`8de189a`](https://github.com/generaltranslation/gt/commit/8de189a8b4f4cc54af63fb412ef26b39deb389d7), [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752), [`96f428a`](https://github.com/generaltranslation/gt/commit/96f428a194a915560cef68d1d25169e061e87372), [`22b6915`](https://github.com/generaltranslation/gt/commit/22b6915da8334ed93e0c53d5ebc5b11906de33df), [`be8f9b0`](https://github.com/generaltranslation/gt/commit/be8f9b053c2c41248d59ce0057d6549c0345c104), [`8954422`](https://github.com/generaltranslation/gt/commit/8954422d08e79e40fa71856c2d8b6f75375c85c6), [`f3ed76d`](https://github.com/generaltranslation/gt/commit/f3ed76d6ea74c1f17f00d18076d8987de9801270), [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`2c3f4f6`](https://github.com/generaltranslation/gt/commit/2c3f4f63d93b5427ee39c007f12add558597ffd5), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`63b6748`](https://github.com/generaltranslation/gt/commit/63b6748a6031e2189db539af6600fae2443f98f9), [`ea429a2`](https://github.com/generaltranslation/gt/commit/ea429a2735d3bc7364db9254b8efc4bd1f2cf1c5), [`8f82244`](https://github.com/generaltranslation/gt/commit/8f822443ec1e91fa3fddde0e9ddca92178a13ecf), [`da7213c`](https://github.com/generaltranslation/gt/commit/da7213ce0275762885384baff6074a77c1cb8d5d), [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b), [`4b6ea22`](https://github.com/generaltranslation/gt/commit/4b6ea2280aa54d1b9008c71eed664ab1bcead635), [`da7af80`](https://github.com/generaltranslation/gt/commit/da7af805d46b3f7085b1dd3c3f1fd1783db4df3c), [`fa6bee9`](https://github.com/generaltranslation/gt/commit/fa6bee9f4b5015e4f6d354b8edfb84d6f4ec1006), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`fcf06f1`](https://github.com/generaltranslation/gt/commit/fcf06f1fa1ca79e5e28b464fa1824dee124b701d), [`e43db74`](https://github.com/generaltranslation/gt/commit/e43db745b64eb982709ac7a72ca8199e53a9211f), [`3a8cb11`](https://github.com/generaltranslation/gt/commit/3a8cb11ae99ae5d1e4deed499e5c556aecf7461b), [`2c3f4f6`](https://github.com/generaltranslation/gt/commit/2c3f4f63d93b5427ee39c007f12add558597ffd5), [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf), [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67), [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67), [`bb107a8`](https://github.com/generaltranslation/gt/commit/bb107a80392a877076b96baed72cb14184b39a54), [`90042b1`](https://github.com/generaltranslation/gt/commit/90042b1fd35a046fe144d31f4f526682a51a3470), [`57f0acb`](https://github.com/generaltranslation/gt/commit/57f0acb1b3331dd1b8b0fb44b3665a9bbdb2b5e6), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b), [`96f428a`](https://github.com/generaltranslation/gt/commit/96f428a194a915560cef68d1d25169e061e87372), [`3832c15`](https://github.com/generaltranslation/gt/commit/3832c1538258281f066cc35a1851f897525d80a5), [`da7213c`](https://github.com/generaltranslation/gt/commit/da7213ce0275762885384baff6074a77c1cb8d5d), [`cdee423`](https://github.com/generaltranslation/gt/commit/cdee4235e61fa8e4ca35ab8ee002a634a2a30b9e), [`90042b1`](https://github.com/generaltranslation/gt/commit/90042b1fd35a046fe144d31f4f526682a51a3470), [`c30676f`](https://github.com/generaltranslation/gt/commit/c30676f5117c50016bd32ebda7f0d37c35109475), [`6440bd1`](https://github.com/generaltranslation/gt/commit/6440bd10bada166a09960c515615009b4705bc21), [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf), [`95bec0c`](https://github.com/generaltranslation/gt/commit/95bec0c37201aa0edbb2eb5acfc993c8207ab8b3), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`cc73381`](https://github.com/generaltranslation/gt/commit/cc73381cc669133956a183e776a14d4beaaa3920), [`8dde4bb`](https://github.com/generaltranslation/gt/commit/8dde4bbebdb0f78cd3ef32c3cdf287963baee79b), [`3c013b5`](https://github.com/generaltranslation/gt/commit/3c013b5bb8f572a4014df12bd78dba243b24099b), [`726168a`](https://github.com/generaltranslation/gt/commit/726168a36d149b60dccb3c84d59cda64c8413460), [`67eeb1d`](https://github.com/generaltranslation/gt/commit/67eeb1d720d272e5b138d1c45f815ce24f8e1f45), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279), [`5cb51b4`](https://github.com/generaltranslation/gt/commit/5cb51b453238dae971e85b5437ab63902fffddf6), [`c0f8d3d`](https://github.com/generaltranslation/gt/commit/c0f8d3db3f41915ab1cf677537fe2776f9cbaf84), [`b078069`](https://github.com/generaltranslation/gt/commit/b0780694a444ac3c8a08b91ad7753758c3e79e05), [`a191c9a`](https://github.com/generaltranslation/gt/commit/a191c9a9793f4f402b23bc3be4920af8c734f6d1), [`ada6894`](https://github.com/generaltranslation/gt/commit/ada6894744c2c8b32bb2866bc2cf80aaca035626), [`886232a`](https://github.com/generaltranslation/gt/commit/886232a680c8d384ff4c293743080e3c31c996aa), [`fe4122c`](https://github.com/generaltranslation/gt/commit/fe4122c428c7e279ba5efd3e27b1cc0d521693ca), [`b6ff9c3`](https://github.com/generaltranslation/gt/commit/b6ff9c341902333f14652b3964e7af42e3b21d93), [`b05e6d7`](https://github.com/generaltranslation/gt/commit/b05e6d7133ad445d1a484fe8fe7557d67cdb7d49), [`124bbf0`](https://github.com/generaltranslation/gt/commit/124bbf0261fdf7213f56137439de6339deb4634f), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279), [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67), [`7d841de`](https://github.com/generaltranslation/gt/commit/7d841de0fa7887c536ebcabad1142316aa35a0e7), [`85454c2`](https://github.com/generaltranslation/gt/commit/85454c2fdd6cf64da718bbd0a340df729410dc23), [`c8e2b0b`](https://github.com/generaltranslation/gt/commit/c8e2b0baecfcbd450eaa4930af9c1f41c4173d52), [`d666481`](https://github.com/generaltranslation/gt/commit/d666481034f5b2a359293bf03ff5a82e62fda904), [`5854cdd`](https://github.com/generaltranslation/gt/commit/5854cdd5cbf22c919d6b6486cd44e2ed6c158130), [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f), [`9c0ad37`](https://github.com/generaltranslation/gt/commit/9c0ad378c2d91a285b89aa975ef7328357430964), [`1a5e9ae`](https://github.com/generaltranslation/gt/commit/1a5e9ae91f560ed2507cdbcf12a7c639fda4568f), [`e29f6f9`](https://github.com/generaltranslation/gt/commit/e29f6f991145fb02691ecdd98514844f131e212c), [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07), [`0604209`](https://github.com/generaltranslation/gt/commit/0604209bed808215a4f2489bd05af0e1973f69d8), [`20222d5`](https://github.com/generaltranslation/gt/commit/20222d5ca9e6f5a196fa17a1cdd9cb1e5264d808), [`1a8e58d`](https://github.com/generaltranslation/gt/commit/1a8e58d5dbbe130294ef9f3facfe06748fd0b68e), [`002f579`](https://github.com/generaltranslation/gt/commit/002f579af9bdd0585d27a7aaa43eb0a72d253843), [`d933cfb`](https://github.com/generaltranslation/gt/commit/d933cfb58cdd949f6cee0ac7f47317b627610209), [`a8cafdf`](https://github.com/generaltranslation/gt/commit/a8cafdf44d53fb67eb071b044196977f74657146), [`1754055`](https://github.com/generaltranslation/gt/commit/17540550bcc88a0c8fd563085ca35350da8728c0), [`cf23e00`](https://github.com/generaltranslation/gt/commit/cf23e0084160dbe3a98f0f7dc91b0224b8a5dc08), [`040ea63`](https://github.com/generaltranslation/gt/commit/040ea63fbf42e33e5a51611af8aa32b2bc4f025c), [`27c26cd`](https://github.com/generaltranslation/gt/commit/27c26cd0a5952b69446d5dd6c9cdb5dbc5a81e2b), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279)]:
  - generaltranslation@12.0.0
  - @generaltranslation/api@12.0.0
  - @generaltranslation/format@12.0.0

## 12.0.0-samsara.23

### Patch Changes

- Updated dependencies [268d9d4]
  - @generaltranslation/api@12.0.0-samsara.23
  - generaltranslation@12.0.0-samsara.23
  - @generaltranslation/format@12.0.0-samsara.23

## 12.0.0-samsara.22

### Patch Changes

- 20222d5: Clarify parameter, option and component prop descriptions and defaults in IntelliSense and the v12 SDK reference. Runtime behavior is unchanged.
- Updated dependencies [20222d5]
  - @generaltranslation/api@12.0.0-samsara.22
  - @generaltranslation/format@12.0.0-samsara.22
  - generaltranslation@12.0.0-samsara.22

## 12.0.0-samsara.21

### Patch Changes

- generaltranslation@12.0.0-samsara.21
  - @generaltranslation/format@12.0.0-samsara.21
  - @generaltranslation/api@12.0.0-samsara.21

## 12.0.0-samsara.20

### Patch Changes

- Updated dependencies [124bbf0]
  - @generaltranslation/api@12.0.0-samsara.20
  - generaltranslation@12.0.0-samsara.20
  - @generaltranslation/format@12.0.0-samsara.20

## 12.0.0-samsara.19

### Patch Changes

- Updated dependencies [be8f9b0]
- Updated dependencies [d666481]
  - generaltranslation@12.0.0-samsara.19
  - @generaltranslation/format@12.0.0-samsara.19
  - @generaltranslation/api@12.0.0-samsara.19

## 12.0.0-samsara.18

### Minor Changes

- a1be5fc: `ignoreFields` no longer resets a field to the source document's value when importing over an existing translation: the translated document keeps the value it has, and the source's value is copied only where it has none, such as on a new translation or a newly added block. The new `preserveFields` option keeps the previous behavior and copies the source's value on every import.

### Patch Changes

- e4eac56: `skipFields` now keeps the translated document's own value when importing over an existing translation, at any depth. Before, a skipped field nested in an object or array item was removed from the translated document instead of being left alone.
- Updated dependencies [8525f79]
  - @generaltranslation/api@12.0.0-samsara.18
  - generaltranslation@12.0.0-samsara.18
  - @generaltranslation/format@12.0.0-samsara.18

## 12.0.0-samsara.17

### Major Changes

- 9c0ad37: **Breaking:** a config has to name its `defaultLocale`. GT no longer assumes that source text is written in English when the config says nothing.

  - `initializeGT()` of every package, `initializeGTSPA()`, `createGT()` of `gt-vue` and `gtPlugin()` of `gt-sanity` throw an error that says so when the config has no `defaultLocale`. Their types require it, and so does the `GTConfig` type and the schema of `gt.config.json`.
  - `withGTConfig()` of `gt-next` takes it from its options or from `gt.config.json`, and fails the build when neither names it. A module that imports `gt-next` outside a build that went through `withGTConfig()`, as a unit test does, is no longer set up with English: what needs a locale there says that GT is not initialized.
  - `mSource()` formats in the config's default locale, so it needs GT set up first. A message can still be written with `msg()` before that.
  - The `/testing` entries of `gt-react` and `gt-react-native` no longer set themselves up when they are imported. Call their `initializeGT({ defaultLocale })` once, in the setup file of the tests.
  - The Babel plugin of `gt-react-native` adds no `Intl` polyfill when it finds no locale to add the data of. It used to add them with the data of English.
  - `gtPlugin()` of `gt-sanity` requires `sourceLocale` or `defaultLocale` in its type too.
  - A config file that lacks a required key is reported as `key: Required, but missing`.

  To migrate, add `"defaultLocale"`, the locale your source text is written in, to `gt.config.json` or to the config you pass in.

- 52ba58f: **Breaking:** gt-sanity supports Sanity Studio v6 and v7. It needs `sanity` `^6.27.0 || ^7.0.0`, with `@sanity/schema` in the same range, and React `^19.2.2`. Studio 6.9 to 6.26 is no longer supported. The package stays ESM-only and needs Node.js 22.21 or later. Studio v7 itself needs React `^19.3.1` and styled-components `^6.7.0`.

  - `@sanity/document-internationalization` 7 and `sanity-plugin-internationalized-array` 6 replace 6 and 5, the first majors that install in a Studio v7 project. gt-sanity re-exports both; their APIs did not change. `@sanity/language-filter` 6, which `sanity-plugin-internationalized-array` needs, is now a dependency and installs with gt-sanity.
  - `@sanity/ui` and `@sanity/icons` are dependencies instead of peer dependencies.
  - The Translations tool loads when it is first opened, so the Studio's first load no longer includes it.

- d933cfb: Every General Translation package now releases under one shared version number, starting at 12.0.0. A package whose number jumps, such as `gt` from 3 to 12, has no extra changes because of the jump.

### Patch Changes

- 4e78cca: Declare the type packages that the published declarations import. The React packages list `@types/react` as an optional peer dependency, from the oldest version their declarations and client components type-check with: 18.2.8 for `gt-react`, `gt-next`, `gt-tanstack-start` and `@generaltranslation/react-core`, 18.2.6 for `gt-rrweb`, and 19.0.0 for `gt-react-native` and `gt-payload`. In a pnpm workspace with `hoist=false` where only the app, not the workspace root, depends on `@types/react`, TypeScript could not find React's types from inside these packages, and with `skipLibCheck` on, component props silently became `any`. `GTProvider` from `gt-react/testing` and `gt-react-native/testing` returns `ReactElement`, where its inferred type needed `@types/react` 19.1. `gt-react-native` lists `@types/babel__core` as a dependency, for the types of `gt-react-native/plugin`. `gt-remark` lists `unified` and `@types/mdast` as dependencies, like other remark plugins. `gt-react` no longer lists `react-dom` as a peer dependency, because it does not import it. No public API changes.
- 67eeb1d: More fixes found by checking every array and record lookup (`noUncheckedIndexedAccess`):

  - `gt-payload`: a translation whose inline tag has a negative number, such as `data-gt-link--1`, is reported as an unknown link or text style, on an element without text too. It passed validation and produced a node with no type.
  - `gt-sanity`: an array member whose HTML holds no block, such as an empty `<div></div>`, is left out like any other member that cannot be read; it became a block with no children. A translation status the API does not return counts as not found.
  - `gt-vue`: a `<Branch>` or `<Plural>` option named like an `Object.prototype` member, such as `constructor`, no longer reads the inherited value.

- 03cd970: Update `@portabletext/to-html` to 6 and `@portabletext/block-tools` to 6. Nested list items serialize and deserialize as before. The package manifest no longer has a `module` field, and its `exports` map drops the redundant `import` condition. Import paths are unchanged.
- 1754055: From `main` (gt-sanity 4.0.38): saving local edits no longer marks changed content as already translated. **Save Local Edits** (the button and the toggle) now only replaces a finished translation General Translation already holds for the same source, and skips locales that have not been translated from the current source yet. Uploading documents together with translations made elsewhere is now a separate **Upload Existing** button (#3015).
- Updated dependencies [03cd970]
- Updated dependencies [568b308]
- Updated dependencies [0a1d1aa]
- Updated dependencies [8de189a]
- Updated dependencies [57f0acb]
- Updated dependencies [95bec0c]
- Updated dependencies [67eeb1d]
- Updated dependencies [b6ff9c3]
- Updated dependencies [5854cdd]
- Updated dependencies [9c0ad37]
- Updated dependencies [03cd970]
- Updated dependencies [d933cfb]
- Updated dependencies [a8cafdf]
- Updated dependencies [1754055]
  - @generaltranslation/api@12.0.0-samsara.17
  - generaltranslation@12.0.0-samsara.17
  - @generaltranslation/format@12.0.0-samsara.17

## 5.0.0-samsara.7

### Patch Changes

- Updated dependencies [8954422]
  - generaltranslation@10.0.0-samsara.14

## 5.0.0-samsara.6

### Patch Changes

- generaltranslation@10.0.0-samsara.13
- @generaltranslation/format@1.0.0-samsara.13

## 5.0.0-samsara.5

### Patch Changes

- Updated dependencies [8f82244]
- Updated dependencies [fcf06f1]
- Updated dependencies [8f82244]
- Updated dependencies [da7213c]
- Updated dependencies [fa6bee9]
- Updated dependencies [fcf06f1]
- Updated dependencies [e43db74]
- Updated dependencies [3a8cb11]
- Updated dependencies [a43f5a2]
- Updated dependencies [a43f5a2]
- Updated dependencies [90042b1]
- Updated dependencies [da7213c]
- Updated dependencies [90042b1]
- Updated dependencies [5b1c74c]
- Updated dependencies [fe4122c]
- Updated dependencies [b05e6d7]
- Updated dependencies [5b1c74c]
- Updated dependencies [a43f5a2]
- Updated dependencies [85454c2]
- Updated dependencies [1a8e58d]
- Updated dependencies [5b1c74c]
  - @generaltranslation/api@0.7.0-samsara.4
  - generaltranslation@10.0.0-samsara.12
  - @generaltranslation/format@1.0.0-samsara.12

## 5.0.0-samsara.4

### Patch Changes

- ea9a12e: From `main` (gt-sanity 4.0.36): the Translate dialog on a document has a **Retranslate** button that translates the selected locales again from scratch, even when the document has not changed (#2899). Retranslating no longer risks importing the translation it replaces when a retry follows a failed retranslation, or when one starts before the dialog has finished loading (#2901).
- Updated dependencies [622199e]
- Updated dependencies [7d841de]
- Updated dependencies [c8e2b0b]
  - @generaltranslation/format@1.0.0-samsara.11
  - generaltranslation@10.0.0-samsara.11

## 5.0.0-samsara.3

### Patch Changes

- Updated dependencies [2c3f4f6]
- Updated dependencies [3b0eeea]
- Updated dependencies [2c3f4f6]
- Updated dependencies [2c3f4f6]
- Updated dependencies [cdee423]
- Updated dependencies [c30676f]
- Updated dependencies [5cb51b4]
- Updated dependencies [c0f8d3d]
- Updated dependencies [b078069]
  - @generaltranslation/api@0.7.0-samsara.3
  - generaltranslation@10.0.0-samsara.10
  - @generaltranslation/format@1.0.0-samsara.10

## 5.0.0-samsara.2

### Major Changes

- 831d39f: Remove the remaining backward compatibility:
  - The `internationalizedArray` plugin option is removed; use `fieldLevelLocalization`.
  - The legacy object-keyed `'field'` translation level is removed: `BaseDocumentSerializer(schema).serializeDocument(doc, stopTypes?, serializers?)` no longer takes `translationLevel` or `baseLang`, and `BaseDocumentMerger.fieldLevelMerge` and `languageObjectFieldFilter` are removed. Use `translationLevel: 'internationalizedArray'`.
  - The Translations Tab types `Adapter`, `ExportForTranslation`, `ImportTranslation`, and `TranslationsTabConfigOptions` are no longer exported, and the unused Translations Tab adapter and configuration modules are removed.
  - The warning for the field-level options removed in 3.0.0 (`typePrefix`, `includeCompatibilityTypes`, `components`) is removed.
  - `GTPluginConfig` no longer accepts `devApiKey`, `apiKey`, `userTokenProvider`, `baseUrl`, or `targetLocale`; the API key comes from the Studio secrets, and the others had no effect.
  - `GTPluginConfig` no longer accepts `projectId`, which had no effect; the project comes from the Studio secrets. Each request builds a project-scoped `new GeneralTranslation({ apiKey: secrets.secret, projectId: secrets.project })`; a missing API key secret fails with a gt-sanity error. Locale labels use a credential-free `GTIntl`.

### Patch Changes

- ea429a2: Locale options now take their types from `GTConfig` or `LocaleConfig` instead of repeating them: `VueCompilerOptions`, gt-vue's `CreateGTOptions` and `InitializeGTSPAOptions`, gt-sanity's `GTPluginConfig`, gt-payload's `GtPluginOptions` and the gt-react-native plugin's `config` option. The accepted values are unchanged. gt-sanity links to the dashboard URL from `generaltranslation`.
- e29f6f9: Resolve option defaults once, where the options are accepted, and pass required values to the code below. No behaviour change for apps.
  - `@generaltranslation/api` exports `DEFAULT_TIMEOUT_MS`, the default request timeout.
  - `gt-i18n/internal`: `I18nConfig`'s `resolveSupportedLocale(candidates)` no longer takes a config override and uses the configuration GT was initialized with. `determineSupportedLocale(candidates)` is removed; use `determineLocale(candidates)`, which matches the same way. `LocaleResolverConfig` is no longer exported.
  - `gt-i18n/internal/compat`: `new DictionaryManager()` takes a config with `dictionary`, `loadDictionary` and `cacheExpiryTime` all set. `initializeDictionaryManager()` still accepts the optional params and fills in the defaults.

- 831d39f: Use canonical GT operations. Report upload failures in Studio and the console, and exclude failed source uploads from translation and existing-translation uploads. Synchronize the project's default locale with the configured source locale after uploading; warn and continue if the API key lacks the permission to update it. Studio toasts show the API's error message, followed by a hint for billing, locale, plan, permission and API key errors instead of advice to retry. Checking translation status reads only failures that may clear as no translations ready yet, and downloading translations leaves retries to the API transport; both report other errors instead of showing no translations. Studio uses the project's existing default branch and no longer renames it to `main`.
- 82999f0: Import `LocaleConfig`, format types, and API types from `@generaltranslation/format` and `@generaltranslation/api` instead of through `generaltranslation` (`GTIntl` still comes from `generaltranslation`, which fills in its defaults), and re-export the document internationalization plugin directly from `@sanity/document-internationalization`. gt-sanity now depends directly on `@generaltranslation/format` and `@generaltranslation/api`. No public API change.
- 943c094: Import types and helpers from their single owning entry now that the types-only subpaths are removed. No public API change.
- Updated dependencies [ac29d18]
- Updated dependencies [ac29d18]
- Updated dependencies [ac29d18]
- Updated dependencies [ac29d18]
- Updated dependencies [ac29d18]
- Updated dependencies [8ba23e5]
- Updated dependencies [82999f0]
- Updated dependencies [ba09ee2]
- Updated dependencies [ac29d18]
- Updated dependencies [96f428a]
- Updated dependencies [2d7f9bd]
- Updated dependencies [ba09ee2]
- Updated dependencies [ba09ee2]
- Updated dependencies [63b6748]
- Updated dependencies [ea429a2]
- Updated dependencies [82999f0]
- Updated dependencies [ba09ee2]
- Updated dependencies [ba09ee2]
- Updated dependencies [943c094]
- Updated dependencies [ba09ee2]
- Updated dependencies [82999f0]
- Updated dependencies [96f428a]
- Updated dependencies [3832c15]
- Updated dependencies [943c094]
- Updated dependencies [a191c9a]
- Updated dependencies [2d7f9bd]
- Updated dependencies [1a5e9ae]
- Updated dependencies [e29f6f9]
  - @generaltranslation/api@0.7.0-samsara.2
  - generaltranslation@10.0.0-samsara.9
  - @generaltranslation/format@1.0.0-samsara.9

## 4.1.0

### Minor Changes

- [#3274](https://github.com/generaltranslation/gt/pull/3274) [`a1be5fc`](https://github.com/generaltranslation/gt/commit/a1be5fc4cf4b23b4f6e614dcfbdf5f502a7ebb69) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - `ignoreFields` no longer resets a field to the source document's value when importing over an existing translation: the translated document keeps the value it has, and the source's value is copied only where it has none, such as on a new translation or a newly added block. The new `preserveFields` option keeps the previous behavior and copies the source's value on every import.

## 4.0.41

### Patch Changes

- [#3253](https://github.com/generaltranslation/gt/pull/3253) [`e4eac56`](https://github.com/generaltranslation/gt/commit/e4eac56806fc9ddbe7dad35ac90bbd4c96fec2af) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - `skipFields` now keeps the translated document's own value when importing over an existing translation, at any depth. Before, a skipped field nested in an object or array item was removed from the translated document instead of being left alone.

## 4.0.40

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.15

## 4.0.39

### Patch Changes

- Updated dependencies [[`b7547d9`](https://github.com/generaltranslation/gt/commit/b7547d9b175143c0431fa575022d390827cb46db)]:
  - generaltranslation@9.5.14

## 4.0.38

### Patch Changes

- [#3015](https://github.com/generaltranslation/gt/pull/3015) [`1ec94f1`](https://github.com/generaltranslation/gt/commit/1ec94f135bae60d9720362a14baadb2c673730f8) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Saving local edits no longer marks changed content as already translated. **Save Local Edits** (the button and the toggle) now only replaces a finished translation General Translation already holds for the same source, and skips locales that have not been translated from the current source yet. Uploading documents together with translations made elsewhere is now a separate **Upload Existing** button.

## 4.0.37

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.13

## 4.0.36

### Patch Changes

- [#2899](https://github.com/generaltranslation/gt/pull/2899) [`a2617e0`](https://github.com/generaltranslation/gt/commit/a2617e0d7665fa2bab7b437b66c8bcbe40618cee) Thanks [@ruymon](https://github.com/ruymon)! - The Translate dialog on a document has a **Retranslate** button that translates the selected locales again from scratch, even when the document has not changed. Use it to replace a stored translation that came back wrong without editing the source document.

- [#2901](https://github.com/generaltranslation/gt/pull/2901) [`b976776`](https://github.com/generaltranslation/gt/commit/b976776a940ae1b1ec251d8c715c8a3cc0452618) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Retranslating a document no longer risks importing the translation it replaces. Retrying after a failed retranslation, or starting one before the Translate dialog has finished loading, could let auto-import bring back the old translation.

## 4.0.36-samsara.1

### Patch Changes

- generaltranslation@10.0.0-samsara.8

## 4.0.36-samsara.0

### Patch Changes

- generaltranslation@10.0.0-samsara.7

## 4.0.35

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.12

## 4.0.35-samsara.3

### Patch Changes

- Updated dependencies [6440bd1]
- Updated dependencies [ada6894]
  - generaltranslation@10.0.0-samsara.6

## 4.0.35-samsara.2

### Patch Changes

- Updated dependencies [886232a]
  - generaltranslation@10.0.0-samsara.5

## 4.0.35-samsara.1

### Patch Changes

- Updated dependencies [7ef8d91]
- Updated dependencies [7ef8d91]
- Updated dependencies [3c013b5]
  - generaltranslation@10.0.0-samsara.4

## 4.0.35-samsara.0

### Patch Changes

- cf23e00: From `main` (gt-sanity 4.0.33): `previewUrl` resolvers get the Sanity language id of the page as a second argument, `resolve(doc, { language })`, so each locale links to its own page, and imported translations send their page as their preview URL (#2653). Save Local Edits sends each uploaded translation's page as its preview URL (#2656).
- Updated dependencies [cf23e00]
  - generaltranslation@10.0.0-samsara.3

## 4.0.34

### Patch Changes

- Updated dependencies [[`b3c3647`](https://github.com/generaltranslation/gt/commit/b3c3647239a6c44c3549e722b7001b83624865f8)]:
  - generaltranslation@9.5.11

## 4.0.33

### Patch Changes

- [#2653](https://github.com/generaltranslation/gt/pull/2653) [`e1c64a3`](https://github.com/generaltranslation/gt/commit/e1c64a3c27c7a05ffeb81eb2d04ace795d0c3ab5) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - `previewUrl` resolvers now get the Sanity language id of the page as a second argument, `resolve(doc, { language })`, so each locale links to its own page. Imported translations send their page as their preview URL, resolved from the document they were written to. Adds `updateFiles` to the API client and adapter for updating source files and translations.

- [#2627](https://github.com/generaltranslation/gt/pull/2627) [`9abfcf9`](https://github.com/generaltranslation/gt/commit/9abfcf9ae2fc0b16f79d4d054305f341129bf1a2) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - With `allowNonDefaultSourceLocales`, a document that stopped being its translation group's original no longer gets translations written over it or published from it:
  - Importing never patches the original's own draft, even when its group records the original under the target locale too.
  - Translate All leaves out an original whose language was changed to the source locale; its group still records it in its original language, so its translations could not be imported.
  - Automatic import, and the reference patching and publishing after it, run only while the open document is verified as its group's original.

- [#2605](https://github.com/generaltranslation/gt/pull/2605) [`e3a7269`](https://github.com/generaltranslation/gt/commit/e3a72690b797d2bc924d230dd2fe3e3c7f260fce) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add a `previewUrl` option that sends General Translation the page each source document is shown on, so reviewers can open a string where it appears. Set `origin` to your site and `locations` to each document type's page, in the shape of `presentationTool`'s `resolve.locations` (the Presentation tool itself is not required); each document links to its first location in its published version.

- [#2656](https://github.com/generaltranslation/gt/pull/2656) [`7a04ae5`](https://github.com/generaltranslation/gt/commit/7a04ae500ec2f4c840cc1ccf5838cac0261527bb) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Save Local Edits now sends each uploaded translation's page as its preview URL, so translations made before `previewUrl` was set get preview links without re-importing them.

- Updated dependencies [[`e1c64a3`](https://github.com/generaltranslation/gt/commit/e1c64a3c27c7a05ffeb81eb2d04ace795d0c3ab5)]:
  - generaltranslation@9.5.10

## 4.0.33-samsara.1

### Patch Changes

- generaltranslation@10.0.0-samsara.2

## 4.0.33-samsara.0

### Patch Changes

- 9abfcf9: With `allowNonDefaultSourceLocales`, a document that stopped being its translation group's original no longer gets translations written over it or published from it:
  - Importing never patches the original's own draft, even when its group records the original under the target locale too.
  - Translate All leaves out an original whose language was changed to the source locale; its group still records it in its original language, so its translations could not be imported.
  - Automatic import, and the reference patching and publishing after it, run only while the open document is verified as its group's original.

- e3a7269: Add a `previewUrl` option that sends General Translation the page each source document is shown on, so reviewers can open a string where it appears. Set `origin` to your site and `locations` to each document type's page, in the shape of `presentationTool`'s `resolve.locations` (the Presentation tool itself is not required); each document links to its first location in its published version.
- Updated dependencies [22b6915]
- Updated dependencies [f3ed76d]
- Updated dependencies [4b6ea22]
- Updated dependencies [cc73381]
- Updated dependencies [726168a]
- Updated dependencies [040ea63]
  - generaltranslation@10.0.0-samsara.1

## 4.0.32

### Patch Changes

- Updated dependencies [[`c460193`](https://github.com/generaltranslation/gt/commit/c46019337dda8440a7174d783ad94a0f9b15f79a)]:
  - generaltranslation@9.5.9

## 4.0.31

### Patch Changes

- [#2581](https://github.com/generaltranslation/gt/pull/2581) [`b2fbea2`](https://github.com/generaltranslation/gt/commit/b2fbea2d25d05ca318b1c38264aff5a78dd86fbd) Thanks [@eoinest](https://github.com/eoinest)! - Add the opt-in `allowNonDefaultSourceLocales` option (off by default) to translate documents written in a locale other than `sourceLocale` from the Translate dialog on that document. Each translation group has one original; gt-sanity records it on the group's metadata (`gtSourceLanguage`) when it is not in `sourceLocale`, and translations of a group cannot be translated from. Translate All still only covers originals in `sourceLocale`. With the option off, gt-sanity behaves as before.

## 4.0.30

### Patch Changes

- [#2567](https://github.com/generaltranslation/gt/pull/2567) [`40b3939`](https://github.com/generaltranslation/gt/commit/40b3939e8e25f42e6c82d08678b060627a206d16) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add a locale selector to the Translations page. Translate All, Import All, Import Missing, Save Local Edits, Patch References, and Publish Translations now act only on the selected locales, and each confirm dialog lists them.

## 4.0.30-samsara.0

### Patch Changes

- Updated dependencies [da7af80]
- Updated dependencies [bb107a8]
- Updated dependencies [002f579]
  - generaltranslation@10.0.0-samsara.0

## 4.0.29

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.8

## 4.0.28

### Patch Changes

- [#2517](https://github.com/generaltranslation/gt/pull/2517) [`7c6547c`](https://github.com/generaltranslation/gt/commit/7c6547cc95f15ab5e5f0c5ac3635df945de378f9) Thanks [@ruymon](https://github.com/ruymon)! - Re-importing a translation no longer overwrites a custom `languageField` (for example `locale`) with the source document's value.

## 4.0.28-samsara.0

### Patch Changes

- generaltranslation@9.5.8-samsara.0

## 4.0.27

### Patch Changes

- Updated dependencies [[`c220f39`](https://github.com/generaltranslation/gt/commit/c220f39182a61be3d8139bfe18c5bced0f2956dc)]:
  - generaltranslation@9.5.7

## 4.0.26

### Patch Changes

- [#2424](https://github.com/generaltranslation/gt/pull/2424) [`4e5c3e5`](https://github.com/generaltranslation/gt/commit/4e5c3e52b7b7a8a727671df722f9b5a7a6d4e93f) Thanks [@eoinest](https://github.com/eoinest)! - Fix content lost or changed when translations are imported:
  - Line breaks, tabs, and leading or repeated spaces in `text` and markdown fields are kept. Before, they were collapsed into single spaces.
  - String fields that contain tag-like text, such as `<br>` in markdown or `<b>` in a title, are translated. Before, they kept the source-language value. `null` entries in nested arrays no longer stop the export.
  - In Portable Text, inline objects such as references are kept in place with their `_key`, and the text after them is no longer lost or split into a separate block.
  - Links and other annotations keep all of their fields and their `_key`.
  - A marked span that is only a space, such as a bold space between two words, no longer disappears and glues the words together.
  - The `sup`, `sub`, `underline`, and custom decorators are kept.

  The HTML that documents are exported as has changed. Nothing is re-sent automatically: documents that are already translated keep their current translations until they are sent for translation again.

  If you customize serialization:
  - Inline objects without a custom serializer are exported as a `<span>` that carries the object, instead of an empty `<div>`. Custom annotations without a serializer are exported with their markDef instead of `<span class="unknown__pt__mark__…">`. Block rules that matched the old elements no longer match newly exported HTML; the plugin now restores these itself.
  - Wrapping a `link` serializer in `attachGTData` is no longer needed to keep a link's fields; the default link serializer does it.
  - A custom serializer for a document type itself receives the document's raw field values. Before, arrays and objects arrived already serialized as HTML.
  - `serializeObject` escapes string values, so HTML passed to it as a string is exported as text.

## 4.0.25

### Patch Changes

- Updated dependencies [[`fe9f4b8`](https://github.com/generaltranslation/gt/commit/fe9f4b898548b94d7809be18f5e0dd9e80987428)]:
  - generaltranslation@9.5.6

## 4.0.24

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.5

## 4.0.23

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.4

## 4.0.22

### Patch Changes

- Updated dependencies [[`24db902`](https://github.com/generaltranslation/gt/commit/24db9022171bb47160545d94691ba528d93a08f3)]:
  - generaltranslation@9.5.3

## 4.0.21

### Patch Changes

- Updated dependencies [[`458398d`](https://github.com/generaltranslation/gt/commit/458398de6b89cb7124a838581cc5660aac25574b)]:
  - generaltranslation@9.5.2

## 4.0.20

### Patch Changes

- Updated dependencies [[`5d75eb4`](https://github.com/generaltranslation/gt/commit/5d75eb475a9e36a61845f0368566a9d40466251c)]:
  - generaltranslation@9.5.1

## 4.0.19

### Patch Changes

- [#2205](https://github.com/generaltranslation/gt/pull/2205) [`78e3a57`](https://github.com/generaltranslation/gt/commit/78e3a57c19caffe8fbce2e9bc74e573071d662e8) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Expose diagnostics through the public `generaltranslation/diagnostics` subpath and fail fast with a diagnostic when an unsupported model provider would otherwise be forwarded and rejected by the server. Migrate the CLI to the diagnostics subpath and API version export, and report invalid model-provider settings with the validation diagnostic.

- [#2205](https://github.com/generaltranslation/gt/pull/2205) [`08e6d82`](https://github.com/generaltranslation/gt/commit/08e6d82df8f02045f43bfcc87b35e9a4ae4a9f69) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Expose successful job-poll responses through an `onPoll` hook. Route CLI font and wizard requests through the generated SDK, use the shared sequential job poller, and remove the retired hand-written HTTP client implementations.

- [#2205](https://github.com/generaltranslation/gt/pull/2205) [`abc7fea`](https://github.com/generaltranslation/gt/commit/abc7feaeb8be41709178d34db550d7af36c809af) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Consolidate CLI and Sanity request construction on the shared core API adapter, which now owns `createProject` and exposes raw project-info and job-status loaders for compatibility facades.

- Updated dependencies [[`87fa5b1`](https://github.com/generaltranslation/gt/commit/87fa5b17cc2dcd265bc96ab77259e4bc4a6c987f), [`78e3a57`](https://github.com/generaltranslation/gt/commit/78e3a57c19caffe8fbce2e9bc74e573071d662e8), [`0e87e42`](https://github.com/generaltranslation/gt/commit/0e87e42ac5d93a1c9ee1f5993d074d4c9a4ae387), [`370c31f`](https://github.com/generaltranslation/gt/commit/370c31f975cd1d2bfa9609ea1827c2900f812665), [`c734b08`](https://github.com/generaltranslation/gt/commit/c734b084f0a50d1b2787c86ec790403f88803650), [`322e927`](https://github.com/generaltranslation/gt/commit/322e9279b7efb17faf220e626a5a3696efc5d863), [`052d499`](https://github.com/generaltranslation/gt/commit/052d499556f3dcf7c6801d2ba91399783608e70b), [`d5649a4`](https://github.com/generaltranslation/gt/commit/d5649a4d9711c3f752a1706348398935bf44e8e1), [`abc7fea`](https://github.com/generaltranslation/gt/commit/abc7feaeb8be41709178d34db550d7af36c809af)]:
  - generaltranslation@9.5.0

## 4.0.18

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.4.3

## 4.0.17

### Patch Changes

- [#2320](https://github.com/generaltranslation/gt/pull/2320) [`0cccb3e`](https://github.com/generaltranslation/gt/commit/0cccb3e6b84914e73ff73f5968d8dfc8f3e465c4) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Upload Sanity documents under readable file names (`sanity/<type>/<title>`, using the document's `title`, `name`, or `slug`) instead of the raw document id, so they are recognizable in the General Translation dashboard. File identity is unchanged, so existing translations are reused and files are simply renamed on the next upload.

- Updated dependencies []:
  - generaltranslation@9.4.2

## 4.0.16

### Patch Changes

- Updated dependencies [[`90109bf`](https://github.com/generaltranslation/gt/commit/90109bf9ec4900819023176320629a5069fd7b51)]:
  - generaltranslation@9.4.1

## 4.0.15

### Patch Changes

- [#2215](https://github.com/generaltranslation/gt/pull/2215) [`5f5843b`](https://github.com/generaltranslation/gt/commit/5f5843b94066d9ee9c0703722105a189d2a4e3d5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Consolidate base64, file-content, locale-mapping, and job-polling seams in `generaltranslation/internal`, remove the generated API package's workspace dependency surface, and reuse the core helpers in the CLI and Sanity integration. `encodeBase64`, `decodeBase64`, `encodeFileContent`, and `decodeFileContent` are removed from `@generaltranslation/api` (and therefore `generaltranslation/api`); import the `generaltranslation/internal` equivalents instead.

- Updated dependencies [[`50098c6`](https://github.com/generaltranslation/gt/commit/50098c68e33b13585dde418e227cfca1cef3bf7e), [`5f5843b`](https://github.com/generaltranslation/gt/commit/5f5843b94066d9ee9c0703722105a189d2a4e3d5)]:
  - generaltranslation@9.4.0

## 4.0.14

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.3.1

## 4.0.13

### Patch Changes

- Updated dependencies [[`8e59be2`](https://github.com/generaltranslation/gt/commit/8e59be28c129b4b9509ce8897156de3282b2a295)]:
  - generaltranslation@9.3.0

## 4.0.12

### Patch Changes

- [#2180](https://github.com/generaltranslation/gt/pull/2180) [`3c33a75`](https://github.com/generaltranslation/gt/commit/3c33a75c738c2f433cfdf4e19d75b189c0100f38) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Route runtime and Sanity API requests through the generated General Translation API SDK while preserving the existing public interfaces and caller-configured runtime timeouts.

- Updated dependencies [[`8725a5c`](https://github.com/generaltranslation/gt/commit/8725a5c9235926cf1653a9306cca44045874c0dc), [`0e5d7e0`](https://github.com/generaltranslation/gt/commit/0e5d7e0efd48f98659a8229f7e48273070981f5b), [`3c33a75`](https://github.com/generaltranslation/gt/commit/3c33a75c738c2f433cfdf4e19d75b189c0100f38), [`4496e16`](https://github.com/generaltranslation/gt/commit/4496e161d7885f329bdfd7f4d04a7a58ed12d9d1), [`6ac4ba3`](https://github.com/generaltranslation/gt/commit/6ac4ba33a0230fb8aecae7c7677cfd38c361bd9c)]:
  - generaltranslation@9.2.0

## 4.0.11

### Patch Changes

- [#2237](https://github.com/generaltranslation/gt/pull/2237) [`c778ee5`](https://github.com/generaltranslation/gt/commit/c778ee5de6323afc31cc6ce75bde59072281e5e3) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Recreate a translation when `translation.metadata` points at a deleted document.

  References in `translation.metadata` are weak, so deleting a translated
  document leaves its entry behind. Importing a translation for that locale then
  resolved the stale reference to nothing and threw `Cannot read properties of
  undefined (reading '_id')`, surfacing as "could not be imported. This document
  was not changed." on every retry, with nothing to repair the metadata. The
  import now falls through to creating a fresh translated document, which
  replaces the stale entry.

  `findLatestDraft` is also typed `SanityDocument | undefined` to match what it
  actually returns, and a missing source document now throws a readable
  diagnostic instead of a `TypeError`.

## 4.0.10

### Patch Changes

- Updated dependencies [[`de66e5f`](https://github.com/generaltranslation/gt/commit/de66e5f41e05f22d51661faacae78b4fb3d86035)]:
  - generaltranslation@9.1.13

## 4.0.9

### Patch Changes

- Updated dependencies [[`44aabc7`](https://github.com/generaltranslation/gt/commit/44aabc734d99fab4fcab7faedc84d20b5772bde3)]:
  - generaltranslation@9.1.12

## 4.0.8

### Patch Changes

- Updated dependencies [[`091c964`](https://github.com/generaltranslation/gt/commit/091c964b45eba191d6e35bc1cdb93cc3683a3f71), [`b8a9679`](https://github.com/generaltranslation/gt/commit/b8a96797860f2bb7b12f3c307d47c9b1fead2096)]:
  - generaltranslation@9.1.11

## 4.0.7

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.1.10

## 4.0.6

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.1.9

## 4.0.5

### Patch Changes

- Updated dependencies [[`34845f9`](https://github.com/generaltranslation/gt/commit/34845f92d64fd9c94a712e4710e8958022066b7b)]:
  - generaltranslation@9.1.8

## 4.0.4

### Patch Changes

- Updated dependencies [[`f2204b9`](https://github.com/generaltranslation/gt/commit/f2204b990278865c54d14d337392930ea1ec31bf), [`b05b470`](https://github.com/generaltranslation/gt/commit/b05b4703fbbfd34a3cbee335c786e2e606346167)]:
  - generaltranslation@9.1.7

## 3.1.7-iris.0

### Patch Changes

- 5d8b78a: Migrate the package license from FSL-1.1-ALv2 to MIT.
- Updated dependencies [f2204b9]
- Updated dependencies [b05b470]
- Updated dependencies [5d8b78a]
  - generaltranslation@9.1.3-iris.0

## 4.0.3

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.1.6

## 4.0.2

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.1.5

## 4.0.1

### Patch Changes

- Updated dependencies [[`6607925`](https://github.com/generaltranslation/gt/commit/660792523b15d2e43e9752ea599e5229c1b45bc7)]:
  - generaltranslation@9.1.4

## 4.0.0

### Major Changes

- [#2096](https://github.com/generaltranslation/gt/pull/2096) [`88db50b`](https://github.com/generaltranslation/gt/commit/88db50b2ef3cc60871b516119e93f7fcdae9ed27) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add Sanity 6 support and drop the Sanity 5 generation.

  `gt-sanity` now targets `sanity` 6.9.2+ and `@sanity/ui` 4. Sanity moved from `@sanity/ui` 3 to 4 in 6.9.2, so Studios on 6.0 through 6.8 are still on the `@sanity/ui` 3 generation and should stay on `gt-sanity` 3.1.x.

  **Breaking changes**
  - **ESM-only.** The CommonJS build and the `require` export condition are removed, following `@sanity/ui` 4.
  - **Node.js 22.12+ required**, up from 18, matching `sanity` and `@sanity/ui` 4.
  - **Peer dependencies replace bundled Studio packages.** `@sanity/ui`, `@sanity/icons`, `@sanity/schema` and `@sanity/mutator` were previously regular dependencies. Because they are Studio runtime singletons, installing alongside a different Sanity generation nested a second copy, producing duplicate schema registries and duplicate styled-components theme contexts. They are now peer dependencies resolved from the host Studio.

  **Dependency fixes**
  - The `sanity` peer range was `>=5.0.0`, which admitted Sanity 6 even though the dependencies pinned the Sanity 5 generation. Installs resolved cleanly instead of warning, so the duplicate runtime was silent. The range is now `^6.9.2`.
  - Raised the `@sanity/document-internationalization` and `sanity-plugin-internationalized-array` floors to `^6.2.30` and `^5.1.27`. The previous floors could resolve to releases that only support `sanity` 5, a second path to a duplicated runtime.
  - Removed the unused `@sanity/util` dependency.

  **Fixes**
  - `gtStructureItems` now pins an `apiVersion` on the document lists it builds. Those lists supply a custom filter, and Sanity warns once per list when the version is omitted, which it has said will become an error. The version is shared with the plugin's Sanity client as `SANITY_API_VERSION`.
  - **Publish Translations silently skipped documents whose source locale had been relabelled.** Publish found the source entry in `translation.metadata` by matching `language` against the configured source locale. A metadata document written before that label changed — `en` to `en-US`, say — still carries the old code, so the subquery matched nothing and the whole group was dropped before publishing started, with no error. Importing was unaffected because it resolves documents by a different key, so publishing appeared to do nothing with no indication why. The inverse test had the same cause and a worse outcome: `language != $sourceLocale` treated a relabelled source entry as a translation and queued the source document itself for publishing. Source and translation entries are now told apart by which document they reference rather than by their language label.

  **Translation progress in the Translations tool**
  - **Translate All** stayed idle while a run was still in flight. The button only tracked the request, which resolves long before General Translation finishes, so the tool looked like the click had not registered. It now reads "Translating…" with a spinner until every enqueued locale reports back, and is disabled meanwhile so the same run cannot be submitted twice. The document-level view already behaved this way.
  - **Locale rows showed nothing during a bulk import.** Each row only tracked its own Import button, so `Import All` left every row reading "Ready to import" until it finished. Rows queued by a bulk import now read "Importing…" with a spinner and flip to "Imported" individually as each one lands. `getReadyFilesForImport` accepts an `onSelectedKeys` callback reporting the translation-status keys it selected; those keys index the status map the rows are built from, unlike the keys passed to `onImportSuccess`, which come from the downloaded file and can carry a different version than the one pinned at upload.

### Patch Changes

- [#2074](https://github.com/generaltranslation/gt/pull/2074) [`240a65e`](https://github.com/generaltranslation/gt/commit/240a65e9305a74cdfd4df07537fb4cfae8a2eac8) Thanks [@eoinest](https://github.com/eoinest)! - Migrate the package license from FSL-1.1-ALv2 to MIT.

- Updated dependencies [[`240a65e`](https://github.com/generaltranslation/gt/commit/240a65e9305a74cdfd4df07537fb4cfae8a2eac8)]:
  - generaltranslation@9.1.3

## 3.1.6

### Patch Changes

- [#2075](https://github.com/generaltranslation/gt/pull/2075) [`55f94e9`](https://github.com/generaltranslation/gt/commit/55f94e9ab5cae58589f5a658a4ff2e0858b965d7) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Stop document-level import from overwriting published translations.

  When a translation document already existed as a published document with no
  draft, importing a translation patched that published document directly, so
  translated content went live immediately with no draft to review, no publish
  step, and no regard for the auto-publish switch. Studios that already had
  localized documents — including ones set up with
  `@sanity/document-internationalization` before installing this plugin — hit
  this on their first import, because the existing `translation.metadata` is
  adopted and already points at published translations.

  Imports now seed a draft from the published state and patch the draft, matching
  what `internationalizedArrayPatch` and `commitResolvedRefs` already do.

## 3.1.5

### Patch Changes

- Updated dependencies [[`b00b93e`](https://github.com/generaltranslation/gt/commit/b00b93eb3b830b8528ef3dbd5f503ff76d1b338a)]:
  - generaltranslation@9.1.2

## 3.1.4

### Patch Changes

- [#2034](https://github.com/generaltranslation/gt/pull/2034) [`425292d`](https://github.com/generaltranslation/gt/commit/425292d534b82e9120baaff8ebf5a717f4338199) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Make the translation dialog's preferences configurable and persistent, stop
  reference patching from writing to published documents, and add a debug view.

  `autoRefresh`, `autoImport`, `autoPatchReferences`, `autoPublish`, and
  `preserveExistingTranslations` are now `gtPlugin` options, and whatever the user
  sets in the Studio is remembered in `localStorage` per project and dataset
  instead of resetting. Previously the document Translate dialog force-enabled
  auto-refresh, auto-patch-references, and auto-publish on every mount, so turning
  a switch off only lasted until the dialog was closed.

  The Translations tool footer now shows the installed plugin version alongside a
  **Debug info** button, which opens the plugin's effective configuration and
  offers to copy it: resolved source and target locales, `translationLevel`,
  matched documents, ignore/dedupe/skip rules, additional serializers, the active
  preferences, the Sanity project and dataset, and whether the secrets document
  was found. Intended to be pasted into a support request so a Studio's setup can
  be seen without a screenshare. The General Translation API key is never
  included — only whether one is set.

  Adds `gtStructureItems` and `gtStructure`, opt-in Studio structure helpers that
  group a translatable type's documents into a pane per locale instead of listing
  every translation alongside its source. The structure tool's layout belongs to
  `structureTool()` in the Studio config, so these are composed in rather than
  applied by the plugin.

  Clarifies the translation status UI:
  - Each locale now shows an explicit state — Not translated, Translating…, Ready
    to import, or Imported — instead of a progress bar that could only ever read
    0% or 100%, where 0% meant both "never translated" and "in progress".
  - The Translate button stays disabled and reads "Translating…" while a run is
    outstanding, so it cannot be enqueued twice.
  - The 10-second status poll no longer raises a toast on every tick; only a
    refresh the user asked for reports back.
  - The imported counter reads "N of M imported" against the configured locales.
    It previously divided by the number of currently-ready translations, which
    decays to zero as they are imported — producing "6/0".

  **Behavior changes:**
  - `autoPublish` and `autoPatchReferences` now default to `false`. Publishing
    puts content in front of readers and cannot be undone by turning the switch
    back off; reference patching edits documents you may consider finished. Set
    either to `true` to keep the previous behavior. Auto-import and auto-refresh
    still default to on, so translations continue to land without extra clicks.
  - **Auto-import no longer re-imports translations that were already complete
    when the dialog opened.** It fired for anything the API reported as ready,
    so reopening the Translate dialog silently re-imported every locale in turn,
    rewriting the translated documents and discarding edits made to them. It now
    applies only to translations that complete while the dialog is open, which is
    what "Auto-import when complete" describes. Translating again resets that
    baseline, so a fresh run still imports.
  - **Patch References no longer writes to published documents.** It resolved the
    translated document through `findLatestDraft`, which returns the published
    document when no draft exists — the normal state for an already-published
    translation — and patched that id, putting rewritten references live with no
    review step. It now seeds a draft from the published state and patches that,
    matching how internationalized-array imports already behave. The patch also
    no longer includes system fields (`_id`, `_rev`, `_createdAt`, `_updatedAt`).

## 3.1.3

### Patch Changes

- Updated dependencies [[`9b3eb92`](https://github.com/generaltranslation/gt/commit/9b3eb92fb1a916b5f47d15f51a9f39f6c62840a9)]:
  - generaltranslation@9.1.1

## 3.1.2

### Patch Changes

- Updated dependencies [[`bd961d1`](https://github.com/generaltranslation/gt/commit/bd961d1474547f7c6d470583c1b1190dce0112ca)]:
  - generaltranslation@9.1.0

## 3.1.1

### Patch Changes

- [#2006](https://github.com/generaltranslation/gt/pull/2006) [`8b1a01f`](https://github.com/generaltranslation/gt/commit/8b1a01f33168c90d5124d5987ddec08d5e8d47d4) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Fix a Studio crash when `locales` repeats a locale or includes the source locale

  `gtPlugin` built the `supportedLanguages` list as `[sourceLocale, ...locales]`
  without deduplicating, so a config like `{sourceLocale: 'en-US', locales:
  ['de-DE', 'en-US', ...]}` — the shape you get from spreading `gt.config.json` —
  registered `en-US` twice with `@sanity/document-internationalization`.

  That duplicate made the Translations menu list the locale twice and offset every
  language after it in `sanity-plugin-internationalized-array`, whose reorder
  effect then rewrote the translations array on every render and crashed the
  Studio with "Maximum update depth exceeded". It also produced duplicate
  initial-value template ids for each translatable document type.

  `locales` is now normalized to unique translation targets with the source locale
  removed.

## 3.1.0

### Minor Changes

- [#1997](https://github.com/generaltranslation/gt/pull/1997) [`d614ee0`](https://github.com/generaltranslation/gt/commit/d614ee07336c8dbad539f7c95403a704d621d83c) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add opt-in preservation of human-edited translations. With the new **Save local edits** toggle enabled, the translations Sanity already holds are uploaded to General Translation before a translation run, so content whose source text did not change keeps its existing wording instead of being regenerated. Translated documents (via `translation.metadata`, preferring drafts) and internationalized-array locale values are both covered.

  The toggle is off by default and shows an explanation before it can be enabled — turning it on means local content overwrites whatever General Translation holds for that source version, including a completed translation that has not been imported yet. Its initial state can be set with the `preserveExistingTranslations` plugin option.

  Also adds a **Save Local Edits** action, which uploads the translations already in Sanity (seeding source files as needed) without enqueueing a translation, and a **Retranslate from scratch** option in the Translate All dialog for deliberately regenerating translations — the plugin previously had no way to force a retranslation.

### Patch Changes

- [#1889](https://github.com/generaltranslation/gt/pull/1889) [`29cd6b8`](https://github.com/generaltranslation/gt/commit/29cd6b89f3587d3253cfadde6bec925d8697324b) Thanks [@bgub](https://github.com/bgub)! - Allow `awaitJobs()` to poll job IDs directly and reuse that shared polling implementation for CLI and Sanity project setup.

- Updated dependencies [[`29cd6b8`](https://github.com/generaltranslation/gt/commit/29cd6b89f3587d3253cfadde6bec925d8697324b)]:
  - generaltranslation@9.0.5

## 3.0.0

### Major Changes

- [#1981](https://github.com/generaltranslation/gt/pull/1981) [`0b2a13f`](https://github.com/generaltranslation/gt/commit/0b2a13f50b0ba9de6f5c56d359af2ed6afc644f1) Thanks [@brian-lou](https://github.com/brian-lou)! - Adopt `sanity-plugin-internationalized-array` as the field-level localization engine and add schema-options-based field exclusion.

  **Field-level localization is now powered by the reference plugin.** Enabling `fieldLevelLocalization` (or its `internationalizedArray` alias) in `gtPlugin` now auto-configures `sanity-plugin-internationalized-array` from your locales instead of generating gt-sanity's own schema types and Studio UI. Studio behavior (per-language add buttons, language labels, field actions) now always matches the native plugin, and studios that already register the plugin themselves can keep their setup — translation is shape-based and works either way.

  **Breaking changes:**
  - Removed the `createInternationalizedArrayTypes` export and the `FieldLevelUIComponents` type; gt-sanity no longer ships its own field-level input/item components.
  - Removed the `typePrefix`, `includeCompatibilityTypes`, and `components` options from `GTFieldLevelLocalizationConfig` (no native equivalent). Passing them logs a warning and they are ignored. Data created with a custom `typePrefix` is no longer detected; standard `internationalizedArray*` data is unaffected.
  - `gt-sanity` now re-exports `internationalizedArray`, `internationalizedArrayLanguageFilter`, and `isInternationalizedArrayItemType` from `sanity-plugin-internationalized-array` for direct use, and `GTFieldLevelLocalizationConfig` gained native passthrough options (`defaultLanguages`, `buttonLocations`, `buttonAddAll`, `languageDisplay`, `apiVersion`).

  **New: exclude fields from translation in the schema.** The serializer now honors `options.gt.exclude`, `options.documentInternationalization.exclude` (`@sanity/document-internationalization`), and `options.aiAssist.exclude` (`@sanity/assist`) on field definitions and on type definitions ("field or type", matching the native plugins' semantics), at any nesting depth — no need to maintain a parallel exclusion list in the plugin config. Exclusion via schema options and `localize: false` now also applies to fields of top-level object fields, which were previously not filtered.

### Patch Changes

- [#1982](https://github.com/generaltranslation/gt/pull/1982) [`00c688c`](https://github.com/generaltranslation/gt/commit/00c688c3a232e87a95dc515d1f60c6c9b039f80d) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Revamped Sanity UI

## 2.1.5

### Patch Changes

- Updated dependencies [[`bbf4eb0`](https://github.com/generaltranslation/gt/commit/bbf4eb0cf77160baa615776619acd7afe35697ba), [`f53bb5e`](https://github.com/generaltranslation/gt/commit/f53bb5ea4b4989a2a4ad3aebf464011f01e029ad)]:
  - generaltranslation@9.0.4

## 2.1.4

### Patch Changes

- [#1958](https://github.com/generaltranslation/gt/pull/1958) [`45e1452`](https://github.com/generaltranslation/gt/commit/45e14525b135177074e6d0ef9d3eafdb0eedf408) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Use the canonical library locale for serialization fallbacks.

## 2.1.3

### Patch Changes

- Updated dependencies [[`c658e7e`](https://github.com/generaltranslation/gt/commit/c658e7e1f6929965e3752a6828e3658dd8c527a8)]:
  - generaltranslation@9.0.3

## 2.1.2

### Patch Changes

- Updated dependencies [[`5d93858`](https://github.com/generaltranslation/gt/commit/5d9385872eb041af0991fc273d5eddd7a032e584), [`5721267`](https://github.com/generaltranslation/gt/commit/57212672a595c8c8578366636767bcbfe8ab6e57), [`8b9b440`](https://github.com/generaltranslation/gt/commit/8b9b4404b703b552b9aa327dc0ae85fce584c97c)]:
  - generaltranslation@9.0.2

## 2.1.1

### Patch Changes

- Updated dependencies [[`3ad93f8`](https://github.com/generaltranslation/gt/commit/3ad93f89da099ef345b707bf37db425662d87e2a)]:
  - generaltranslation@9.0.1

## 2.1.0

### Minor Changes

- [#1872](https://github.com/generaltranslation/gt/pull/1872) [`1f55474`](https://github.com/generaltranslation/gt/commit/1f554742c76bee81b194c480a20cb5b697fafd6c) Thanks [@brian-lou](https://github.com/brian-lou)! - Add support for field-level localization

### Patch Changes

- [#1873](https://github.com/generaltranslation/gt/pull/1873) [`2e57a08`](https://github.com/generaltranslation/gt/commit/2e57a08a3f8539400f0aef5b90fff25c0a44dce1) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Retrigger package publication after repairing release workspace dependency resolution.

## 2.0.22

### Patch Changes

- [#1866](https://github.com/generaltranslation/gt/pull/1866) [`53e61ab`](https://github.com/generaltranslation/gt/commit/53e61abbb4522631f252bcd268eae9c079dd9967) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Recover the stable releases skipped after the Odysseus version regression and publish the accumulated package changes under new npm versions.

## 2.0.18

### Patch Changes

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`d48604e`](https://github.com/generaltranslation/gt/commit/d48604e2171aa84c76873cacb6eb8d43c2f17546) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Trigger an odysseus prerelease patch for all publishable packages.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`e4a51d3`](https://github.com/generaltranslation/gt/commit/e4a51d3c937da25cbee31e9523a59dcf6130c61c) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Bump gt-sanity for a follow-up odysseus prerelease.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`c82d210`](https://github.com/generaltranslation/gt/commit/c82d21029e69a321ccbe44e0e2880216782c66f6) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Test the odysseus prerelease publishing flow with gt-sanity.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`5752fe8`](https://github.com/generaltranslation/gt/commit/5752fe81bf5b5deaae878638e0de99959bf719be) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Organize package entrypoint exports and replace re-export-only imports with direct export declarations.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`693288d`](https://github.com/generaltranslation/gt/commit/693288d632c42b923920a2fdd9ae2babc1bc28f5) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Remove internal source barrel exports and update imports to reference defining files directly.

- Updated dependencies [[`b72c30b`](https://github.com/generaltranslation/gt/commit/b72c30bc603562310a51b656fb003f1486315a8a), [`72e9e16`](https://github.com/generaltranslation/gt/commit/72e9e1643797be8e4ae1453897fd0b023fce2674), [`5adeede`](https://github.com/generaltranslation/gt/commit/5adeede157922d547a33a078d0f527f572c9a8b4), [`d48604e`](https://github.com/generaltranslation/gt/commit/d48604e2171aa84c76873cacb6eb8d43c2f17546), [`e12fb17`](https://github.com/generaltranslation/gt/commit/e12fb17d41cfa5fa231e64fe70423434739ea985), [`5752fe8`](https://github.com/generaltranslation/gt/commit/5752fe81bf5b5deaae878638e0de99959bf719be), [`97dc7f4`](https://github.com/generaltranslation/gt/commit/97dc7f4818476a319a54b1519e994a62d5a9a3a5), [`693288d`](https://github.com/generaltranslation/gt/commit/693288d632c42b923920a2fdd9ae2babc1bc28f5), [`2e85ebd`](https://github.com/generaltranslation/gt/commit/2e85ebd1528a4f99a8e36e1d8d6714a639040596), [`d5cf2d3`](https://github.com/generaltranslation/gt/commit/d5cf2d34f412ad49e8b2818fe788b870a5964d65), [`4986567`](https://github.com/generaltranslation/gt/commit/498656728741898a56ae348a536107bd92f95c04), [`795edc8`](https://github.com/generaltranslation/gt/commit/795edc8a2b3e91fc9801d726f4b5cd6fbbc98fb0)]:
  - generaltranslation@9.0.0

## 2.0.18-odysseus.8

### Patch Changes

- Updated dependencies [b72c30b]
- Updated dependencies [d5cf2d3]
  - generaltranslation@9.0.0-odysseus.6

## 2.0.18-odysseus.7

### Patch Changes

- Updated dependencies [72e9e16]
- Updated dependencies [5adeede]
- Updated dependencies [2e85ebd]
  - generaltranslation@9.0.0-odysseus.5

## 2.0.18-odysseus.6

### Patch Changes

- Updated dependencies [26faa87]
  - generaltranslation@9.0.0-odysseus.4

## 2.0.18-odysseus.5

### Patch Changes

- Updated dependencies [b1eef00]
  - generaltranslation@9.0.0-odysseus.3

## 2.0.18-odysseus.4

### Patch Changes

- [#1678](https://github.com/generaltranslation/gt/pull/1678) [`4b97bc3`](https://github.com/generaltranslation/gt/commit/4b97bc360b2869bbb6e5f214589ef84f6d58a660) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Organize package entrypoint exports and replace re-export-only imports with direct export declarations.

- Updated dependencies [[`4b97bc3`](https://github.com/generaltranslation/gt/commit/4b97bc360b2869bbb6e5f214589ef84f6d58a660), [`020c6bd`](https://github.com/generaltranslation/gt/commit/020c6bdd8c604bc07d80d75e8ea2ace1e70d7447)]:
  - generaltranslation@9.0.0-odysseus.2

## 2.0.18-odysseus.3

### Patch Changes

- [#1677](https://github.com/generaltranslation/gt/pull/1677) [`87d6320`](https://github.com/generaltranslation/gt/commit/87d6320d271a1bf455f4e283dc1bb23893c7ba64) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Remove internal source barrel exports and update imports to reference defining files directly.

- Updated dependencies [[`87d6320`](https://github.com/generaltranslation/gt/commit/87d6320d271a1bf455f4e283dc1bb23893c7ba64)]:
  - generaltranslation@9.0.0-odysseus.1

## 2.0.18-odysseus.2

### Patch Changes

- [#1508](https://github.com/generaltranslation/gt/pull/1508) [`cc1499d`](https://github.com/generaltranslation/gt/commit/cc1499d12789ffd7ee3c6ca20d2eec734a1c9575) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Trigger an odysseus prerelease patch for all publishable packages.

- Updated dependencies [[`cc1499d`](https://github.com/generaltranslation/gt/commit/cc1499d12789ffd7ee3c6ca20d2eec734a1c9575), [`bd0d788`](https://github.com/generaltranslation/gt/commit/bd0d7883601a183a31b47b36ea4ea2dca69c62d0)]:
  - generaltranslation@9.0.0-odysseus.0

## 2.0.18-odysseus.1

### Patch Changes

- [#1446](https://github.com/generaltranslation/gt/pull/1446) [`3f912c4`](https://github.com/generaltranslation/gt/commit/3f912c495930a2a9f57b9f28acf6ed8c10c8ba88) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Bump gt-sanity for a follow-up odysseus prerelease.

## 2.0.18-odysseus.0

### Patch Changes

- [#1443](https://github.com/generaltranslation/gt/pull/1443) [`8673f8f`](https://github.com/generaltranslation/gt/commit/8673f8f710824784659686750f4e41e2cd4ff067) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Test the odysseus prerelease publishing flow with gt-sanity.

## 2.0.20

### Patch Changes

- Updated dependencies [[`9709a2f`](https://github.com/generaltranslation/gt/commit/9709a2f2b97b9d8239298e39bb31e57692bbffd8)]:
  - generaltranslation@8.2.18

## 2.0.19

### Patch Changes

- Updated dependencies [[`3197028`](https://github.com/generaltranslation/gt/commit/319702855a7b129f95217d41be9f2402680a2f01)]:
  - generaltranslation@8.2.17

## 2.0.18

### Patch Changes

- Updated dependencies [[`e041312`](https://github.com/generaltranslation/gt/commit/e04131263dd61e469db977bcc196dc1283e773d0)]:
  - generaltranslation@8.2.16

## 2.0.21

### Patch Changes

- Updated dependencies [[`6945a98`](https://github.com/generaltranslation/gt/commit/6945a9871ea260dd999dcb2246c48b21134721f6)]:
  - generaltranslation@8.2.19

## 2.0.20

### Patch Changes

- Updated dependencies [[`9709a2f`](https://github.com/generaltranslation/gt/commit/9709a2f2b97b9d8239298e39bb31e57692bbffd8)]:
  - generaltranslation@8.2.18

## 2.0.19

### Patch Changes

- Updated dependencies [[`3197028`](https://github.com/generaltranslation/gt/commit/319702855a7b129f95217d41be9f2402680a2f01)]:
  - generaltranslation@8.2.17

## 2.0.18

### Patch Changes

- Updated dependencies [[`e041312`](https://github.com/generaltranslation/gt/commit/e04131263dd61e469db977bcc196dc1283e773d0)]:
  - generaltranslation@8.2.16

## 2.0.17

### Patch Changes

- [#1419](https://github.com/generaltranslation/gt/pull/1419) [`a877a2a`](https://github.com/generaltranslation/gt/commit/a877a2a5bd5ca47b199c6caf53a6d60d96e3a300) Thanks [@bgub](https://github.com/bgub)! - Improve diagnostic messages and package-local diagnostic formatting.

- Updated dependencies [[`bb3624e`](https://github.com/generaltranslation/gt/commit/bb3624e58546c334c04370a1f5a262238bd040fa), [`a877a2a`](https://github.com/generaltranslation/gt/commit/a877a2a5bd5ca47b199c6caf53a6d60d96e3a300)]:
  - generaltranslation@8.2.15

## 2.0.16

### Patch Changes

- Updated dependencies [[`73f3ac1`](https://github.com/generaltranslation/gt/commit/73f3ac1308df11c1e6230c13c1999bfc5f6afc99), [`425d3e4`](https://github.com/generaltranslation/gt/commit/425d3e4e6c61afd108c65c27f7693ba2470b33c6)]:
  - generaltranslation@8.2.14

## 2.0.15

### Patch Changes

- Updated dependencies [[`e88fd39`](https://github.com/generaltranslation/gt/commit/e88fd399683868d5af1fe2b0ba2974fe5b17d7a7), [`95f852a`](https://github.com/generaltranslation/gt/commit/95f852ae086ac79d2c446f4d3072d8fd18688796)]:
  - generaltranslation@8.2.13

## 2.0.14

### Patch Changes

- Updated dependencies [[`9eae4d9`](https://github.com/generaltranslation/gt/commit/9eae4d93476688b621c739683c8bac64cbf50bf0)]:
  - generaltranslation@8.2.12

## 2.0.13

### Patch Changes

- Updated dependencies [[`fecaf93`](https://github.com/generaltranslation/gt/commit/fecaf93d1dcae65598b3f81b8eeabaeb35be13c6)]:
  - generaltranslation@8.2.11

## 2.0.12

### Patch Changes

- [#1271](https://github.com/generaltranslation/gt/pull/1271) [`7b1fd81`](https://github.com/generaltranslation/gt/commit/7b1fd816f8c8c9f2997bc0b9abe2cabd1dab00e8) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - refactor(compiler): consolidate string extraction logic

- Updated dependencies [[`20276d0`](https://github.com/generaltranslation/gt/commit/20276d03cc1494e79d93d9dc131eee2815a4fae6)]:
  - generaltranslation@8.2.10

## 2.0.11

### Patch Changes

- Updated dependencies [[`ce0933a`](https://github.com/generaltranslation/gt/commit/ce0933ab102d34a0c38634f7c2b0d634c9a620a8)]:
  - generaltranslation@8.2.9

## 2.0.10

### Patch Changes

- Updated dependencies [[`b12d57d`](https://github.com/generaltranslation/gt/commit/b12d57dab1d5cb1f602c5ac24a702b48cda7f11e)]:
  - generaltranslation@8.2.8

## 2.0.9

### Patch Changes

- [#1265](https://github.com/generaltranslation/gt/pull/1265) [`5860bfe`](https://github.com/generaltranslation/gt/commit/5860bfe5aa14f0be40d7b01013fd3c4f7841b311) Thanks [@brian-lou](https://github.com/brian-lou)! - Fix bulk translation imports creating duplicate translated documents when draft and published source documents are both present or multiple ready versions target the same source locale pair.

## 2.0.8

### Patch Changes

- [#1260](https://github.com/generaltranslation/gt/pull/1260) [`e29d660`](https://github.com/generaltranslation/gt/commit/e29d6605e5883b640232de3f78a35de70fffafac) Thanks [@brian-lou](https://github.com/brian-lou)! - Add dedupeFields option

- Updated dependencies [[`e3a8008`](https://github.com/generaltranslation/gt/commit/e3a8008ed0a3ab82d053f549265f9de7829e94c5), [`fc3c699`](https://github.com/generaltranslation/gt/commit/fc3c699d2c952710cc975e26629ac309063dcbc7)]:
  - generaltranslation@8.2.7

## 2.0.7

### Patch Changes

- Updated dependencies [[`8b75420`](https://github.com/generaltranslation/gt/commit/8b7542091233fb2c87284a365cc9ab8ce70371d3)]:
  - generaltranslation@8.2.6

## 2.0.6

### Patch Changes

- Updated dependencies [[`02ef6fc`](https://github.com/generaltranslation/gt/commit/02ef6fcbd979247b9157e768e5a07b3285aaa6ec)]:
  - generaltranslation@8.2.5

## 2.0.5

### Patch Changes

- Updated dependencies [[`151f516`](https://github.com/generaltranslation/gt/commit/151f51686e52e70176f659a5d297a074a17fe20f)]:
  - generaltranslation@8.2.4

## 2.0.4

### Patch Changes

- Updated dependencies [[`792f96d`](https://github.com/generaltranslation/gt/commit/792f96d92386985f424bd40f678564b2371b8b47)]:
  - generaltranslation@8.2.3

## 2.0.3

### Patch Changes

- [#1177](https://github.com/generaltranslation/gt/pull/1177) [`190914f`](https://github.com/generaltranslation/gt/commit/190914fb4d5f88a98469f1c6f7d3b1608d39ad41) Thanks [@brian-lou](https://github.com/brian-lou)! - Add @sanity/document-internationalization as a dep

## 2.0.2

### Patch Changes

- Updated dependencies [[`5b85ccd`](https://github.com/generaltranslation/gt/commit/5b85ccd80b93b91eae9c873b258a13b6a57443c8)]:
  - generaltranslation@8.2.2

## 2.0.1

### Patch Changes

- [#1161](https://github.com/generaltranslation/gt/pull/1161) [`eca3d8d`](https://github.com/generaltranslation/gt/commit/eca3d8d8298969258bb4ab576b698c48cfbc318f) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Update logo blocks in READMEs

- Updated dependencies [[`eca3d8d`](https://github.com/generaltranslation/gt/commit/eca3d8d8298969258bb4ab576b698c48cfbc318f)]:
  - generaltranslation@8.2.1

## 2.0.0

### Major Changes

- [#1164](https://github.com/generaltranslation/gt/pull/1164) [`2df12cf`](https://github.com/generaltranslation/gt/commit/2df12cf1b28d1ae3fc75222c4aff270ce96a7c28) Thanks [@brian-lou](https://github.com/brian-lou)! - gt-sanity v2: React 19; additional config options
  See https://generaltranslation.com/en-US/blog/gt-sanity_v2_0_0 for more details.

## 1.1.31

### Patch Changes

- Updated dependencies [[`9d2349c`](https://github.com/generaltranslation/gt/commit/9d2349cfc41862d9e3d8364659b678055b9fa290), [`df6bea8`](https://github.com/generaltranslation/gt/commit/df6bea819a4274018d6d99c7d3e00e7c5372ccbc)]:
  - generaltranslation@8.2.0

## 1.1.30

### Patch Changes

- Updated dependencies [[`d7d9b99`](https://github.com/generaltranslation/gt/commit/d7d9b9952f3a96dde2b89f206d47c491d503727f)]:
  - generaltranslation@8.1.23

## 1.1.29

### Patch Changes

- Updated dependencies [[`16521f8`](https://github.com/generaltranslation/gt/commit/16521f83be814ca75be7956b00fc644e60f72e8e)]:
  - generaltranslation@8.1.22

## 1.1.28

### Patch Changes

- Updated dependencies [[`d688831`](https://github.com/generaltranslation/gt/commit/d688831d124f9719357100a93e5a7c37729e751e), [`46e089c`](https://github.com/generaltranslation/gt/commit/46e089c63725acc2c478a4c1965bebd6f2d2cc0e)]:
  - generaltranslation@8.1.21

## 1.1.27

### Patch Changes

- [#1125](https://github.com/generaltranslation/gt/pull/1125) [`c3f8a78`](https://github.com/generaltranslation/gt/commit/c3f8a782f692fd69998a44b8116a3adfab6ea7c8) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Fix logo URLs in README files (updated to `/brand/gt-logo-*.svg`)

- Updated dependencies [[`c3f8a78`](https://github.com/generaltranslation/gt/commit/c3f8a782f692fd69998a44b8116a3adfab6ea7c8)]:
  - generaltranslation@8.1.20

## 1.1.26

### Patch Changes

- [#1129](https://github.com/generaltranslation/gt/pull/1129) [`aabe764`](https://github.com/generaltranslation/gt/commit/aabe76422bfbba80ed3453667f82f01b1a195281) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: derivation support for the t macro

- Updated dependencies [[`aabe764`](https://github.com/generaltranslation/gt/commit/aabe76422bfbba80ed3453667f82f01b1a195281)]:
  - generaltranslation@8.1.19

## 1.1.25

### Patch Changes

- Updated dependencies [[`6d516a7`](https://github.com/generaltranslation/gt/commit/6d516a784f1192f7758689fcf4557e8a19de740a)]:
  - generaltranslation@8.1.18

## 1.1.24

### Patch Changes

- Updated dependencies [[`2274e23`](https://github.com/generaltranslation/gt/commit/2274e23d448c8a96d661d30e5c7fc737814c1fb0)]:
  - generaltranslation@8.1.17

## 1.1.23

### Patch Changes

- Updated dependencies [[`e364093`](https://github.com/generaltranslation/gt/commit/e3640931cf0ca2df08dcadbae30b1668e14a3ed8)]:
  - generaltranslation@8.1.16

## 1.1.22

### Patch Changes

- Updated dependencies [[`1793010`](https://github.com/generaltranslation/gt/commit/1793010ea33ceceba307832195433ff3b7f1143e)]:
  - generaltranslation@8.1.15

## 1.1.21

### Patch Changes

- [#1076](https://github.com/generaltranslation/gt/pull/1076) [`19ae4eb`](https://github.com/generaltranslation/gt/commit/19ae4eb0baf7e6f15d19f9fad384621d38d73d57) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Apply style guide to error messages and warnings: remove "Please", simplify verbose phrasing, fix `in-line` → `inline`.

- Updated dependencies [[`dad7824`](https://github.com/generaltranslation/gt/commit/dad78246d164b201d4fc14c89213cc04f21c8b76)]:
  - generaltranslation@8.1.14

## 1.1.20

### Patch Changes

- Updated dependencies [[`21b3304`](https://github.com/generaltranslation/gt/commit/21b33040774f9638fdf7edcfcf7170246a36fbec)]:
  - generaltranslation@8.1.13

## 1.1.19

### Patch Changes

- Updated dependencies [[`47918b7`](https://github.com/generaltranslation/gt/commit/47918b7a4c38967fe2148d972f0a3c740e0bc25d)]:
  - generaltranslation@8.1.12

## 1.1.18

### Patch Changes

- Updated dependencies [[`7cd02ba`](https://github.com/generaltranslation/gt/commit/7cd02ba200c8645de01527a88f7cf32346e67d12)]:
  - generaltranslation@8.1.11

## 1.1.17

### Patch Changes

- Updated dependencies [[`9e99e94`](https://github.com/generaltranslation/gt/commit/9e99e945cbf9e31990930e3428468f64d7240da5)]:
  - generaltranslation@8.1.10

## 1.1.16

### Patch Changes

- Updated dependencies [[`4a66903`](https://github.com/generaltranslation/gt/commit/4a669031f74a0b20783709752ab7fc0ab40869df)]:
  - generaltranslation@8.1.9

## 1.1.15

### Patch Changes

- Updated dependencies [[`fca3a25`](https://github.com/generaltranslation/gt/commit/fca3a2583eb7f21bc3ef13516351d479f7bef882)]:
  - generaltranslation@8.1.8

## 1.1.14

### Patch Changes

- Updated dependencies [[`eb07e8c`](https://github.com/generaltranslation/gt/commit/eb07e8ce1b610551437b40f96c72ac76d0af7b67)]:
  - generaltranslation@8.1.7

## 1.1.13

### Patch Changes

- Updated dependencies [[`feada39`](https://github.com/generaltranslation/gt/commit/feada3918ad78a1584f07245ac158c2d994a38da)]:
  - generaltranslation@8.1.6

## 1.1.12

### Patch Changes

- Updated dependencies [[`1e7e52f`](https://github.com/generaltranslation/gt/commit/1e7e52f3a77835887ff187ffeb99d6e3dc2a9e6c)]:
  - generaltranslation@8.1.5

## 1.1.11

### Patch Changes

- Updated dependencies [[`d59dd40`](https://github.com/generaltranslation/gt/commit/d59dd40e7b042e2bb4e718f17f3b2e764165151f)]:
  - generaltranslation@8.1.4

## 1.1.10

### Patch Changes

- Updated dependencies [[`e113d8d`](https://github.com/generaltranslation/gt/commit/e113d8d8fb5e37f45a4aa77544e8f4666519bfe8)]:
  - generaltranslation@8.1.3

## 1.1.9

### Patch Changes

- Updated dependencies [[`3dc7b64`](https://github.com/generaltranslation/gt/commit/3dc7b6460cd05ddcb656a247602f4f50b06312fd)]:
  - generaltranslation@8.1.2

## 1.1.8

### Patch Changes

- Updated dependencies [[`37bac4c`](https://github.com/generaltranslation/gt/commit/37bac4ce11689a2f729efbcb2e052205447a7f71)]:
  - generaltranslation@8.1.1

## 1.1.7

### Patch Changes

- Updated dependencies [[`3e8ceb4`](https://github.com/generaltranslation/gt/commit/3e8ceb4526530d38eae469b05e8bf273d5ca05ac)]:
  - generaltranslation@8.1.0

## 1.1.6

### Patch Changes

- Updated dependencies [[`997a5df`](https://github.com/generaltranslation/gt/commit/997a5df6ac355b49a77e768935f9017af689de21)]:
  - generaltranslation@8.0.6

## 1.1.5

### Patch Changes

- Updated dependencies [[`30a04f9`](https://github.com/generaltranslation/gt/commit/30a04f955c64013daf2a32480fb33b3d4e08d678)]:
  - generaltranslation@8.0.5

## 1.1.4

### Patch Changes

- Updated dependencies [[`e42a442`](https://github.com/generaltranslation/gt/commit/e42a44280442e588b82b3fe1aff52f1e53aa8605)]:
  - generaltranslation@8.0.4

## 1.1.3

### Patch Changes

- Updated dependencies [[`afbd29a`](https://github.com/generaltranslation/gt/commit/afbd29a34b051c76fce387269c4eb4a2e00a5831)]:
  - generaltranslation@8.0.3

## 1.1.2

### Patch Changes

- Updated dependencies [[`e7d25b0`](https://github.com/generaltranslation/gt/commit/e7d25b06a3e1d7ca404d64257570b88e7b0d1915)]:
  - generaltranslation@8.0.2

## 1.1.1

### Patch Changes

- Updated dependencies [[`f98c504`](https://github.com/generaltranslation/gt/commit/f98c504f1e025024b3e1e5e16a0271e86ed095fa)]:
  - generaltranslation@8.0.1

## 1.1.0

### Minor Changes

- [#791](https://github.com/generaltranslation/gt/pull/791) [`fee5d4a`](https://github.com/generaltranslation/gt/commit/fee5d4a3d0fd20e0928eebb83201a87289265719) Thanks [@brian-lou](https://github.com/brian-lou)! - Update Notes:
  https://generaltranslation.com/blog/generaltranslation_v8

  Please update the following packages to the latest version:
  - generaltranslation: `7.9.1` or later
  - gtx-cli: `2.4.15` or later
  - gt-sanity: `1.0.11` or later

  Older versions of these packages may not be compatible with the latest version of the General Translation API and may require updating.

### Patch Changes

- Updated dependencies [[`fee5d4a`](https://github.com/generaltranslation/gt/commit/fee5d4a3d0fd20e0928eebb83201a87289265719)]:
  - generaltranslation@8.0.0

## 1.0.11

### Patch Changes

- Updated dependencies [[`3da05a1`](https://github.com/generaltranslation/gt/commit/3da05a12a37a62ace3c7e321aa2fed5a4af52ad9)]:
  - generaltranslation@7.9.1

## 1.0.10

### Patch Changes

- Updated dependencies [[`93881f1`](https://github.com/generaltranslation/gt/commit/93881f159455a9bbc13d14e7fec9befa60998ba3)]:
  - generaltranslation@7.9.0

## 1.0.9

### Patch Changes

- Updated dependencies [[`7434c15`](https://github.com/generaltranslation/gt/commit/7434c1503c2a62bdb90d4058f903a56331276365)]:
  - generaltranslation@7.8.0

## 1.0.8

### Patch Changes

- Updated dependencies [[`7ba2e84`](https://github.com/generaltranslation/gt/commit/7ba2e8412b608aa3415f4865dc26adbbd3daa236)]:
  - generaltranslation@7.7.3

## 1.0.7

### Patch Changes

- [#755](https://github.com/generaltranslation/gt/pull/755) [`20ec920`](https://github.com/generaltranslation/gt/commit/20ec920ecf3fb04e464f281400429c68f3c1a701) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Passing project locales as part of translation setup process

- Updated dependencies [[`20ec920`](https://github.com/generaltranslation/gt/commit/20ec920ecf3fb04e464f281400429c68f3c1a701)]:
  - generaltranslation@7.7.2

## 1.0.6

### Patch Changes

- Updated dependencies [[`7114780`](https://github.com/generaltranslation/gt/commit/71147803bf3e4cf21556ffb9b5f77756e283a32a)]:
  - generaltranslation@7.7.1

## 1.0.5

### Patch Changes

- Updated dependencies [[`5208937`](https://github.com/generaltranslation/gt/commit/520893719480b40774ccd749fe73727cf490f46c)]:
  - generaltranslation@7.7.0

## 1.0.4

### Patch Changes

- Updated dependencies [[`ed93e41`](https://github.com/generaltranslation/gt/commit/ed93e419e9547e6f2353d99f896702016f8ba751)]:
  - generaltranslation@7.6.5

## 1.0.3

### Patch Changes

- [#725](https://github.com/generaltranslation/gt/pull/725) [`8f540fc`](https://github.com/generaltranslation/gt/commit/8f540fc0420716d0c5159811900eeeef017a8f57) Thanks [@brian-lou](https://github.com/brian-lou)! - Improve translations tab UX

## 1.0.2

### Patch Changes

- [#698](https://github.com/generaltranslation/gt/pull/698) [`9eefc14`](https://github.com/generaltranslation/gt/commit/9eefc14577013fcfa699344c4a950c12d3b3350b) Thanks [@brian-lou](https://github.com/brian-lou)! - Switch monorepo package manager to pnpm (no new features or bugs fixed). Please report issues to https://github.com/generaltranslation/gt

- Updated dependencies [[`9eefc14`](https://github.com/generaltranslation/gt/commit/9eefc14577013fcfa699344c4a950c12d3b3350b)]:
  - generaltranslation@7.6.4

## 1.0.1

### Patch Changes

- [#684](https://github.com/generaltranslation/gt/pull/684) [`017899f`](https://github.com/generaltranslation/gt/commit/017899f426604e34caa9f18a101f36cc126ee8b8) Thanks [@brian-lou](https://github.com/brian-lou)! - Modify deps

## 1.0.0

### Major Changes

- [#682](https://github.com/generaltranslation/gt/pull/682) [`239191d`](https://github.com/generaltranslation/gt/commit/239191d31d65bc88c25c196522fc14f093721799) Thanks [@brian-lou](https://github.com/brian-lou)! - Release V1: Featuring a Translations Tab (individual documents) and Translations Tool (edit all documents).

### Patch Changes

- [#679](https://github.com/generaltranslation/gt/pull/679) [`7ad53b9`](https://github.com/generaltranslation/gt/commit/7ad53b93355d039bb022fbb7312962ab051291eb) Thanks [@brian-lou](https://github.com/brian-lou)! - Improve sanity plugin

## 0.0.4

### Patch Changes

- [#667](https://github.com/generaltranslation/gt/pull/667) [`13bbcd0`](https://github.com/generaltranslation/gt/commit/13bbcd01dda6a2fe2ff686da242196c63955aff7) Thanks [@brian-lou](https://github.com/brian-lou)! - Improve QOL sanity plugin experience

## 0.0.3

### Patch Changes

- [#660](https://github.com/generaltranslation/gt/pull/660) [`2ddff43`](https://github.com/generaltranslation/gt/commit/2ddff430817ad61e996b516c539b6b7b944e618e) Thanks [@brian-lou](https://github.com/brian-lou)! - Update API utility functions

- Updated dependencies [[`2ddff43`](https://github.com/generaltranslation/gt/commit/2ddff430817ad61e996b516c539b6b7b944e618e)]:
  - generaltranslation@7.6.2
