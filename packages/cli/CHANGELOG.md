# gtx-cli

## 12.0.0

### Major Changes

- [#2818](https://github.com/generaltranslation/gt/pull/2818) [`65ff4b2`](https://github.com/generaltranslation/gt/commit/65ff4b206fe66d8ae021eeddf9630a58858578f3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt init` and `gt configure` support local and CDN storage for gt-vue and gt-svelte. They point to the runtime's `initializeGT()` or `initializeGTSPA()` loader option and, for Vite projects with saved credentials, to `gtVue()` from `gt-vue/vite` or `gtSvelte()` from `gt-svelte/vite`.

  Install the frontend SDK before running setup. Declaring `gt-node` alongside Vue or Svelte no longer hides the frontend's plugin or messages. Use `files.gt.publish: true` for inline catalogs only; `--publish` sets the global publishing default.

  **Breaking:** Instead of `t('Hello')`, write `` t`Hello` ``. The CLI extracts native tagged-template messages from JavaScript and TypeScript modules alongside Vue and Svelte components. Import standalone `t` from `gt-vue/spa` or `gt-svelte/spa` in apps initialized with `initializeGTSPA()`. To carry translations over to the new hashes, run `gt migrate` before `gt translate` or `gt stage`. Only if you do not use the platform, run `gt migrate --local` before `gt generate` instead.

- [#3368](https://github.com/generaltranslation/gt/pull/3368) [`c8b9bfc`](https://github.com/generaltranslation/gt/commit/c8b9bfcb14ae6fe219778003211faef25325f315) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Replace `--experimental-extraction-cache` with `--extraction-cache` in CLI commands and CI scripts. Caching remains opt-in and uses the same `gt-lock.json` entries.

  In TypeScript, rename `Options.experimentalExtractionCache` to `Options.extractionCache` and `TranslateFlags.experimentalExtractionCache` to `TranslateFlags.extractionCache`.

- [#3369](https://github.com/generaltranslation/gt/pull/3369) [`825afd7`](https://github.com/generaltranslation/gt/commit/825afd79e14b812e6140ffeb9ddfdf30af642000) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Rename these file processing options in `gt.config.json` and flags in scripts before running any v12 CLI command, including `gt migrate`. Keep the values unchanged. URL, import and image path rewrites still apply only to Markdown and MDX.

  - `options.experimentalLocalizeStaticUrls` → `options.localizeStaticUrls`; `--experimental-localize-static-urls` → `--localize-static-urls`.
  - `options.experimentalHideDefaultLocale` → `options.hideDefaultLocale`; `--experimental-hide-default-locale` → `--hide-default-locale`.
  - `options.experimentalLocalizeStaticImports` → `options.localizeStaticImports`; `--experimental-localize-static-imports` → `--localize-static-imports`.
  - `options.experimentalLocalizeRelativeAssets` → `options.localizeRelativeAssets`; `--experimental-localize-relative-assets` → `--localize-relative-assets`.
  - `options.experimentalCanonicalLocaleKeys` → `options.canonicalLocaleKeys`.
  - In `options.jsonSchema` composite entries, `experimentalSort` → `sort`.

- [#3174](https://github.com/generaltranslation/gt/pull/3174) [`0a1d1aa`](https://github.com/generaltranslation/gt/commit/0a1d1aa169049e6e5a5f08a7fd9ce6476df239b4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The published OpenAPI specification now holds only the public API: internal operations and the `UserBearerAuth` and `GoogleIdentityToken` security schemes are left out.

  - `@generaltranslation/api/spec/openapi.json` is now the public specification. The SDK is still generated from the full contract, so its functions are unchanged. The file on disk moved to `spec/openapi.public.json`: a tool that takes a filename and was given `node_modules/@generaltranslation/api/spec/openapi.json` should be given `require.resolve('@generaltranslation/api/spec/openapi.json')` instead.
  - `generaltranslation/api/openapi.json` is now the public specification.
  - `gt api --list` and `gt api --spec` show only public operations, so `gt api --spec createOrgApiKey` now reports that no operation matches. A raw request such as `gt api /v2/orgs/<orgId>/api-keys --method POST` still works; internal endpoints are only gone from `--list`, `--spec` and the exported JSON.

- [#2563](https://github.com/generaltranslation/gt/pull/2563) [`63b6748`](https://github.com/generaltranslation/gt/commit/63b6748a6031e2189db539af6600fae2443f98f9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** the `gt.config.json` JSON Schemas are now generated from the valibot schemas and reject unknown keys (`additionalProperties: false`), so editors flag typos and keys the project's tools do not read. An `apiKey` in `gt.config.json` is flagged as well; the CLI already exits on it.

  Each library package ships its own schema, `config-schema.json`, which lists the CLI's keys and that library's own: gt-next's lists its routing keys, and gt-react's does not. `gt init` points `$schema` at the installed library's schema, such as `./node_modules/gt-next/config-schema.json`, so editors check the file against the version you have installed; it replaces only a missing `$schema` or the hosted URL. `assets/config-schema.json` (published at https://assets.gtx.dev/config-schema.json) lists the CLI's keys alone, for projects that use only the CLI.

  The schema now matches what the CLI and runtimes accept:

  - `defaultLocale`, `locales` and `files.gt.output` are optional, and a `options.jsonSchema` entry may use only a `preset`.
  - All supported file types are accepted under `files`, including `html`, `txt`, `pot`, `xcstrings` and the uppercase aliases such as `POT`, each with `transformationFormat`, `parsingFlags`, include patterns with `publish`, and the object form of `transform`. `exclude` patterns no longer need `[locale]`.
  - Added `files.gt.publish`, every `files.gt.parsingFlags` flag, `publish`, `omitConfigIds`, `fonts`, `branchOptions`, `parsingOptions`, `options.excludeStaticUrls`, `options.excludeStaticImports`, `options.headingIds`, `options.canonicalLocaleKeys`, the JSON schema `structuralTransform`, `resolveRefs`, `omitProperties` and `splitEntries` options, `customMapping`, `cacheUrl` and `cacheExpiryTime`.
  - `runtimeUrl` and `cacheUrl` accept `null`, `framework` accepts `mintlify`, and `modelProvider` lists the providers the API supports (the values of `ModelProvider` from `generaltranslation/api`) instead of the lowercase `anthropic` and `openai`, which the CLI rejected.
  - `sharedStaticAssets.outDir` is no longer required by the schema when `mirrorToLocales` is off; the CLI skips consolidation without it.

  The CLI's config types (`FilesOptions`, `AdditionalOptions`, `JsonSchema`, `YamlSchema`, `SharedStaticAssetsConfig` and related types) are now inferred from the same schema. `files.gt.output` is optional in `FilesOptions`. Run `pnpm generate:config-schema` after changing the schema; `pnpm lint` fails when the committed JSON Schema is out of date.

- [#2564](https://github.com/generaltranslation/gt/pull/2564) [`ea429a2`](https://github.com/generaltranslation/gt/commit/ea429a2735d3bc7364db9254b8efc4bd1f2cf1c5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking (types only):** the CLI's `GTParsingFlags` type in `gt/types/parsing` is renamed `ResolvedGTParsingFlags` and derives from `generaltranslation`'s `GTParsingFlags`, which keeps that name for the `gt.config.json` shape. `resolveAutoderive()` moved to `generaltranslation/config-schema`. The CLI reads its dashboard URL default (`defaultDashboardUrl`) from `generaltranslation/internal` and the `gt.config.json` search locations from `generaltranslation/config-schema`. No behavior changes.

- [#3235](https://github.com/generaltranslation/gt/pull/3235) [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** the CLI updates commander to 14, which rejects extra positional arguments. For example, `gt translate foo` now exits with an error instead of ignoring `foo`.

  The CLI also moves to `@clack/prompts` 1, dotenv 17, open 11, string-width 8, esbuild-wasm 0.28 and jsonpath-plus 10.4, which includes a security fix. Prompts now show keyboard hints, and dotenv warnings start with `⚠`. The supported Node versions are unchanged.

- [#2555](https://github.com/generaltranslation/gt/pull/2555) [`bb107a8`](https://github.com/generaltranslation/gt/commit/bb107a80392a877076b96baed72cb14184b39a54) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Replace wildcard `exports` with an explicit list. Undocumented deep imports such as `gt/console/logging`, available through gt 2.x, are no longer importable.

- [#2675](https://github.com/generaltranslation/gt/pull/2675) [`86e86b9`](https://github.com/generaltranslation/gt/commit/86e86b92044f66bbc3d0ce98f05c2af40a6927b1) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt init` saves `GT_PROJECT_ID` and `GT_API_KEY` to `.env.local` for every framework. It no longer writes framework-prefixed names such as `VITE_GT_PROJECT_ID` and `VITE_GT_DEV_API_KEY` (or the `GATSBY_`, `REACT_APP_` and `REDWOOD_ENV_` equivalents), and no longer counts a prefixed development key as existing credentials. Rename them to `GT_PROJECT_ID` and `GT_API_KEY`, or rerun `npx gt init`.

  - The CLI no longer reads a prefixed project-ID variable such as `VITE_GT_PROJECT_ID`, `REACT_APP_GT_PROJECT_ID` or `EXPO_PUBLIC_GT_PROJECT_ID`. Rename it to `GT_PROJECT_ID`.
  - For Vite and React Router apps, `gt init` adds `gtReact()` from `gt-react/vite` to the plugins in your Vite config. The plugin passes `GT_PROJECT_ID` to your app in every build and `GT_API_KEY` only during `vite serve`. If the installed gt-react has no Vite plugin, `gt init` leaves the config unchanged and asks you to upgrade.
  - React Router setup needs gt-react 12 or later, which ships the plugin, and stops when `package.json` allows an older version.
  - React Router setup for CDN translations writes `initializeGT(gtConfig)`. gt-react reads the project ID itself: `gtReact()` supplies it to code Vite bundles, and the server reads `GT_PROJECT_ID` from its environment, so set it on your production host. In a root set up by an older `gt init`, remove the `projectId: … import.meta.env.VITE_GT_PROJECT_ID` fallback.
  - Gatsby, Create React App and RedwoodJS have no GT plugin that reads `.env.local`. In development, pass `{ projectId, apiKey }` to your GT setup yourself, and never include the API key in production builds. `gt init` reports this as a manual step, so its JSON outcome is `needs_human_action`.

- [#3257](https://github.com/generaltranslation/gt/pull/3257) [`7ecae95`](https://github.com/generaltranslation/gt/commit/7ecae95c2b9d0b8e4fba1639e7c1035f4fd749a2) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `Libraries`, exported from `gt/functions` and `gtx-cli/functions`, is an `as const` object instead of a TypeScript `enum`. Reading a member, as in `Libraries.GT_REACT`, is unchanged, and a plain `'gt-react'` is now accepted wherever a member was expected.

  `getValidateJson()` passes its `pkg` argument on as given; it no longer reads an unlisted package as `gt-react`.

  Migration:

  - A member used as a type: `Libraries.GT_REACT` → `typeof Libraries.GT_REACT`.
  - `Libraries` used as a type: `lib: Libraries` → `lib: InlineLibrary`, from the same entry.

- [#3137](https://github.com/generaltranslation/gt/pull/3137) [`c2f4c18`](https://github.com/generaltranslation/gt/commit/c2f4c18e71b1dbe6225b7a5db28befb359341da6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** the `gt` CLI and the compiler's `experimentalSplitTranslations` no longer assume that source text is written in English.

  - A command that reads locales exits with `No default locale was found` when neither `gt.config.json` nor `--default-locale` names one. `gt` used to carry on with `en`.
  - `gt init` and `gt configure` have no default locale to recommend: `--defaults` no longer fills in `en`, and the prompt starts empty. Without a terminal, pass `--default-locale`.
  - Commands that can run before a project is set up, which are the setup job status, API key creation and the Locadex setup, need no default locale.
  - `experimentalSplitTranslations` reports a `gt.config.json` without `defaultLocale` as it reports a missing `files.gt.output`.

  To migrate, add `"defaultLocale"` to `gt.config.json`.

- [#2485](https://github.com/generaltranslation/gt/pull/2485) [`831d39f`](https://github.com/generaltranslation/gt/commit/831d39f89ecddd8d7448c33540829bfe39d878c9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove the remaining backward compatibility:

  - Flags: `--default-language` (use `--default-locale`), `--new` (use `--locales`), `--jsconfig` (use `--tsconfig`), and the no-op `--inline` are removed.
  - `files.gt.includeSourceCodeContext` in gt.config.json is no longer recognized or warned about; use `files.gt.parsingFlags.includeSourceCodeContext`. It is also removed from the config schema.
  - `files.gt.parsingFlags.legacyGtReactImportSource` is removed.
  - `<T>` extraction no longer reads `$context`, `$id`, `$maxChars`, or `$requiresReview` and no longer warns about them; use the unprefixed props.
  - The unused `gt/updates/*` and `gt/jsx/*` exports are removed.
  - `gt/utils/api` no longer exports `api`, `ApiClient`, or `configureApiClient`: `createClients(settings)` returns the project and account `GeneralTranslation` handles, call their methods instead, and `configureCustomMapping(customMapping)` sets the locale mapping.
  - Deep-import internals: `determineLibrary()` (use `determineLibraryForCLI()`), `updateVersions()`/`getStagedVersions()`, `warnDeprecatedField()`, and the deprecated `DictionaryMetadata` fields `context`, `maxChars`, and `variablesOptions` are removed.

- [#2573](https://github.com/generaltranslation/gt/pull/2573) [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt/types`, `gtx-cli/types/index` and the `gtx-cli/index` alias are removed. Import those types from `gt` (or `gtx-cli`), and replace `gtx-cli/index` with `gtx-cli`. `Updates` is no longer re-exported; import it from `generaltranslation`.

- [#2563](https://github.com/generaltranslation/gt/pull/2563) [`63b6748`](https://github.com/generaltranslation/gt/commit/63b6748a6031e2189db539af6600fae2443f98f9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** the CLI validates `gt.config.json` once when it loads it, with the same schema that generates the `gt.config.json` JSON Schemas.

  - A file that is not valid JSON now stops the command with an error naming the file and the parse error, without quoting the file content. It used to be read as an empty config.
  - A value of the wrong type, such as `"locales": "fr"`, a string `requiresReview`, an unsupported `modelProvider`, `null` file content or an unknown key inside a nested object such as `files.gt` or `options`, stops the command with one error listing every invalid key. Before, some of these were checked one at a time and others were misread, for example `"fr"` became the locales `f` and `r`.
  - Unknown top-level keys are still accepted and kept by `gt configure`, because a library such as gt-next reads its own keys from the same file. Editors flag unknown keys through the library's JSON Schema.
  - An `apiKey` in the file is reported as part of the same error, which tells you to use the `GT_API_KEY` environment variable instead.
  - `skipVersionCheck` is now part of the schema.

  Locale validity (`isValidLocale`, `isSupersetLocale`) and `projectId` checks are unchanged; their errors and the `.xcstrings` configuration errors now use the standard diagnostic format.

- [#3352](https://github.com/generaltranslation/gt/pull/3352) [`6c19119`](https://github.com/generaltranslation/gt/commit/6c191196fafcad8099f552568cf7545106178535) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - URL localization no longer generates heading IDs. Remove `options.experimentalAddHeaderAnchorIds`. On Mintlify, set `options.headingIds` to `{ "format": "mintlify", "mode": "generate" }` to keep source links working, or use `"preserve"` to restore only authored IDs. Omit the option to disable processing. There is no generic `"default"` format.

- [#2872](https://github.com/generaltranslation/gt/pull/2872) [`5cb51b4`](https://github.com/generaltranslation/gt/commit/5cb51b453238dae971e85b5437ab63902fffddf6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `<Plural>` and `<Select>` now choose a branch the way `plural()` and `select()` do, in React, Vue and Svelte.

  - **ICU plural selection.** `<Plural>` picks an exact branch first, then the locale's plural category for `n`, then its children. `zero`, `one` and `two` are plural categories, no longer the numbers 0, 1 and 2: in English `zero` never matches, and in Japanese neither does `one`. For an exact number write `_0`, `_1` and so on, the JSX spelling of ICU's `=0`: `<Plural n={count} _0="No items" one="1 item">Many items</Plural>`. Stored content and translations use the ICU key, `=0`.
  - **No aliases.** The `singular`, `plural` and `dual` branches are removed: write `one`, the children and `two`. `PluralType` from `generaltranslation` no longer includes them.
  - **The children are the fallback, and `other` is not a prop.** The children of a `<Plural>` or a `<Select>` are what `other` is in `plural()` and `select()`: the content for a value with no branch of its own. In Vue that is the default slot. `<Plural other="...">` no longer works, and `<Select other="...">`, which used to match only the value `"other"`, no longer does: write the content as the children. `gt`, the compiler and the Vue and Svelte extractors report an `other` prop, slot or snippet as an error. Stored content and translations hold the children under the ICU key `other`, with the other branches. `gt` and the compiler also warn about a `<Plural>` prop that looks like an exact number but is not one, such as `_01` or `_1e3`.
  - **Stricter props.** `<Plural>` requires children, takes `n` as a `number` or a `bigint`, and no longer has a `locales` prop, so in Vue a `locales` attribute is a branch like any other. `<Select>` requires children unless its branches cover every value of `value`, as in `<Select value={isAdmin} true="Admin" false="Member" />`. `_locale` and `_enableI18n` are no longer in the prop types of `<Plural>` and `<Select>`. `gt-react` exports the `SelectProps` type beside `PluralProps`.
  - **The translation picks the branch.** In a translated locale, the branch is chosen among the translation's branches, and the source branch of the same name fills in its variables and elements; when the source has no branch of that name, its children do. A source `_0` branch no longer renders untranslated in a locale whose translation has no `=0` branch. A translation with no branch for the value renders the source: that element in React and Vue, the whole `<T>` in Svelte.
  - **Errors.** In React, an `n` that is not a number or a bigint, and a value with no branch and no children, throw in development. In production they log an error; a non-numeric `n` renders the children, and a missing branch renders nothing. Children that are empty, such as `{null}`, are a fallback that renders nothing. A `bigint` too large to have a plural category throws a `RangeError` unless an exact branch matches it, as in `plural()`. In Svelte, a branch passed as `undefined` counts as absent, as in React.
  - **Synchronous `<Select>` in gt-next.** In a Server Component, gt-next's `<Select>` is now gt-react's component and no longer an async wrapper around it: choosing a branch never needed the request's locale.

  A `<T>` with a `<Plural>` or a `<Select>` has new source content, so its hash changes and it is translated again: the children are stored as the `other` branch, and the elements and unnamed variables after them are numbered from the component, not from its children. `gt`, the compiler, the gt-next SWC plugin and the Vue and Svelte extractors all read the new props, so update them together with the runtime packages.

  The `static-jsx` lint rule's fix writes `{x && "Active"}` as `<Select value={!!x} true="Active">{null}</Select>`, since a `false` value needs a fallback, and a `null` alternative of a ternary the same way. A string that JSX text would not read back as written, such as `"&amp;"` or `"a < b"`, is written in braces.

- [#2877](https://github.com/generaltranslation/gt/pull/2877) [`911fad6`](https://github.com/generaltranslation/gt/commit/911fad631e1010bec3808c408cad9d054a1df9cd) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** a spread attribute on a `<Plural>` or `<Select>` in translated content, as in `<Plural n={count} {...forms} />`, is now an error in `gt` and the compiler. Both read the props of these components from the source to build the stored content of the enclosing `<T>` and its hash, and a spread hides its props from them: the branches were left out, the runtime hashed the real props, and the translation was never found. Write each prop out on the component. The Vue and Svelte extractors already reported such a spread. A `<Plural>` or `<Select>` outside translated content is not affected.

  With `autoderive`, the compiler now reports an error like this one in a `<T>` even when an earlier child is dynamic content. It used to stop at the dynamic child, which `autoderive` allows, and never reach the error; `gt` already reported it.

- [#2875](https://github.com/generaltranslation/gt/pull/2875) [`c0f8d3d`](https://github.com/generaltranslation/gt/commit/c0f8d3db3f41915ab1cf677537fe2776f9cbaf84) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** a variable in the content of a `<T>` is found by its id, and has a name only when its author gave it one. A variable component without a `name` used to get a generated one, such as `_gt_cost_2`.

  ```diff
  - { "i": 2, "k": "_gt_cost_2", "v": "c" }   // <Currency>
  + { "i": 2, "v": "c" }

    { "i": 3, "k": "price", "v": "c" }        // <Currency name="price">, unchanged
  ```

  - `i` identifies a variable among its siblings, as it does an element. The runtimes match a translated variable to its value by `i`, so two variables with the same `name` no longer render the same value.
  - `v`, the type, is always there, and is how a variable is told from an element. `Variable` in `@generaltranslation/format` is now `{ i: number; v: VariableType; k?: string }`.
  - `k` is only a label for translators. An empty `name` counts as none, in every runtime and extractor.
  - `hashSource` hashes a variable by its `v` and, when it has one, its `k`.

  Every `<T>` that holds a `<Var>`, `<Num>`, `<Currency>`, `<DateTime>` or `<RelativeTime>` without a `name` gets a new hash. The runtimes, `gt`, the compiler, the Next.js SWC plugin and the Vue and Svelte extractors all write the new form, so upgrade them together, then run `gt translate` again. Translations stored under the old hashes are no longer found, and a translated variable needs its `i`: local translation files need their keys and variables updated or regenerated. A `<T>` whose variables all have a `name`, or that has no variables, keeps its hash.

  gt-svelte's `_gtm` metadata no longer lists variable names.

- [#2985](https://github.com/generaltranslation/gt/pull/2985) [`b05e6d7`](https://github.com/generaltranslation/gt/commit/b05e6d7133ad445d1a484fe8fe7557d67cdb7d49) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** the `number()` helper is now `num()`, the name of the `<Num>` component. It takes the same arguments and builds the same message, so hashes and translations do not change.

  ```ts
  // Before
  import { number } from 'gt-react';
  t`Total: ${number({ price }, { style: 'currency', currency: 'USD' })}`;

  // After
  import { num } from 'gt-react';
  t`Total: ${num({ price }, { style: 'currency', currency: 'USD' })}`;
  ```

  `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next`, `gt-tanstack-start` and `gt-node` export it under the new name, and `number` is no longer exported. `gt` and the compiler recognize `num`, and `GTMessageHelperName` from `generaltranslation/internal` lists it in place of `number`. The ICU keyword in a message string and the `number` node of a message tree keep their name.

- [#2913](https://github.com/generaltranslation/gt/pull/2913) [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** the `selectordinal()` helper is now `ordinal()`, the name of the `<Ordinal>` component. It takes the same arguments and builds the same message, so hashes and translations do not change.

  ```ts
  // Before
  import { selectordinal } from 'gt-react';
  t`You finished ${selectordinal({ place }, { one: part`${n}st`, two: part`${n}nd`, few: part`${n}rd`, other: part`${n}th` })}!`;

  // After
  import { ordinal } from 'gt-react';
  t`You finished ${ordinal({ place }, { one: part`${n}st`, two: part`${n}nd`, few: part`${n}rd`, other: part`${n}th` })}!`;
  ```

  `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next`, `gt-tanstack-start` and `gt-node` export it under the new name, and `selectordinal` is no longer exported. `gt`, the compiler and the `static-branch` lint rule recognize `ordinal`, and `GTMessageHelperName` from `generaltranslation/internal` lists it in place of `selectordinal`. The ICU keyword in a message string and the `selectordinal` node of a message tree keep their name. The error for a plural count outside a branch now says "a cardinal or ordinal plural branch", which names no helper.

- [#3353](https://github.com/generaltranslation/gt/pull/3353) [`855c426`](https://github.com/generaltranslation/gt/commit/855c42668238b08e02a66944a6f05ff4f49987ff) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The CLI accepts native Mintlify heading IDs during MDX validation and rewrites only with `options.headingIds.format` set to `"mintlify"`. Set `mode` to `"preserve"` to support authored markers without generating new ones.

- [#2926](https://github.com/generaltranslation/gt/pull/2926) [`c8e2b0b`](https://github.com/generaltranslation/gt/commit/c8e2b0baecfcbd450eaa4930af9c1f41c4173d52) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** the tagged-template API is now the message API of the main entries, and the string functions it replaces are removed. `t`, `msg`, `tx`, and the functions that `useGT()`, `getGT()`, `useMessages()` and `getMessages()` return no longer take an ICU string. The dictionary API under `/compat` is unchanged.

  ```diff
    const t = useGT(); // or await getGT(), or the t that gt-react exports
  - t('Hello, {name}!', { name });
  + t`Hello, ${{ name }}!`;
  - t('Save', { $context: 'button', $maxChars: 10 });
  + t({ context: 'button', maxChars: 10 })`Save`;
  - t('{count, plural, one {# item} other {# items}}', { count });
  + t`${plural({ count }, { one: part`${n} item`, other: part`${n} items` })}`;

  - const greeting = msg('Hello, {name}!', { name });
  + const greeting = msg`Hello, ${{ name }}!`;
    m(greeting); // m from useMessages() or getMessages()

  - await tx('Hello, {name}!', { name, $context: 'greeting' });
  + await tx({ context: 'greeting' })`Hello, ${{ name }}!`;
  - await tx(userText);
  + await tx`${dyn(userText)}`;
  ```

  A tagged template is stored as a message tree, not as an ICU string, and its hash is not the hash of the string it replaces, so a migrated message is translated again. That includes `msg('Save')`, which reads the same as before. If you use the platform, run `gt migrate` with your project ID and an API key (strongly recommended) or a saved `gt login` session before `gt translate` or `gt stage`. Use `gt migrate --local` before `gt generate` only if you do not use the platform. In both cases, `gt migrate` carries the translations of messages whose text and variable names did not change to their new hashes, so only the others are translated again.

  **The functions that keep their name**, on `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next`, `gt-next/server`, `gt-tanstack-start` and `gt-node`, wherever each was exported:

  - `t` and the function from `useGT()` or `getGT()`: `t('Hello, {name}!', { name })` → `` t`Hello, ${{ name }}!` ``. Template text is literal, so `{`, `#` and `'` need no escaping.
  - Options: `$context`, `$maxChars` and `$requiresReview` → `t({ context, maxChars, requiresReview })` before the template. `$id`, `$format`, `$locale` and `$_hash` have no replacement.
  - ICU `plural`, `selectordinal` and `select` arguments → `plural()`, `ordinal()` and `select()`, with `` part`...` `` for a branch that holds values and `n` for the count. ICU number, date and time arguments → `num()`, `date()` and `time()`. The main entries now export these helpers.
  - `useGT(messages)`, `useMessages(messages)` and `getGT(messages)` → `useGT()`, `useMessages()` and `getGT()`: they take no argument.
  - `msg('Hello, {name}!', { name })` → `` msg`Hello, ${{ name }}!` ``, and `msg('Save', { $context: 'button' })` → `` msg({ context: 'button' })`Save` ``. `msg('Save')` still works. `msg(['Save', 'Cancel'])` → one `msg()` call for each message.
  - A message defined before its values exist, as in a table of messages: `plural()` types its count as `number | bigint` and `select()` its value as a string, so strict TypeScript rejects `undefined` there. Return the message from a function that takes the values instead: `` const files = (count: number) => msg`${plural({ count }, { one: 'One file', other: part`${n} files` })}` ``, rendered with `m(files(count))`. `m(message, values)` still overrides a named value, and a plural or select picks its branch from the override. The CLI extracts a `msg` inside such a function.
  - `m(message, options)` from `useMessages()` or `getMessages()`, and `mFallback(message, options)` → `m(message, values)` and `mSource(message, values)`: the second argument holds values only, and a string is rendered as literal text.
  - `tx('Hello', { $context })` from `gt-next/server` or `gt-node` → `` await tx({ context })`Hello` ``. `tx(text)` for text known only at runtime → `` tx`${dyn(text)}` ``, with `dyn` from the same entry. `tx` has no `$locale` option: it translates into the request locale in gt-next, and into the `withGT()` locale in gt-node.
  - `derive` is the tagged-template helper, as in `` t`Welcome ${derive(status)}!` ``: its argument is typed as a string literal or a union of them, and it returns a placeholder, not its argument. It is the only `derive`: `generaltranslation` no longer exports one.
  - `<T context={derive(getFormality())}>` works with it: `<T>` and `<Tx>` read the placeholder as their context, and the CLI extracts one entry for each value, which it finds by following the argument through the code (a call to a function that returns string literals, a `const`, or a conditional of them). TypeScript also checks the argument against `derive`'s type, so a function annotated `: string` needs a narrower return type.
  - `derive()` must be the whole context. `<T context={'tone: ' + derive(getFormality())}>`, a template literal around `derive()`, and `derive()` in one branch of a conditional → `<T context={derive(getTone())}>`, with `getTone()` returning the full text, as in ``return `tone: ${getFormality()}` as const``. The CLI and the compiler report the old forms as errors.
  - `t` and the new `m` from `gt-react` are still exported only under the `browser` condition, for client-rendered (SPA) apps. `gt-next`, `gt-tanstack-start`, `gt-react-native` and `gt-node` export neither.

  **Removed and moved exports:**

  - `decodeMsg` and `decodeOptions` from `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next`, `gt-tanstack-start` and `gt-node`, and `gtFallback` from all of them but `gt-node`: no replacement. `msg('Save')` returns its text, and any other message from `msg` is a plain object that `m()` or `mSource()` renders.
  - `declareVar` and `decodeVars` from the same entries and from `generaltranslation`: no replacement. A value in a tagged template is `${value}` or `${{ name }}`, and a `derive()` context has no values: every context is a string the CLI can read.
  - `derive` from `generaltranslation` → `derive` from `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next`, `gt-tanstack-start` or `gt-node`, in a tagged template or as a `<T>` context.
  - The type `StringFormat` from `gt-next` → import it from `generaltranslation`.
  - Types `GTTranslationOptions` and `RuntimeTranslationOptions` from `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next` and `gt-node` → `GTOptions`. Types `GTFunctionType` and `MFunctionType` from `gt-i18n` and `gt-node` → `GT` and `M`.
  - `gt-i18n` also drops the types `TemplateSyncResolutionFunction`, `SyncResolutionFunction`, `SyncResolutionFunctionWithFallback`, `RegisteredMessage` and `LookupOptionsFor`, with no replacement. `TranslationVariables` → import it from `gt-i18n/internal`; `JsxTranslationOptions` → `JsxLookupOptions` from `gt-i18n/internal`.
  - The string `msg`, `decodeOptions` and the types `GTFunctionType`, `MFunctionType`, `GTTranslationOptions`, `EncodedTranslationOptions` and `RegisterableMessages` leave the `gt-i18n` root for `gt-i18n/internal/string`, which still serves the dictionary API.
  - `gt-i18n/internal`: `getGT()`, `getMessages()` and `tx` are the tagged ones, so `getGT()` → `getGT({ locale })`, and the same for `getMessages`. `getGTInternal`, `getMessagesInternal`, `txInternal`, `GtInternalRuntimeTranslateString` and `extractVariables` are removed. `interpolateMessage` → import it from `gt-i18n/internal/string`.
  - `gt-react` no longer exports `GtInternalRuntimeTranslateString`, which the compiler no longer injects.
  - `@generaltranslation/react-core`: `t` from `/pure`, and `useGT` and `useMessages` from `/hooks`, are the tagged ones. `/pure` adds `m`.
  - `generaltranslation/internal` no longer exports `extractVars` and `condenseVars`.

  **`gt` (CLI):** `gt translate`, `gt validate` and the other commands that read source extract `t`, `msg` and the functions from `useGT()` and `getGT()` as message trees when they are imported by name from a main entry. They no longer extract a string call such as `t('Hello')` or `msg('Hello, {name}!', { name })`, nor a `t` that is not imported, such as a global. A string call left in the code gets a warning that names it as one. `msg('Save')` is still extracted, as a message tree. In a `<T>` context, the CLI no longer reads `declareVar()`, and it reports a `derive()` it cannot resolve as an error: it used to upload the source text of the expression as the context. The CLI now warns when a main entry is loaded through `require()`, `import()`, a namespace import or a re-export that could carry one of these functions, since it follows only named imports. It no longer warns about `useGT()` in an async function or `getGT()` in a synchronous one. In Vue and Svelte projects, import standalone `t` from `gt-vue/spa` or `gt-svelte/spa`. JavaScript and TypeScript modules use the shared tagged-template extractor; component files use their framework's extractor.

  **`@generaltranslation/compiler`:**

  - The `enableMacroTransform` and `stringTranslationMacro` options are removed, with no replacement: the compiler no longer rewrites `` t`...` `` into a string call, and no longer adds an import for a `t` that has none. Import `t` from `gt-react`.
  - It no longer hashes string calls, passes the collected messages to `useGT()` and `getGT()`, or translates strings in dev hot reload. With `compileTimeHash`, it injects `$_hash` into the tagged templates of `t`, `msg`, `useGT()` and `getGT()` imported from a main entry.
  - `autoderive` and `devHotReload` apply to JSX only: `autoderive` is a boolean and `devHotReload` is `{ jsx: true }`, in the plugin options and in `gt.config.json` (below).
  - The `context` of a `<T>` is a string literal or one `derive()` call with one argument. The argument no longer has to be a call: `derive(tone)` and `derive(formal ? 'formal' : 'casual')` are accepted.
  - gt-next's SWC plugin (`compilerOptions.type: 'swc'`) handles `<T>` only. It leaves tagged templates as they are, and the runtime hashes them.

  **`gt.config.json`:** `files.gt.parsingFlags.autoderive` takes `true` or `false`, and `files.gt.parsingFlags.devHotReload` takes `{ "jsx": true }` or `{ "jsx": false }`. The forms that only configured string messages are removed, and a config that uses one is invalid: the CLI and gt-next stop with a message such as `files.gt.parsingFlags.devHotReload.strings: Invalid key`, and the compiler warns and builds without the file.

  - `"autoderive": { "jsx": true }` or `{ "jsx": true, "strings": true }` → `"autoderive": true`. `{ "strings": true }` alone → remove the flag.
  - `"devHotReload": { "jsx": true, "strings": true }` → `"devHotReload": { "jsx": true }`.
  - `"devHotReload": true` or `{ "strings": true }` → remove the flag. It only translated new string messages during development, which tagged templates now do at runtime without it.
  - `resolveAutoderive` from `generaltranslation/config-schema` is removed: read `parsingFlags.autoderive`, a boolean.

  **`@generaltranslation/react-core-linter`:** `static-string` now checks only `msg()`, whose argument must be a single string literal, as in `msg('Save')`. It no longer checks the string passed to the function from `useGT()` or `getGT()`, no longer validates ICU syntax, and has no autofix.

  **If you used a `samsara` prerelease,** the experimental `/unstable` entries are removed. Everything they exported is on the main entry:

  - `gt-i18n/unstable` → `gt-i18n`, and `gt-i18n/unstable/internal` → `gt-i18n/internal`, without its `tx`: build one with `createTx`.
  - `gt-react/unstable` → `gt-react`, and `t` and `m` → `gt-react/spa`.
  - `gt-react-native/unstable` → `gt-react-native`.
  - `gt-next/unstable` → `gt-next`, and `gt-next/unstable/server` → `gt-next/server`.
  - `gt-tanstack-start/unstable` → `gt-tanstack-start`.
  - `gt-node/unstable` → `gt-node`.
  - `@generaltranslation/react-core/unstable` → `t` and `m` from `@generaltranslation/react-core/pure`, and `useGT` and `useMessages` from `@generaltranslation/react-core/hooks`.
  - `generaltranslation/internal`: `isUnstableGTImportSource` → `isGTMessageImportSource`, `isUnstableGTHelperName` → `isGTMessageHelperName`, `UNSTABLE_GT_HELPER_NAMES` → `GT_MESSAGE_HELPER_NAMES`, and the type `UnstableGTHelperName` → `GTMessageHelperName`.
  - The lint rule `@generaltranslation/react-core-linter/unstable-static-branch` → `@generaltranslation/react-core-linter/static-branch`.

- [#2638](https://github.com/generaltranslation/gt/pull/2638) [`b32ce03`](https://github.com/generaltranslation/gt/commit/b32ce038404e57000ac49e6b4719f58eed2878cd) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The only credential variables Next.js and gt-node read are `GT_PROJECT_ID` and `GT_API_KEY`. In development, `GT_API_KEY` is also the hot-reload key.

  - gt-next no longer reads `NEXT_PUBLIC_GT_PROJECT_ID` or `NEXT_PUBLIC_GT_DEV_API_KEY`. Rename them to `GT_PROJECT_ID` and `GT_API_KEY`, or rerun `npx gt init`.
  - gt-node no longer reads `GT_DEV_API_KEY`. Rename it to `GT_API_KEY`.
  - `gt init` saves `GT_PROJECT_ID` and `GT_API_KEY` for every framework, and no longer accepts a `NEXT_PUBLIC_GT_DEV_API_KEY` or `NEXT_PUBLIC_GT_PROJECT_ID` as existing Next.js credentials.

- [#2984](https://github.com/generaltranslation/gt/pull/2984) [`1a8e58d`](https://github.com/generaltranslation/gt/commit/1a8e58d5dbbe130294ef9f3facfe06748fd0b68e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** the `<Branch>` component is now `<Select>`, the name of the `select()` helper, and its `branch` prop is now `value`. It renders as before.

  ```diff
  -import { Branch } from 'gt-react';
  -<Branch branch={role} admin="Administrator">Member</Branch>
  +import { Select } from 'gt-react';
  +<Select value={role} admin="Administrator">Member</Select>
  ```

  - In Vue, `<Branch :branch="role">` is `<Select :value="role">`; in Svelte, `<Branch branch={role}>` is `<Select value={role}>`.
  - `value` is no longer a branch name, and `branch` is one like any other.
  - The `BranchProps` type is `SelectProps`.
  - The lint rule `no-data-attrs-on-branch` is `no-data-attrs-on-select`.
  - The `static-jsx` fix imports a component as `GT<name>`, as in `Select as GTSelect`, when the file already has something of that name, such as a UI library's `Select`.
  - The compiler inserts `GtInternalSelect` where it inserted `GtInternalBranch`, so the compiler and the runtime packages must be upgraded together.
  - Stored content marks a select with `t: 's'` where it marked a branch with `t: 'b'`, so `GTProp['t']` from `@generaltranslation/format` is `'s' | 'p' | 'o'`. A `<T>` that holds a `<Select>` has a new hash and is translated again.

- [#3272](https://github.com/generaltranslation/gt/pull/3272) [`d933cfb`](https://github.com/generaltranslation/gt/commit/d933cfb58cdd949f6cee0ac7f47317b627610209) Thanks [@eoinest](https://github.com/eoinest)! - Every General Translation package now releases under one shared version number, starting at 12.0.0. A package whose number jumps, such as `gt` from 3 to 12, has no extra changes because of the jump.

- [#3084](https://github.com/generaltranslation/gt/pull/3084) [`5a90ce8`](https://github.com/generaltranslation/gt/commit/5a90ce844dc0bb5fa970d8b99d50c0ac0f3f533a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** a spread attribute on `<T>` is now an error in `gt generate` and in the bundler plugin: `<T> cannot take a spread attribute because its props are read from the source. Write each prop out on the component.` Every prop `<T>` takes (`id`, `context`, `maxChars`, `requiresReview`) is read from the source to write the catalog and the hash, and a spread shows none of them. Both tools passed over it, so `<T {...{ context: 'menu' }}>Close</T>` was saved and looked up as "Close" with no context, and rendered whatever translation that entry had. `<Plural>`, `<Select>` and `<Ordinal>` already had this rule, and so did `<T>` in Vue and Svelte.

  Migration: write the props out, as in `<T context="menu">Close</T>`. For a context chosen as the app runs, use `derive()`: `<T context={derive(kind === 'menu' ? 'menu' : 'dialog')}>Close</T>`.

### Minor Changes

- [#3388](https://github.com/generaltranslation/gt/pull/3388) [`962b4b1`](https://github.com/generaltranslation/gt/commit/962b4b16e4a6977907c29f2089b4e2f0742cd861) Thanks [@eoinest](https://github.com/eoinest)! - Add the experimental `gt extract` command to inspect per-file translation hashes, source spans and unresolved readers in JavaScript and TypeScript without updating locale files.

- [#3395](https://github.com/generaltranslation/gt/pull/3395) [`5da171a`](https://github.com/generaltranslation/gt/commit/5da171af3f2dc50cd055de1fea1c2fd3571561c1) Thanks [@eoinest](https://github.com/eoinest)! - Run `gt generate --source-only` to update the source catalog without touching target translations. Add `--metadata` to write an adjacent JSON file with translator metadata keyed by the same hashes.

- [#2970](https://github.com/generaltranslation/gt/pull/2970) [`b541712`](https://github.com/generaltranslation/gt/commit/b541712818a8a55fff50086b78fad24f1e0d9eae) Thanks [@pie575](https://github.com/pie575)! - The startup banner is the new General Translation globe, animated. In an interactive terminal it turns into place as a lit armillary sphere and keeps turning while the command works, showing its progress on a status line under the globe; it lands on the logo before any prompt, warning or error, when the command finishes, or after 10 seconds, and the command's output follows in order. The command's work never waits on the animation, and on a terminal that can't keep up (such as a slow SSH connection) the globe lands right away.

  Everywhere else the banner is the still globe: when output is not a terminal, in CI, with `TERM=dumb`, in a background job, in windows of 30 rows or fewer, or when motion is turned off. Turn it off for one run with `--no-animation`, for a shell with `GT_NO_ANIMATION=1` or `REDUCE_MOTION=1`, or for good with `{ "animation": false }` in `~/.config/gt/config.json` (or `$XDG_CONFIG_HOME/gt/config.json`). The banner also stays still when `NO_COLOR` is set (uncolored) or the system's Reduce Motion setting is on (macOS and GNOME), and shows only the text header in windows narrower than 52 columns.

- [#2485](https://github.com/generaltranslation/gt/pull/2485) [`831d39f`](https://github.com/generaltranslation/gt/commit/831d39f89ecddd8d7448c33540829bfe39d878c9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Migrate CLI translation workflows to the canonical General Translation API. Per-item upload, move, font, edit-save, and publish failures are reported while successful items continue; translations are uploaded only for saved sources. `gt stage`, `gt upload`, and `gt save-local` now print warning summaries, and upload/move counts reflect successes.

  `gt save-local --publish` publishes every configured file and every file version an edit was saved to, except file versions with failed edits. `gt save-local` exits 1 when every edit fails or the publish request fails; partial failures still exit 0. Empty local translations are skipped with a warning. A failed template upload does not replace its pinned version. `gt project status <job-id>` reports `not_found` for missing jobs.

  Preserve default-branch setup and synchronize the project's default locale with `defaultLocale` after uploading. If the API key lacks the permission to update the locale, warn and continue with the uploaded files.

  Recovery follows the API error code instead of the HTTP status: branch creation falls back to the default branch only when the plan lacks branching (the warning includes the API's message) and reuses a branch only when it already exists, and other failures stop with their own error. Workflow and project/API-key creation errors print a fix for known codes (billing, sign-in, permissions, locales, plan, project limit, CDN, rate limit) and keep the server message as the detail; `gt init` explains a reached project limit. Font sync names a missing permission or a plan without font sync and stays non-fatal. Downloads request translations still pending again. Failed API reads are left to the API transport's retries, and a local save failure is not retried.

  The CLI calls the API through `generaltranslation`'s public `GeneralTranslation` instead of an internal adapter. A project API key (`gtx-api-…`) can no longer list or create projects: `gt init` without a project ID and `gt project create` stop before sending a request and explain what to do. To set up credentials with a project key, pass `--project-id` (or set `GT_PROJECT_ID`) for the key's project; to list or create projects, sign in or use an Organization API key. With a project API key, font sync sends no request and prints the same "Font sync was denied" warning as before, since the organization assets endpoint rejects project keys.

- [#2829](https://github.com/generaltranslation/gt/pull/2829) [`6d94125`](https://github.com/generaltranslation/gt/commit/6d941250b0c422328cf78bd699c235894ab2cfc5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt upload`, `gt stage`, `gt translate` and `gt setup` now exit with code 1 when any file fails to upload, so CI notices. The run still finishes and prints the warnings summary first. Fonts that don't sync are reported as "Fonts not synced" and don't affect the exit code, since translation continues without them.

- [#3276](https://github.com/generaltranslation/gt/pull/3276) [`4604ac9`](https://github.com/generaltranslation/gt/commit/4604ac95d67721c9fd68229f14bdc4264956f4dd) Thanks [@eoinest](https://github.com/eoinest)! - `gt translate`, `stage`, `generate`, `validate`, `download`, `enqueue` and `setup` take `--extraction-cache`, which keeps what they extracted from each source file in `gt-lock.json` and rescans only the files that changed or whose imports changed.

- [#3003](https://github.com/generaltranslation/gt/pull/3003) [`66a1470`](https://github.com/generaltranslation/gt/commit/66a1470e0f13f12306fbedec9233002834c797b4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt generate --check` writes nothing and exits with code 1 when the source translation file or a locale's translation file is out of date with the source code, listing the files, so CI can catch a forgotten `gt generate`. It also exits with code 1 when `gt.config.json` names no `files.gt.output`, since nothing would have been compared. `gt generate --dry-run` now writes nothing and lists the files it would write; it used to write them.

  `gt generate` itself now writes only the files whose content would change, so a file that is current keeps its formatting, and `--dry-run` lists exactly the files a run would write. It also stops with an error when a locale's translation file is not valid JSON; it used to replace that file's translations with source text. And it keeps the translation of a message whose source text is empty; it used to remove it.

- [#2679](https://github.com/generaltranslation/gt/pull/2679) [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Extraction and `$_hash` injection for tagged templates support `time()` and accept any expression for a formatting-context option such as `currency` or `timeZone`. Message options (`style`, `unit`, date and time fields) must still be literals. A message without placeholders, including `msg('Save')`, is one string tree, so its hash changes once.

- [#3207](https://github.com/generaltranslation/gt/pull/3207) [`107aa79`](https://github.com/generaltranslation/gt/commit/107aa79d5ef4154b2d681dc455bc08e58fbcda59) Thanks [@eoinest](https://github.com/eoinest)! - New `gt migrate` command, to run once after moving to tagged templates and before `gt translate` or `gt stage`. A message rewritten as a tagged template, such as `t('Save')` as `` t`Save` `` or `t('Hi, {name}', { name })` as `` t`Hi, ${{ name }}` ``, gets a new hash as a message tree, so `gt translate` would translate it again.

  For platform migration, set your project ID and use an API key (strongly recommended) or a saved `gt login` session. It downloads the translations of the version your project was last translated at: `--from-version`, else the `_versionId` that `gt translate` saved in gt.config.json, else the version in gt-lock.json. It computes the hash each current message had before and gives each plain-text message the translation of the ICU or `$format: 'STRING'` message with the same text, context and `maxChars`, gives each message with variables, plurals or other ICU syntax the translation of the ICU string that reads as the same message, with the same context and `maxChars`, when that translation still has the same variables, gives each `<T>` whose hash changed only because its unnamed variables lost their generated names, or because `<Branch>` became `<Select>`, the translation it had, and keeps the translations of entries whose hash did not change, such as dictionary entries. It uploads them, so `gt translate` translates only messages whose text or variables changed, other `<T>` content whose hash changed, strings that set `$id`, and new or edited messages. The migrated translations are uploaded under a separate seed version that the new version builds on, and the new version itself gets none, so `gt translate` reuses them without translating them again and translates only the rest.

  It does not write your translation files: `gt translate` downloads them. `--dry-run` reports what would be carried without uploading. Like `gt translate`, it migrates the platform's translations, unless you pass `--save-local` (or set `options.saveLocal`), which migrates the unsaved edits in your local translation files instead, and stops before uploading anything when an edited file cannot be read. Like `gt translate`, uploading makes the new version the one the CDN serves when no version is pinned.

  **Use `gt migrate --local` only if you do not use the platform.** It uploads nothing, so the platform could retranslate everything on your next `gt translate` or `gt stage`. The local command reads the translation files at `files.gt.output`, adds each carried translation under its new hash where the file has no translation of that message yet or only its source text, and keeps the previous hashes. Run `gt generate` afterward to remove them. `--dry-run` writes nothing.

- [#2540](https://github.com/generaltranslation/gt/pull/2540) [`469b2e2`](https://github.com/generaltranslation/gt/commit/469b2e256309471d033aceb5bb012c717e32be52) Thanks [@dyc3](https://github.com/dyc3)! - feat: detect gt-svelte projects and extract `<T>` and tagged messages from `.svelte` files

- [#2849](https://github.com/generaltranslation/gt/pull/2849) [`2eec421`](https://github.com/generaltranslation/gt/commit/2eec4214df34bab355cb1812ae1ca866982281a4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The CLI skips two more tagged-template mistakes with a warning, instead of extracting them. A `plural` or `ordinal` branch that is not a plural category (`zero`, `one`, `two`, `few`, `many`, `other`) or an exact `=N` key, like the misspelled `onee`, was extracted and rendered the `other` branch. A `select` without `other` whose value TypeScript types as a finite union of string literals, with no branch for some of them, was extracted with an empty `other` and rendered no text for those values. A `select` over a value that is not such a union, as in a JavaScript file or over `string`, is extracted as before.

  `gt validate` now exits with code 1 and no longer prints "Success!" when it skips a tagged-template message: it lists the skipped messages as errors, and `getValidateJson()` reports them with `level: 'error'`. `gt translate`, `gt stage` and `gt generate` still warn and continue.

- [#2421](https://github.com/generaltranslation/gt/pull/2421) [`00227d1`](https://github.com/generaltranslation/gt/commit/00227d1f14e1c99880dddc2016c5c182118f618c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt init` sets up TanStack Start apps with the `gtTanstackStart()` Vite plugin and `setupRouterGTIntegration({ router })` instead of editing `src/start.ts`, adding a root route loader and `<GTProvider>`, and generating a `loadTranslations` file. It sets the root route's `<html lang>` to `useLocale()`. In SPA mode, it asks you to move UI out of the root route so the prerendered shell stays blank until the visitor's translations load. The new setup requires gt-tanstack-start 12; with an older version installed, `gt init` leaves the app's source unchanged and asks you to upgrade.

- [#2548](https://github.com/generaltranslation/gt/pull/2548) [`22b6915`](https://github.com/generaltranslation/gt/commit/22b6915da8334ed93e0c53d5ebc5b11906de33df) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The CLI extracts tagged-template messages written with `t`, `useGT()`, and `getGT()`, imported from a GT entry such as `gt-react` or `gt-i18n`, as message trees. It supports `` t`...` `` and `` t({ context, maxChars, requiresReview })`...` ``, bare values as anonymous variables, `${{ name }}` variables, the `plural`, `ordinal`, `select`, `num`, `date`, `part`, and `derive` helpers, and `n` for the plural count. It reads `derive()` variants and whether a bare value, or a helper value passed without a name, is a plain value from TypeScript types, using the project's `typescript` package (an optional peer dependency; TypeScript 6 and earlier, or 7.1 and later, since 7.0 has no compiler API) and the nearest tsconfig that includes the file; a `derive()` argument must be typed as a string literal or a union of them. A `Date` is a plain value only as a helper's value, as in `date(due)`; a bare `Date` is skipped, since it needs `date()` to be formatted. Without `strictNullChecks`, TypeScript hides `undefined`, which `derive()` renders as no text, so the empty variant is extracted too. A branch template literal with values that is not `part`...``skips the message, since the runtime would render the values as text. It hashes each tree with`hashSource`and uploads it as an`MESSAGE_TREE` entry in the GTJSON file. A message that cannot be analyzed statically is skipped with a warning.

  `Updates`, now derived from `ContentByFormat`, and `GTJsonFormatMetadata` accept `MESSAGE_TREE` message tree entries.

- [#3267](https://github.com/generaltranslation/gt/pull/3267) [`b3d67d4`](https://github.com/generaltranslation/gt/commit/b3d67d4ae3e54cf7b7aaa18d1991ebca5eba9382) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt validate` now fails for every source file the scan could not read, as `gt generate --check` does. That adds a file reached through an import: a function a `t` tag is passed to, or one that `<Derive>` or `derive()` reads. Without file arguments, it also adds a JSON dictionary that is not valid JSON; `gt validate <files>` reads no dictionary, as before. Each is listed as an error under its file, `getValidateJson()` reports it with `level: 'error'`, and the command exits with code 1. It used to exit 0, with at most a warning.

  In a `gt-flask` or `gt-fastapi` project, the `gt validate` command also fails for a Python file with a syntax error. `getValidateJson()` does not take those libraries.

  A function that `derive()` reads from a file that cannot be parsed is now reported under that file as `File could not be parsed`, with the parser's message. `getValidateJson()` used to key it under the file name followed by ` (file read/parse error`.

- [#3354](https://github.com/generaltranslation/gt/pull/3354) [`7e717f6`](https://github.com/generaltranslation/gt/commit/7e717f62ec80c53ea8c4edf1fabda6b57ab4d3e5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Set `options.headingIds` to `{ "format": "fumadocs", "mode": "preserve" }` to restore authored `[#id]` markers. Use `"generate"` to also derive missing IDs from source headings using GitHub-style slugs.

- [#2913](https://github.com/generaltranslation/gt/pull/2913) [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `<Ordinal>` is `<Plural>` for ordinals such as 1st, 2nd and 3rd: it picks among the locale's ordinal categories, where `<Plural>` picks among its plural categories.

  ```jsx
  <Ordinal
    n={place}
    one={
      <>
        <Num>{place}</Num>st
      </>
    }
    two={
      <>
        <Num>{place}</Num>nd
      </>
    }
    few={
      <>
        <Num>{place}</Num>rd
      </>
    }
  >
    <Num>{place}</Num>th
  </Ordinal>
  ```

  In English this renders 1st, 2nd, 3rd, 4th, 11th, 21st and so on. Everything else is as in `<Plural>`: the category branches `zero`, `one`, `two`, `few` and `many`, exact branches such as `_1`, the children as the fallback, `<N />` for its count in React, and the same errors and warnings. A translation picks among its own branches with the target locale's ordinal rules: French has `one` and the fallback, and Welsh has all six categories.

  `gt-react`, `gt-react-native`, `gt-next` and `gt-tanstack-start` export it wherever they export `<Plural>`. `gt-vue` and `gt-svelte` have the same component: `<Ordinal :n="place" one="1st" two="2nd">nth</Ordinal>` in Vue, and `<Ordinal {n} one="first" two="second">later</Ordinal>` in Svelte, with slots and snippets for the branches as in `<Plural>`.

  `gt`, the compiler, the gt-next SWC plugin and the Vue and Svelte extractors read `<Ordinal>` as they read `<Plural>`: an `other` prop, slot or snippet and a spread attribute in translated content are errors. The `static-jsx` lint rule checks its branches as it checks those of `<Plural>`.

  Stored content marks an ordinal plural with `t: 'o'` in an element's GT data, beside `'p'` for a plural and `'s'` for a select, so `GTProp['t']` from `@generaltranslation/format` is now `'s' | 'p' | 'o'`. An `<Ordinal>` hashes differently from a `<Plural>` with the same branches.

- [#2716](https://github.com/generaltranslation/gt/pull/2716) [`886232a`](https://github.com/generaltranslation/gt/commit/886232a680c8d384ff4c293743080e3c31c996aa) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The data format of a message tree is named `MESSAGE_TREE`. It was `ICU_TREE`, which reads as the ICU parser's syntax tree, the one tree it is not; everything else already calls it a message tree (`MessageTree`, `formatMessageTree`, `messageTreeToIcu`).

  The name is part of what `hashSource` hashes, so every tagged-template message gets a new hash: regenerate the translations of tagged-template messages. A server that still expects `ICU_TREE` rejects the new name, and the other way round.

- [#2927](https://github.com/generaltranslation/gt/pull/2927) [`7d841de`](https://github.com/generaltranslation/gt/commit/7d841de0fa7887c536ebcabad1142316aa35a0e7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `<N />` is the count of the `<Plural>` it is in, formatted as a number, as `#` is in ICU.

  ```tsx
  <Plural n={count} one='One file'>
    <N /> files
  </Plural>
  ```

  Use it instead of `<Num>{count}</Num>` for the count. A translation can then show the count in any branch: English `one` only covers 1, so "One file" has none, but Russian uses `one` for 21 and 31 too and renders "21 файл". `<N />` takes no props. With no `<Plural>` to give it a count, it is an error in development and renders nothing in production.

  It is stored as a variable of the new type `#`, which the runtime fills from the plural's `n` wherever a translation puts it.

- [#2751](https://github.com/generaltranslation/gt/pull/2751) [`27c26cd`](https://github.com/generaltranslation/gt/commit/27c26cd0a5952b69446d5dd6c9cdb5dbc5a81e2b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - From `main` (gt 2.28.0): `gt translate`, `gt stage`, `gt upload` and `gt setup` collect the source code context of Paraglide JS messages before reading the files to upload. Set `files.json.parsingFlags.includeSourceCodeContext` to `true` in `gt.config.json` in a project that has `@generaltranslation/paraglide-js` installed; running `paraglide-context` before the CLI is then no longer needed ([#2692](https://github.com/generaltranslation/gt/issues/2692)).

- [#3199](https://github.com/generaltranslation/gt/pull/3199) [`1754055`](https://github.com/generaltranslation/gt/commit/17540550bcc88a0c8fd563085ca35350da8728c0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - From `main` (gt 2.29.0): `localizeStaticUrls` now points image references in translated md/mdx files at the translated image. A root-relative URL of an image configured under an image `files` key is rewritten to the locale's translated file when that file exists, and left on the source image otherwise. An image URL that `excludeStaticUrls` matches is left as it is ([#3145](https://github.com/generaltranslation/gt/issues/3145)).

- [#2623](https://github.com/generaltranslation/gt/pull/2623) [`040ea63`](https://github.com/generaltranslation/gt/commit/040ea63fbf42e33e5a51611af8aa32b2bc4f025c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - From `main` (gt 2.27.0): `gt --version`, `gt -V`, and `gt -v` print the CLI version instead of failing with "unknown option" ([#2600](https://github.com/generaltranslation/gt/issues/2600)). `gt api-key create --org-id <orgId>` creates an organization API key with your `gt login` session, even when an API key is configured, and `--permission` accepts organization permissions such as `org:context:read`; passing one without `--org-id` fails before any request ([#2604](https://github.com/generaltranslation/gt/issues/2604)).

- [#2632](https://github.com/generaltranslation/gt/pull/2632) [`07209de`](https://github.com/generaltranslation/gt/commit/07209de9a5e9811c03c0df28e4905b5c03542445) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The CLI extracts deferred `msg` messages as message trees. `` msg`...` `` and `` msg({ context, maxChars, requiresReview })`...` `` are extracted like `t`, including aliases, configured tags, and `derive()` variants. `msg('Save')`, or a template literal without values, uploads the literal text as the tree `'Save'`; any other `msg()` argument is skipped with a warning. Calls to the `m` function from `useMessages()` / `getMessages()` are not extracted. The compiler injects `$_hash` into static `` msg`...` `` templates, as it does for `t`.

### Patch Changes

- [#3392](https://github.com/generaltranslation/gt/pull/3392) [`f719ff8`](https://github.com/generaltranslation/gt/commit/f719ff82ae7fb43e7f0b3e6fc2fbe02c1a1de510) Thanks [@eoinest](https://github.com/eoinest)! - The CLI now extracts messages from helpers imported by name from a CommonJS module that assigns a local function to `exports.getLabel` or `module.exports.getLabel`.

- [#3391](https://github.com/generaltranslation/gt/pull/3391) [`25b051a`](https://github.com/generaltranslation/gt/commit/25b051a0e39ae886ecc54e4f846e7df118bd8ed9) Thanks [@eoinest](https://github.com/eoinest)! - The CLI now extracts messages when you pass the translator from `useGT()` or `getGT()` to a helper through a `const` alias, including an alias exported from another file.

- [#3393](https://github.com/generaltranslation/gt/pull/3393) [`0ce85b7`](https://github.com/generaltranslation/gt/commit/0ce85b72893e0ce1ff1ef96b3c63b83ea3b7f5be) Thanks [@eoinest](https://github.com/eoinest)! - The CLI now finds the translator in calls like `getLabel(...args, t)` when `args` is a local `const` array literal used only in spreads, including tuples declared with `as const`.

- [#3398](https://github.com/generaltranslation/gt/pull/3398) [`f26bb8e`](https://github.com/generaltranslation/gt/commit/f26bb8eb4bbe50769afa5dec003558104f608ac7) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Compare stored GT JSON translations in the key order used for downloads so unchanged files are skipped. Report local edits that could not be compared.

- [#3297](https://github.com/generaltranslation/gt/pull/3297) [`8525f79`](https://github.com/generaltranslation/gt/commit/8525f79a1cced1f57ab7a1e6e383d56a9f1f96df) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `PDF` to the SDK’s `FileFormat`. The client preserves base64-encoded PDF bytes on upload and download, and the CLI maps the API’s `PDF` format to `.pdf`. This does not add PDF to the file types you can configure in `gt.config.json`.

- [#3261](https://github.com/generaltranslation/gt/pull/3261) [`8de189a`](https://github.com/generaltranslation/gt/commit/8de189a8b4f4cc54af63fb412ef26b39deb389d7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Sync the SDK with the current GT API contract, so it matches the published OpenAPI specification.

  - `FileFormat` gains `GIF`, `MP3` and `WEBM`. `isBinaryFileFormat()` is true for them, and the CLI writes them as `.gif`, `.mp3` and `.webm`. They are not file types that `gt.config.json` translates.
  - The config schema's `transformationFormat` now lists only the formats that a supported file type can be written as. It no longer offers `GTJSON`, `SVG` and `MP4`, which the CLI rejected for every file type.
  - Each translation in a file status response has `reviews`, its review tasks; a translation found by a file query has it too.
  - Adds the internal Webflow panel operations. Their 401 and 404 error types carry the `linked`, `linkUrl` and `connected` fields those responses send.

- [#2941](https://github.com/generaltranslation/gt/pull/2941) [`f253d7f`](https://github.com/generaltranslation/gt/commit/f253d7f9fbde497e1ae9f3cf903deccdcedacf95) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - - New package `@generaltranslation/auth`: the General Translation account login that `gt` uses, for other command-line tools to share. It exports `login`, `logout`, `whoAmI`, `hasLogin`, `createUserTokenProvider` and `UserAuthError`. Tools built on it share one session with `gt`, so a user who ran `gt login` is signed in to all of them.
  - `gt` signs in through `@generaltranslation/auth`. Its commands and stored login are unchanged.
  - `gt` commands that run at the same time no longer sign you out. Two commands that found the same login expired each sent its refresh token, and the server ends every session when a refresh token is sent twice. A login is now refreshed by one process at a time.

- [#2708](https://github.com/generaltranslation/gt/pull/2708) [`96f428a`](https://github.com/generaltranslation/gt/commit/96f428a194a915560cef68d1d25169e061e87372) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The `Settings` type no longer includes `version` or `description`, which no command reads. Both stay valid `gt.config.json` keys; read them from the config file instead of `settings.version` and `settings.description`.

- [#2952](https://github.com/generaltranslation/gt/pull/2952) [`f4f6490`](https://github.com/generaltranslation/gt/commit/f4f649001ca467e7a3a7d26e535ede5b8599e4d5) Thanks [@eoinest](https://github.com/eoinest)! - With `enableAutoJsxInjection`, `gt` now places the automatic `<T>` where the compiler does for children written in braces, as the JSX insertion rules say. Before, the two disagreed on such JSX, so the compiled app looked up a message `gt` had not extracted and rendered its source text. No id that a compiled app looks up changes.

  - A string in braces, such as `{' · '}`, `{'Hello'}` or a static template literal, counts as translatable text. `gt` saw only JSX text, so for an element whose only text was written in braces, which is how a separator with spaces around it is usually written, it extracted nothing (`<p>{left}{' · '}{right}</p>`) or a child element's text on its own (`Go back` for `<p><a>Go back</a>{' · '}</p>`).
  - An element or fragment in braces, such as `{<b>Bold words</b>}`, is the child element it compiles to. For `<div>Lead {<b>Bold words</b>}</div>`, `gt` placed a second automatic `<T>` inside the braces, extracted `Bold words` on its own and stopped with `Found nested <GtInternalTranslateJsx> component`. It also left an expression inside such an element without its `Var`, and did not count a `Select`, `Plural` or `Derive` in braces when deciding where the `<T>` goes.

- [#2960](https://github.com/generaltranslation/gt/pull/2960) [`c4457d5`](https://github.com/generaltranslation/gt/commit/c4457d5303e65247815df4332f589e1fc223f72a) Thanks [@eoinest](https://github.com/eoinest)! - `gt` now reads a `children` prop that holds text as the element's text, as the compiler and the runtime do: `<p children="Save" />` is the same element as `<p>Save</p>`. No id that a compiled app looks up changes.

  - With `enableAutoJsxInjection`, text in a `children` prop (`children="Save"`, `children={'Save'}` or a static template literal) claims its element for the automatic `<T>`. Before, `gt` extracted nothing for `<Label children="," />`, while the compiled app looked the message up and rendered its source text. An empty or whitespace-only `children` prop is still not translated.
  - Inside a message, a `children` prop written in braces with a static value (`<T>Total <b children={'due today'} /></T>`, also a number) is part of the message, as a string `children` prop already was. Before, `gt` left it out, so the message's id differed from the one the app looked up. This also applies to a hand-written `<T children={'Save'} />`.

- [#3059](https://github.com/generaltranslation/gt/pull/3059) [`6bc233c`](https://github.com/generaltranslation/gt/commit/6bc233c6e11970937cb1f77cf4ed5dbea111d2c7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt generate --check` now exits with code 1 when a source file could not be parsed, and names the files. Before, it compared the translation files with the messages already saved for those files, so a message removed from the source, or one left only in a locale's file, could pass the check. A passing check now means every source file was read and every translation file holds exactly the messages found in the source. With `--ignore-errors`, the check compares the translation files with the messages the scan returned despite the errors; in a Vue project, a component that could not be parsed leaves the scan with no messages from Vue components, while dictionary entries still count. `gt generate` without `--check` still keeps every saved message and translation when a source file could not be parsed, and warns.

- [#2948](https://github.com/generaltranslation/gt/pull/2948) [`8f82244`](https://github.com/generaltranslation/gt/commit/8f822443ec1e91fa3fddde0e9ddca92178a13ecf) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A font or a saved local edit too large for one 4MB request is now uploaded and sent by reference, where the API rejected it. `gt save-local` no longer runs `git` to confirm an edit, so a large edit to a single-line file is saved where it was silently skipped.

- [#3268](https://github.com/generaltranslation/gt/pull/3268) [`9f98f4f`](https://github.com/generaltranslation/gt/commit/9f98f4f9de4ba043c7572f9ed77f2cf51514de7c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Extract messages from TypeScript files that use decorators, such as NestJS controllers. These files failed to parse and were skipped, as was anything a scanned file imported from one.

  `gt validate` now reports a source file it scans and cannot parse as an error under that file, and exits with an error. It used to log the parse error and pass.

  Thanks to @EthanThatOneKid for the original fix in [#2823](https://github.com/generaltranslation/gt/issues/2823).

- [#3276](https://github.com/generaltranslation/gt/pull/3276) [`4604ac9`](https://github.com/generaltranslation/gt/commit/4604ac95d67721c9fd68229f14bdc4264956f4dd) Thanks [@eoinest](https://github.com/eoinest)! - A `<T>` message that derives from two functions of the same file extracts the second function's variants too, instead of skipping that file once its first function was read.

- [#3002](https://github.com/generaltranslation/gt/pull/3002) [`d04f77d`](https://github.com/generaltranslation/gt/commit/d04f77de70b1f9b3bdddfc904d6f06ca30ecf4ee) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt generate`, `gt validate`, and source extraction in `gt translate` and `gt stage` now work in a package that depends on `gt-i18n` and no other GT library, such as a Node script, a worker or an Electron main process. The CLI did not detect `gt-i18n` on its own, so it offered only the file commands and `gt generate` failed with `unknown command 'generate'`. Any other GT library in the same `package.json` still takes priority. `gt setup` stays available there.

- [#3279](https://github.com/generaltranslation/gt/pull/3279) [`289b5c0`](https://github.com/generaltranslation/gt/commit/289b5c0e35da0edae959f6b59394aea8a81c7094) Thanks [@kevinwu98](https://github.com/kevinwu98)! - `gt translate` and `gt download` now exit with code 1 when any locale fails to translate, times out or is missing from the download, so CI no longer treats a partial run as a success. Completed translations are still downloaded, and translations awaiting review approval are still skipped without failing.

- [#2782](https://github.com/generaltranslation/gt/pull/2782) [`b3b9698`](https://github.com/generaltranslation/gt/commit/b3b96985a84c95a315700f22448593d80c16435f) Thanks [@kevinwu98](https://github.com/kevinwu98)! - Extract `gt-node` messages in Next.js, React and TanStack Start projects. Server code in the same app, such as emails, was skipped because only the framework's own packages were scanned.

- [#3086](https://github.com/generaltranslation/gt/pull/3086) [`88454f5`](https://github.com/generaltranslation/gt/commit/88454f5849391b3705635d0759d32cf26d189a9a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt generate` now extracts four forms the bundler plugin already hashed. For each, the build wrote a hash onto the message that the catalog did not hold, so the message rendered untranslated with no error.

  - A `<T>` imported under another name, as in `import { T as Translate } from 'gt-react'`. Nothing was extracted from it, and none of the checks on `<T>` ran.
  - Static content with a TypeScript assertion (`as`, `satisfies`, `!`), as in `<T>{'Hello' as const}</T>` or `<T context={'menu' as const}>`. It was read as a value that could change at runtime, which failed the command for a child and dropped a `children` prop from the message.
  - With `enableAutoJsxInjection`, a list of two or more items written in braces as the only child, or as the `children` prop: `<p>{['Hello ', name]}</p>` and `<p children={['Hello ', name]} />`. Both compile to the same call as `<p>Hello {name}</p>` and are now extracted as that message. A TypeScript assertion on the list, in an item or on text in braces (`<p>{'Hello' as const}</p>`) is read through.

  A tagged-template helper reached through a namespace import, such as `gt.t`, still requires a named import.

- [#3312](https://github.com/generaltranslation/gt/pull/3312) [`a3060d0`](https://github.com/generaltranslation/gt/commit/a3060d08bf1b34de4c9064aa15ce5dfa901e7460) Thanks [@eoinest](https://github.com/eoinest)! - `gt generate --extraction-cache` now reads the content of unchanged files from the source locale's translation file it wrote on the previous run, so it skips them without API credentials. Each entry read from that file must reproduce its hash, or the file is scanned again.

- [#2983](https://github.com/generaltranslation/gt/pull/2983) [`0e539ae`](https://github.com/generaltranslation/gt/commit/0e539aef7f7e9bcced81b4f1d12ad2ed0721c017) Thanks [@eoinest](https://github.com/eoinest)! - The CLI extracts the messages that the `t` from `useGT()` or `getGT()` translates after it is passed to a function, as in `getNavLabels(t)`. It follows `t` into functions in the same file and in imported files, including through re-exports, tsconfig paths and further calls, so those messages are uploaded and translated. A `t` passed to a function the CLI cannot find, such as a method or a function from a package, or to a destructured or rest parameter, still gets a warning.

- [#3278](https://github.com/generaltranslation/gt/pull/3278) [`9863807`](https://github.com/generaltranslation/gt/commit/9863807f96ae52a2d699646cb59791ac36b6e1ba) Thanks [@pauldupuyjr](https://github.com/pauldupuyjr)! - `gt generate` now keeps the key order of each translation file it rewrites, and puts a new message after the message before it in the scan. Before, it wrote every file in the order it read source files, which differs between operating systems: Windows lists a directory without regard to case, and macOS and Linux sort it by byte. Adding one message on Windows to files generated on macOS rewrote every translation file in a new order. Files with no saved version still take the scan's order ([#3277](https://github.com/generaltranslation/gt/issues/3277)).

- [#3016](https://github.com/generaltranslation/gt/pull/3016) [`d83ae4b`](https://github.com/generaltranslation/gt/commit/d83ae4ba075955929aa6a0d876be07379d139351) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt generate` no longer removes translations when it could not parse a source file. A file with a syntax error, or with syntax the scanner does not read, is skipped, and the messages in it used to be removed from the source file and from every locale's file, hand-written translations included. Now, when a file was skipped, every message and translation already saved is kept, and a warning names the files. Pass `--ignore-errors` to remove what was not found anyway.

  This covers a file the scan reads, a file a `useGT()` or `getGT()` tag is followed into, a file a function called inside `<Derive>` is imported from, a JSON dictionary that is not valid JSON, and a Python file with a syntax error, including a module that `derive()` reads a function or a value from. While a file is skipped, a locale file that is new gets every kept message, and a source translation file that is not valid JSON stops the run, since its messages could not be kept.

  The Python extractor exports `getIncompleteFiles()`: the files that could not be fully parsed, among those given to `extractFromPythonSource()` and the modules read for them, so that calls may be missing from what was extracted. It also exports `startExtraction()`, which starts a scan of a project afresh: a module read by an earlier scan in the same process is read again.

- [#2570](https://github.com/generaltranslation/gt/pull/2570) [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Import API and format symbols from `@generaltranslation/api` and `@generaltranslation/format` instead of through `generaltranslation`, and remove internal pass-through re-exports. gt now depends directly on `@generaltranslation/api`. No public API change.

- [#2913](https://github.com/generaltranslation/gt/pull/2913) [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt` no longer reads a component of your own named `Plural`, `Ordinal` or `Select` as the General Translation component. Inside a `<T>` it is extracted as an ordinary element, as the runtime renders it. Before, its children were stored as a fallback branch and the translation was never found. A General Translation import is still recognized under an alias, and now also when its name is quoted, as in `import { 'Plural' as Plural } from 'gt-next'`.

- [#3245](https://github.com/generaltranslation/gt/pull/3245) [`17ec54f`](https://github.com/generaltranslation/gt/commit/17ec54fc6e86b789242491ce8a7f5bdcd5ac2986) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt` formats the files it writes with the project's own Prettier or ESLint. It used to import them by name, which finds only a copy that the CLI's own install location can see, so a project with `hoist=false`, or a CLI installed globally, got "No supported formatter detected" or the next formatter in line. A project on Prettier 2 is formatted too; that failed with `prettier.resolveConfig is not a function`.

- [#3292](https://github.com/generaltranslation/gt/pull/3292) [`d09371d`](https://github.com/generaltranslation/gt/commit/d09371df8ee06196b971fb8857bf2f07133eef04) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The inline content scan behind `gt validate`, `gt generate` and `gt translate` takes less memory and no longer peaks at twice its usual size in some runs. It empties Babel's path and scope caches before each file, and each scan thread keeps a small young generation. On a 2,000-file React Native app, `gt validate` peaked at about 365 MB instead of about 650 MB, below the 500 MB it took before the scan ran in worker threads.

- [#3289](https://github.com/generaltranslation/gt/pull/3289) [`5cc0c24`](https://github.com/generaltranslation/gt/commit/5cc0c241c73d9a0a4a9bf4130d7b47e3d96a1027) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The inline content scan behind `gt validate`, `gt generate` and `gt translate` takes less memory. It returns to the event loop before it parses each file, as it did before it could run in worker threads, so Node collects the previous file's syntax tree instead of growing the heap around it. On a 2,000-file React Native app, `gt validate` peaked at about 650 MB instead of about 820 MB, in the same time.

- [#2561](https://github.com/generaltranslation/gt/pull/2561) [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `--timeout` accepts only a non-negative whole number of seconds. Values such as `12s` or `1.5` are now rejected in place of being truncated.

- [#3270](https://github.com/generaltranslation/gt/pull/3270) [`1336e43`](https://github.com/generaltranslation/gt/commit/1336e431a563501c6e51c5d452daf42fcca4c9e7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt validate <files>` reads the files of a `gt-flask` or `gt-fastapi` project with the Python extractor, as `gt validate` without arguments does. It used to scan them as JavaScript, so it found no messages and passed whatever the files held.

  Of the named files it reads those that end in `.py`, so a list that also names other files, as a changed-files check passes, is accepted. A file named exactly is read even where a default exclude such as `**/tests/**` would skip it; a glob still leaves those out.

- [#2549](https://github.com/generaltranslation/gt/pull/2549) [`f3ed76d`](https://github.com/generaltranslation/gt/commit/f3ed76d6ea74c1f17f00d18076d8987de9801270) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Inject compile-time `$_hash` values into statically analyzable tagged templates (`t`, `useGT()`, `getGT()`), so the runtime skips hashing them. Templates using `derive()` or other non-static values are left for the runtime to hash. The list of entries that export the message helpers lives in `generaltranslation/internal`.

- [#2545](https://github.com/generaltranslation/gt/pull/2545) [`4b6ea22`](https://github.com/generaltranslation/gt/commit/4b6ea2280aa54d1b9008c71eed664ab1bcead635) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Message trees are a data format: `DataFormat` adds `'MESSAGE_TREE'`, and `ContentByFormat` and `ContentFor` in `@generaltranslation/format` and `generaltranslation` map each data format to its content, and `Content` covers every data format, message trees included. `hashSource` in `generaltranslation/id` hashes a message tree passed with `dataFormat: 'MESSAGE_TREE'` like any other source, with its `context`, `maxChars` and `requiresReview`; object key order is ignored, and the format in the hashed data keeps tree keys apart from string and JSX keys. The API contract and runtime translation accept `MESSAGE_TREE`.

- [#2555](https://github.com/generaltranslation/gt/pull/2555) [`bb107a8`](https://github.com/generaltranslation/gt/commit/bb107a80392a877076b96baed72cb14184b39a54) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Fix published type declarations that failed to resolve, or resolved to CommonJS types, under `moduleResolution` `node16` or `nodenext`.

- [#3199](https://github.com/generaltranslation/gt/pull/3199) [`1754055`](https://github.com/generaltranslation/gt/commit/17540550bcc88a0c8fd563085ca35350da8728c0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The `gt-lock.json` merge driver keeps the `paraglide-usage-context` section that `@generaltranslation/paraglide-js` writes, instead of failing the merge. A merge keeps one side's section whole: paraglide-js then sees, by their hashes, which files the merge changed.

- [#2544](https://github.com/generaltranslation/gt/pull/2544) [`726168a`](https://github.com/generaltranslation/gt/commit/726168a36d149b60dccb3c84d59cda64c8413460) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Move the ICU string parser to `@generaltranslation/icu/parser`. The root entry no longer exports `parse`, `formatMessage`, `printAST`, the syntax-tree types, `TYPE`, or `SKELETON_TYPE`; import them from `@generaltranslation/icu/parser` instead, where `formatMessage` is named `formatIcu`. `formatIcu` parses to a message tree and formats it exactly like `formatMessageTree`, with the same types. This changes how plain values render in ICU strings, including through the string API built on it: they format like a template literal, so `true` is `'true'`, `false` is `'false'`, and bigints and Dates in a plain `{value}` are text (`null` and `undefined` stay empty). Previously intl-messageformat's rules kept `true`, bigints and Dates as parts, which the string API joined with commas, as in `'before ,true, after'`.

  The root entry now ships without the parser and works with message trees, a compact JSON form of a message where text is a string, `#` is `0`, and each placeholder is a tuple such as `['count', 'plural', { one: [0, ' file'], other: [0, ' files'] }]`. It adds `formatMessageTree` for formatting them (plain values, Dates included, format as text, like a template literal, so the result is typed `string` unless a value is rich, such as a React element or a tag formatter's result), and `validateMessageTree` and `isMessageTree` for checking untrusted trees against the `MessageTree` type. The new `@generaltranslation/icu/internal` entry, shared by General Translation packages and not a public API, holds `templateToMessage` for building canonical trees from template parts (template text is always literal, including `#`; a `pound` hole is the plural count) and `findConflictingFormat` for finding a variable with two formats ICU spells the same way, which a translation cannot tell apart. The new `@generaltranslation/icu/convert` entry converts ICU strings to message trees with `icuToMessageTree` and prints trees as ICU with `messageTreeToIcu`; printing writes Intl options as an ICU skeleton such as `::currency/USD` (or the named `percent` style) that `icuToMessageTree` reads back as the same format, so every ICU string it reads prints back, leaves out tree-only options with no ICU spelling (such as `timeZone`), and `icuToMessageTree(icu, { source })` restores those from the tree the string was printed from.

- [#3211](https://github.com/generaltranslation/gt/pull/3211) [`67eeb1d`](https://github.com/generaltranslation/gt/commit/67eeb1d720d272e5b138d1c45f815ce24f8e1f45) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Fixes found by checking every array and record lookup (`noUncheckedIndexedAccess`):

  - `@generaltranslation/icu`: a message tree over a fractional `maxNodes` reports the branch that exceeded it; its error path held `undefined`.
  - `@generaltranslation/compiler`: a `<T>` helper call with no arguments reports "Missing parameters" where it threw a `TypeError`, and a source map with segments past the end of the code no longer gets `NaN` columns.
  - `generaltranslation`: when the API returns fewer file results than requested, the error says so.
  - `gt`: a `files` pattern with a brace group or an extglob beside `[locale]`, such as `docs/{api,reference}/[locale]/*.md`, keeps each section's own path; it replaced the section name with the locale too, so two sections could write to one file. A `[locale]` in a file name followed by a wildcard, such as `[locale]-*.md`, keeps the rest of the name; it kept only the last part, so `en-start-guide.md` and `en-setup-guide.md` both wrote to `fr-guide.md`. Source and translated path lists of different lengths, and a Mintlify reference with an empty JSON pointer, no longer crash or write under a key named `undefined`. `gt project status` reports a missing job as an error message.
  - `gt-react`: an entry in the `localStorage` translation cache that is not an object with a numeric `exp` counts as expired.

- [#2870](https://github.com/generaltranslation/gt/pull/2870) [`b078069`](https://github.com/generaltranslation/gt/commit/b0780694a444ac3c8a08b91ad7753758c3e79e05) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The variable components `<Num>`, `<Currency>`, `<DateTime>` and `<RelativeTime>` take the same values and format the same way as `num()`, `date()` and `time()` in a `` t`…` `` message. In gt-vue and gt-svelte the value is the `value` prop where gt-react takes children.

  - `<Currency>` requires `currency`; it no longer defaults to `USD`: `<Currency>{price}</Currency>` → `<Currency currency="USD">{price}</Currency>`.
  - `<Num>` and `<Currency>` take a `number` or a `bigint`, not a string: `<Num>1000</Num>` → `<Num>{1000}</Num>`, `<Num>{text}</Num>` → `<Num>{Number(text)}</Num>`. gt-vue no longer renders text that is not a number as it is.
  - `<DateTime>` takes a `Date` or a timestamp, not a string: in gt-vue, `<DateTime value="2024-01-01" />` → `<DateTime :value="new Date('2024-01-01')" />`.
  - `<DateTime>` without a style or a date or time field in `options` formats in the medium date style, like `date(value)`: `Mar 14, 2024`, not `3/14/2024`. For the old output, pass `options={{ year: 'numeric', month: 'numeric', day: 'numeric' }}`.
  - `<DateTime>` keeps the direction marks of the formatted date, which it removed. The Arabic `14‏/3‏/2024` holds two right-to-left marks that keep its parts in order inside left-to-right text.
  - `<RelativeTime>` takes the date as children, like `<DateTime>`, and no longer has the `date` prop: `<RelativeTime date={date} />` → `<RelativeTime>{date}</RelativeTime>`. A count still takes `value` and `unit`.
  - The `currency` prop of `<Currency>` wins over `options.currency`.
  - The `locales` prop is removed from `<Num>`, `<Currency>`, `<DateTime>`, `<RelativeTime>` and gt-react's `<Plural>`. They format in the current locale, then the default locale. To format in another locale, call a formatter: `<Num locales={['de']}>{n}</Num>` → `{formatNum(n, { locales: ['de'] })}` with `formatNum` from `generaltranslation`, wrapped in `<Var>` inside a `<T>`.
  - `useFormatLocales()` takes no argument and returns the current locale, then the default locale: `useFormatLocales(['de'])` → `useFormatLocales()`. `getFormatLocales()` from `@generaltranslation/react-core/pure` no longer takes `localesProp`.
  - The prop types `NumProps`, `CurrencyProps`, `DateTimeProps` and `RelativeTimeProps`, and the props of `<Var>`, no longer have the internal `_locale` and `_enableI18n`; the `Resolved…Props` types still have `_locale`.

  `formatNum()` and `formatCurrency()` from `generaltranslation` and `@generaltranslation/format` accept a `bigint`, and `formatDateTime()` accepts a timestamp, as do the `GTIntl` methods.

- [#3209](https://github.com/generaltranslation/gt/pull/3209) [`e082f8f`](https://github.com/generaltranslation/gt/commit/e082f8f3675c14cb2d9cb4ce1c6dd55e68601b6d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Drop dependencies the packages no longer use, so installs pull in less. `gt` drops `@babel/plugin-transform-react-jsx`, `html-entities`, `json-pointer` and `mdast-util-find-and-replace`, `gtx-cli` drops `dotenv` (the `gt` CLI it wraps still loads `.env` files), and `gt-react-native` drops `@generaltranslation/format`. No public API changes.

- [#2644](https://github.com/generaltranslation/gt/pull/2644) [`a3a9b6a`](https://github.com/generaltranslation/gt/commit/a3a9b6a2705cf155d315bc94dfd29aaf44ae71bb) Thanks [@eoinest](https://github.com/eoinest)! - `gt init --locadex` now returns you to the dashboard after you connect GitHub, instead of a page that doesn't exist.

- [#2625](https://github.com/generaltranslation/gt/pull/2625) [`a191c9a`](https://github.com/generaltranslation/gt/commit/a191c9a9793f4f402b23bc3be4920af8c734f6d1) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt download` saves translated media over 20MB, which the API returns as `data: null` and a signed `downloadUrl`, instead of reporting it as failed. It streams the file to disk through a temporary `.part` file, so a download that is cut off leaves the previous file in place, and requests the file again if the download broke off mid-stream; a download request the API client already retried fails the file. It asks for each file's URL when that file's turn comes, so a long queue of downloads does not outlive the 15-minute URLs: a file the API reports `pending` again is requested again, and any other status fails the file and is reported.

  `project.fetchFileDownload(downloadUrl)` in `generaltranslation` opens such a URL and returns the file as a stream, so it can be saved without holding it in memory. `getFileContent()` and `queryFilesContent()` return these results as the API sends them. `fetchFileDownload(downloadUrl)` in `@generaltranslation/api` is the underlying request, sent without API credentials. Reading the stream fails when the download sends nothing for the request timeout (60 seconds), so a stalled download does not hang.

- [#2839](https://github.com/generaltranslation/gt/pull/2839) [`7d49a34`](https://github.com/generaltranslation/gt/commit/7d49a344ba71f5a3e58db4b1e2bc93342a0f850d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The function returned by `useGT()` and `getGT()` is now named `t` throughout GT: `const t = useGT()`. Messages that named it `gt` say `t` instead: the `static-string` lint rule, the CLI's extraction warnings and the setup instructions it writes for AI agents, gt-i18n's tagged-template errors, and the Vue extractor's dynamic-content error. Nothing changes at runtime, and existing code that names it `gt` keeps working.

- [#3138](https://github.com/generaltranslation/gt/pull/3138) [`b6ff9c3`](https://github.com/generaltranslation/gt/commit/b6ff9c341902333f14652b3964e7af42e3b21d93) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** the library has no default locale any more. `defaultDefaultLocale` is removed from `@generaltranslation/format/internal`, and nothing falls back to English.

  `generaltranslation`:

  - A formatting helper that is given no locale formats in the host's, as the `Intl` formatters do and as it already did for the time zone: `formatNum()`, `formatCurrency()`, `formatDateTime()`, `formatList()`, `formatListToParts()`, `formatRelativeTime()`, `formatRelativeTimeFromDate()`, `formatCutoff()`, `formatIcu()`, `formatMessageTree()` and `getPluralForm()`. A `GTIntl` created without `defaultLocale` has the host's too.
  - `translate()` and `translateMany()` throw `Cannot translate without a source locale` when neither `sourceLocale` nor the instance's `localeConfig.defaultLocale` names one. They used to send `en`.

  `@generaltranslation/format`:

  - `getLocaleName(locale)` and `getLocaleProperties(locale)` without a display locale name the locale in itself: `getLocaleName('fr-FR')` is `français (France)`, where it was `French (France)`. Pass the display locale for another: `getLocaleName('fr-FR', 'en')`.
  - When the runtime has display names in none of the locales asked for, each name is its own code: `getLocaleProperties('la-VA')` has the region name `VA` and the script name `Latn`. `Intl.DisplayNames` would pick the language of the host there, which differs between a server and a browser.
  - `getRegionProperties(region, defaultLocale)` requires the locale to name the region in.
  - English is no longer a last resort behind the display locale that is given.
  - `CutoffFormat` without a locale uses the terminators of no language (`und`).

  The `gt` CLI keeps naming locales in English in its prompts and in the `{localeName}` placeholders of file transforms, now as an explicit choice (`LOCALE_NAME_LANGUAGE`).

- [#3310](https://github.com/generaltranslation/gt/pull/3310) [`3c2ba91`](https://github.com/generaltranslation/gt/commit/3c2ba916b566ae88fef640551dc2e034cad9ae5d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Resolve JSX tags from their bindings, including direct CommonJS imports and namespace members such as `<GT.T>`, so local components and reassigned names produce the same translation content and hashes in the CLI and compiler.

- [#2700](https://github.com/generaltranslation/gt/pull/2700) [`1a5e9ae`](https://github.com/generaltranslation/gt/commit/1a5e9ae91f560ed2507cdbcf12a7c639fda4568f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `GT_PROJECT_ID` and `GT_API_KEY` are read once, when GT is initialized, and never after. Each option wins over its variable, and an empty string counts as unset.

  - gt-i18n no longer reads `GT_API_KEY` when a runtime translation is requested. A variable set after initialization is not picked up: load your `.env` file before you call `initializeGT()`, or pass `apiKey`.
  - gt-node: `initializeGT()` reads both variables when it is called.
  - gt-payload: `gtPlugin()` reads both variables when it is called, not when the first translation runs. An empty-string `apiKey` or `projectId` option now falls back to the variable. A missing key still fails the run that needs it, not the Payload config.
  - gt-react: `initializeGT()` from the `react-server` entry reads both variables, like the server and client entries. Before, it read neither.
  - gt-next: a `projectId` in `gt.config.json` or `withGTConfig()` props now reaches the runtime, where it is used before `GT_PROJECT_ID`, as in every other package. Before, production read only `GT_PROJECT_ID`, so a project ID set only in `gt.config.json` loaded no translations. `withGTConfig()` accepts `projectId` again, and throws when the configured project ID and `GT_PROJECT_ID` differ. A project ID set only through `GT_PROJECT_ID` is not built into the app, so each deployment still reads its own. The API key is still read only from `GT_API_KEY`.
  - The CLI behaves as before.

- [#3131](https://github.com/generaltranslation/gt/pull/3131) [`a8cafdf`](https://github.com/generaltranslation/gt/commit/a8cafdf44d53fb67eb071b044196977f74657146) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** the build tools follow `t`, `m` and `initializeGTSPA()` to `gt-react/spa`.

  - `experimentalSplitTranslations` finds the `initializeGTSPA` that starts the app in an import from `gt-react/spa`, and no longer in one from `gt-react`.
  - The compiler precomputes a `t` imported from `gt-react/spa`, and the CLI extracts it.
  - `gt init` writes `import { initializeGTSPA } from 'gt-react/spa'` into a Vite app's entry.

  To migrate, import the three from `gt-react/spa`.

- [#2668](https://github.com/generaltranslation/gt/pull/2668) [`cf23e00`](https://github.com/generaltranslation/gt/commit/cf23e0084160dbe3a98f0f7dc91b0224b8a5dc08) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - From `main` (gt 2.27.1–2.27.2): `gt init` detects Expo and React Native apps and stops before changing anything, with a link to the React Native quickstart ([#2637](https://github.com/generaltranslation/gt/issues/2637)); it ends with one `Done!` and numbered next steps for your framework, also listed in the `--json` result's `nextSteps` ([#2639](https://github.com/generaltranslation/gt/issues/2639)), and links to your framework's quickstart ([#2640](https://github.com/generaltranslation/gt/issues/2640)). `gt translate` points to the dashboard when the project ID is missing and leads sign-in failures with the `gt login` fix ([#2643](https://github.com/generaltranslation/gt/issues/2643)). Translation failures show the server's reason, including insufficient credits, in CLI errors and the summary, and inline catalogs show readable names instead of the internal template filename ([#2662](https://github.com/generaltranslation/gt/issues/2662)).

- [#2751](https://github.com/generaltranslation/gt/pull/2751) [`27c26cd`](https://github.com/generaltranslation/gt/commit/27c26cd0a5952b69446d5dd6c9cdb5dbc5a81e2b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - From `main` (gt 2.28.0–2.28.1): `gt init --create-project` lists the organizations you can use (name and ID) when a noninteractive run needs `--org-id` or gets one you can't access ([#2642](https://github.com/generaltranslation/gt/issues/2642)). `gt init` no longer installs gt-react or reports a finished setup on Next.js Pages Router apps: it leaves the app unchanged, links the Pages Router quickstart as a manual step, and adds `defaultLocale` to `locales` in `gt.config.json` so the quickstart's Next.js `i18n` config builds ([#2645](https://github.com/generaltranslation/gt/issues/2645)). `--save-local` no longer replaces a Mintlify `docs.json` translation with an empty one when its languages are split into `$ref` files ([#2707](https://github.com/generaltranslation/gt/issues/2707)).

- [#2920](https://github.com/generaltranslation/gt/pull/2920) [`ea9a12e`](https://github.com/generaltranslation/gt/commit/ea9a12ef489acc9f36e7bb2c2c6afaa8ce3dc408) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - From `main` (gt 2.28.3): the monorepo version check scans only the workspaces the project declares ([#2824](https://github.com/generaltranslation/gt/issues/2824)).

- [#3199](https://github.com/generaltranslation/gt/pull/3199) [`1754055`](https://github.com/generaltranslation/gt/commit/17540550bcc88a0c8fd563085ca35350da8728c0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - From `main` (gt 2.28.6): `gt translate` honors the `dictionary` key from gt.config.json. The resolution order is now flag > config > auto-detect, matching `gt validate` ([#2814](https://github.com/generaltranslation/gt/issues/2814)).

- [#3199](https://github.com/generaltranslation/gt/pull/3199) [`1754055`](https://github.com/generaltranslation/gt/commit/17540550bcc88a0c8fd563085ca35350da8728c0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - From `main` (gt 2.28.7): add PNG, JPEG, WebP, TIFF, BMP, AVIF and HEIC images as supported file types, uploaded as bytes and translated by the image translation agent. `FileFormat` gains `WEBP`, `TIFF`, `BMP`, `AVIF` and `HEIC` ([#3129](https://github.com/generaltranslation/gt/issues/3129)).

- [#3199](https://github.com/generaltranslation/gt/pull/3199) [`1754055`](https://github.com/generaltranslation/gt/commit/17540550bcc88a0c8fd563085ca35350da8728c0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - From `main` (gt 2.28.5): resolve the current branch before reading `gt-lock.json` in `gt save-local`, so the `files.gt` template is looked up and published under the branch the files belong to. Also warn, and avoid reporting a clean success, when a locale whose recorded hash already differs cannot be compared because the server has no copy of the version in the lockfile. `gt save-local` now ends with "Local edits saved successfully" or "No local edits were saved", with the number of skipped locales. It resolves no branch, which can create one on the remote, when no file is configured and `gt-lock.json` holds no template ([#2987](https://github.com/generaltranslation/gt/issues/2987)).

- [#3199](https://github.com/generaltranslation/gt/pull/3199) [`1754055`](https://github.com/generaltranslation/gt/commit/17540550bcc88a0c8fd563085ca35350da8728c0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - From `main` (gt 2.28.6): the inline content scan behind `gt generate`, `gt validate`, `gt translate` and `gt stage` is faster on large projects. It no longer parses files whose text names no General Translation package, nor runs its full traversal on files that turn out to import none, and projects of 2,000 files or more are scanned in up to 4 worker threads unless `enableAutoJsxInjection` or `includeSourceCodeContext` is on. A thread reads no TypeScript types, so a file with a message whose value needs its type is scanned in the main thread, and a project where most messages have such values gains little from threads. Set `GT_SCAN_THREADS=0` to scan in the main thread, or to a number to choose the thread count. A file that names no General Translation package holds no message, so when it does not parse it no longer logs a parse error, and it makes `gt generate` keep saved translations and fails `gt generate --check` only when a message reads a `<Derive>` or `derive()` value from it. An error found more than once in a scan is reported once ([#3111](https://github.com/generaltranslation/gt/issues/3111), [#3112](https://github.com/generaltranslation/gt/issues/3112)).
- Updated dependencies [[`402bd7a`](https://github.com/generaltranslation/gt/commit/402bd7a45f33b90bb2cc2ff8c035e519d6a585bd), [`346b23e`](https://github.com/generaltranslation/gt/commit/346b23eedf321946521c98a9e8e4c0eab50a0b27), [`40fea81`](https://github.com/generaltranslation/gt/commit/40fea81112aaf0290c6cb5132be123ceeb144f9b), [`8d5428e`](https://github.com/generaltranslation/gt/commit/8d5428e37165591b836ba70f85d872d246467d0b), [`2c3f4f6`](https://github.com/generaltranslation/gt/commit/2c3f4f63d93b5427ee39c007f12add558597ffd5), [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752), [`8f82244`](https://github.com/generaltranslation/gt/commit/8f822443ec1e91fa3fddde0e9ddca92178a13ecf), [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752), [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752), [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752), [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752), [`8ba23e5`](https://github.com/generaltranslation/gt/commit/8ba23e52c746727c4213253198833e3e555adbee), [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b), [`3b0eeea`](https://github.com/generaltranslation/gt/commit/3b0eeeadf2bd3edd99161c5a9dc486750f2c481a), [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07), [`568b308`](https://github.com/generaltranslation/gt/commit/568b3082c06eabf60565a865bbaf1a43c86f493e), [`8525f79`](https://github.com/generaltranslation/gt/commit/8525f79a1cced1f57ab7a1e6e383d56a9f1f96df), [`0a1d1aa`](https://github.com/generaltranslation/gt/commit/0a1d1aa169049e6e5a5f08a7fd9ce6476df239b4), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`fcf06f1`](https://github.com/generaltranslation/gt/commit/fcf06f1fa1ca79e5e28b464fa1824dee124b701d), [`8de189a`](https://github.com/generaltranslation/gt/commit/8de189a8b4f4cc54af63fb412ef26b39deb389d7), [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752), [`082c21a`](https://github.com/generaltranslation/gt/commit/082c21abf22300a6634495414436845be8ba70a8), [`f253d7f`](https://github.com/generaltranslation/gt/commit/f253d7f9fbde497e1ae9f3cf903deccdcedacf95), [`0dc235a`](https://github.com/generaltranslation/gt/commit/0dc235a40dabd9de32cbdde5b5f87a2077b1081a), [`96f428a`](https://github.com/generaltranslation/gt/commit/96f428a194a915560cef68d1d25169e061e87372), [`d83ae4b`](https://github.com/generaltranslation/gt/commit/d83ae4ba075955929aa6a0d876be07379d139351), [`22b6915`](https://github.com/generaltranslation/gt/commit/22b6915da8334ed93e0c53d5ebc5b11906de33df), [`be8f9b0`](https://github.com/generaltranslation/gt/commit/be8f9b053c2c41248d59ce0057d6549c0345c104), [`8954422`](https://github.com/generaltranslation/gt/commit/8954422d08e79e40fa71856c2d8b6f75375c85c6), [`f3ed76d`](https://github.com/generaltranslation/gt/commit/f3ed76d6ea74c1f17f00d18076d8987de9801270), [`ea429a2`](https://github.com/generaltranslation/gt/commit/ea429a2735d3bc7364db9254b8efc4bd1f2cf1c5), [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`2c3f4f6`](https://github.com/generaltranslation/gt/commit/2c3f4f63d93b5427ee39c007f12add558597ffd5), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`63b6748`](https://github.com/generaltranslation/gt/commit/63b6748a6031e2189db539af6600fae2443f98f9), [`ea429a2`](https://github.com/generaltranslation/gt/commit/ea429a2735d3bc7364db9254b8efc4bd1f2cf1c5), [`8f82244`](https://github.com/generaltranslation/gt/commit/8f822443ec1e91fa3fddde0e9ddca92178a13ecf), [`da7213c`](https://github.com/generaltranslation/gt/commit/da7213ce0275762885384baff6074a77c1cb8d5d), [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b), [`4b6ea22`](https://github.com/generaltranslation/gt/commit/4b6ea2280aa54d1b9008c71eed664ab1bcead635), [`da7af80`](https://github.com/generaltranslation/gt/commit/da7af805d46b3f7085b1dd3c3f1fd1783db4df3c), [`fa6bee9`](https://github.com/generaltranslation/gt/commit/fa6bee9f4b5015e4f6d354b8edfb84d6f4ec1006), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`fcf06f1`](https://github.com/generaltranslation/gt/commit/fcf06f1fa1ca79e5e28b464fa1824dee124b701d), [`e43db74`](https://github.com/generaltranslation/gt/commit/e43db745b64eb982709ac7a72ca8199e53a9211f), [`3a8cb11`](https://github.com/generaltranslation/gt/commit/3a8cb11ae99ae5d1e4deed499e5c556aecf7461b), [`2c3f4f6`](https://github.com/generaltranslation/gt/commit/2c3f4f63d93b5427ee39c007f12add558597ffd5), [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf), [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67), [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67), [`4e78cca`](https://github.com/generaltranslation/gt/commit/4e78ccaafcbe82866eff24857f08730618cf6e32), [`bb107a8`](https://github.com/generaltranslation/gt/commit/bb107a80392a877076b96baed72cb14184b39a54), [`bb107a8`](https://github.com/generaltranslation/gt/commit/bb107a80392a877076b96baed72cb14184b39a54), [`90042b1`](https://github.com/generaltranslation/gt/commit/90042b1fd35a046fe144d31f4f526682a51a3470), [`57f0acb`](https://github.com/generaltranslation/gt/commit/57f0acb1b3331dd1b8b0fb44b3665a9bbdb2b5e6), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b), [`96f428a`](https://github.com/generaltranslation/gt/commit/96f428a194a915560cef68d1d25169e061e87372), [`3832c15`](https://github.com/generaltranslation/gt/commit/3832c1538258281f066cc35a1851f897525d80a5), [`da7213c`](https://github.com/generaltranslation/gt/commit/da7213ce0275762885384baff6074a77c1cb8d5d), [`cdee423`](https://github.com/generaltranslation/gt/commit/cdee4235e61fa8e4ca35ab8ee002a634a2a30b9e), [`90042b1`](https://github.com/generaltranslation/gt/commit/90042b1fd35a046fe144d31f4f526682a51a3470), [`c30676f`](https://github.com/generaltranslation/gt/commit/c30676f5117c50016bd32ebda7f0d37c35109475), [`6440bd1`](https://github.com/generaltranslation/gt/commit/6440bd10bada166a09960c515615009b4705bc21), [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf), [`95bec0c`](https://github.com/generaltranslation/gt/commit/95bec0c37201aa0edbb2eb5acfc993c8207ab8b3), [`f7b407b`](https://github.com/generaltranslation/gt/commit/f7b407b5a7a2ee1d1da1d15dbf6326f3e26aad92), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`cc73381`](https://github.com/generaltranslation/gt/commit/cc73381cc669133956a183e776a14d4beaaa3920), [`25de010`](https://github.com/generaltranslation/gt/commit/25de010f11444b51953d21d56ded5031b59344aa), [`930e443`](https://github.com/generaltranslation/gt/commit/930e443a98646b72cbcdb09ce25da9b62a8bf160), [`b1b9d26`](https://github.com/generaltranslation/gt/commit/b1b9d26d806698d73c80b2e049fc6cc5d5266840), [`fe7b0cc`](https://github.com/generaltranslation/gt/commit/fe7b0cc48902fa421252c89c8bcf8152f6310266), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`2a5fe85`](https://github.com/generaltranslation/gt/commit/2a5fe85e9f9ff5593d3e8495f157b83b83794615), [`27c26cd`](https://github.com/generaltranslation/gt/commit/27c26cd0a5952b69446d5dd6c9cdb5dbc5a81e2b), [`b2aaf5e`](https://github.com/generaltranslation/gt/commit/b2aaf5e71b80c5295e4703e8d694a292db208a9c), [`7b5075a`](https://github.com/generaltranslation/gt/commit/7b5075ad2ff0e833774b5930b6dff5977d7c68c1), [`8dde4bb`](https://github.com/generaltranslation/gt/commit/8dde4bbebdb0f78cd3ef32c3cdf287963baee79b), [`3c013b5`](https://github.com/generaltranslation/gt/commit/3c013b5bb8f572a4014df12bd78dba243b24099b), [`06ccdfd`](https://github.com/generaltranslation/gt/commit/06ccdfdf09c8116cfd59ea30a50f255b0c799c60), [`2eec421`](https://github.com/generaltranslation/gt/commit/2eec4214df34bab355cb1812ae1ca866982281a4), [`12b611f`](https://github.com/generaltranslation/gt/commit/12b611f4467ffd13c4749a038c5ae967f5b534c1), [`48db495`](https://github.com/generaltranslation/gt/commit/48db495f25fedfb645e3e06cc98a61d1dc7ffe05), [`c7ae5e3`](https://github.com/generaltranslation/gt/commit/c7ae5e3642265c59a83f759f8b7e644ee231fa69), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`884e499`](https://github.com/generaltranslation/gt/commit/884e499aeabd6c844b92c2299b1d3951cb616980), [`48db495`](https://github.com/generaltranslation/gt/commit/48db495f25fedfb645e3e06cc98a61d1dc7ffe05), [`726168a`](https://github.com/generaltranslation/gt/commit/726168a36d149b60dccb3c84d59cda64c8413460), [`a186111`](https://github.com/generaltranslation/gt/commit/a186111888bbbfae113dce5959cb58667ea592dd), [`984147d`](https://github.com/generaltranslation/gt/commit/984147dae92df972946e24afed690790ae4fe9df), [`63851ee`](https://github.com/generaltranslation/gt/commit/63851eef55282dbd05fca6987a51b122e2bd5995), [`2eadfe1`](https://github.com/generaltranslation/gt/commit/2eadfe1a5093159fb64cf1eaf599c17e2b74208e), [`84d0104`](https://github.com/generaltranslation/gt/commit/84d01049dfc755b2644f61c8e2dfcca88eb20eeb), [`550e8ca`](https://github.com/generaltranslation/gt/commit/550e8caf7e83ee81103a229f8f2992193866b7bd), [`2a5fe85`](https://github.com/generaltranslation/gt/commit/2a5fe85e9f9ff5593d3e8495f157b83b83794615), [`7d841de`](https://github.com/generaltranslation/gt/commit/7d841de0fa7887c536ebcabad1142316aa35a0e7), [`b7fdac5`](https://github.com/generaltranslation/gt/commit/b7fdac5ee8163e42a6d0f8c1cfabca3953345281), [`67eeb1d`](https://github.com/generaltranslation/gt/commit/67eeb1d720d272e5b138d1c45f815ce24f8e1f45), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279), [`5cb51b4`](https://github.com/generaltranslation/gt/commit/5cb51b453238dae971e85b5437ab63902fffddf6), [`c0f8d3d`](https://github.com/generaltranslation/gt/commit/c0f8d3db3f41915ab1cf677537fe2776f9cbaf84), [`b078069`](https://github.com/generaltranslation/gt/commit/b0780694a444ac3c8a08b91ad7753758c3e79e05), [`a191c9a`](https://github.com/generaltranslation/gt/commit/a191c9a9793f4f402b23bc3be4920af8c734f6d1), [`ada6894`](https://github.com/generaltranslation/gt/commit/ada6894744c2c8b32bb2866bc2cf80aaca035626), [`886232a`](https://github.com/generaltranslation/gt/commit/886232a680c8d384ff4c293743080e3c31c996aa), [`7d49a34`](https://github.com/generaltranslation/gt/commit/7d49a344ba71f5a3e58db4b1e2bc93342a0f850d), [`fe4122c`](https://github.com/generaltranslation/gt/commit/fe4122c428c7e279ba5efd3e27b1cc0d521693ca), [`b6ff9c3`](https://github.com/generaltranslation/gt/commit/b6ff9c341902333f14652b3964e7af42e3b21d93), [`b05e6d7`](https://github.com/generaltranslation/gt/commit/b05e6d7133ad445d1a484fe8fe7557d67cdb7d49), [`124bbf0`](https://github.com/generaltranslation/gt/commit/124bbf0261fdf7213f56137439de6339deb4634f), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279), [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67), [`7d841de`](https://github.com/generaltranslation/gt/commit/7d841de0fa7887c536ebcabad1142316aa35a0e7), [`85454c2`](https://github.com/generaltranslation/gt/commit/85454c2fdd6cf64da718bbd0a340df729410dc23), [`c8e2b0b`](https://github.com/generaltranslation/gt/commit/c8e2b0baecfcbd450eaa4930af9c1f41c4173d52), [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b), [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf), [`d666481`](https://github.com/generaltranslation/gt/commit/d666481034f5b2a359293bf03ff5a82e62fda904), [`b778af3`](https://github.com/generaltranslation/gt/commit/b778af398a4dce1db791770440aec12deda2cef4), [`13dae8a`](https://github.com/generaltranslation/gt/commit/13dae8a080865f0f5527bc9a0dd7ba5245733184), [`464490d`](https://github.com/generaltranslation/gt/commit/464490d52bf7d7e0160e750928efded964656dde), [`5854cdd`](https://github.com/generaltranslation/gt/commit/5854cdd5cbf22c919d6b6486cd44e2ed6c158130), [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f), [`9c0ad37`](https://github.com/generaltranslation/gt/commit/9c0ad378c2d91a285b89aa975ef7328357430964), [`1a5e9ae`](https://github.com/generaltranslation/gt/commit/1a5e9ae91f560ed2507cdbcf12a7c639fda4568f), [`e29f6f9`](https://github.com/generaltranslation/gt/commit/e29f6f991145fb02691ecdd98514844f131e212c), [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07), [`0604209`](https://github.com/generaltranslation/gt/commit/0604209bed808215a4f2489bd05af0e1973f69d8), [`20222d5`](https://github.com/generaltranslation/gt/commit/20222d5ca9e6f5a196fa17a1cdd9cb1e5264d808), [`1a8e58d`](https://github.com/generaltranslation/gt/commit/1a8e58d5dbbe130294ef9f3facfe06748fd0b68e), [`297c199`](https://github.com/generaltranslation/gt/commit/297c1992d1d9af20d9ea1cd63e1c8fa2bdff2855), [`002f579`](https://github.com/generaltranslation/gt/commit/002f579af9bdd0585d27a7aaa43eb0a72d253843), [`d933cfb`](https://github.com/generaltranslation/gt/commit/d933cfb58cdd949f6cee0ac7f47317b627610209), [`a8cafdf`](https://github.com/generaltranslation/gt/commit/a8cafdf44d53fb67eb071b044196977f74657146), [`8673283`](https://github.com/generaltranslation/gt/commit/86732833ecf517bc10543219b32d16b487e1510a), [`12666a6`](https://github.com/generaltranslation/gt/commit/12666a6cf14ab349e8d6beadf0e72ee4033f56e5), [`1754055`](https://github.com/generaltranslation/gt/commit/17540550bcc88a0c8fd563085ca35350da8728c0), [`cf23e00`](https://github.com/generaltranslation/gt/commit/cf23e0084160dbe3a98f0f7dc91b0224b8a5dc08), [`040ea63`](https://github.com/generaltranslation/gt/commit/040ea63fbf42e33e5a51611af8aa32b2bc4f025c), [`27c26cd`](https://github.com/generaltranslation/gt/commit/27c26cd0a5952b69446d5dd6c9cdb5dbc5a81e2b), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279), [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf), [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07), [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b), [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf)]:
  - @generaltranslation/vue-extractor@12.0.0
  - @generaltranslation/svelte-extractor@12.0.0
  - generaltranslation@12.0.0
  - @generaltranslation/api@12.0.0
  - @generaltranslation/auth@12.0.0
  - @generaltranslation/python-extractor@12.0.0
  - @generaltranslation/format@12.0.0
  - @generaltranslation/icu@12.0.0
  - gt-remark@12.0.0
  - @generaltranslation/supported-locales@12.0.0

## 12.0.0-samsara.23

### Major Changes

- 6c19119: URL localization no longer generates heading IDs. Remove `options.experimentalAddHeaderAnchorIds`. On Mintlify, set `options.headingIds` to `{ "format": "mintlify", "mode": "generate" }` to keep source links working, or use `"preserve"` to restore only authored IDs. Omit the option to disable processing. There is no generic `"default"` format.
- 855c426: The CLI accepts native Mintlify heading IDs during MDX validation and rewrites only with `options.headingIds.format` set to `"mintlify"`. Set `mode` to `"preserve"` to support authored markers without generating new ones.

### Minor Changes

- 7e717f6: Set `options.headingIds` to `{ "format": "fumadocs", "mode": "preserve" }` to restore authored `[#id]` markers. Use `"generate"` to also derive missing IDs from source headings using GitHub-style slugs.

### Patch Changes

- Updated dependencies [268d9d4]
  - @generaltranslation/api@12.0.0-samsara.23
  - @generaltranslation/auth@12.0.0-samsara.23
  - generaltranslation@12.0.0-samsara.23
  - @generaltranslation/python-extractor@12.0.0-samsara.23
  - @generaltranslation/svelte-extractor@12.0.0-samsara.23
  - @generaltranslation/vue-extractor@12.0.0-samsara.23
  - @generaltranslation/format@12.0.0-samsara.23
  - @generaltranslation/icu@12.0.0-samsara.23
  - gt-remark@12.0.0-samsara.23
  - @generaltranslation/supported-locales@12.0.0-samsara.23

## 12.0.0-samsara.22

### Patch Changes

- Updated dependencies [20222d5]
  - @generaltranslation/api@12.0.0-samsara.22
  - @generaltranslation/format@12.0.0-samsara.22
  - @generaltranslation/icu@12.0.0-samsara.22
  - generaltranslation@12.0.0-samsara.22
  - @generaltranslation/auth@12.0.0-samsara.22
  - @generaltranslation/supported-locales@12.0.0-samsara.22
  - @generaltranslation/svelte-extractor@12.0.0-samsara.22
  - @generaltranslation/vue-extractor@12.0.0-samsara.22
  - @generaltranslation/python-extractor@12.0.0-samsara.22
  - gt-remark@12.0.0-samsara.22

## 12.0.0-samsara.21

### Patch Changes

- Updated dependencies [297c199]
  - @generaltranslation/icu@12.0.0-samsara.21
  - @generaltranslation/svelte-extractor@12.0.0-samsara.21
  - generaltranslation@12.0.0-samsara.21
  - @generaltranslation/format@12.0.0-samsara.21
  - @generaltranslation/auth@12.0.0-samsara.21
  - @generaltranslation/python-extractor@12.0.0-samsara.21
  - @generaltranslation/vue-extractor@12.0.0-samsara.21
  - @generaltranslation/supported-locales@12.0.0-samsara.21
  - @generaltranslation/api@12.0.0-samsara.21
  - gt-remark@12.0.0-samsara.21

## 12.0.0-samsara.20

### Patch Changes

- Updated dependencies [124bbf0]
  - @generaltranslation/api@12.0.0-samsara.20
  - @generaltranslation/auth@12.0.0-samsara.20
  - generaltranslation@12.0.0-samsara.20
  - @generaltranslation/python-extractor@12.0.0-samsara.20
  - @generaltranslation/svelte-extractor@12.0.0-samsara.20
  - @generaltranslation/vue-extractor@12.0.0-samsara.20
  - @generaltranslation/format@12.0.0-samsara.20
  - @generaltranslation/icu@12.0.0-samsara.20
  - gt-remark@12.0.0-samsara.20
  - @generaltranslation/supported-locales@12.0.0-samsara.20

## 12.0.0-samsara.19

### Minor Changes

- 107aa79: New `gt migrate` command, to run once after moving to tagged templates and before `gt translate` or `gt stage`. A message rewritten as a tagged template, such as `t('Save')` as `` t`Save` `` or `t('Hi, {name}', { name })` as `` t`Hi, ${{ name }}` ``, gets a new hash as a message tree, so `gt translate` would translate it again.

  For platform migration, set your project ID and use an API key (strongly recommended) or a saved `gt login` session. It downloads the translations of the version your project was last translated at: `--from-version`, else the `_versionId` that `gt translate` saved in gt.config.json, else the version in gt-lock.json. It computes the hash each current message had before and gives each plain-text message the translation of the ICU or `$format: 'STRING'` message with the same text, context and `maxChars`, gives each message with variables, plurals or other ICU syntax the translation of the ICU string that reads as the same message, with the same context and `maxChars`, when that translation still has the same variables, gives each `<T>` whose hash changed only because its unnamed variables lost their generated names, or because `<Branch>` became `<Select>`, the translation it had, and keeps the translations of entries whose hash did not change, such as dictionary entries. It uploads them, so `gt translate` translates only messages whose text or variables changed, other `<T>` content whose hash changed, strings that set `$id`, and new or edited messages. The migrated translations are uploaded under a separate seed version that the new version builds on, and the new version itself gets none, so `gt translate` reuses them without translating them again and translates only the rest.

  It does not write your translation files: `gt translate` downloads them. `--dry-run` reports what would be carried without uploading. Like `gt translate`, it migrates the platform's translations, unless you pass `--save-local` (or set `options.saveLocal`), which migrates the unsaved edits in your local translation files instead, and stops before uploading anything when an edited file cannot be read. Like `gt translate`, uploading makes the new version the one the CDN serves when no version is pinned.

  **Use `gt migrate --local` only if you do not use the platform.** It uploads nothing, so the platform could retranslate everything on your next `gt translate` or `gt stage`. The local command reads the translation files at `files.gt.output`, adds each carried translation under its new hash where the file has no translation of that message yet or only its source text, and keeps the previous hashes. Run `gt generate` afterward to remove them. `--dry-run` writes nothing.

### Patch Changes

- a3060d0: `gt generate --experimental-extraction-cache` now reads the content of unchanged files from the source locale's translation file it wrote on the previous run, so it skips them without API credentials. Each entry read from that file must reproduce its hash, or the file is scanned again.
- 3c2ba91: Resolve JSX tags from their bindings, including direct CommonJS imports and namespace members such as `<GT.T>`, so local components and reassigned names produce the same translation content and hashes in the CLI and compiler.
- Updated dependencies [be8f9b0]
- Updated dependencies [d666481]
  - generaltranslation@12.0.0-samsara.19
  - @generaltranslation/format@12.0.0-samsara.19
  - @generaltranslation/icu@12.0.0-samsara.19
  - @generaltranslation/svelte-extractor@12.0.0-samsara.19
  - @generaltranslation/auth@12.0.0-samsara.19
  - @generaltranslation/python-extractor@12.0.0-samsara.19
  - @generaltranslation/vue-extractor@12.0.0-samsara.19
  - @generaltranslation/supported-locales@12.0.0-samsara.19
  - @generaltranslation/api@12.0.0-samsara.19
  - gt-remark@12.0.0-samsara.19

## 12.0.0-samsara.18

### Minor Changes

- 4604ac9: `gt translate`, `stage`, `generate`, `validate`, `download`, `enqueue` and `setup` take `--experimental-extraction-cache`, which keeps what they extracted from each source file in `gt-lock.json` and rescans only the files that changed or whose imports changed.
- b3d67d4: `gt validate` now fails for every source file the scan could not read, as `gt generate --check` does. That adds a file reached through an import: a function a `t` tag is passed to, or one that `<Derive>` or `derive()` reads. Without file arguments, it also adds a JSON dictionary that is not valid JSON; `gt validate <files>` reads no dictionary, as before. Each is listed as an error under its file, `getValidateJson()` reports it with `level: 'error'`, and the command exits with code 1. It used to exit 0, with at most a warning.

  In a `gt-flask` or `gt-fastapi` project, the `gt validate` command also fails for a Python file with a syntax error. `getValidateJson()` does not take those libraries.

  A function that `derive()` reads from a file that cannot be parsed is now reported under that file as `File could not be parsed`, with the parser's message. `getValidateJson()` used to key it under the file name followed by ` (file read/parse error`.

### Patch Changes

- 8525f79: Add `PDF` to the SDK’s `FileFormat`. The client preserves base64-encoded PDF bytes on upload and download, and the CLI maps the API’s `PDF` format to `.pdf`. This does not add PDF to the file types you can configure in `gt.config.json`.
- 9f98f4f: Extract messages from TypeScript files that use decorators, such as NestJS controllers. These files failed to parse and were skipped, as was anything a scanned file imported from one.

  `gt validate` now reports a source file it scans and cannot parse as an error under that file, and exits with an error. It used to log the parse error and pass.

  Thanks to @EthanThatOneKid for the original fix in #2823.

- 4604ac9: A `<T>` message that derives from two functions of the same file extracts the second function's variants too, instead of skipping that file once its first function was read.
- 289b5c0: `gt translate` and `gt download` now exit with code 1 when any locale fails to translate, times out or is missing from the download, so CI no longer treats a partial run as a success. Completed translations are still downloaded, and translations awaiting review approval are still skipped without failing.
- 9863807: `gt generate` now keeps the key order of each translation file it rewrites, and puts a new message after the message before it in the scan. Before, it wrote every file in the order it read source files, which differs between operating systems: Windows lists a directory without regard to case, and macOS and Linux sort it by byte. Adding one message on Windows to files generated on macOS rewrote every translation file in a new order. Files with no saved version still take the scan's order (#3277).
- d09371d: The inline content scan behind `gt validate`, `gt generate` and `gt translate` takes less memory and no longer peaks at twice its usual size in some runs. It empties Babel's path and scope caches before each file, and each scan thread keeps a small young generation. On a 2,000-file React Native app, `gt validate` peaked at about 365 MB instead of about 650 MB, below the 500 MB it took before the scan ran in worker threads.
- 5cc0c24: The inline content scan behind `gt validate`, `gt generate` and `gt translate` takes less memory. It returns to the event loop before it parses each file, as it did before it could run in worker threads, so Node collects the previous file's syntax tree instead of growing the heap around it. On a 2,000-file React Native app, `gt validate` peaked at about 650 MB instead of about 820 MB, in the same time.
- 1336e43: `gt validate <files>` reads the files of a `gt-flask` or `gt-fastapi` project with the Python extractor, as `gt validate` without arguments does. It used to scan them as JavaScript, so it found no messages and passed whatever the files held.

  Of the named files it reads those that end in `.py`, so a list that also names other files, as a changed-files check passes, is accepted. A file named exactly is read even where a default exclude such as `**/tests/**` would skip it; a glob still leaves those out.

- Updated dependencies [8525f79]
  - @generaltranslation/api@12.0.0-samsara.18
  - generaltranslation@12.0.0-samsara.18
  - @generaltranslation/auth@12.0.0-samsara.18
  - @generaltranslation/python-extractor@12.0.0-samsara.18
  - @generaltranslation/svelte-extractor@12.0.0-samsara.18
  - @generaltranslation/vue-extractor@12.0.0-samsara.18
  - @generaltranslation/format@12.0.0-samsara.18
  - @generaltranslation/icu@12.0.0-samsara.18
  - gt-remark@12.0.0-samsara.18
  - @generaltranslation/supported-locales@12.0.0-samsara.18

## 12.0.0-samsara.17

### Major Changes

- 0a1d1aa: The published OpenAPI specification now holds only the public API: internal operations and the `UserBearerAuth` and `GoogleIdentityToken` security schemes are left out.

  - `@generaltranslation/api/spec/openapi.json` is now the public specification. The SDK is still generated from the full contract, so its functions are unchanged. The file on disk moved to `spec/openapi.public.json`: a tool that takes a filename and was given `node_modules/@generaltranslation/api/spec/openapi.json` should be given `require.resolve('@generaltranslation/api/spec/openapi.json')` instead.
  - `generaltranslation/api/openapi.json` is now the public specification.
  - `gt api --list` and `gt api --spec` show only public operations, so `gt api --spec createOrgApiKey` now reports that no operation matches. A raw request such as `gt api /v2/orgs/<orgId>/api-keys --method POST` still works; internal endpoints are only gone from `--list`, `--spec` and the exported JSON.

- 03cd970: **Breaking:** the CLI updates commander to 14, which rejects extra positional arguments. For example, `gt translate foo` now exits with an error instead of ignoring `foo`.

  The CLI also moves to `@clack/prompts` 1, dotenv 17, open 11, string-width 8, esbuild-wasm 0.28 and jsonpath-plus 10.4, which includes a security fix. Prompts now show keyboard hints, and dotenv warnings start with `⚠`. The supported Node versions are unchanged.

- 7ecae95: **Breaking:** `Libraries`, exported from `gt/functions` and `gtx-cli/functions`, is an `as const` object instead of a TypeScript `enum`. Reading a member, as in `Libraries.GT_REACT`, is unchanged, and a plain `'gt-react'` is now accepted wherever a member was expected.

  `getValidateJson()` passes its `pkg` argument on as given; it no longer reads an unlisted package as `gt-react`.

  Migration:

  - A member used as a type: `Libraries.GT_REACT` → `typeof Libraries.GT_REACT`.
  - `Libraries` used as a type: `lib: Libraries` → `lib: InlineLibrary`, from the same entry.

- c2f4c18: **Breaking:** the `gt` CLI and the compiler's `experimentalSplitTranslations` no longer assume that source text is written in English.

  - A command that reads locales exits with `No default locale was found` when neither `gt.config.json` nor `--default-locale` names one. `gt` used to carry on with `en`.
  - `gt init` and `gt configure` have no default locale to recommend: `--defaults` no longer fills in `en`, and the prompt starts empty. Without a terminal, pass `--default-locale`.
  - Commands that can run before a project is set up, which are the setup job status, API key creation and the Locadex setup, need no default locale.
  - `experimentalSplitTranslations` reports a `gt.config.json` without `defaultLocale` as it reports a missing `files.gt.output`.

  To migrate, add `"defaultLocale"` to `gt.config.json`.

- d933cfb: Every General Translation package now releases under one shared version number, starting at 12.0.0. A package whose number jumps, such as `gt` from 3 to 12, has no extra changes because of the jump.

### Minor Changes

- 1754055: From `main` (gt 2.29.0): `experimentalLocalizeStaticUrls` now points image references in translated md/mdx files at the translated image. A root-relative URL of an image configured under an image `files` key is rewritten to the locale's translated file when that file exists, and left on the source image otherwise. An image URL that `excludeStaticUrls` matches is left as it is (#3145).

### Patch Changes

- 8de189a: Sync the SDK with the current GT API contract, so it matches the published OpenAPI specification.

  - `FileFormat` gains `GIF`, `MP3` and `WEBM`. `isBinaryFileFormat()` is true for them, and the CLI writes them as `.gif`, `.mp3` and `.webm`. They are not file types that `gt.config.json` translates.
  - The config schema's `transformationFormat` now lists only the formats that a supported file type can be written as. It no longer offers `GTJSON`, `SVG` and `MP4`, which the CLI rejected for every file type.
  - Each translation in a file status response has `reviews`, its review tasks; a translation found by a file query has it too.
  - Adds the internal Webflow panel operations. Their 401 and 404 error types carry the `linked`, `linkUrl` and `connected` fields those responses send.

- b3b9698: Extract `gt-node` messages in Next.js, React and TanStack Start projects. Server code in the same app, such as emails, was skipped because only the framework's own packages were scanned.
- 17ec54f: `gt` formats the files it writes with the project's own Prettier or ESLint. It used to import them by name, which finds only a copy that the CLI's own install location can see, so a project with `hoist=false`, or a CLI installed globally, got "No supported formatter detected" or the next formatter in line. A project on Prettier 2 is formatted too; that failed with `prettier.resolveConfig is not a function`.
- 1754055: The `gt-lock.json` merge driver keeps the `paraglide-usage-context` section that `@generaltranslation/paraglide-js` writes, instead of failing the merge. A merge keeps one side's section whole: paraglide-js then sees, by their hashes, which files the merge changed.
- 67eeb1d: Fixes found by checking every array and record lookup (`noUncheckedIndexedAccess`):

  - `@generaltranslation/icu`: a message tree over a fractional `maxNodes` reports the branch that exceeded it; its error path held `undefined`.
  - `@generaltranslation/compiler`: a `<T>` helper call with no arguments reports "Missing parameters" where it threw a `TypeError`, and a source map with segments past the end of the code no longer gets `NaN` columns.
  - `generaltranslation`: when the API returns fewer file results than requested, the error says so.
  - `gt`: a `files` pattern with a brace group or an extglob beside `[locale]`, such as `docs/{api,reference}/[locale]/*.md`, keeps each section's own path; it replaced the section name with the locale too, so two sections could write to one file. A `[locale]` in a file name followed by a wildcard, such as `[locale]-*.md`, keeps the rest of the name; it kept only the last part, so `en-start-guide.md` and `en-setup-guide.md` both wrote to `fr-guide.md`. Source and translated path lists of different lengths, and a Mintlify reference with an empty JSON pointer, no longer crash or write under a key named `undefined`. `gt project status` reports a missing job as an error message.
  - `gt-react`: an entry in the `localStorage` translation cache that is not an object with a numeric `exp` counts as expired.

- e082f8f: Drop dependencies the packages no longer use, so installs pull in less. `gt` drops `@babel/plugin-transform-react-jsx`, `html-entities`, `json-pointer` and `mdast-util-find-and-replace`, `gtx-cli` drops `dotenv` (the `gt` CLI it wraps still loads `.env` files), and `gt-react-native` drops `@generaltranslation/format`. No public API changes.
- b6ff9c3: **Breaking:** the library has no default locale any more. `defaultDefaultLocale` is removed from `@generaltranslation/format/internal`, and nothing falls back to English.

  `generaltranslation`:

  - A formatting helper that is given no locale formats in the host's, as the `Intl` formatters do and as it already did for the time zone: `formatNum()`, `formatCurrency()`, `formatDateTime()`, `formatList()`, `formatListToParts()`, `formatRelativeTime()`, `formatRelativeTimeFromDate()`, `formatCutoff()`, `formatIcu()`, `formatMessageTree()` and `getPluralForm()`. A `GTIntl` created without `defaultLocale` has the host's too.
  - `translate()` and `translateMany()` throw `Cannot translate without a source locale` when neither `sourceLocale` nor the instance's `localeConfig.defaultLocale` names one. They used to send `en`.

  `@generaltranslation/format`:

  - `getLocaleName(locale)` and `getLocaleProperties(locale)` without a display locale name the locale in itself: `getLocaleName('fr-FR')` is `français (France)`, where it was `French (France)`. Pass the display locale for another: `getLocaleName('fr-FR', 'en')`.
  - When the runtime has display names in none of the locales asked for, each name is its own code: `getLocaleProperties('la-VA')` has the region name `VA` and the script name `Latn`. `Intl.DisplayNames` would pick the language of the host there, which differs between a server and a browser.
  - `getRegionProperties(region, defaultLocale)` requires the locale to name the region in.
  - English is no longer a last resort behind the display locale that is given.
  - `CutoffFormat` without a locale uses the terminators of no language (`und`).

  The `gt` CLI keeps naming locales in English in its prompts and in the `{localeName}` placeholders of file transforms, now as an explicit choice (`LOCALE_NAME_LANGUAGE`).

- a8cafdf: **Breaking:** the build tools follow `t`, `m` and `initializeGTSPA()` to `gt-react/spa`.

  - `experimentalSplitTranslations` finds the `initializeGTSPA` that starts the app in an import from `gt-react/spa`, and no longer in one from `gt-react`.
  - The compiler precomputes a `t` imported from `gt-react/spa`, and the CLI extracts it.
  - `gt init` writes `import { initializeGTSPA } from 'gt-react/spa'` into a Vite app's entry.

  To migrate, import the three from `gt-react/spa`.

- 1754055: From `main` (gt 2.28.6): `gt translate` honors the `dictionary` key from gt.config.json. The resolution order is now flag > config > auto-detect, matching `gt validate` (#2814).
- 1754055: From `main` (gt 2.28.7): add PNG, JPEG, WebP, TIFF, BMP, AVIF and HEIC images as supported file types, uploaded as bytes and translated by the image translation agent. `FileFormat` gains `WEBP`, `TIFF`, `BMP`, `AVIF` and `HEIC` (#3129).
- 1754055: From `main` (gt 2.28.5): resolve the current branch before reading `gt-lock.json` in `gt save-local`, so the `files.gt` template is looked up and published under the branch the files belong to. Also warn, and avoid reporting a clean success, when a locale whose recorded hash already differs cannot be compared because the server has no copy of the version in the lockfile. `gt save-local` now ends with "Local edits saved successfully" or "No local edits were saved", with the number of skipped locales. It resolves no branch, which can create one on the remote, when no file is configured and `gt-lock.json` holds no template (#2987).
- 1754055: From `main` (gt 2.28.6): the inline content scan behind `gt generate`, `gt validate`, `gt translate` and `gt stage` is faster on large projects. It no longer parses files whose text names no General Translation package, nor runs its full traversal on files that turn out to import none, and projects of 2,000 files or more are scanned in up to 4 worker threads unless `enableAutoJsxInjection` or `includeSourceCodeContext` is on. A thread reads no TypeScript types, so a file with a message whose value needs its type is scanned in the main thread, and a project where most messages have such values gains little from threads. Set `GT_SCAN_THREADS=0` to scan in the main thread, or to a number to choose the thread count. A file that names no General Translation package holds no message, so when it does not parse it no longer logs a parse error, and it makes `gt generate` keep saved translations and fails `gt generate --check` only when a message reads a `<Derive>` or `derive()` value from it. An error found more than once in a scan is reported once (#3111, #3112).
- Updated dependencies [03cd970]
- Updated dependencies [568b308]
- Updated dependencies [0a1d1aa]
- Updated dependencies [8de189a]
- Updated dependencies [4e78cca]
- Updated dependencies [57f0acb]
- Updated dependencies [95bec0c]
- Updated dependencies [67eeb1d]
- Updated dependencies [b6ff9c3]
- Updated dependencies [b778af3]
- Updated dependencies [5854cdd]
- Updated dependencies [9c0ad37]
- Updated dependencies [03cd970]
- Updated dependencies [d933cfb]
- Updated dependencies [a8cafdf]
- Updated dependencies [1754055]
- Updated dependencies [03cd970]
  - @generaltranslation/api@12.0.0-samsara.17
  - generaltranslation@12.0.0-samsara.17
  - gt-remark@12.0.0-samsara.17
  - @generaltranslation/format@12.0.0-samsara.17
  - @generaltranslation/icu@12.0.0-samsara.17
  - @generaltranslation/auth@12.0.0-samsara.17
  - @generaltranslation/python-extractor@12.0.0-samsara.17
  - @generaltranslation/svelte-extractor@12.0.0-samsara.17
  - @generaltranslation/supported-locales@12.0.0-samsara.17
  - @generaltranslation/vue-extractor@12.0.0-samsara.17

## 3.0.0-samsara.16

### Major Changes

- 5a90ce8: **Breaking:** a spread attribute on `<T>` is now an error in `gt generate` and in the bundler plugin: `<T> cannot take a spread attribute because its props are read from the source. Write each prop out on the component.` Every prop `<T>` takes (`id`, `context`, `maxChars`, `requiresReview`) is read from the source to write the catalog and the hash, and a spread shows none of them. Both tools passed over it, so `<T {...{ context: 'menu' }}>Close</T>` was saved and looked up as "Close" with no context, and rendered whatever translation that entry had. `<Plural>`, `<Select>` and `<Ordinal>` already had this rule, and so did `<T>` in Vue and Svelte.

  Migration: write the props out, as in `<T context="menu">Close</T>`. For a context chosen as the app runs, use `derive()`: `<T context={derive(kind === 'menu' ? 'menu' : 'dialog')}>Close</T>`.

### Patch Changes

- 88454f5: `gt generate` now extracts four forms the bundler plugin already hashed. For each, the build wrote a hash onto the message that the catalog did not hold, so the message rendered untranslated with no error.
  - A `<T>` imported under another name, as in `import { T as Translate } from 'gt-react'`. Nothing was extracted from it, and none of the checks on `<T>` ran.
  - Static content with a TypeScript assertion (`as`, `satisfies`, `!`), as in `<T>{'Hello' as const}</T>` or `<T context={'menu' as const}>`. It was read as a value that could change at runtime, which failed the command for a child and dropped a `children` prop from the message.
  - With `enableAutoJsxInjection`, a list of two or more items written in braces as the only child, or as the `children` prop: `<p>{['Hello ', name]}</p>` and `<p children={['Hello ', name]} />`. Both compile to the same call as `<p>Hello {name}</p>` and are now extracted as that message. A TypeScript assertion on the list, in an item or on text in braces (`<p>{'Hello' as const}</p>`) is read through.

  A `<T>` reached through a namespace import (`<gt.T>` with `import * as gt from 'gt-react'`) is still not extracted, as with `gt.t`: only named imports are followed. The warning for such an import now says so for `<T>` too, where it named only the tagged-template helpers.

- Updated dependencies [8954422]
  - generaltranslation@10.0.0-samsara.14
  - @generaltranslation/auth@0.1.0-samsara.3
  - @generaltranslation/python-extractor@1.0.0-samsara.8
  - @generaltranslation/svelte-extractor@1.0.0-samsara.15
  - @generaltranslation/vue-extractor@1.0.0-samsara.7

## 3.0.0-samsara.15

### Patch Changes

- 6bc233c: `gt generate --check` now exits with code 1 when a source file could not be parsed, and names the files. Before, it compared the translation files with the messages already saved for those files, so a message removed from the source, or one left only in a locale's file, could pass the check. A passing check now means every source file was read and every translation file holds exactly the messages found in the source. With `--ignore-errors`, the check compares the translation files with the messages the scan returned despite the errors; in a Vue project, a component that could not be parsed leaves the scan with no messages from Vue components, while dictionary entries still count. `gt generate` without `--check` still keeps every saved message and translation when a source file could not be parsed, and warns.
- Updated dependencies [12b611f]
  - @generaltranslation/icu@1.0.0-samsara.11
  - @generaltranslation/svelte-extractor@1.0.0-samsara.14
  - generaltranslation@10.0.0-samsara.13
  - @generaltranslation/format@1.0.0-samsara.13
  - @generaltranslation/auth@0.1.0-samsara.2
  - @generaltranslation/python-extractor@1.0.0-samsara.7
  - @generaltranslation/vue-extractor@1.0.0-samsara.6
  - @generaltranslation/supported-locales@2.1.49-samsara.6

## 3.0.0-samsara.14

### Minor Changes

- 66a1470: `gt generate --check` writes nothing and exits with code 1 when the source translation file or a locale's translation file is out of date with the source code, listing the files, so CI can catch a forgotten `gt generate`. It also exits with code 1 when `gt.config.json` names no `files.gt.output`, since nothing would have been compared. `gt generate --dry-run` now writes nothing and lists the files it would write; it used to write them.

  `gt generate` itself now writes only the files whose content would change, so a file that is current keeps its formatting, and `--dry-run` lists exactly the files a run would write. It also stops with an error when a locale's translation file is not valid JSON; it used to replace that file's translations with source text. And it keeps the translation of a message whose source text is empty; it used to remove it.

### Patch Changes

- d04f77d: `gt generate`, `gt validate`, and source extraction in `gt translate` and `gt stage` now work in a package that depends on `gt-i18n` and no other GT library, such as a Node script, a worker or an Electron main process. The CLI did not detect `gt-i18n` on its own, so it offered only the file commands and `gt generate` failed with `unknown command 'generate'`. Any other GT library in the same `package.json` still takes priority. `gt setup` stays available there.
- d83ae4b: `gt generate` no longer removes translations when it could not parse a source file. A file with a syntax error, or with syntax the scanner does not read, is skipped, and the messages in it used to be removed from the source file and from every locale's file, hand-written translations included. Now, when a file was skipped, every message and translation already saved is kept, and a warning names the files. Pass `--ignore-errors` to remove what was not found anyway.

  This covers a file the scan reads, a file a `useGT()` or `getGT()` tag is followed into, a file a function called inside `<Derive>` is imported from, a JSON dictionary that is not valid JSON, and a Python file with a syntax error, including a module that `derive()` reads a function or a value from. While a file is skipped, a locale file that is new gets every kept message, and a source translation file that is not valid JSON stops the run, since its messages could not be kept.

  The Python extractor exports `getIncompleteFiles()`: the files that could not be fully parsed, among those given to `extractFromPythonSource()` and the modules read for them, so that calls may be missing from what was extracted. It also exports `startExtraction()`, which starts a scan of a project afresh: a module read by an earlier scan in the same process is read again.

- Updated dependencies [d83ae4b]
  - @generaltranslation/python-extractor@1.0.0-samsara.6
  - @generaltranslation/svelte-extractor@1.0.0-samsara.13

## 3.0.0-samsara.13

### Major Changes

- b05e6d7: **Breaking:** the `number()` helper is now `num()`, the name of the `<Num>` component. It takes the same arguments and builds the same message, so hashes and translations do not change.

  ```ts
  // Before
  import { number } from 'gt-react';
  t`Total: ${number({ price }, { style: 'currency', currency: 'USD' })}`;

  // After
  import { num } from 'gt-react';
  t`Total: ${num({ price }, { style: 'currency', currency: 'USD' })}`;
  ```

  `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next`, `gt-tanstack-start` and `gt-node` export it under the new name, and `number` is no longer exported. `gt` and the compiler recognize `num`, and `GTMessageHelperName` from `generaltranslation/internal` lists it in place of `number`. The ICU keyword in a message string and the `number` node of a message tree keep their name.

- 5b1c74c: **Breaking:** the `selectordinal()` helper is now `ordinal()`, the name of the `<Ordinal>` component. It takes the same arguments and builds the same message, so hashes and translations do not change.

  ```ts
  // Before
  import { selectordinal } from 'gt-react';
  t`You finished ${selectordinal(
    { place },
    {
      one: part`${n}st`,
      two: part`${n}nd`,
      few: part`${n}rd`,
      other: part`${n}th`,
    }
  )}!`;

  // After
  import { ordinal } from 'gt-react';
  t`You finished ${ordinal(
    { place },
    {
      one: part`${n}st`,
      two: part`${n}nd`,
      few: part`${n}rd`,
      other: part`${n}th`,
    }
  )}!`;
  ```

  `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next`, `gt-tanstack-start` and `gt-node` export it under the new name, and `selectordinal` is no longer exported. `gt`, the compiler and the `static-branch` lint rule recognize `ordinal`, and `GTMessageHelperName` from `generaltranslation/internal` lists it in place of `selectordinal`. The ICU keyword in a message string and the `selectordinal` node of a message tree keep their name. The error for a plural count outside a branch now says "a cardinal or ordinal plural branch", which names no helper.

- 1a8e58d: **Breaking:** the `<Branch>` component is now `<Select>`, the name of the `select()` helper, and its `branch` prop is now `value`. It renders as before.

  ```diff
  -import { Branch } from 'gt-react';
  -<Branch branch={role} admin="Administrator">Member</Branch>
  +import { Select } from 'gt-react';
  +<Select value={role} admin="Administrator">Member</Select>
  ```

  - In Vue, `<Branch :branch="role">` is `<Select :value="role">`; in Svelte, `<Branch branch={role}>` is `<Select value={role}>`.
  - `value` is no longer a branch name, and `branch` is one like any other.
  - The `BranchProps` type is `SelectProps`.
  - The lint rule `no-data-attrs-on-branch` is `no-data-attrs-on-select`.
  - The `static-jsx` fix imports a component as `GT<name>`, as in `Select as GTSelect`, when the file already has something of that name, such as a UI library's `Select`.
  - The compiler inserts `GtInternalSelect` where it inserted `GtInternalBranch`, so the compiler and the runtime packages must be upgraded together.
  - Stored content marks a select with `t: 's'` where it marked a branch with `t: 'b'`, so `GTProp['t']` from `@generaltranslation/format` is `'s' | 'p' | 'o'`. A `<T>` that holds a `<Select>` has a new hash and is translated again.

### Minor Changes

- b541712: The startup banner is the new General Translation globe, animated. In an interactive terminal it turns into place as a lit armillary sphere and keeps turning while the command works, showing its progress on a status line under the globe; it lands on the logo before any prompt, warning or error, when the command finishes, or after 10 seconds, and the command's output follows in order. The command's work never waits on the animation, and on a terminal that can't keep up (such as a slow SSH connection) the globe lands right away.

  Everywhere else the banner is the still globe: when output is not a terminal, in CI, with `TERM=dumb`, in a background job, in windows of 30 rows or fewer, or when motion is turned off. Turn it off for one run with `--no-animation`, for a shell with `GT_NO_ANIMATION=1` or `REDUCE_MOTION=1`, or for good with `{ "animation": false }` in `~/.config/gt/config.json` (or `$XDG_CONFIG_HOME/gt/config.json`). The banner also stays still when `NO_COLOR` is set (uncolored) or the system's Reduce Motion setting is on (macOS and GNOME), and shows only the text header in windows narrower than 52 columns.

- 5b1c74c: `<Ordinal>` is `<Plural>` for ordinals such as 1st, 2nd and 3rd: it picks among the locale's ordinal categories, where `<Plural>` picks among its plural categories.

  ```jsx
  <Ordinal
    n={place}
    one={
      <>
        <Num>{place}</Num>st
      </>
    }
    two={
      <>
        <Num>{place}</Num>nd
      </>
    }
    few={
      <>
        <Num>{place}</Num>rd
      </>
    }
  >
    <Num>{place}</Num>th
  </Ordinal>
  ```

  In English this renders 1st, 2nd, 3rd, 4th, 11th, 21st and so on. Everything else is as in `<Plural>`: the category branches `zero`, `one`, `two`, `few` and `many`, exact branches such as `_1`, the children as the fallback, `<N />` for its count in React, and the same errors and warnings. A translation picks among its own branches with the target locale's ordinal rules: French has `one` and the fallback, and Welsh has all six categories.

  `gt-react`, `gt-react-native`, `gt-next` and `gt-tanstack-start` export it wherever they export `<Plural>`. `gt-vue` and `gt-svelte` have the same component: `<Ordinal :n="place" one="1st" two="2nd">nth</Ordinal>` in Vue, and `<Ordinal {n} one="first" two="second">later</Ordinal>` in Svelte, with slots and snippets for the branches as in `<Plural>`.

  `gt`, the compiler, the gt-next SWC plugin and the Vue and Svelte extractors read `<Ordinal>` as they read `<Plural>`: an `other` prop, slot or snippet and a spread attribute in translated content are errors. The `static-jsx` lint rule checks its branches as it checks those of `<Plural>`.

  Stored content marks an ordinal plural with `t: 'o'` in an element's GT data, beside `'p'` for a plural and `'s'` for a select, so `GTProp['t']` from `@generaltranslation/format` is now `'s' | 'p' | 'o'`. An `<Ordinal>` hashes differently from a `<Plural>` with the same branches.

### Patch Changes

- f4f6490: With `enableAutoJsxInjection`, `gt` now places the automatic `<T>` where the compiler does for children written in braces, as the JSX insertion rules say. Before, the two disagreed on such JSX, so the compiled app looked up a message `gt` had not extracted and rendered its source text. No id that a compiled app looks up changes.
  - A string in braces, such as `{' · '}`, `{'Hello'}` or a static template literal, counts as translatable text. `gt` saw only JSX text, so for an element whose only text was written in braces, which is how a separator with spaces around it is usually written, it extracted nothing (`<p>{left}{' · '}{right}</p>`) or a child element's text on its own (`Go back` for `<p><a>Go back</a>{' · '}</p>`).
  - An element or fragment in braces, such as `{<b>Bold words</b>}`, is the child element it compiles to. For `<div>Lead {<b>Bold words</b>}</div>`, `gt` placed a second automatic `<T>` inside the braces, extracted `Bold words` on its own and stopped with `Found nested <GtInternalTranslateJsx> component`. It also left an expression inside such an element without its `Var`, and did not count a `Select`, `Plural` or `Derive` in braces when deciding where the `<T>` goes.

- c4457d5: `gt` now reads a `children` prop that holds text as the element's text, as the compiler and the runtime do: `<p children="Save" />` is the same element as `<p>Save</p>`. No id that a compiled app looks up changes.
  - With `enableAutoJsxInjection`, text in a `children` prop (`children="Save"`, `children={'Save'}` or a static template literal) claims its element for the automatic `<T>`. Before, `gt` extracted nothing for `<Label children="," />`, while the compiled app looked the message up and rendered its source text. An empty or whitespace-only `children` prop is still not translated.
  - Inside a message, a `children` prop written in braces with a static value (`<T>Total <b children={'due today'} /></T>`, also a number) is part of the message, as a string `children` prop already was. Before, `gt` left it out, so the message's id differed from the one the app looked up. This also applies to a hand-written `<T children={'Save'} />`.

- 8f82244: A font or a saved local edit too large for one 4MB request is now uploaded and sent by reference, where the API rejected it. `gt save-local` no longer runs `git` to confirm an edit, so a large edit to a single-line file is saved where it was silently skipped.
- 0e539ae: The CLI extracts the messages that the `t` from `useGT()` or `getGT()` translates after it is passed to a function, as in `getNavLabels(t)`. It follows `t` into functions in the same file and in imported files, including through re-exports, tsconfig paths and further calls, so those messages are uploaded and translated. A `t` passed to a function the CLI cannot find, such as a method or a function from a package, or to a destructured or rest parameter, still gets a warning.
- 5b1c74c: `gt` no longer reads a component of your own named `Plural`, `Ordinal` or `Select` as the General Translation component. Inside a `<T>` it is extracted as an ordinary element, as the runtime renders it. Before, its children were stored as a fallback branch and the translation was never found. A General Translation import is still recognized under an alias, and now also when its name is quoted, as in `import { 'Plural' as Plural } from 'gt-next'`.
- Updated dependencies [8f82244]
- Updated dependencies [fcf06f1]
- Updated dependencies [082c21a]
- Updated dependencies [0dc235a]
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
- Updated dependencies [f7b407b]
- Updated dependencies [25de010]
- Updated dependencies [5b1c74c]
- Updated dependencies [fe4122c]
- Updated dependencies [b05e6d7]
- Updated dependencies [5b1c74c]
- Updated dependencies [a43f5a2]
- Updated dependencies [85454c2]
- Updated dependencies [464490d]
- Updated dependencies [1a8e58d]
- Updated dependencies [5b1c74c]
  - @generaltranslation/api@0.7.0-samsara.4
  - @generaltranslation/auth@0.1.0-samsara.1
  - generaltranslation@10.0.0-samsara.12
  - @generaltranslation/format@1.0.0-samsara.12
  - @generaltranslation/icu@1.0.0-samsara.10
  - @generaltranslation/vue-extractor@1.0.0-samsara.5
  - @generaltranslation/svelte-extractor@1.0.0-samsara.13
  - @generaltranslation/python-extractor@1.0.0-samsara.5
  - @generaltranslation/supported-locales@2.1.49-samsara.5

## 3.0.0-samsara.12

### Major Changes

- c8e2b0b: **Breaking:** the tagged-template API is now the message API of the main entries, and the string functions it replaces are removed. `t`, `msg`, `tx`, and the functions that `useGT()`, `getGT()`, `useMessages()` and `getMessages()` return no longer take an ICU string. `<T>` and the other components, the dictionary API under `/compat`, gt-svelte and gt-vue are unchanged.

  ```diff
    const t = useGT(); // or await getGT(), or the t that gt-react exports
  - t('Hello, {name}!', { name });
  + t`Hello, ${{ name }}!`;
  - t('Save', { $context: 'button', $maxChars: 10 });
  + t({ context: 'button', maxChars: 10 })`Save`;
  - t('{count, plural, one {# item} other {# items}}', { count });
  + t`${plural({ count }, { one: part`${n} item`, other: part`${n} items` })}`;

  - const greeting = msg('Hello, {name}!', { name });
  + const greeting = msg`Hello, ${{ name }}!`;
    m(greeting); // m from useMessages() or getMessages()

  - await tx('Hello, {name}!', { name, $context: 'greeting' });
  + await tx({ context: 'greeting' })`Hello, ${{ name }}!`;
  - await tx(userText);
  + await tx`${dyn(userText)}`;
  ```

  A tagged template is stored as a message tree, not as an ICU string, and its hash is not the hash of the string it replaces, so every migrated message is translated again. That includes `msg('Save')`, which reads the same as before. Run `gt translate` after migrating.

  **The functions that keep their name**, on `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next`, `gt-next/server`, `gt-tanstack-start` and `gt-node`, wherever each was exported:
  - `t` and the function from `useGT()` or `getGT()`: `t('Hello, {name}!', { name })` → `` t`Hello, ${{ name }}!` ``. Template text is literal, so `{`, `#` and `'` need no escaping.
  - Options: `$context`, `$maxChars` and `$requiresReview` → `t({ context, maxChars, requiresReview })` before the template. `$id`, `$format`, `$locale` and `$_hash` have no replacement.
  - ICU `plural`, `selectordinal` and `select` arguments → `plural()`, `selectordinal()` and `select()`, with `` part`...` `` for a branch that holds values and `n` for the count. ICU number, date and time arguments → `number()`, `date()` and `time()`. The main entries now export these helpers.
  - `useGT(messages)`, `useMessages(messages)` and `getGT(messages)` → `useGT()`, `useMessages()` and `getGT()`: they take no argument.
  - `msg('Hello, {name}!', { name })` → `` msg`Hello, ${{ name }}!` ``, and `msg('Save', { $context: 'button' })` → `` msg({ context: 'button' })`Save` ``. `msg('Save')` still works. `msg(['Save', 'Cancel'])` → one `msg()` call for each message.
  - `m(message, options)` from `useMessages()` or `getMessages()`, and `mFallback(message, options)` → `m(message, values)` and `mFallback(message, values)`: the second argument holds values only, and a string is rendered as literal text.
  - `tx('Hello', { $context })` from `gt-next/server` or `gt-node` → `` await tx({ context })`Hello` ``. `tx(text)` for text known only at runtime → `` tx`${dyn(text)}` ``, with `dyn` from the same entry. `tx` has no `$locale` option: it translates into the request locale in gt-next, and into the `withGT()` locale in gt-node.
  - `derive` is the tagged-template helper, as in `` t`Welcome ${derive(status)}!` ``: its argument is typed as a string literal or a union of them, and it returns a placeholder, not its argument. It is the only `derive`: `generaltranslation` no longer exports one.
  - `<T context={derive(getFormality())}>` works with it: `<T>` and `<Tx>` read the placeholder as their context, and the CLI extracts one entry for each value, which it finds by following the argument through the code (a call to a function that returns string literals, a `const`, or a conditional of them). TypeScript also checks the argument against `derive`'s type, so a function annotated `: string` needs a narrower return type.
  - `derive()` must be the whole context. `<T context={'tone: ' + derive(getFormality())}>`, a template literal around `derive()`, and `derive()` in one branch of a conditional → `<T context={derive(getTone())}>`, with `getTone()` returning the full text, as in ``return `tone: ${getFormality()}` as const``. The CLI and the compiler report the old forms as errors.
  - `t` and the new `m` from `gt-react` are still exported only under the `browser` condition, for client-rendered (SPA) apps. `gt-next`, `gt-tanstack-start`, `gt-react-native` and `gt-node` export neither.

  **Removed and moved exports:**
  - `decodeMsg` and `decodeOptions` from `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next`, `gt-tanstack-start` and `gt-node`, and `gtFallback` from all of them but `gt-node`: no replacement. `msg('Save')` returns its text, and any other message from `msg` is a plain object that `m()` or `mFallback()` renders.
  - `declareVar` and `decodeVars` from the same entries and from `generaltranslation`: no replacement. A value in a tagged template is `${value}` or `${{ name }}`, and a `derive()` context has no values: every context is a string the CLI can read.
  - `derive` from `generaltranslation` → `derive` from `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next`, `gt-tanstack-start` or `gt-node`, in a tagged template or as a `<T>` context.
  - The type `StringFormat` from `gt-next` → import it from `generaltranslation`.
  - Types `GTTranslationOptions` and `RuntimeTranslationOptions` from `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next` and `gt-node` → `GTOptions`. Types `GTFunctionType` and `MFunctionType` from `gt-i18n` and `gt-node` → `GT` and `M`.
  - `gt-i18n` also drops the types `TemplateSyncResolutionFunction`, `SyncResolutionFunction`, `SyncResolutionFunctionWithFallback`, `RegisteredMessage` and `LookupOptionsFor`, with no replacement. `TranslationVariables` and `JsxTranslationOptions` → import them from `gt-i18n/internal`.
  - The string `msg`, `decodeOptions` and the types `GTFunctionType`, `MFunctionType`, `GTTranslationOptions`, `EncodedTranslationOptions` and `RegisterableMessages` leave the `gt-i18n` root for `gt-i18n/internal/string`, which still serves gt-svelte, gt-vue and the dictionary API.
  - `gt-i18n/internal`: `getGT()`, `getMessages()` and `tx` are the tagged ones, so `getGT()` → `getGT({ locale, enableI18n })`, and the same for `getMessages`. `getGTInternal`, `getMessagesInternal`, `txInternal`, `GtInternalRuntimeTranslateString` and `extractVariables` are removed. `interpolateMessage` → import it from `gt-i18n/internal/string`.
  - `gt-react` no longer exports `GtInternalRuntimeTranslateString`, which the compiler no longer injects.
  - `@generaltranslation/react-core`: `t` from `/pure`, and `useGT` and `useMessages` from `/hooks`, are the tagged ones. `/pure` adds `m`.
  - `generaltranslation/internal` no longer exports `extractVars` and `condenseVars`.

  **`gt` (CLI):** `gt translate`, `gt validate` and the other commands that read source extract `t`, `msg` and the functions from `useGT()` and `getGT()` as message trees when they are imported by name from a main entry. They no longer extract a string call such as `t('Hello')` or `msg('Hello, {name}!', { name })`, nor a `t` that is not imported, such as a global. A string call left in the code gets a warning that names it as one. `msg('Save')` is still extracted, as a message tree. In a `<T>` context, the CLI no longer reads `declareVar()`, and it reports a `derive()` it cannot resolve as an error: it used to upload the source text of the expression as the context. The CLI now warns when a main entry is loaded through `require()`, `import()`, a namespace import or a re-export that could carry one of these functions, since it follows only named imports. It no longer warns about `useGT()` in an async function or `getGT()` in a synchronous one. In a gt-svelte project, string calls in JavaScript and TypeScript modules are now extracted by the same rules as in `.svelte` files: an alias of `t` such as `const translate = t`, a `t` passed to a function in another file, and a literal `m('...')` call are no longer followed.

  **`@generaltranslation/compiler`:**
  - The `enableMacroTransform` and `stringTranslationMacro` options are removed, with no replacement: the compiler no longer rewrites `` t`...` `` into a string call, and no longer adds an import for a `t` that has none. Import `t` from `gt-react`.
  - It no longer hashes string calls, passes the collected messages to `useGT()` and `getGT()`, or translates strings in dev hot reload. With `compileTimeHash`, it injects `$_hash` into the tagged templates of `t`, `msg`, `useGT()` and `getGT()` imported from a main entry.
  - `autoderive` and `devHotReload` apply to JSX only: `autoderive` is a boolean and `devHotReload` is `{ jsx: true }`, in the plugin options and in `gt.config.json` (below).
  - The `context` of a `<T>` is a string literal or one `derive()` call with one argument. The argument no longer has to be a call: `derive(tone)` and `derive(formal ? 'formal' : 'casual')` are accepted.
  - gt-next's SWC plugin (`experimentalCompilerOptions.type: 'swc'`) handles `<T>` only. It leaves tagged templates as they are, and the runtime hashes them.

  **`gt.config.json`:** `files.gt.parsingFlags.autoderive` takes `true` or `false`, and `files.gt.parsingFlags.devHotReload` takes `{ "jsx": true }` or `{ "jsx": false }`. The forms that only configured string messages are removed, and a config that uses one is invalid: the CLI and gt-next stop with a message such as `files.gt.parsingFlags.devHotReload.strings: Invalid key`, and the compiler warns and builds without the file.
  - `"autoderive": { "jsx": true }` or `{ "jsx": true, "strings": true }` → `"autoderive": true`. `{ "strings": true }` alone → remove the flag.
  - `"devHotReload": { "jsx": true, "strings": true }` → `"devHotReload": { "jsx": true }`.
  - `"devHotReload": true` or `{ "strings": true }` → remove the flag. It only translated new string messages during development, which tagged templates now do at runtime without it.
  - `resolveAutoderive` from `generaltranslation/config-schema` is removed: read `parsingFlags.autoderive`, a boolean.

  **`@generaltranslation/react-core-linter`:** `static-string` now checks only `msg()`, whose argument must be a single string literal, as in `msg('Save')`. It no longer checks the string passed to the function from `useGT()` or `getGT()`, no longer validates ICU syntax, and has no autofix.

  **If you used a `samsara` prerelease,** the experimental `/unstable` entries are removed. Everything they exported is on the main entry:
  - `gt-i18n/unstable` → `gt-i18n`, and `gt-i18n/unstable/internal` → `gt-i18n/internal`, without its `tx`: build one with `createTx`.
  - `gt-react/unstable` → `gt-react`. `t` and `m` are exported only under the `browser` condition; `gt-react/unstable` also exported them to Node and worker builds.
  - `gt-react-native/unstable` → `gt-react-native`.
  - `gt-next/unstable` → `gt-next`, and `gt-next/unstable/server` → `gt-next/server`.
  - `gt-tanstack-start/unstable` → `gt-tanstack-start`.
  - `gt-node/unstable` → `gt-node`.
  - `@generaltranslation/react-core/unstable` → `t` and `m` from `@generaltranslation/react-core/pure`, and `useGT` and `useMessages` from `@generaltranslation/react-core/hooks`.
  - `generaltranslation/internal`: `isUnstableGTImportSource` → `isGTMessageImportSource`, `isUnstableGTHelperName` → `isGTMessageHelperName`, `UNSTABLE_GT_HELPER_NAMES` → `GT_MESSAGE_HELPER_NAMES`, and the type `UnstableGTHelperName` → `GTMessageHelperName`.
  - The lint rule `@generaltranslation/react-core-linter/unstable-static-branch` → `@generaltranslation/react-core-linter/static-branch`.

### Minor Changes

- 7d841de: `<N />` is the count of the `<Plural>` it is in, formatted as a number, as `#` is in ICU.

  ```tsx
  <Plural n={count} one='One file'>
    <N /> files
  </Plural>
  ```

  Use it instead of `<Num>{count}</Num>` for the count. A translation can then show the count in any branch: English `one` only covers 1, so "One file" has none, but Russian uses `one` for 21 and 31 too and renders "21 файл". `<N />` takes no props. With no `<Plural>` to give it a count, it is an error in development and renders nothing in production.

  It is stored as a variable of the new type `#`, which the runtime fills from the plural's `n` wherever a translation puts it.

### Patch Changes

- f253d7f: - New package `@generaltranslation/auth`: the General Translation account login that `gt` uses, for other command-line tools to share. It exports `login`, `logout`, `whoAmI`, `hasLogin`, `createUserTokenProvider` and `UserAuthError`. Tools built on it share one session with `gt`, so a user who ran `gt login` is signed in to all of them.
  - `gt` signs in through `@generaltranslation/auth`. Its commands and stored login are unchanged.
  - `gt` commands that run at the same time no longer sign you out. Two commands that found the same login expired each sent its refresh token, and the server ends every session when a refresh token is sent twice. A login is now refreshed by one process at a time.
- ea9a12e: From `main` (gt 2.28.3): the monorepo version check scans only the workspaces the project declares (#2824).
- Updated dependencies [f253d7f]
- Updated dependencies [622199e]
- Updated dependencies [7d841de]
- Updated dependencies [7d841de]
- Updated dependencies [c8e2b0b]
  - @generaltranslation/auth@0.1.0-samsara.0
  - @generaltranslation/format@1.0.0-samsara.11
  - @generaltranslation/icu@1.0.0-samsara.9
  - generaltranslation@10.0.0-samsara.11
  - @generaltranslation/supported-locales@2.1.49-samsara.4
  - @generaltranslation/svelte-extractor@0.1.0-samsara.12
  - @generaltranslation/vue-extractor@1.0.0-samsara.4
  - @generaltranslation/python-extractor@1.0.0-samsara.4

## 3.0.0-samsara.11

### Major Changes

- 5cb51b4: **Breaking:** `<Plural>` and `<Branch>` now choose a branch the way `plural()` and `select()` do, in React, Vue and Svelte.
  - **ICU plural selection.** `<Plural>` picks an exact branch first, then the locale's plural category for `n`, then its children. `zero`, `one` and `two` are plural categories, no longer the numbers 0, 1 and 2: in English `zero` never matches, and in Japanese neither does `one`. For an exact number write `_0`, `_1` and so on, the JSX spelling of ICU's `=0`: `<Plural n={count} _0="No items" one="1 item">Many items</Plural>`. Stored content and translations use the ICU key, `=0`.
  - **No aliases.** The `singular`, `plural` and `dual` branches are removed: write `one`, the children and `two`. `PluralType` from `generaltranslation` no longer includes them.
  - **The children are the fallback, and `other` is not a prop.** The children of a `<Plural>` or a `<Branch>` are what `other` is in `plural()` and `select()`: the content for a value with no branch of its own. In Vue that is the default slot. `<Plural other="...">` no longer works, and `<Branch other="...">`, which used to match only the value `"other"`, no longer does: write the content as the children. `gt`, the compiler and the Vue and Svelte extractors report an `other` prop, slot or snippet as an error. Stored content and translations hold the children under the ICU key `other`, with the other branches. `gt` and the compiler also warn about a `<Plural>` prop that looks like an exact number but is not one, such as `_01` or `_1e3`.
  - **Stricter props.** `<Plural>` requires children, takes `n` as a `number` or a `bigint`, and no longer has a `locales` prop, so in Vue a `locales` attribute is a branch like any other. `<Branch>` requires children unless its branches cover every value of `branch`, as in `<Branch branch={isAdmin} true="Admin" false="Member" />`. `_locale` and `_enableI18n` are no longer in the prop types of `<Plural>` and `<Branch>`. `gt-react` exports the `BranchProps` type beside `PluralProps`.
  - **The translation picks the branch.** In a translated locale, the branch is chosen among the translation's branches, and the source branch of the same name fills in its variables and elements; when the source has no branch of that name, its children do. A source `_0` branch no longer renders untranslated in a locale whose translation has no `=0` branch. A translation with no branch for the value renders the source: that element in React and Vue, the whole `<T>` in Svelte.
  - **Errors.** In React, an `n` that is not a number or a bigint, and a value with no branch and no children, throw in development. In production they log an error; a non-numeric `n` renders the children, and a missing branch renders nothing. Children that are empty, such as `{null}`, are a fallback that renders nothing. A `bigint` too large to have a plural category throws a `RangeError` unless an exact branch matches it, as in `plural()`. In Svelte, a branch passed as `undefined` counts as absent, as in React.
  - **Synchronous `<Branch>` in gt-next.** In a Server Component, gt-next's `<Branch>` is now gt-react's component and no longer an async wrapper around it: choosing a branch never needed the request's locale.

  A `<T>` with a `<Plural>` or a `<Branch>` has new source content, so its hash changes and it is translated again: the children are stored as the `other` branch, and the elements and unnamed variables after them are numbered from the component, not from its children. `gt`, the compiler, the gt-next SWC plugin and the Vue and Svelte extractors all read the new props, so update them together with the runtime packages.

  The `static-jsx` lint rule's fix writes `{x && "Active"}` as `<Branch branch={!!x} true="Active">{null}</Branch>`, since a `false` value needs a fallback, and a `null` alternative of a ternary the same way. A string that JSX text would not read back as written, such as `"&amp;"` or `"a < b"`, is written in braces.

- 911fad6: **Breaking:** a spread attribute on a `<Plural>` or `<Branch>` in translated content, as in `<Plural n={count} {...forms} />`, is now an error in `gt` and the compiler. Both read the props of these components from the source to build the stored content of the enclosing `<T>` and its hash, and a spread hides its props from them: the branches were left out, the runtime hashed the real props, and the translation was never found. Write each prop out on the component. The Vue and Svelte extractors already reported such a spread. A `<Plural>` or `<Branch>` outside translated content is not affected.

  With `autoderive`, the compiler now reports an error like this one in a `<T>` even when an earlier child is dynamic content. It used to stop at the dynamic child, which `autoderive` allows, and never reach the error; `gt` already reported it.

- c0f8d3d: **Breaking:** a variable in the content of a `<T>` is found by its id, and has a name only when its author gave it one. A variable component without a `name` used to get a generated one, such as `_gt_cost_2`.

  ```diff
  - { "i": 2, "k": "_gt_cost_2", "v": "c" }   // <Currency>
  + { "i": 2, "v": "c" }

    { "i": 3, "k": "price", "v": "c" }        // <Currency name="price">, unchanged
  ```

  - `i` identifies a variable among its siblings, as it does an element. The runtimes match a translated variable to its value by `i`, so two variables with the same `name` no longer render the same value.
  - `v`, the type, is always there, and is how a variable is told from an element. `Variable` in `@generaltranslation/format` is now `{ i: number; v: VariableType; k?: string }`.
  - `k` is only a label for translators. An empty `name` counts as none, in every runtime and extractor.
  - `hashSource` hashes a variable by its `v` and, when it has one, its `k`.

  Every `<T>` that holds a `<Var>`, `<Num>`, `<Currency>`, `<DateTime>` or `<RelativeTime>` without a `name` gets a new hash. The runtimes, `gt`, the compiler, the Next.js SWC plugin and the Vue and Svelte extractors all write the new form, so upgrade them together, then run `gt translate` again. Translations stored under the old hashes are no longer found, and a translated variable needs its `i`: local translation files need their keys and variables updated or regenerated. A `<T>` whose variables all have a `name`, or that has no variables, keeps its hash.

  gt-svelte's `_gtm` metadata no longer lists variable names.

### Minor Changes

- 6d94125: `gt upload`, `gt stage`, `gt translate` and `gt setup` now exit with code 1 when any file fails to upload, so CI notices. The run still finishes and prints the warnings summary first. Fonts that don't sync are reported as "Fonts not synced" and don't affect the exit code, since translation continues without them.
- 2eec421: The CLI skips two more tagged-template mistakes from the unstable API with a warning, instead of extracting them. A `plural` or `selectordinal` branch that is not a plural category (`zero`, `one`, `two`, `few`, `many`, `other`) or an exact `=N` key, like the misspelled `onee`, was extracted and rendered the `other` branch. A `select` without `other` whose value TypeScript types as a finite union of string literals, with no branch for some of them, was extracted with an empty `other` and rendered no text for those values. A `select` over a value that is not such a union, as in a JavaScript file or over `string`, is extracted as before.

  `gt validate` now exits with code 1 and no longer prints "Success!" when it skips a tagged-template message: it lists the skipped messages as errors, and `getValidateJson()` reports them with `level: 'error'`. `gt translate`, `gt stage` and `gt generate` still warn and continue.

### Patch Changes

- b078069: The variable components `<Num>`, `<Currency>`, `<DateTime>` and `<RelativeTime>` take the same values and format the same way as `number()`, `date()` and `time()` in a `` t`…` `` message. In gt-vue and gt-svelte the value is the `value` prop where gt-react takes children.
  - `<Currency>` requires `currency`; it no longer defaults to `USD`: `<Currency>{price}</Currency>` → `<Currency currency="USD">{price}</Currency>`.
  - `<Num>` and `<Currency>` take a `number` or a `bigint`, not a string: `<Num>1000</Num>` → `<Num>{1000}</Num>`, `<Num>{text}</Num>` → `<Num>{Number(text)}</Num>`. gt-vue no longer renders text that is not a number as it is.
  - `<DateTime>` takes a `Date` or a timestamp, not a string: in gt-vue, `<DateTime value="2024-01-01" />` → `<DateTime :value="new Date('2024-01-01')" />`.
  - `<DateTime>` without a style or a date or time field in `options` formats in the medium date style, like `date(value)`: `Mar 14, 2024`, not `3/14/2024`. For the old output, pass `options={{ year: 'numeric', month: 'numeric', day: 'numeric' }}`.
  - `<DateTime>` keeps the direction marks of the formatted date, which it removed. The Arabic `14‏/3‏/2024` holds two right-to-left marks that keep its parts in order inside left-to-right text.
  - `<RelativeTime>` takes the date as children, like `<DateTime>`, and no longer has the `date` prop: `<RelativeTime date={date} />` → `<RelativeTime>{date}</RelativeTime>`. A count still takes `value` and `unit`.
  - The `currency` prop of `<Currency>` wins over `options.currency`.
  - The `locales` prop is removed from `<Num>`, `<Currency>`, `<DateTime>`, `<RelativeTime>` and gt-react's `<Plural>`. They format in the current locale, then the default locale. To format in another locale, call a formatter: `<Num locales={['de']}>{n}</Num>` → `{formatNum(n, { locales: ['de'] })}` with `formatNum` from `generaltranslation`, wrapped in `<Var>` inside a `<T>`.
  - `useFormatLocales()` takes no argument and returns the current locale, then the default locale: `useFormatLocales(['de'])` → `useFormatLocales()`. `getFormatLocales()` from `@generaltranslation/react-core/pure` no longer takes `localesProp`.
  - The prop types `NumProps`, `CurrencyProps`, `DateTimeProps` and `RelativeTimeProps`, and the props of `<Var>`, no longer have the internal `_locale` and `_enableI18n`; the `Resolved…Props` types still do.

  `formatNum()` and `formatCurrency()` from `generaltranslation` and `@generaltranslation/format` accept a `bigint`, and `formatDateTime()` accepts a timestamp, as do the `GTIntl` methods.

- 7d49a34: The function returned by `useGT()` and `getGT()` is now named `t` throughout GT: `const t = useGT()`. Messages that named it `gt` say `t` instead: the `static-string` lint rule, the CLI's extraction warnings and the setup instructions it writes for AI agents, gt-i18n's tagged-template errors, and the Vue extractor's dynamic-content error. Nothing changes at runtime, and existing code that names it `gt` keeps working.
- Updated dependencies [2c3f4f6]
- Updated dependencies [3b0eeea]
- Updated dependencies [2c3f4f6]
- Updated dependencies [2c3f4f6]
- Updated dependencies [cdee423]
- Updated dependencies [c30676f]
- Updated dependencies [7b5075a]
- Updated dependencies [2eec421]
- Updated dependencies [48db495]
- Updated dependencies [48db495]
- Updated dependencies [984147d]
- Updated dependencies [63851ee]
- Updated dependencies [550e8ca]
- Updated dependencies [5cb51b4]
- Updated dependencies [c0f8d3d]
- Updated dependencies [b078069]
- Updated dependencies [7d49a34]
  - @generaltranslation/api@0.7.0-samsara.3
  - generaltranslation@10.0.0-samsara.10
  - @generaltranslation/format@1.0.0-samsara.10
  - @generaltranslation/icu@1.0.0-samsara.8
  - @generaltranslation/vue-extractor@1.0.0-samsara.3
  - @generaltranslation/svelte-extractor@0.1.0-samsara.11
  - @generaltranslation/python-extractor@1.0.0-samsara.3
  - @generaltranslation/supported-locales@2.1.49-samsara.3

## 3.0.0-samsara.10

### Major Changes

- 63b6748: **Breaking:** the `gt.config.json` JSON Schemas are now generated from the valibot schemas and reject unknown keys (`additionalProperties: false`), so editors flag typos and keys the project's tools do not read. An `apiKey` in `gt.config.json` is flagged as well; the CLI already exits on it.

  Each library package ships its own schema, `config-schema.json`, which lists the CLI's keys and that library's own: gt-next's lists its routing keys, and gt-react's does not. `gt init` points `$schema` at the installed library's schema, such as `./node_modules/gt-next/config-schema.json`, so editors check the file against the version you have installed; it replaces only a missing `$schema` or the hosted URL. `assets/config-schema.json` (published at https://assets.gtx.dev/config-schema.json) lists the CLI's keys alone, for projects that use only the CLI.

  The schema now matches what the CLI and runtimes accept:
  - `defaultLocale`, `locales` and `files.gt.output` are optional, and a `options.jsonSchema` entry may use only a `preset`.
  - All supported file types are accepted under `files`, including `html`, `txt`, `pot`, `xcstrings` and the uppercase aliases such as `POT`, each with `transformationFormat`, `parsingFlags`, include patterns with `publish`, and the object form of `transform`. `exclude` patterns no longer need `[locale]`.
  - Added `files.gt.publish`, every `files.gt.parsingFlags` flag, `publish`, `omitConfigIds`, `fonts`, `branchOptions`, `parsingOptions`, `options.excludeStaticUrls`, `options.excludeStaticImports`, `options.experimentalAddHeaderAnchorIds`, `options.experimentalCanonicalLocaleKeys`, the JSON schema `structuralTransform`, `resolveRefs`, `omitProperties` and `splitEntries` options, `customMapping`, `cacheUrl` and `cacheExpiryTime`.
  - `runtimeUrl` and `cacheUrl` accept `null`, `framework` accepts `mintlify`, and `modelProvider` lists the providers the API supports (the values of `ModelProvider` from `generaltranslation/api`) instead of the lowercase `anthropic` and `openai`, which the CLI rejected.
  - `sharedStaticAssets.outDir` is no longer required by the schema when `mirrorToLocales` is off; the CLI skips consolidation without it.

  The CLI's config types (`FilesOptions`, `AdditionalOptions`, `JsonSchema`, `YamlSchema`, `SharedStaticAssetsConfig` and related types) are now inferred from the same schema. `files.gt.output` is optional in `FilesOptions`. Run `pnpm generate:config-schema` after changing the schema; `pnpm lint` fails when the committed JSON Schema is out of date.

- ea429a2: **Breaking (types only):** the CLI's `GTParsingFlags` type in `gt/types/parsing` is renamed `ResolvedGTParsingFlags` and derives from `generaltranslation`'s `GTParsingFlags`, which keeps that name for the `gt.config.json` shape. `resolveAutoderive()` moved to `generaltranslation/config-schema`. The CLI reads its dashboard URL default (`defaultDashboardUrl`) from `generaltranslation/internal` and the `gt.config.json` search locations from `generaltranslation/config-schema`. No behavior changes.
- 86e86b9: `gt init` saves `GT_PROJECT_ID` and `GT_API_KEY` to `.env.local` for every framework. It no longer writes framework-prefixed names such as `VITE_GT_PROJECT_ID` and `VITE_GT_DEV_API_KEY` (or the `GATSBY_`, `REACT_APP_` and `REDWOOD_ENV_` equivalents), and no longer counts a prefixed development key as existing credentials. Rename them to `GT_PROJECT_ID` and `GT_API_KEY`, or rerun `npx gt init`.
  - The CLI no longer reads a prefixed project-ID variable such as `VITE_GT_PROJECT_ID`, `REACT_APP_GT_PROJECT_ID` or `EXPO_PUBLIC_GT_PROJECT_ID`. Rename it to `GT_PROJECT_ID`.
  - For Vite and React Router apps, `gt init` adds `gtReact()` from `gt-react/vite` to the plugins in your Vite config. The plugin passes `GT_PROJECT_ID` to your app in every build and `GT_API_KEY` only during `vite serve`. If the installed gt-react has no Vite plugin, `gt init` leaves the config unchanged and asks you to upgrade.
  - React Router setup needs gt-react 12 or later, which ships the plugin, and stops when `package.json` allows an older version.
  - React Router setup for CDN translations writes `initializeGT(gtConfig)`. gt-react reads the project ID itself: `gtReact()` supplies it to code Vite bundles, and the server reads `GT_PROJECT_ID` from its environment, so set it on your production host. In a root set up by an older `gt init`, remove the `projectId: … import.meta.env.VITE_GT_PROJECT_ID` fallback.
  - Gatsby, Create React App and RedwoodJS have no GT plugin that reads `.env.local`. In development, pass `{ projectId, apiKey }` to your GT setup yourself, and never include the API key in production builds. `gt init` reports this as a manual step, so its JSON outcome is `needs_human_action`.

- 831d39f: Remove the remaining backward compatibility:
  - Flags: `--default-language` (use `--default-locale`), `--new` (use `--locales`), `--jsconfig` (use `--tsconfig`), and the no-op `--inline` are removed.
  - `files.gt.includeSourceCodeContext` in gt.config.json is no longer recognized or warned about; use `files.gt.parsingFlags.includeSourceCodeContext`. It is also removed from the config schema.
  - `files.gt.parsingFlags.legacyGtReactImportSource` is removed.
  - `<T>` extraction no longer reads `$context`, `$id`, `$maxChars`, or `$requiresReview` and no longer warns about them; use the unprefixed props.
  - The unused `gt/updates/*` and `gt/jsx/*` exports are removed.
  - `gt/utils/api` no longer exports `api`, `ApiClient`, or `configureApiClient`: `createClients(settings)` returns the project and account `GeneralTranslation` handles, call their methods instead, and `configureCustomMapping(customMapping)` sets the locale mapping.
  - Deep-import internals: `determineLibrary()` (use `determineLibraryForCLI()`), `updateVersions()`/`getStagedVersions()`, `warnDeprecatedField()`, and the deprecated `DictionaryMetadata` fields `context`, `maxChars`, and `variablesOptions` are removed.

- 943c094: `gt/types`, `gtx-cli/types/index` and the `gtx-cli/index` alias are removed. Import those types from `gt` (or `gtx-cli`), and replace `gtx-cli/index` with `gtx-cli`. `Updates` is no longer re-exported; import it from `generaltranslation`.
- 63b6748: **Breaking:** the CLI validates `gt.config.json` once when it loads it, with the same schema that generates the `gt.config.json` JSON Schemas.
  - A file that is not valid JSON now stops the command with an error naming the file and the parse error, without quoting the file content. It used to be read as an empty config.
  - A value of the wrong type, such as `"locales": "fr"`, a string `requiresReview`, an unsupported `modelProvider`, `null` file content or an unknown key inside a nested object such as `files.gt` or `options`, stops the command with one error listing every invalid key. Before, some of these were checked one at a time and others were misread, for example `"fr"` became the locales `f` and `r`.
  - Unknown top-level keys are still accepted and kept by `gt configure`, because a library such as gt-next reads its own keys from the same file. Editors flag unknown keys through the library's JSON Schema.
  - An `apiKey` in the file is reported as part of the same error, which tells you to use the `GT_API_KEY` environment variable instead.
  - `skipVersionCheck` is now part of the schema.

  Locale validity (`isValidLocale`, `isSupersetLocale`) and `projectId` checks are unchanged; their errors and the `.xcstrings` configuration errors now use the standard diagnostic format.

### Minor Changes

- 831d39f: Migrate CLI translation workflows to the canonical General Translation API. Per-item upload, move, font, edit-save, and publish failures are reported while successful items continue; translations are uploaded only for saved sources. `gt stage`, `gt upload`, and `gt save-local` now print warning summaries, and upload/move counts reflect successes.

  `gt save-local --publish` publishes every configured file and every file version an edit was saved to, except file versions with failed edits. `gt save-local` exits 1 when every edit fails or the publish request fails; partial failures still exit 0. Empty local translations are skipped with a warning. A failed template upload does not replace its pinned version. `gt project status <job-id>` reports `not_found` for missing jobs.

  Preserve default-branch setup and synchronize the project's default locale with `defaultLocale` after uploading. If the API key lacks the permission to update the locale, warn and continue with the uploaded files.

  Recovery follows the API error code instead of the HTTP status: branch creation falls back to the default branch only when the plan lacks branching (the warning includes the API's message) and reuses a branch only when it already exists, and other failures stop with their own error. Workflow and project/API-key creation errors print a fix for known codes (billing, sign-in, permissions, locales, plan, project limit, CDN, rate limit) and keep the server message as the detail; `gt init` explains a reached project limit. Font sync names a missing permission or a plan without font sync and stays non-fatal. Downloads request translations still pending again. Failed API reads are left to the API transport's retries, and a local save failure is not retried.

  The CLI calls the API through `generaltranslation`'s public `GeneralTranslation` instead of an internal adapter. A project API key (`gtx-api-…`) can no longer list or create projects: `gt init` without a project ID and `gt project create` stop before sending a request and explain what to do. To set up credentials with a project key, pass `--project-id` (or set `GT_PROJECT_ID`) for the key's project; to list or create projects, sign in or use an Organization API key. With a project API key, font sync sends no request and prints the same "Font sync was denied" warning as before, since the organization assets endpoint rejects project keys.

### Patch Changes

- 96f428a: The `Settings` type no longer includes `version` or `description`, which no command reads. Both stay valid `gt.config.json` keys; read them from the config file instead of `settings.version` and `settings.description`.
- 82999f0: Import API and format symbols from `@generaltranslation/api` and `@generaltranslation/format` instead of through `generaltranslation`, and remove internal pass-through re-exports. gt now depends directly on `@generaltranslation/api`. No public API change.
- 2d7f9bd: `--timeout` accepts only a non-negative whole number of seconds. Values such as `12s` or `1.5` are now rejected in place of being truncated.
- a191c9a: `gt download` saves translated media over 20MB, which the API returns as `data: null` and a signed `downloadUrl`, instead of reporting it as failed. It streams the file to disk through a temporary `.part` file, so a download that is cut off leaves the previous file in place, and requests the file again if the download broke off mid-stream; a download request the API client already retried fails the file. It asks for each file's URL when that file's turn comes, so a long queue of downloads does not outlive the 15-minute URLs: a file the API reports `pending` again is requested again, and any other status fails the file and is reported.

  `project.fetchFileDownload(downloadUrl)` in `generaltranslation` opens such a URL and returns the file as a stream, so it can be saved without holding it in memory. `getFileContent()` and `queryFilesContent()` return these results as the API sends them. `fetchFileDownload(downloadUrl)` in `@generaltranslation/api` is the underlying request, sent without API credentials. Reading the stream fails when the download sends nothing for the request timeout (60 seconds), so a stalled download does not hang.

- 1a5e9ae: `GT_PROJECT_ID` and `GT_API_KEY` are read once, when GT is initialized, and never after. Each option wins over its variable, and an empty string counts as unset.
  - gt-i18n no longer reads `GT_API_KEY` when a runtime translation is requested. A variable set after initialization is not picked up: load your `.env` file before you call `initializeGT()`, or pass `apiKey`.
  - gt-node: `initializeGT()` reads both variables when it is called.
  - gt-payload: `gtPlugin()` reads both variables when it is called, not when the first translation runs. An empty-string `apiKey` or `projectId` option now falls back to the variable. A missing key still fails the run that needs it, not the Payload config.
  - gt-react: `initializeGT()` from the `react-server` entry reads both variables, like the server and client entries. Before, it read neither.
  - gt-next: a `projectId` in `gt.config.json` or `withGTConfig()` props now reaches the runtime, where it is used before `GT_PROJECT_ID`, as in every other package. Before, production read only `GT_PROJECT_ID`, so a project ID set only in `gt.config.json` loaded no translations. `withGTConfig()` accepts `projectId` again, and throws when the configured project ID and `GT_PROJECT_ID` differ. A project ID set only through `GT_PROJECT_ID` is not built into the app, so each deployment still reads its own. The API key is still read only from `GT_API_KEY`.
  - The CLI behaves as before.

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
- Updated dependencies [ea429a2]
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
- Updated dependencies [06ccdfd]
- Updated dependencies [a191c9a]
- Updated dependencies [82999f0]
- Updated dependencies [943c094]
- Updated dependencies [13dae8a]
- Updated dependencies [2d7f9bd]
- Updated dependencies [1a5e9ae]
- Updated dependencies [e29f6f9]
- Updated dependencies [943c094]
- Updated dependencies [82999f0]
- Updated dependencies [943c094]
  - @generaltranslation/api@0.7.0-samsara.2
  - generaltranslation@10.0.0-samsara.9
  - @generaltranslation/vue-extractor@1.0.0-samsara.2
  - @generaltranslation/format@1.0.0-samsara.9
  - @generaltranslation/icu@0.2.0-samsara.7
  - @generaltranslation/python-extractor@1.0.0-samsara.2
  - gt-remark@2.0.0-samsara.1
  - @generaltranslation/svelte-extractor@0.1.0-samsara.10
  - @generaltranslation/supported-locales@2.1.49-samsara.2

## 3.0.0-samsara.9

### Patch Changes

- Updated dependencies [fe7b0cc]
- Updated dependencies [2a5fe85]
- Updated dependencies [2a5fe85]
  - @generaltranslation/icu@0.2.0-samsara.6
  - generaltranslation@10.0.0-samsara.8
  - @generaltranslation/format@1.0.0-samsara.8
  - @generaltranslation/svelte-extractor@0.1.0-samsara.9
  - @generaltranslation/python-extractor@0.2.68-samsara.1
  - @generaltranslation/supported-locales@2.1.49-samsara.1
  - @generaltranslation/vue-extractor@0.1.27-samsara.1

## 3.0.0-samsara.8

### Minor Changes

- 27c26cd: From `main` (gt 2.28.0): `gt translate`, `gt stage`, `gt upload` and `gt setup` collect the source code context of Paraglide JS messages before reading the files to upload. Set `files.json.parsingFlags.includeSourceCodeContext` to `true` in `gt.config.json` in a project that has `@generaltranslation/paraglide-js` installed; running `paraglide-context` before the CLI is then no longer needed (#2692).

### Patch Changes

- 27c26cd: From `main` (gt 2.28.0–2.28.1): `gt init --create-project` lists the organizations you can use (name and ID) when a noninteractive run needs `--org-id` or gets one you can't access (#2642). `gt init` no longer installs gt-react or reports a finished setup on Next.js Pages Router apps: it leaves the app unchanged, links the Pages Router quickstart as a manual step, and adds `defaultLocale` to `locales` in `gt.config.json` so the quickstart's Next.js `i18n` config builds (#2645). `--save-local` no longer replaces a Mintlify `docs.json` translation with an empty one when its languages are split into `$ref` files (#2707).
- Updated dependencies [b1b9d26]
- Updated dependencies [27c26cd]
- Updated dependencies [27c26cd]
  - @generaltranslation/icu@0.2.0-samsara.5
  - @generaltranslation/format@1.0.0-samsara.7
  - generaltranslation@10.0.0-samsara.7
  - @generaltranslation/svelte-extractor@0.1.0-samsara.8
  - @generaltranslation/vue-extractor@0.1.27-samsara.0
  - @generaltranslation/python-extractor@0.2.68-samsara.0
  - @generaltranslation/supported-locales@2.1.49-samsara.0

## 3.0.0-samsara.7

### Patch Changes

- Updated dependencies [6440bd1]
- Updated dependencies [930e443]
- Updated dependencies [8dde4bb]
- Updated dependencies [84d0104]
- Updated dependencies [ada6894]
  - @generaltranslation/format@1.0.0-samsara.6
  - generaltranslation@10.0.0-samsara.6
  - @generaltranslation/icu@0.2.0-samsara.4
  - @generaltranslation/svelte-extractor@0.1.0-samsara.7
  - @generaltranslation/vue-extractor@0.1.26-samsara.3
  - @generaltranslation/python-extractor@0.2.67-samsara.3
  - @generaltranslation/supported-locales@2.1.48-samsara.3

## 3.0.0-samsara.6

### Minor Changes

- 886232a: The data format of a message tree is named `MESSAGE_TREE`. It was `ICU_TREE`, which reads as the ICU parser's syntax tree, the one tree it is not; everything else already calls it a message tree (`MessageTree`, `formatMessageTree`, `messageTreeToIcu`).

  The name is part of what `hashSource` hashes, so every tagged-template message gets a new hash: regenerate the translations of `/unstable` messages. A server that still expects `ICU_TREE` rejects the new name, and the other way round.

### Patch Changes

- Updated dependencies [886232a]
  - generaltranslation@10.0.0-samsara.5
  - @generaltranslation/format@1.0.0-samsara.5
  - @generaltranslation/python-extractor@0.2.67-samsara.2
  - @generaltranslation/supported-locales@2.1.48-samsara.2
  - @generaltranslation/svelte-extractor@0.1.0-samsara.6
  - @generaltranslation/vue-extractor@0.1.26-samsara.2

## 3.0.0-samsara.5

### Minor Changes

- 7ef8d91: Extraction and `$_hash` injection for `/unstable` tagged templates support `time()` and accept any expression for a formatting-context option such as `currency` or `timeZone`. Message options (`style`, `unit`, date and time fields) must still be literals. A message without placeholders, including `msg('Save')`, is one string tree, so its hash changes once.

### Patch Changes

- Updated dependencies [7ef8d91]
- Updated dependencies [7ef8d91]
- Updated dependencies [7ef8d91]
- Updated dependencies [3c013b5]
- Updated dependencies [c7ae5e3]
- Updated dependencies [7ef8d91]
- Updated dependencies [884e499]
- Updated dependencies [a186111]
- Updated dependencies [2eadfe1]
- Updated dependencies [b7fdac5]
  - @generaltranslation/icu@0.2.0-samsara.3
  - @generaltranslation/format@1.0.0-samsara.4
  - generaltranslation@10.0.0-samsara.4
  - @generaltranslation/svelte-extractor@0.1.0-samsara.5
  - @generaltranslation/vue-extractor@0.1.26-samsara.1
  - @generaltranslation/python-extractor@0.2.67-samsara.1
  - @generaltranslation/supported-locales@2.1.48-samsara.1

## 3.0.0-samsara.4

### Patch Changes

- cf23e00: From `main` (gt 2.27.1–2.27.2): `gt init` detects Expo and React Native apps and stops before changing anything, with a link to the React Native quickstart (#2637); it ends with one `Done!` and numbered next steps for your framework, also listed in the `--json` result's `nextSteps` (#2639), and links to your framework's quickstart (#2640). `gt translate` points to the dashboard when the project ID is missing and leads sign-in failures with the `gt login` fix (#2643). Translation failures show the server's reason, including insufficient credits, in CLI errors and the summary, and inline catalogs show readable names instead of the internal template filename (#2662).
- Updated dependencies [cf23e00]
  - generaltranslation@10.0.0-samsara.3
  - @generaltranslation/python-extractor@0.2.67-samsara.0
  - @generaltranslation/supported-locales@2.1.48-samsara.0
  - @generaltranslation/svelte-extractor@0.1.0-samsara.4
  - @generaltranslation/vue-extractor@0.1.26-samsara.0

## 3.0.0-samsara.3

### Patch Changes

- Updated dependencies [b2aaf5e]
  - @generaltranslation/icu@0.2.0-samsara.2
  - generaltranslation@10.0.0-samsara.2
  - @generaltranslation/format@1.0.0-samsara.3
  - @generaltranslation/svelte-extractor@0.1.0-samsara.3
  - @generaltranslation/python-extractor@0.2.65-samsara.1
  - @generaltranslation/supported-locales@2.1.46-samsara.1
  - @generaltranslation/vue-extractor@0.1.24-samsara.1

## 3.0.0-samsara.2

### Major Changes

- b32ce03: Next.js and gt-node read credentials only from `GT_PROJECT_ID` and `GT_API_KEY`. In development, `GT_API_KEY` is also the hot-reload key.
  - gt-next no longer reads `NEXT_PUBLIC_GT_PROJECT_ID` or `NEXT_PUBLIC_GT_DEV_API_KEY`. Rename them to `GT_PROJECT_ID` and `GT_API_KEY`, or rerun `npx gt init`.
  - gt-node no longer reads `GT_DEV_API_KEY`. Rename it to `GT_API_KEY`. Passing `devApiKey` to `initializeGT()` still works.
  - `gt init` saves `GT_PROJECT_ID` and `GT_API_KEY` for every framework without a client env prefix, and no longer accepts a `NEXT_PUBLIC_GT_DEV_API_KEY` or `NEXT_PUBLIC_GT_PROJECT_ID` as existing Next.js credentials. Frameworks with a client env prefix, such as Vite, still use `<PREFIX>GT_DEV_API_KEY` for now.

### Minor Changes

- 22b6915: The CLI extracts tagged-template messages written with the unstable API (`t`, `useGT()`, and `getGT()` imported from an `/unstable` entry such as `gt-react/unstable` or `gt-i18n/unstable`) as message trees. It supports `` t`...` `` and `` t({ context, maxChars, requiresReview })`...` ``, bare values as anonymous variables, `${{ name }}` variables, the `plural`, `selectordinal`, `select`, `number`, `date`, `part`, and `derive` helpers, and `n` for the plural count. It reads `derive()` variants and whether a bare value, or a helper value passed without a name, is a plain value from TypeScript types, using the project's `typescript` package (an optional peer dependency; TypeScript 6 and earlier, or 7.1 and later, since 7.0 has no compiler API) and the nearest tsconfig that includes the file; a `derive()` argument must be typed as a string literal or a union of them. A `Date` is a plain value only as a helper's value, as in `date(due)`; a bare `Date` is skipped, since it needs `date()` to be formatted. Without `strictNullChecks`, TypeScript hides `undefined`, which `derive()` renders as no text, so the empty variant is extracted too. A branch template literal with values that is not `part`...``skips the message, since the runtime would render the values as text. It hashes each tree with`hashSource`and uploads it as an`ICU_TREE` entry in the GTJSON file. A message that cannot be analyzed statically is skipped with a warning. Imports from the unstable entries no longer reach the legacy string and JSX extractors.

  `Updates`, now derived from `ContentByFormat`, and `GTJsonFormatMetadata` accept `ICU_TREE` message tree entries.

- 040ea63: From `main` (gt 2.27.0): `gt --version`, `gt -V`, and `gt -v` print the CLI version instead of failing with "unknown option" (#2600). `gt api-key create --org-id <orgId>` creates an organization API key with your `gt login` session, even when an API key is configured, and `--permission` accepts organization permissions such as `org:context:read`; passing one without `--org-id` fails before any request (#2604).
- 07209de: The CLI extracts deferred `msg` messages imported from an `/unstable` entry as message trees. `` msg`...` `` and `` msg({ context, maxChars, requiresReview })`...` `` are extracted like `t`, including aliases, configured tags, and `derive()` variants. `msg('Save')`, or a template literal without values, uploads the literal text as the tree `['Save']`; any other `msg()` argument is skipped with a warning. Calls to the `m` function from `useMessages()` / `getMessages()` are not extracted. The compiler injects `$_hash` into static `` msg`...` `` templates, as it does for `t`.

### Patch Changes

- f3ed76d: Inject compile-time `$_hash` values into statically analyzable `/unstable` tagged templates (`t`, `useGT()`, `getGT()`), so the runtime skips hashing them. Templates using `derive()` or other non-static values are left for the runtime to hash. The list of unstable import sources now lives in `generaltranslation/internal`.
- 4b6ea22: Message trees are a data format: `DataFormat` adds `'ICU_TREE'`, and `ContentByFormat` and `ContentFor` in `@generaltranslation/format/types` map each data format to its content, and `Content` covers every data format, message trees included. `hashSource` in `generaltranslation/id` hashes a message tree passed with `dataFormat: 'ICU_TREE'` like any other source, with its `context`, `maxChars` and `requiresReview`; object key order is ignored, and the format in the hashed data keeps tree keys apart from string and JSX keys. The API contract and runtime translation accept `ICU_TREE`.
- 726168a: Move the ICU string parser to `@generaltranslation/icu/parser`. The root entry no longer exports `parse`, `formatMessage`, `printAST`, the syntax-tree types, `TYPE`, or `SKELETON_TYPE`; import them from `@generaltranslation/icu/parser` instead. `formatMessage` now parses to a message tree and formats it exactly like `formatMessageTree`, with the same types. This changes how plain values render in ICU strings, including through `formatMessage` in `@generaltranslation/format` and `generaltranslation` and the string API built on them: they format like a template literal, so `true` is `'true'`, `false` is `'false'`, and bigints and Dates in a plain `{value}` are text (`null` and `undefined` stay empty). Previously intl-messageformat's rules kept `true`, bigints and Dates as parts, which the string API joined with commas, as in `'before ,true, after'`.

  The root entry now ships without the parser and works with message trees, a compact JSON form of a message where text is a string, `#` is `0`, and each placeholder is a tuple such as `['count', 'plural', { one: [0, ' file'], other: [0, ' files'] }]`. It adds `formatMessageTree` for formatting them (plain values, Dates included, format as text, like a template literal, so the result is typed `string` unless a value is rich, such as a React element or a tag formatter's result), and `validateMessageTree` and `isMessageTree` for checking untrusted trees against the `MessageTree` type. The new `@generaltranslation/icu/internal` entry, shared by General Translation packages and not a public API, holds `buildMessageTree` for building canonical trees from template parts (template text is always literal, including `#`; a `pound` hole is the plural count) and `findConflictingFormat` for finding a variable with two formats ICU spells the same way, which a translation cannot tell apart. The new `@generaltranslation/icu/convert` entry converts ICU strings to message trees with `icuToMessageTree` and prints trees as ICU with `messageTreeToIcu`; printing writes Intl options as an ICU skeleton such as `::currency/USD` (or the named `percent` style) that `icuToMessageTree` reads back as the same format, so every ICU string it reads prints back, leaves out tree-only options with no ICU spelling (such as `timeZone`), and `icuToMessageTree(icu, { source })` restores those from the tree the string was printed from.

- f3c2c34: Fix `next build` failing right after `gt init`. For Next.js (App Router and Pages Router), `gt init` now saves `GT_PROJECT_ID` and `GT_API_KEY` to `.env.local` instead of `NEXT_PUBLIC_` variables, so one key works in development and production. gt-next no longer fails production builds when a development key is present, and no longer reads `GT_DEV_API_KEY`. `NEXT_PUBLIC_GT_PROJECT_ID` and `NEXT_PUBLIC_GT_DEV_API_KEY` still work, and the `GT_*` names take precedence.
  - During `next dev`, `withGTConfig` exposes `GT_PROJECT_ID` and `GT_API_KEY` to client code for hot reload, so whatever key `GT_API_KEY` holds reaches the browser in development. Production builds never include it. To keep the key out of the browser in development, set `runtimeUrl: ''` in `withGTConfig`, which turns off runtime translation.
  - With `GT_API_KEY` in `.env.local`, a local `next build` or `next start` now uses it for runtime translation, the same as a production deployment with `GT_API_KEY` set.
  - The `gt` CLI prefers your login over a `GT_API_KEY` that comes from an env file, because that key is the app's runtime key. A `GT_API_KEY` set in the shell or CI still takes precedence.

- Updated dependencies [22b6915]
- Updated dependencies [f3ed76d]
- Updated dependencies [4b6ea22]
- Updated dependencies [cc73381]
- Updated dependencies [726168a]
- Updated dependencies [040ea63]
  - generaltranslation@10.0.0-samsara.1
  - @generaltranslation/format@1.0.0-samsara.2
  - @generaltranslation/icu@0.2.0-samsara.1
  - @generaltranslation/python-extractor@0.2.65-samsara.0
  - @generaltranslation/supported-locales@2.1.46-samsara.0
  - @generaltranslation/svelte-extractor@0.1.0-samsara.2
  - @generaltranslation/vue-extractor@0.1.24-samsara.0

## 3.0.0-samsara.1

### Patch Changes

- Updated dependencies [12666a6]
  - @generaltranslation/svelte-extractor@0.1.0-samsara.1

## 3.0.0-samsara.0

### Major Changes

- bb107a8: Replace wildcard `exports` with an explicit list. Undocumented deep imports such as `gt/console/logging`, available through gt 2.x, are no longer importable.

### Minor Changes

- 469b2e2: feat: detect gt-svelte projects and extract `<T>` and string calls from `.svelte` files
- 00227d1: `gt init` sets up TanStack Start apps with the `gtTanstackStart()` Vite plugin and `setupRouterGTIntegration({ router })` instead of editing `src/start.ts`, adding a root route loader and `<GTProvider>`, and generating a `loadTranslations` file. It sets the root route's `<html lang>` to `useLocale()`. In SPA mode, it asks you to move UI out of the root route so the prerendered shell stays blank until the visitor's translations load. The new setup requires gt-tanstack-start 12; with an older version installed, `gt init` leaves the app's source unchanged and asks you to upgrade.

### Patch Changes

- bb107a8: Fix published type declarations that failed to resolve, or resolved to CommonJS types, under `moduleResolution` `node16` or `nodenext`.
- de29049: Keep the trailing newline of JSON files the CLI rewrites in place, such as `redirects.json`, `docs.json`, `gt.config.json`, and `package.json`, and end JSON files the CLI generates, such as `gt-lock.json`, with a newline
- e6dac30: `gt init --locadex` now returns you to the dashboard after you connect GitHub, instead of a page that doesn't exist.
- Updated dependencies [da7af80]
- Updated dependencies [bb107a8]
- Updated dependencies [bb107a8]
- Updated dependencies [002f579]
- Updated dependencies [8673283]
  - generaltranslation@10.0.0-samsara.0
  - @generaltranslation/format@1.0.0-samsara.1
  - @generaltranslation/python-extractor@0.2.64-samsara.0
  - @generaltranslation/vue-extractor@0.1.23-samsara.0
  - @generaltranslation/svelte-extractor@0.1.0-samsara.0
  - @generaltranslation/supported-locales@2.1.45-samsara.0

## 2.29.0

### Minor Changes

- [#3145](https://github.com/generaltranslation/gt/pull/3145) [`bca6cde`](https://github.com/generaltranslation/gt/commit/bca6cde376fd8b27df9f97d19c6c79a31548dcd0) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - `experimentalLocalizeStaticUrls` now points image references in translated md/mdx files at the translated image. A root-relative URL of an image configured under an image `files` key is rewritten to the locale's translated file when that file exists, and left on the source image otherwise.

## 2.28.8

### Patch Changes

- Updated dependencies [[`1629092`](https://github.com/generaltranslation/gt/commit/16290925bb73460be5c05cfb5a7ba79d9b6eb60f)]:
  - @generaltranslation/format@0.1.13
  - @generaltranslation/python-extractor@0.2.70
  - generaltranslation@9.5.15
  - @generaltranslation/vue-extractor@0.1.29
  - @generaltranslation/supported-locales@2.1.51

## 2.28.7

### Patch Changes

- [#3129](https://github.com/generaltranslation/gt/pull/3129) [`b7547d9`](https://github.com/generaltranslation/gt/commit/b7547d9b175143c0431fa575022d390827cb46db) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add PNG, JPEG, WebP, TIFF, BMP, AVIF and HEIC images as supported file types, uploaded as bytes and translated by the image translation agent

- Updated dependencies [[`a812817`](https://github.com/generaltranslation/gt/commit/a81281746b2624c95c685a40bfc0ec0297f2b0b7), [`b7547d9`](https://github.com/generaltranslation/gt/commit/b7547d9b175143c0431fa575022d390827cb46db)]:
  - @generaltranslation/format@0.1.12
  - generaltranslation@9.5.14
  - @generaltranslation/vue-extractor@0.1.28
  - @generaltranslation/python-extractor@0.2.69
  - @generaltranslation/supported-locales@2.1.50

## 2.28.6

### Patch Changes

- [#3112](https://github.com/generaltranslation/gt/pull/3112) [`ced9ba5`](https://github.com/generaltranslation/gt/commit/ced9ba5584abbc578377862b8dce9cc157339cef) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - perf(cli): the inline content scan behind `gt validate` and `gt translate` is faster on large projects. It no longer parses files whose text names no General Translation package and never uses the global `t` tag, nor runs its full traversal on files that turn out to import none, and projects of 2,000 files or more are scanned in up to 4 worker threads unless `enableAutoJsxInjection` or `includeSourceCodeContext` is on. On a 28,000-file Next.js app the scan went from about 30 s to about 6 s with identical output. Set `GT_SCAN_THREADS=0` to scan in the main thread, or to a number to choose the thread count. A skipped file that fails to parse no longer logs a parse error. An error found more than once in a scan is reported once.

- [#3112](https://github.com/generaltranslation/gt/pull/3112) [`ced9ba5`](https://github.com/generaltranslation/gt/commit/ced9ba5584abbc578377862b8dce9cc157339cef) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - fix(cli): a helper function that receives a translation function is now scanned once per kind of hook that calls it. Previously, when the same helper was called with the functions of both `useGT` and `useMessages`, only the first caller scanned was extracted, so the result depended on file order.

- [#2814](https://github.com/generaltranslation/gt/pull/2814) [`4efec79`](https://github.com/generaltranslation/gt/commit/4efec7904694cdb7fa985d4d89c1a4ba2d55b328) Thanks [@Goldloli](https://github.com/Goldloli)! - fix(cli): `gt translate` honors the `dictionary` key from gt.config.json. The translate aggregation previously used only the `--dictionary` flag and otherwise auto-detected `dictionary.{js,json,ts}` in `./` and `./src`, while `gt validate` already read the configured path, so the two commands disagreed. The resolution order is now flag > config > auto-detect, matching `gt validate`.

## 2.28.5

### Patch Changes

- [#2987](https://github.com/generaltranslation/gt/pull/2987) [`5cc2d0e`](https://github.com/generaltranslation/gt/commit/5cc2d0e20aeae715c460edafdfa2514ae1ce4ec0) Thanks [@Goldloli](https://github.com/Goldloli)! - Resolve the current branch before reading `gt-lock.json` in `gt save-local`, so the `files.gt` template is looked up and published under the branch the files belong to. Also warn, and avoid reporting a clean success, when a locale whose recorded hash already differs cannot be compared because the server has no copy of the version in the lockfile.

## 2.28.4

### Patch Changes

- Updated dependencies [[`622199e`](https://github.com/generaltranslation/gt/commit/622199edeb5376a4667ef544f44dba1a7096ae0b)]:
  - @generaltranslation/format@0.1.11
  - generaltranslation@9.5.13
  - @generaltranslation/vue-extractor@0.1.27
  - @generaltranslation/python-extractor@0.2.68
  - @generaltranslation/supported-locales@2.1.49

## 2.28.3

### Patch Changes

- [#2824](https://github.com/generaltranslation/gt/pull/2824) [`903fb03`](https://github.com/generaltranslation/gt/commit/903fb0384f1a13778e769cd9b5bd60142b7c398f) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - fix(cli): scan only declared workspaces in the monorepo version check

## 2.28.2

### Patch Changes

- Updated dependencies [[`7aae545`](https://github.com/generaltranslation/gt/commit/7aae545bd9e65148b8cbf98a4df3ce750ab1cdbf)]:
  - @generaltranslation/format@0.1.10
  - generaltranslation@9.5.12
  - @generaltranslation/vue-extractor@0.1.26
  - @generaltranslation/python-extractor@0.2.67
  - @generaltranslation/supported-locales@2.1.48

## 2.28.1

### Patch Changes

- [#2707](https://github.com/generaltranslation/gt/pull/2707) [`691493b`](https://github.com/generaltranslation/gt/commit/691493b9f75b10bcafc2fe50e0361a68b76ebd45) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - fix(cli): stop `--save-local` from replacing a Mintlify `docs.json` translation with an empty one when its languages are split into `$ref` files

## 2.28.0

### Minor Changes

- [#2692](https://github.com/generaltranslation/gt/pull/2692) [`2d4868c`](https://github.com/generaltranslation/gt/commit/2d4868c0ca2b2d61931446256b993999cab0284a) Thanks [@JacksonO123](https://github.com/JacksonO123)! - `gt translate`, `gt stage`, `gt upload` and `gt setup` collect the source code context of Paraglide JS messages before reading the files to upload. Set `files.json.parsingFlags.includeSourceCodeContext` to `true` in `gt.config.json` in a project that has `@generaltranslation/paraglide-js` installed; running `paraglide-context` before the CLI is then no longer needed.

### Patch Changes

- [#2642](https://github.com/generaltranslation/gt/pull/2642) [`caea70d`](https://github.com/generaltranslation/gt/commit/caea70d11ba6f7a23d1cc8c14a9e1bec3704c493) Thanks [@eoinest](https://github.com/eoinest)! - `gt init --create-project` now lists the organizations you can use (name and ID) when a noninteractive run needs `--org-id` or gets one you can't access.

- [#2644](https://github.com/generaltranslation/gt/pull/2644) [`a3a9b6a`](https://github.com/generaltranslation/gt/commit/a3a9b6a2705cf155d315bc94dfd29aaf44ae71bb) Thanks [@eoinest](https://github.com/eoinest)! - `gt init --locadex` now returns you to the dashboard after you connect GitHub, instead of a page that doesn't exist.

- [#2645](https://github.com/generaltranslation/gt/pull/2645) [`69738aa`](https://github.com/generaltranslation/gt/commit/69738aa6f8a67aca67a10e3717d942db9f7410ac) Thanks [@eoinest](https://github.com/eoinest)! - `gt init` no longer installs gt-react or reports a finished setup on Next.js Pages Router apps. It leaves the app unchanged, links the Pages Router quickstart as a manual step, and adds `defaultLocale` to `locales` in `gt.config.json` so the quickstart's Next.js `i18n` config builds.

## 2.27.3

### Patch Changes

- [#2661](https://github.com/generaltranslation/gt/pull/2661) [`b3c3647`](https://github.com/generaltranslation/gt/commit/b3c3647239a6c44c3549e722b7001b83624865f8) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Source files over the upload route's inline limit (20MB, or more than a request can carry with their `formatMetadata`) are uploaded straight to storage, content and `formatMetadata` both, and sent by reference, so `gt stage` and `gt translate` no longer fail with 413 on large files or large source-code context. `@generaltranslation/api` adds `createFileUploads`, `putFileUpload`, and `uploadSourceFileReferences`.

- Updated dependencies [[`b3c3647`](https://github.com/generaltranslation/gt/commit/b3c3647239a6c44c3549e722b7001b83624865f8)]:
  - generaltranslation@9.5.11
  - @generaltranslation/python-extractor@0.2.66
  - @generaltranslation/supported-locales@2.1.47
  - @generaltranslation/vue-extractor@0.1.25

## 2.27.2

### Patch Changes

- [#2662](https://github.com/generaltranslation/gt/pull/2662) [`bc88c3f`](https://github.com/generaltranslation/gt/commit/bc88c3f850e75d38e1459ae6ad612c1da0917813) Thanks [@pie575](https://github.com/pie575)! - Show server-provided translation failure reasons, including insufficient credit details, in CLI errors and the translation summary. Display readable inline catalog names instead of the internal template filename.

## 2.27.1

### Patch Changes

- [#2637](https://github.com/generaltranslation/gt/pull/2637) [`c18b328`](https://github.com/generaltranslation/gt/commit/c18b3284c1a7cd9d6e3884a9ed35abfe6ee36b30) Thanks [@eoinest](https://github.com/eoinest)! - `gt init` now detects Expo and React Native apps instead of setting them up as plain React. It stops before changing anything and links the React Native quickstart. Previously it installed `gt-react`, wrote a loader that Metro can't bundle, and saved `REACT_APP_` env names that Expo never loads.

- [#2599](https://github.com/generaltranslation/gt/pull/2599) [`f3c2c34`](https://github.com/generaltranslation/gt/commit/f3c2c343edb5a2e11cc8120513564095fc491979) Thanks [@eoinest](https://github.com/eoinest)! - Fix `next build` failing right after `gt init`. For Next.js (App Router and Pages Router), `gt init` now saves `GT_PROJECT_ID` and `GT_API_KEY` to `.env.local` instead of `NEXT_PUBLIC_` variables, so one key works in development and production. gt-next no longer fails production builds when a development key is present, and no longer reads `GT_DEV_API_KEY`. `NEXT_PUBLIC_GT_PROJECT_ID` and `NEXT_PUBLIC_GT_DEV_API_KEY` still work, and the `GT_*` names take precedence.
  - During `next dev`, `withGTConfig` exposes `GT_PROJECT_ID` and `GT_API_KEY` to client code for hot reload, so whatever key `GT_API_KEY` holds reaches the browser in development. Production builds never include it. To keep the key out of the browser in development, set `runtimeUrl: ''` in `withGTConfig`, which turns off runtime translation.
  - With `GT_API_KEY` in `.env.local`, a local `next build` or `next start` now uses it for runtime translation, the same as a production deployment with `GT_API_KEY` set.
  - The `gt` CLI prefers your login over a `GT_API_KEY` that comes from an env file, because that key is the app's runtime key. A `GT_API_KEY` set in the shell or CI still takes precedence.

- [#2640](https://github.com/generaltranslation/gt/pull/2640) [`b90cb80`](https://github.com/generaltranslation/gt/commit/b90cb8012c05262ce6669d31d67cf62c6a1bcf43) Thanks [@eoinest](https://github.com/eoinest)! - Fix docs links that pointed to retired or missing pages. The `gt init` setup wizard now links to the quickstart for your framework (Next.js App Router, Next.js Pages Router, Vite, or React) instead of a retired tutorial that redirected to the React overview. The links in the generated AI instruction files no longer 404, and the gt-next "No locale could be determined" warning now links to the App Router static site generation guide.

- [#2643](https://github.com/generaltranslation/gt/pull/2643) [`7fbf1fa`](https://github.com/generaltranslation/gt/commit/7fbf1fa6955150868eec6bcf085005d4cbe0c78e) Thanks [@eoinest](https://github.com/eoinest)! - Make `gt translate` failures easier to act on. The no-project-ID error now points to the dashboard to find or create a project, and sign-in failures lead with the `gt login` fix instead of a generic send error.

- [#2639](https://github.com/generaltranslation/gt/pull/2639) [`69e313d`](https://github.com/generaltranslation/gt/commit/69e313d1f508a850012f6163327f2a139fd4c86e) Thanks [@eoinest](https://github.com/eoinest)! - `gt init` now ends with a single `Done!` followed by numbered next steps for your framework: wrap content in `<T>` or use `useGT()`, add `<LocaleSelector />`, run `npx gt translate`, and start the dev server. It states that setup did not mark any content for translation, and the `--json` result lists the same steps in a new `nextSteps` field. The Next.js App Router spinner and completed step now say they add `GTProvider` instead of claiming to wrap content in `<T>`.

- Updated dependencies [[`e1c64a3`](https://github.com/generaltranslation/gt/commit/e1c64a3c27c7a05ffeb81eb2d04ace795d0c3ab5)]:
  - generaltranslation@9.5.10
  - @generaltranslation/python-extractor@0.2.65
  - @generaltranslation/supported-locales@2.1.46
  - @generaltranslation/vue-extractor@0.1.24

## 2.27.0

### Minor Changes

- [#2604](https://github.com/generaltranslation/gt/pull/2604) [`c460193`](https://github.com/generaltranslation/gt/commit/c46019337dda8440a7174d783ad94a0f9b15f79a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `--org-id <orgId>` to `gt api-key create` to create an organization API key instead of a project key. It always uses your `gt login` session, even when an API key is configured, because API keys cannot create organization keys. `--permission` now also accepts organization permissions such as `org:context:read`, `org:projects:create`, and `project:api_keys:write`; passing one without `--org-id` fails before any request. Project keys are unchanged.

  The SDK adds `createOrgApiKey` and the `OrgApiKeyPermission` enum, and the shared API adapter adds `createOrgApiKey`.

### Patch Changes

- Updated dependencies [[`c460193`](https://github.com/generaltranslation/gt/commit/c46019337dda8440a7174d783ad94a0f9b15f79a)]:
  - generaltranslation@9.5.9
  - @generaltranslation/python-extractor@0.2.64
  - @generaltranslation/supported-locales@2.1.45
  - @generaltranslation/vue-extractor@0.1.23

## 2.26.12

### Patch Changes

- [#2600](https://github.com/generaltranslation/gt/pull/2600) [`ae3fac1`](https://github.com/generaltranslation/gt/commit/ae3fac17d59ff74c5a0c5886fcdd1f671e59746a) Thanks [@eoinest](https://github.com/eoinest)! - `gt --version`, `gt -V`, and `gt -v` now print the CLI version instead of failing with "unknown option".

## 2.26.11

### Patch Changes

- [#2532](https://github.com/generaltranslation/gt/pull/2532) [`de29049`](https://github.com/generaltranslation/gt/commit/de29049fa16e7c4f60c4cf2baf1a83def5168479) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Keep the trailing newline of JSON files the CLI rewrites in place, such as `redirects.json`, `docs.json`, `gt.config.json`, and `package.json`, and end JSON files the CLI generates, such as `gt-lock.json`, with a newline

## 2.26.10

### Patch Changes

- [#2526](https://github.com/generaltranslation/gt/pull/2526) [`9e9b6d8`](https://github.com/generaltranslation/gt/commit/9e9b6d866cae109f7ec13f5b1d1182ccfb87d947) Thanks [@brian-lou](https://github.com/brian-lou)! - Add `GT_LOG_FORMAT=agent`, which prints plain `[time] LEVEL: msg` lines, and use it by default in CI or when stdout is not a TTY. Set `GT_LOG_FORMAT=default` to keep the interactive output. The ASCII banner no longer prints when `GT_LOG_FORMAT` is `json` or `agent`.

## 2.26.9

### Patch Changes

- [#2525](https://github.com/generaltranslation/gt/pull/2525) [`aee1350`](https://github.com/generaltranslation/gt/commit/aee135077ebef9d98378b68d5898df548d83f137) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Limit how many files postprocessing reads and writes at once so large docs projects no longer fail with `EMFILE: too many open files`

- Updated dependencies []:
  - generaltranslation@9.5.8
  - @generaltranslation/python-extractor@0.2.63
  - @generaltranslation/supported-locales@2.1.44
  - @generaltranslation/vue-extractor@0.1.22

## 2.26.8

### Patch Changes

- [#2522](https://github.com/generaltranslation/gt/pull/2522) [`a0ba4ab`](https://github.com/generaltranslation/gt/commit/a0ba4aba791a99026b2900991fa6608c3cf1bd93) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - `gt download` performs same postprocessing as `gt translate`

## 2.26.7

### Patch Changes

- [#2516](https://github.com/generaltranslation/gt/pull/2516) [`4fee937`](https://github.com/generaltranslation/gt/commit/4fee937e7c8645f8c05a7d4ef82867e2776648da) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt api` now ends a non-2xx response body with a newline so the HTTP error message on stderr starts on its own line.

- [#2515](https://github.com/generaltranslation/gt/pull/2515) [`e5bc047`](https://github.com/generaltranslation/gt/commit/e5bc04712794f7c9d08e83ad7b0e22cd38a853ce) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt upload` now skips unparsable JSON and YAML translation files with a warning, as it already does for source files, instead of sending them and losing the whole translation batch.

- [#2514](https://github.com/generaltranslation/gt/pull/2514) [`e2aee57`](https://github.com/generaltranslation/gt/commit/e2aee57260df269e77b7082ae2b428c2ec9076bb) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt upload` now uploads translations to the resolved branch (for example, `--branch <name>`) instead of the project's default branch.

## 2.26.7-samsara.0

### Patch Changes

- Updated dependencies [0604209]
  - @generaltranslation/icu@0.1.3-samsara.0
  - gt-remark@1.0.13-samsara.0
  - generaltranslation@9.5.8-samsara.0
  - @generaltranslation/format@0.1.10-samsara.0
  - @generaltranslation/python-extractor@0.2.63-samsara.0
  - @generaltranslation/supported-locales@2.1.44-samsara.0
  - @generaltranslation/vue-extractor@0.1.22-samsara.0

## 2.26.6

### Patch Changes

- [#2461](https://github.com/generaltranslation/gt/pull/2461) [`81cc726`](https://github.com/generaltranslation/gt/commit/81cc7269baa6a5acf476eeeaccf40bbecf0eeb61) Thanks [@kevinwu98](https://github.com/kevinwu98)! - `gt init` now links React Router and Shopify Hydrogen apps to the React Router quickstart instead of the generic React quickstart.

## 2.26.5

### Patch Changes

- Updated dependencies [[`c220f39`](https://github.com/generaltranslation/gt/commit/c220f39182a61be3d8139bfe18c5bced0f2956dc)]:
  - generaltranslation@9.5.7
  - @generaltranslation/python-extractor@0.2.62
  - @generaltranslation/supported-locales@2.1.43
  - @generaltranslation/vue-extractor@0.1.21

## 2.26.4

### Patch Changes

- [#2452](https://github.com/generaltranslation/gt/pull/2452) [`aafa001`](https://github.com/generaltranslation/gt/commit/aafa0010d06d13d0c2d4f33a5cd86907037396b8) Thanks [@eoinest](https://github.com/eoinest)! - Number JSX elements after `Branch`/`Plural` children the same way the React runtime does, so extracted and compile-time hashes match the rendered `<T>` content.

## 2.26.3

### Patch Changes

- [#2443](https://github.com/generaltranslation/gt/pull/2443) [`77d1437`](https://github.com/generaltranslation/gt/commit/77d14376ca70fd00c11806d6a721add6481b48cb) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Accept a list for `options.docsUrlPattern`, such as `["/docs/[locale]", "/ai/docs/[locale]"]`, so static URL and Mintlify redirect localization cover docs served from several URL prefixes. Each URL is localized with the longest pattern it matches.

## 2.26.2

### Patch Changes

- [#2437](https://github.com/generaltranslation/gt/pull/2437) [`d7943fe`](https://github.com/generaltranslation/gt/commit/d7943fee01740975387a6e1ff43a71c8ed78b886) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Stop `options.mintlify.localizeRedirects` from adding nested-locale redirects (such as `/docs/ja-jp/fr-ca/...`) when translated pages are orphaned.

## 2.26.1

### Patch Changes

- [#2426](https://github.com/generaltranslation/gt/pull/2426) [`01f8a21`](https://github.com/generaltranslation/gt/commit/01f8a21cd2abdf1945e172e57344b0b98cec8311) Thanks [@brian-lou](https://github.com/brian-lou)! - `GT_API_URL` now sets the API that every command sends requests to, overriding `baseUrl` in gt.config.json, as it already did for `gt auth login`.

## 2.26.0

### Minor Changes

- [#2409](https://github.com/generaltranslation/gt/pull/2409) [`fe2e16a`](https://github.com/generaltranslation/gt/commit/fe2e16a904e0e9287e19be9a212e628fc3fd77fc) Thanks [@kevinwu98](https://github.com/kevinwu98)! - `gt init` now sets up React Router framework apps, including Shopify Hydrogen, with `gt-react`: it writes `app/loadTranslations.ts` and configures an `app/root.tsx` shaped like the create-react-router or Hydrogen starters to load each visitor's locale and translations in the root loader. Other roots get manual steps. SPA mode, pre-rendering, RSC Framework Mode, an `appDirectory` other than `app`, or a `gt-react` older than 11.1.3 stop setup before any change.

### Patch Changes

- [#2404](https://github.com/generaltranslation/gt/pull/2404) [`94ee3b4`](https://github.com/generaltranslation/gt/commit/94ee3b4b895b86db6ae942ec78621a5927d1b2f3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt init` explains a denied development key instead of reporting a generic credentials failure. When `GT_API_KEY` is set, a denied key or project creation explains that setup used that key instead of your sign-in and how to remove it.

- [#2423](https://github.com/generaltranslation/gt/pull/2423) [`98ef8cd`](https://github.com/generaltranslation/gt/commit/98ef8cd8e2fc2af495ecc45e1d126ae862fa4671) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Remove default JSON alphabetization

- [#2411](https://github.com/generaltranslation/gt/pull/2411) [`1e4135b`](https://github.com/generaltranslation/gt/commit/1e4135b754c47c37ec9dcdd7d2cb815f6d9ba2eb) Thanks [@kevinwu98](https://github.com/kevinwu98)! - `gt init` no longer leaves a TanStack Start root route for manual setup when a comment or string mentions `getLocale` or `getTranslationsSnapshot`. Only code that binds or uses those names blocks the automatic edit.

- Updated dependencies [[`fe9f4b8`](https://github.com/generaltranslation/gt/commit/fe9f4b898548b94d7809be18f5e0dd9e80987428)]:
  - generaltranslation@9.5.6
  - @generaltranslation/python-extractor@0.2.61
  - @generaltranslation/supported-locales@2.1.42
  - @generaltranslation/vue-extractor@0.1.20

## 2.25.2

### Patch Changes

- [#2341](https://github.com/generaltranslation/gt/pull/2341) [`60deece`](https://github.com/generaltranslation/gt/commit/60deececd8d1339aef7ef642d0e0f0f0b1d189d7) Thanks [@Kevin-Liu-01](https://github.com/Kevin-Liu-01)! - Restyle the page `gt login` shows in the browser after the loopback callback to match the dashboard's auth plate, centered on the plain ground: the GT mark, a heading with a status glyph, a lede, and a note naming the signed-in account. Nothing loads from the network. A denied request and a failed exchange get their own pages, and both say to run `npx gt login` again, which copies the command when clicked and shows a copy icon beside it that turns into a check for a moment after a copy (the page's one script, allowed by its hash in the Content-Security-Policy); the page calls a request denied only when the exchange read a validated denial, so it agrees with the terminal.

  `gt login` returns to the shell as soon as the browser's callback is answered: a repeated callback request no longer holds a keep-alive socket open for the five second timeout. A browser that abandoned its first navigation while the exchange ran gets the result page on its repeat: `gt login` waits up to five seconds for that repeat, and exits at once when the first page arrived. A caller's AbortSignal now cancels the browser flow's token exchange and account lookup, reported as a cancellation.

- Updated dependencies [[`ebb6c9e`](https://github.com/generaltranslation/gt/commit/ebb6c9efa403b2b6b2ec84521398a05825eb1ff0)]:
  - @generaltranslation/supported-locales@2.1.41
  - generaltranslation@9.5.5
  - @generaltranslation/python-extractor@0.2.60
  - @generaltranslation/vue-extractor@0.1.19

## 2.25.1

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.4
  - @generaltranslation/python-extractor@0.2.59
  - @generaltranslation/supported-locales@2.1.40
  - @generaltranslation/vue-extractor@0.1.18

## 2.25.0

### Minor Changes

- [#2378](https://github.com/generaltranslation/gt/pull/2378) [`df1e47a`](https://github.com/generaltranslation/gt/commit/df1e47a3c8767546f61608c25d6183af96a7da82) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `gt api --list` to print every API operation as `METHOD path operationId summary`, and accept an endpoint with `gt api --spec <endpoint>` to print only the matching operations with schema references resolved, plus the `components` (recursive schemas and security schemes) they still refer to. The endpoint can be an operation ID, a spec path, or a concrete request path such as `/v2/project/info/abc`.

### Patch Changes

- [#2382](https://github.com/generaltranslation/gt/pull/2382) [`64db558`](https://github.com/generaltranslation/gt/commit/64db558404e9124f9f6101262a69346e66e54dca) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add configurable attribute localization to `localizeStaticUrls`

- [#2380](https://github.com/generaltranslation/gt/pull/2380) [`c725b79`](https://github.com/generaltranslation/gt/commit/c725b797bf00e75241306f15b2690a8b467e80b5) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Include GT JSONs in `save-local`

## 2.24.0

### Minor Changes

- [#2350](https://github.com/generaltranslation/gt/pull/2350) [`2856ede`](https://github.com/generaltranslation/gt/commit/2856edeb435795d48ddfae914712ea852a1daf49) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt init` now detects TanStack Start apps and sets them up with `gt-tanstack-start`: it installs the runtime, writes `src/loadTranslations.ts`, adds `gtMiddleware` in `src/start.ts`, calls `initializeGT` in `src/router.tsx`, and wraps the create-start root route in `GTProvider`. Root routes whose component renders a document component from the same file, such as the Fumadocs layout, are configured in that document. Files it does not recognize are left unchanged and reported as manual steps. Vite setup now reports a missing `index.html` instead of crashing, and `gt configure` on Vite apps no longer reports an unchanged `src/loadTranslations.ts` as updated.

### Patch Changes

- [#2376](https://github.com/generaltranslation/gt/pull/2376) [`64f5530`](https://github.com/generaltranslation/gt/commit/64f553012418753076aff2782c876e66ee7da97a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The argument parser now rejects credential flag pairs (`--[no-]dev-credentials` with `--[no-]live-translations`) before setup runs, including matching pairs like `--dev-credentials --live-translations`. Unknown `gt git merge-driver` names and invalid `--timeout` values now get the standard argument error and exit code 1 instead of a custom error or an uncaught exception.

- [#2362](https://github.com/generaltranslation/gt/pull/2362) [`b7c2a15`](https://github.com/generaltranslation/gt/commit/b7c2a154b35ed7348a078d1319ee8b0e90b4669e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt` now bundles dictionary files with `esbuild-wasm` instead of native `esbuild`, so installing `gt` runs no dependency build scripts. With pnpm 11's default `strictDepBuilds`, installing `gt` and running `gt init` no longer fail because esbuild's build script was not approved.

- [#2365](https://github.com/generaltranslation/gt/pull/2365) [`168665b`](https://github.com/generaltranslation/gt/commit/168665bb48f60ba1d68d32137b777e6355f61b64) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt init` and `gt configure` reruns that change nothing no longer rewrite `gt.config.json` or the generated `loadTranslations.js`, and no longer list them as completed steps. When `gt.config.json` does change, it keeps its indentation and trailing newline, and the completed step says whether the file was created or updated. If `--defaults` leaves the development credentials question open, the error now asks for `--dev-credentials` or `--no-dev-credentials` and no longer suggests adding `--defaults`. Passing `--no-dev-credentials` with `--live-translations`, or `--dev-credentials` with `--no-live-translations`, now fails before any change instead of ignoring one of the flags.

- [#2366](https://github.com/generaltranslation/gt/pull/2366) [`d7f8f92`](https://github.com/generaltranslation/gt/commit/d7f8f9284e3afcf530e5cc97d0f6dc1b93c380e4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - When you're signed out, `gt init`'s "set up a project ID and hot-reload key" prompt now says it will sign you in to General Translation, and still defaults to Yes. A stored login that is obsolete or invalid is treated as signed out, so answering Yes signs you in again instead of failing. After creating a development key, setup names the key and the project (name and ID) it was created for; the key itself is never printed.

- [#2361](https://github.com/generaltranslation/gt/pull/2361) [`aa64eb4`](https://github.com/generaltranslation/gt/commit/aa64eb4f5b8bbaac2d995dd76368ea7cad47f92f) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add `options.mintlify.localizeRedirects` to add localized copies of English redirects for pages that `gt translate` renamed or removed in the same run. Existing redirects are left untouched.

- [#2363](https://github.com/generaltranslation/gt/pull/2363) [`cb8ff12`](https://github.com/generaltranslation/gt/commit/cb8ff122716f8878f5b0ef95c908aca7b7a02090) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt init` now detects the package manager when run inside a workspace member (for example `apps/web` in a pnpm, npm, yarn or bun workspace) by reading the nearest lockfile, `packageManager` or `devEngines` field up to the git root, instead of asking you to pick one. Detection now uses `package-manager-detector`.

- Updated dependencies [[`b7c2a15`](https://github.com/generaltranslation/gt/commit/b7c2a154b35ed7348a078d1319ee8b0e90b4669e)]:
  - @generaltranslation/python-extractor@0.2.58

## 2.23.2

### Patch Changes

- Updated dependencies [[`f9fc280`](https://github.com/generaltranslation/gt/commit/f9fc28057c4352c367406ff4418dd7b75b5111fd)]:
  - @generaltranslation/supported-locales@2.1.39

## 2.23.1

### Patch Changes

- [#2349](https://github.com/generaltranslation/gt/pull/2349) [`24db902`](https://github.com/generaltranslation/gt/commit/24db9022171bb47160545d94691ba528d93a08f3) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add .NET resource files (`.resx`, and `.resw` with the same schema) as a supported file type, uploaded verbatim under the `RESX` format

- Updated dependencies [[`24db902`](https://github.com/generaltranslation/gt/commit/24db9022171bb47160545d94691ba528d93a08f3)]:
  - generaltranslation@9.5.3
  - @generaltranslation/python-extractor@0.2.57
  - @generaltranslation/supported-locales@2.1.38
  - @generaltranslation/vue-extractor@0.1.17

## 2.23.0

### Minor Changes

- [#2338](https://github.com/generaltranslation/gt/pull/2338) [`680c595`](https://github.com/generaltranslation/gt/commit/680c5951efb93177f7c87e8df6809d7a624a3268) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt init` and `gt configure` accept a flag for every setup question, so scripts and agents can run the same onboarding as the interactive wizard. Flags prefill answers; interactive runs only ask what is left, and `--no-interactive` (automatic without a terminal) lists missing options before changing anything. `--defaults` accepts the recommended local choices without creating projects or keys, `--json` writes sign-in, handoff and result events to stdout, and noninteractive sign-in uses a device code. Setup validates the configuration it is about to write, signs in only when it creates a project or key (before changing files), replaces the configured locale list and file formats with explicit selections, keeps an explicit CDN choice on reruns, stops on an invalid `gt.config.json`, and reports completed steps when a later step fails. Argument errors under `--json` also produce a JSON result.

  Reruns that change `--translations-dir` update a generated Vite loader, or report a manual update for a custom loader (or when `gt init` skips the React setup), and match the framework-specific project ID to its development key. Setup now runs in a standalone app whose `pnpm-workspace.yaml` lists only the app itself, while still stopping at monorepo roots. Organization discovery is treated as access, not guaranteed project-creation permission, and denied creation reports how to obtain the required permission. Device sign-in no longer repeats the code when it is included in the URL.

  Package-manager selection honors `--package-manager`, then `package.json#packageManager`, then an unambiguous lockfile, asking only when detection fails. Explicit overrides and separate projects no longer inherit an earlier process-wide selection. Next.js App Router setup writes and recognizes `NEXT_PUBLIC_GT_PROJECT_ID` and `NEXT_PUBLIC_GT_DEV_API_KEY` so development translation works in both server and client components without a tooling `GT_API_KEY`. Development keys must be omitted from production builds.

  The CLI no longer reads `src/gt.config.json`. Move it to the project root, or pass `--config src/gt.config.json`. The monorepo version check and `gt login` now read the config given with `--config`.

### Patch Changes

- [#2352](https://github.com/generaltranslation/gt/pull/2352) [`d76457e`](https://github.com/generaltranslation/gt/commit/d76457e4d9fc055cab9b46a35c50968b6093e956) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - When `gt configure --storage cdn` leaves more than one `loadTranslations` file in a Next.js app, the manual action now names all of them. gt-next falls back to the next file when one is deleted, so deleting only the first one kept translations loading locally.

- [#2344](https://github.com/generaltranslation/gt/pull/2344) [`1c6abfb`](https://github.com/generaltranslation/gt/commit/1c6abfb87494e66fc1ea87989040bd2b1ef8edf6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Replace the custom Ink prompt UI with Clack, preserving searchable locale selection, custom aliases, defaults and cancellation. Keep an unmatched single-locale search open until a valid option is selected, focus the best match as the search changes, accept suggested text defaults on Enter, and remove the CLI's Ink/React rendering dependencies.

- [#2353](https://github.com/generaltranslation/gt/pull/2353) [`458398d`](https://github.com/generaltranslation/gt/commit/458398de6b89cb7124a838581cc5660aac25574b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Read listed projects and organizations from the `items` field that the API now returns, so `gt init` can list them again.

- [#2345](https://github.com/generaltranslation/gt/pull/2345) [`80cb896`](https://github.com/generaltranslation/gt/commit/80cb896a3cc032456dcbf491a7dea5fe290b12c2) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Make setup config updates replace selected locales, preserve unrelated fields, and fail instead of overwriting invalid config. Check credential-file content before changing ignore rules. Refresh translation loaders matching the previous config only after setup's prompts finish. Preserve custom code (including static import-path edits) and loaders of unknown ownership with manual-review guidance, recreate missing locale files on unchanged-loader reruns, and propagate file-write failures. Vite setup preserves app-owned bootstraps, including namespace imports and entries its parser cannot read, for manual review and supports default or named custom loader exports instead of generating broken imports. Setup no longer creates an empty translation file for the default locale.

- Updated dependencies [[`458398d`](https://github.com/generaltranslation/gt/commit/458398de6b89cb7124a838581cc5660aac25574b)]:
  - generaltranslation@9.5.2
  - @generaltranslation/python-extractor@0.2.56
  - @generaltranslation/supported-locales@2.1.37
  - @generaltranslation/vue-extractor@0.1.16

## 2.22.4

### Patch Changes

- [#2347](https://github.com/generaltranslation/gt/pull/2347) [`f3f7051`](https://github.com/generaltranslation/gt/commit/f3f7051c0e27ae4b6521805e610164c2a768d168) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Skip localizing root index paths when file doesn't exist

## 2.22.3

### Patch Changes

- Updated dependencies [[`226a4c4`](https://github.com/generaltranslation/gt/commit/226a4c406db415a299c9ce909fc6068642d7a705)]:
  - @generaltranslation/supported-locales@2.1.36

## 2.22.2

### Patch Changes

- [#2340](https://github.com/generaltranslation/gt/pull/2340) [`5d75eb4`](https://github.com/generaltranslation/gt/commit/5d75eb475a9e36a61845f0368566a9d40466251c) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add SubRip (`.srt`) subtitle files as a supported file type, uploaded verbatim under the `SRT` format

- Updated dependencies [[`5d75eb4`](https://github.com/generaltranslation/gt/commit/5d75eb475a9e36a61845f0368566a9d40466251c)]:
  - generaltranslation@9.5.1
  - @generaltranslation/python-extractor@0.2.55
  - @generaltranslation/supported-locales@2.1.35
  - @generaltranslation/vue-extractor@0.1.15

## 2.22.1

### Patch Changes

- [#2337](https://github.com/generaltranslation/gt/pull/2337) [`61c78cc`](https://github.com/generaltranslation/gt/commit/61c78ccf818f801ed8aa87ee3901b583c7c101e0) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Skip untranslated file paths when localizing static URLs in postprocessing

- [#2334](https://github.com/generaltranslation/gt/pull/2334) [`a9d5143`](https://github.com/generaltranslation/gt/commit/a9d51435cdfb05a98253838aa78ffbfa2703fa16) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Automatically use device-code login in SSH sessions and display the verification URL on its own line. Clarify login prompts and show browser success or failure only after authentication and credential storage complete.

## 2.22.0

### Minor Changes

- [#2205](https://github.com/generaltranslation/gt/pull/2205) [`5382de5`](https://github.com/generaltranslation/gt/commit/5382de503a626beb394e01cad92882b78c2a0aa8) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `gt api-key create --name <name> --permission <permissions...>`. It creates an API key for the configured project (`--project-id`, `gt.config.json`, or `GT_PROJECT_ID`) as the signed-in user or with an explicit `--api-key`/`GT_API_KEY`, and prints the new key to stdout exactly once while all other output (project ID, warnings, errors) goes to stderr, so `gt api-key create ... > key.txt` captures only the key; it never writes `.env` files. Both the name and at least one permission are required, permissions must be from the project API key permission set (for example `project:translations:generate`), and the server grants the requested set all-or-nothing.

  Remove `gt auth`, which opened the dashboard wizard to save a project ID and development key to `.env.local`. Use `gt init` for that instead: it signs you in, picks or creates the project, and saves the same variables without the browser wizard. The CLI no longer calls the deprecated wizard session routes; `gt api` can still reach every route.

- [#2205](https://github.com/generaltranslation/gt/pull/2205) [`87fa5b1`](https://github.com/generaltranslation/gt/commit/87fa5b17cc2dcd265bc96ab77259e4bc4a6c987f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt auth` and the `gt init` wizard no longer ask for a key type; `-t/--key-type` is removed. There is one kind of project API key, and its permissions are checked by the server. The wizard now saves only the project ID and the framework-prefixed `GT_DEV_API_KEY` that enables hot reload and runtime translation in development; it no longer writes `GT_API_KEY`, which belongs in your hosting environment (production runtime translation) or CI secrets, and both commands print that guidance. `gt init` signs you in (`gt login`) first when no API key is configured, so the CLI translates as you. On the `GT` and `GTRuntime` constructors, `devApiKey` is deprecated in favor of `apiKey`.

- [#2205](https://github.com/generaltranslation/gt/pull/2205) [`c734b08`](https://github.com/generaltranslation/gt/commit/c734b084f0a50d1b2787c86ec790403f88803650) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `gt login`, `gt logout`, and `gt whoami`. Login uses openid-client with the seeded public `gt-cli` client, S256 PKCE and a loopback callback against the General Translation dashboard. When `--no-browser` is set or the loopback listener cannot bind, login uses device authorization with a displayed verification code. Device polling and retries follow openid-client policy (not blanket network/all-5xx retries). Signed identity tokens are validated before saving per-server credentials in `$XDG_STATE_HOME/gt/credentials.json` (default `~/.local/state/gt/credentials.json`, 0600); refresh preserves the validated account identity. Obsolete pre-release logins require `gt login` again without resetting other servers' entries. Login requests a token for the project's configured `baseUrl` (`GT_API_URL` overrides), records that resource with the credentials, and the CLI refuses to send a login issued for a different API instead of letting the server reject it. The API client and core request path accept a refreshable user-token provider, used only when no API key is configured — an explicit API key always wins. The former development-key rejection is gone; every `gtx-` key is just a key with its own permissions.

- [#2205](https://github.com/generaltranslation/gt/pull/2205) [`052d499`](https://github.com/generaltranslation/gt/commit/052d499556f3dcf7c6801d2ba91399783608e70b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt init` sets up development credentials without the dashboard wizard. After signing in (or with an explicit `GT_API_KEY`), it lists the projects you can access and lets you pick one, or creates a new project in an organization where you can create projects. It then mints a development key limited to `project:translations:generate` and saves the project ID and that key to `.env.local` under the names your framework expects (for example `NEXT_PUBLIC_`, `VITE_`, `GATSBY_`, `REACT_APP_`, `REDWOOD_ENV_`). Existing `.env.local` lines, comments, and any `GT_API_KEY` are preserved; rerunning replaces only those two variables. A project ID already in `gt.config.json` or the environment is used directly, and setup is skipped when a runtime key for it is already configured. `--config` and `--src` now reach the config written by `gt init`. The shared API adapter gains paginated `listProjects` and `listOrgs` plus `createProjectApiKey`.

### Patch Changes

- [#2205](https://github.com/generaltranslation/gt/pull/2205) [`78e3a57`](https://github.com/generaltranslation/gt/commit/78e3a57c19caffe8fbce2e9bc74e573071d662e8) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Expose diagnostics through the public `generaltranslation/diagnostics` subpath and fail fast with a diagnostic when an unsupported model provider would otherwise be forwarded and rejected by the server. Migrate the CLI to the diagnostics subpath and API version export, and report invalid model-provider settings with the validation diagnostic.

- [#2205](https://github.com/generaltranslation/gt/pull/2205) [`370c31f`](https://github.com/generaltranslation/gt/commit/370c31f975cd1d2bfa9609ea1827c2900f812665) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Adopt the enriched OpenAPI contract types for runtime translations, download metadata, and action types.

- [#2331](https://github.com/generaltranslation/gt/pull/2331) [`f6d1bae`](https://github.com/generaltranslation/gt/commit/f6d1bae8489ef37377bd45ec27f60e05e1f152d3) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Mintlify presets now translate footer and navbar text (`header`, `label`) in per-language navigation entries, and the `mintlify` preset localizes group `root` pages.

- [#2205](https://github.com/generaltranslation/gt/pull/2205) [`08e6d82`](https://github.com/generaltranslation/gt/commit/08e6d82df8f02045f43bfcc87b35e9a4ae4a9f69) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Expose successful job-poll responses through an `onPoll` hook. Route CLI font and wizard requests through the generated SDK, use the shared sequential job poller, and remove the retired hand-written HTTP client implementations.

- [#2205](https://github.com/generaltranslation/gt/pull/2205) [`abc7fea`](https://github.com/generaltranslation/gt/commit/abc7feaeb8be41709178d34db550d7af36c809af) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Consolidate CLI and Sanity request construction on the shared core API adapter, which now owns `createProject` and exposes raw project-info and job-status loaders for compatibility facades.

- Updated dependencies [[`87fa5b1`](https://github.com/generaltranslation/gt/commit/87fa5b17cc2dcd265bc96ab77259e4bc4a6c987f), [`78e3a57`](https://github.com/generaltranslation/gt/commit/78e3a57c19caffe8fbce2e9bc74e573071d662e8), [`0e87e42`](https://github.com/generaltranslation/gt/commit/0e87e42ac5d93a1c9ee1f5993d074d4c9a4ae387), [`370c31f`](https://github.com/generaltranslation/gt/commit/370c31f975cd1d2bfa9609ea1827c2900f812665), [`c734b08`](https://github.com/generaltranslation/gt/commit/c734b084f0a50d1b2787c86ec790403f88803650), [`322e927`](https://github.com/generaltranslation/gt/commit/322e9279b7efb17faf220e626a5a3696efc5d863), [`052d499`](https://github.com/generaltranslation/gt/commit/052d499556f3dcf7c6801d2ba91399783608e70b), [`d5649a4`](https://github.com/generaltranslation/gt/commit/d5649a4d9711c3f752a1706348398935bf44e8e1), [`abc7fea`](https://github.com/generaltranslation/gt/commit/abc7feaeb8be41709178d34db550d7af36c809af)]:
  - generaltranslation@9.5.0
  - @generaltranslation/python-extractor@0.2.54
  - @generaltranslation/supported-locales@2.1.34
  - @generaltranslation/vue-extractor@0.1.14

## 2.21.5

### Patch Changes

- [#2329](https://github.com/generaltranslation/gt/pull/2329) [`c3b0483`](https://github.com/generaltranslation/gt/commit/c3b048335fa15edd3c0957d7c7c99f4232d00a40) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Fix Mintlify postprocessing that broke default-locale content:
  - Add `experimentalLocalizeStaticUrls: { skipUntranslatedPages: true }` to keep links to pages without a translation on the default locale instead of prefixing a locale that has no page. `true` keeps the existing behavior.
  - Stop rewriting docs.json OpenAPI registrations outside `navigation.languages` to a target locale when only one locale was downloaded, which removed the default-locale API reference.

- Updated dependencies []:
  - generaltranslation@9.4.3
  - @generaltranslation/python-extractor@0.2.53
  - @generaltranslation/supported-locales@2.1.33
  - @generaltranslation/vue-extractor@0.1.13

## 2.21.4

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.4.2
  - @generaltranslation/python-extractor@0.2.52
  - @generaltranslation/supported-locales@2.1.32
  - @generaltranslation/vue-extractor@0.1.12

## 2.21.3

### Patch Changes

- [#2288](https://github.com/generaltranslation/gt/pull/2288) [`90109bf`](https://github.com/generaltranslation/gt/commit/90109bf9ec4900819023176320629a5069fd7b51) Thanks [@eoinest](https://github.com/eoinest)! - Preserve configured locale identities across negotiation, routing, hooks, cookies, translation loaders, and caches, including when GT services are enabled. For example, configuring `en-gb` keeps that spelling in application-facing values while GT service requests and formatting use `en-GB`.

  Locale negotiation accepts equivalent spellings and returns a configured identity, preserving exact matches between distinct aliases for the same language. This also applies to request-header negotiation: an `Accept-Language` preference of `fr` can resolve to a configured `brand-french` alias. Preserve support for legacy tags such as `sh` and `cnr`, and retain existing custom mappings when validating partial `setConfig()` updates.

  Translation loaders and local filenames must use the configured identity: a loader for configured `en-gb` receives `en-gb`, not `en-GB`. Configure canonical spelling instead if the application requires it. Custom mapping `code` values must use canonical spelling, for example `'en-gb': { code: 'en-GB' }`. Canonicalize locales at GT service boundaries, including nested source-file locales in translation uploads and requests through the shared CLI/Sanity adapter. Require canonical locale codes or explicit custom mappings for CLI commands that use GT translation services. For example, using `en-us` with the API requires `customMapping: { "en-us": { "code": "en-US" } }`; otherwise the command exits with guidance before running the translation workflow. Local-only commands and dry runs retain their existing validation. Restore configured identities in service metadata; without a corresponding requested identity, use the first matching configured locale.

  Align server/browser locale values and expose the configured locale list through `useLocales()`. In Next.js, preserve configured identities in localized paths, route overrides, and locale availability. Resolve unsupported locale preferences before deciding whether to prefix the default locale, and cache locale resolution during middleware initialization.

  For Next.js App Router, read locale and region from server-provided conditions. Setters write request cookies and retain pending values for the refresh callback; hooks keep reading the current server conditions until a new snapshot arrives, including when a locale switch is rejected. Use `router.refresh()` on Next.js 16.1 and newer and a document reload on older versions to avoid stale layout/provider snapshots after middleware redirects. Detect this capability at build time, retain the existing document reload when returning to the default locale, and leave other React integrations' cookie-backed behavior unchanged. This adds no request-time cookie reads and does not change App Router's existing `enableI18n` behavior.

- Updated dependencies [[`90109bf`](https://github.com/generaltranslation/gt/commit/90109bf9ec4900819023176320629a5069fd7b51)]:
  - @generaltranslation/format@0.1.9
  - generaltranslation@9.4.1
  - @generaltranslation/vue-extractor@0.1.11
  - @generaltranslation/python-extractor@0.2.51
  - @generaltranslation/supported-locales@2.1.31

## 2.21.2

### Patch Changes

- [#2215](https://github.com/generaltranslation/gt/pull/2215) [`5f5843b`](https://github.com/generaltranslation/gt/commit/5f5843b94066d9ee9c0703722105a189d2a4e3d5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Consolidate base64, file-content, locale-mapping, and job-polling seams in `generaltranslation/internal`, remove the generated API package's workspace dependency surface, and reuse the core helpers in the CLI and Sanity integration. `encodeBase64`, `decodeBase64`, `encodeFileContent`, and `decodeFileContent` are removed from `@generaltranslation/api` (and therefore `generaltranslation/api`); import the `generaltranslation/internal` equivalents instead.

- Updated dependencies [[`50098c6`](https://github.com/generaltranslation/gt/commit/50098c68e33b13585dde418e227cfca1cef3bf7e), [`5f5843b`](https://github.com/generaltranslation/gt/commit/5f5843b94066d9ee9c0703722105a189d2a4e3d5)]:
  - generaltranslation@9.4.0
  - @generaltranslation/python-extractor@0.2.50
  - @generaltranslation/supported-locales@2.1.30
  - @generaltranslation/vue-extractor@0.1.10

## 2.21.1

### Patch Changes

- [#2217](https://github.com/generaltranslation/gt/pull/2217) [`bf3ce1e`](https://github.com/generaltranslation/gt/commit/bf3ce1eb967e1798c95b78c04313de2c8362932c) Thanks [@internal-gt-public-api-sync](https://github.com/apps/internal-gt-public-api-sync)! - Require `--org-id` for `gt project create` and pass the organization ID to the updated project creation API.

- Updated dependencies []:
  - generaltranslation@9.3.1
  - @generaltranslation/python-extractor@0.2.49
  - @generaltranslation/supported-locales@2.1.29
  - @generaltranslation/vue-extractor@0.1.9

## 2.21.0

### Minor Changes

- [#2254](https://github.com/generaltranslation/gt/pull/2254) [`8e59be2`](https://github.com/generaltranslation/gt/commit/8e59be28c129b4b9509ce8897156de3282b2a295) Thanks [@eoinest](https://github.com/eoinest)! - Add Apple `.xcstrings` catalog upload support to the CLI. An `.xcstrings` catalog holds every locale in one file; on upload the CLI extracts a source-only slice (only the catalog's `sourceLanguage` localization per entry) and uploads that as the source document. The slice is serialized with a pinned byte layout and hashed into its `versionId`, so an unchanged catalog re-slices byte-identically and does not re-upload. Configure it under `files.xcstrings` in `gt.config.json`; patterns without `[locale]` are expected because the catalog is shared across locales.

### Patch Changes

- [#2254](https://github.com/generaltranslation/gt/pull/2254) [`e3aae42`](https://github.com/generaltranslation/gt/commit/e3aae423660e8d9116a08afc337ff3b587786a96) Thanks [@eoinest](https://github.com/eoinest)! - Record download bookkeeping per locale for translation files that hold every locale, so every locale keeps its post-process hash and unchanged in-place files are no longer resubmitted as user edits by save-local.

- Updated dependencies [[`8e59be2`](https://github.com/generaltranslation/gt/commit/8e59be28c129b4b9509ce8897156de3282b2a295)]:
  - generaltranslation@9.3.0
  - @generaltranslation/python-extractor@0.2.48
  - @generaltranslation/supported-locales@2.1.28
  - @generaltranslation/vue-extractor@0.1.8

## 2.20.4

### Patch Changes

- [#2262](https://github.com/generaltranslation/gt/pull/2262) [`c2c9048`](https://github.com/generaltranslation/gt/commit/c2c9048ffbe98b7aa77b0dee034e5e324bbb6395) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - fix(cli): with `experimentalAddHeaderAnchorIds: 'mintlify'`, write Mintlify's native `{#id}` on every translated heading, using the source heading's ID so anchors match across locales and the heading hover link points at the same target. Mintlify only reads `{#id}` on headings indented up to three spaces, and the MDX serializer indents JSX children two spaces per level, so headings nested in JSX are moved back to the margin. Default mode is unchanged.

## 2.20.3

### Patch Changes

- [#2260](https://github.com/generaltranslation/gt/pull/2260) [`8a3c49c`](https://github.com/generaltranslation/gt/commit/8a3c49cbf48b09d1687eb3e5202bd12c4221d3ad) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - `gt translate` no longer saves local edits to translated output by default. Saving local edits is now opt-in via `--save-local` or `options.saveLocal: true` in `gt.config.json`, so running the CLI locally does not overwrite production translations.

## 2.20.2

### Patch Changes

- [#2256](https://github.com/generaltranslation/gt/pull/2256) [`210e98e`](https://github.com/generaltranslation/gt/commit/210e98eaf746e4340b29f8e6751bf4959d5c1840) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - fix(cli): wrap headings with author-written `{#id}` anchors in a `<div id>` like every other heading when `experimentalAddHeaderAnchorIds` is `mintlify`. Re-attaching the inline `{#id}` broke Mintlify builds when the heading sat inside nested JSX, because the MDX serializer indents it four spaces and Mintlify no longer recognizes the anchor there.

## 2.20.1

### Patch Changes

- [#2249](https://github.com/generaltranslation/gt/pull/2249) [`7799ee9`](https://github.com/generaltranslation/gt/commit/7799ee9f427fa300f83081099c2948b6152d8a61) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add `saveLocal` to `gt.config.json`

## 2.20.0

### Minor Changes

- [#2202](https://github.com/generaltranslation/gt/pull/2202) [`6ac4ba3`](https://github.com/generaltranslation/gt/commit/6ac4ba33a0230fb8aecae7c7677cfd38c361bd9c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `gt api` for raw authenticated API requests and OpenAPI spec discovery.

- [#2179](https://github.com/generaltranslation/gt/pull/2179) [`33ea383`](https://github.com/generaltranslation/gt/commit/33ea383b5d1593793b0a704b35b8a750ea8c3274) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `gt project create` and `gt project status` commands, and migrate CLI API requests to the generated SDK through `generaltranslation/api`.

### Patch Changes

- [#2233](https://github.com/generaltranslation/gt/pull/2233) [`8725a5c`](https://github.com/generaltranslation/gt/commit/8725a5c9235926cf1653a9306cca44045874c0dc) Thanks [@eoinest](https://github.com/eoinest)! - Fix UTF-16 `.strings` and `.stringsdict` files being corrupted or rejected on upload.

  Older Xcode wrote both formats as UTF-16, and legacy repositories still contain them. The CLI read every file as UTF-8 text, so a UTF-16 `.stringsdict` reached the API as mojibake and its XML parser rejected it outright — the file could not be uploaded at all. A UTF-16 `.strings` file did upload, but came back as byte-order-mark-less UTF-8, so every one of them showed as rewritten in `git diff`.

  Encoding is now handled entirely by the CLI, which is the only part of the pipeline that touches the filesystem, and within the CLI by a single module at the disk boundary. Reads decode by byte order mark, so the API only ever receives UTF-8 text. Writes re-encode to the source file's own encoding, which the CLI already knows because it just read that file, so a UTF-16 repository stays UTF-16 and a UTF-8 one gains no byte order mark. This also fixes re-downloading a UTF-16 `.stringsdict` source, which previously produced a file `plutil` rejected with `Unexpected character ã at line 1`.

  If the source file has been moved or deleted since it was uploaded, the translation already on disk is used as the record of the encoding instead, so those files keep their encoding rather than being rewritten as UTF-8.

  The content hash recorded for a downloaded translation is now taken from its decoded text as well, so a file stored in UTF-16 stops reading as edited on every run because its hash had been computed from bytes read as UTF-8.

  A file with no byte order mark is treated as UTF-8 even when its bytes are plainly UTF-16, matching Foundation: `plutil` rejects those files too, so guessing would translate content the platform itself cannot read.

  `DOT_STRINGS` leaves `BINARY_FILE_FORMATS`, which now contains only `LOTTIE`. Every `.strings` file's version id changes once, because it is now hashed from the decoded text rather than the base64 payload, so each one re-translates a single time.

- Updated dependencies [[`8725a5c`](https://github.com/generaltranslation/gt/commit/8725a5c9235926cf1653a9306cca44045874c0dc), [`0e5d7e0`](https://github.com/generaltranslation/gt/commit/0e5d7e0efd48f98659a8229f7e48273070981f5b), [`3c33a75`](https://github.com/generaltranslation/gt/commit/3c33a75c738c2f433cfdf4e19d75b189c0100f38), [`4496e16`](https://github.com/generaltranslation/gt/commit/4496e161d7885f329bdfd7f4d04a7a58ed12d9d1), [`6ac4ba3`](https://github.com/generaltranslation/gt/commit/6ac4ba33a0230fb8aecae7c7677cfd38c361bd9c)]:
  - generaltranslation@9.2.0
  - @generaltranslation/python-extractor@0.2.47
  - @generaltranslation/supported-locales@2.1.27
  - @generaltranslation/vue-extractor@0.1.7

## 2.19.0

### Minor Changes

- [#2228](https://github.com/generaltranslation/gt/pull/2228) [`de66e5f`](https://github.com/generaltranslation/gt/commit/de66e5f41e05f22d51661faacae78b4fb3d86035) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add Android `strings.xml` support to the CLI. Configure an `androidStrings` entry under `files` in `gt.config.json` to upload Android string resources and download the translated per-locale files.

  Translations are written to the resource directory the platform expects, so `fr-CA` becomes `values-fr-rCA` and `zh-Hans` becomes `values-b+zh+Hans`. Android reads the locale out of the directory name and fails the build on one it cannot parse.

### Patch Changes

- Updated dependencies [[`de66e5f`](https://github.com/generaltranslation/gt/commit/de66e5f41e05f22d51661faacae78b4fb3d86035)]:
  - generaltranslation@9.1.13
  - @generaltranslation/python-extractor@0.2.46
  - @generaltranslation/supported-locales@2.1.26
  - @generaltranslation/vue-extractor@0.1.6

## 2.18.1

### Patch Changes

- [#2226](https://github.com/generaltranslation/gt/pull/2226) [`44aabc7`](https://github.com/generaltranslation/gt/commit/44aabc734d99fab4fcab7faedc84d20b5772bde3) Thanks [@eoinest](https://github.com/eoinest)! - Rename the `.strings` and `.stringsdict` file formats. The API format names become `DOT_STRINGS` and `DOT_STRINGSDICT`, and the `gt.config.json` keys under `files` become `dotStrings` and `dotStringsdict`.

  **This is a breaking configuration change.** A `gt.config.json` that still uses `files.strings` or `files.stringsdict` will silently stop matching those files, because the old keys are no longer recognised file types. Rename them to `files.dotStrings` and `files.dotStringsdict`. The file extensions on disk are unchanged, and translated output is still written as `.strings` and `.stringsdict`.

  The old names identified a vendor rather than a file. Apple ships four string formats — `.strings`, `.stringsdict`, `.xcstrings` and `.plist` — so `APPLE_STRINGS` never said which one it meant. The new names identify the extension itself, the way developers say it out loud.

- Updated dependencies [[`44aabc7`](https://github.com/generaltranslation/gt/commit/44aabc734d99fab4fcab7faedc84d20b5772bde3)]:
  - generaltranslation@9.1.12
  - @generaltranslation/python-extractor@0.2.45
  - @generaltranslation/supported-locales@2.1.25
  - @generaltranslation/vue-extractor@0.1.5

## 2.18.0

### Minor Changes

- [#2222](https://github.com/generaltranslation/gt/pull/2222) [`091c964`](https://github.com/generaltranslation/gt/commit/091c964b45eba191d6e35bc1cdb93cc3683a3f71) Thanks [@eoinest](https://github.com/eoinest)! - Add Apple `.strings` support to the CLI. Configure a `strings` entry under `files` in `gt.config.json` to upload `.strings` sources and download the translated per-locale files. `.strings` files written as UTF-16 by older versions of Xcode upload correctly: their bytes are sent unmodified so the API can read the byte order mark.

  Fix `save-local` for formats whose content travels base64. It compared the local file against the still-encoded server copy, so a Lottie translation reported an edit on every run. Unchanged files are now recognised, and an edited file whose bytes are not valid UTF-8 is reported by name rather than submitted as unreadable text.

- [#2222](https://github.com/generaltranslation/gt/pull/2222) [`b8a9679`](https://github.com/generaltranslation/gt/commit/b8a96797860f2bb7b12f3c307d47c9b1fead2096) Thanks [@eoinest](https://github.com/eoinest)! - Add Apple `.stringsdict` support to the CLI. Configure a `stringsdict` entry under `files` in `gt.config.json` to upload `.stringsdict` plural rule sources and download the translated per-locale files.

### Patch Changes

- Updated dependencies [[`091c964`](https://github.com/generaltranslation/gt/commit/091c964b45eba191d6e35bc1cdb93cc3683a3f71), [`b8a9679`](https://github.com/generaltranslation/gt/commit/b8a96797860f2bb7b12f3c307d47c9b1fead2096)]:
  - generaltranslation@9.1.11
  - @generaltranslation/python-extractor@0.2.44
  - @generaltranslation/supported-locales@2.1.24
  - @generaltranslation/vue-extractor@0.1.4

## 2.17.3

### Patch Changes

- [#2221](https://github.com/generaltranslation/gt/pull/2221) [`cadd04a`](https://github.com/generaltranslation/gt/commit/cadd04a07d73fd6090c3f72a199f03e443b5db10) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Fix custom heading IDs (`## Heading {#id}`) being dropped or misapplied in translated MD/MDX.

  `{#id}` is not valid MDX — remark-mdx hands it to acorn as an expression — so files
  using Mintlify's custom heading ID syntax failed validation and were skipped
  entirely. Parsing now tolerates the syntax, so `skipFileValidation` is no longer
  needed to translate those files.

  Anchor IDs are also applied far more reliably:
  - Headings are located by parser line positions instead of by matching heading
    text, so indentation (headings nested in `<Tabs>`, `<Steps>`, `<Accordion>`),
    inline JSX, escaped characters and repeated heading text no longer cause a
    heading to be skipped or an ID to land on the wrong heading.
  - Repeated headings now get unique IDs (`slug`, `slug-2`, `slug-3`) matching how
    Mintlify disambiguates them, instead of emitting the same ID several times.
  - Source and translated files are now read with the same extractor. Previously a
    source using `{#id}` fell back to line scanning while its translation used the
    AST, so the two heading lists could disagree and shift every ID after the first
    nested heading.
  - In `experimentalAddHeaderAnchorIds: 'mintlify'` mode, an author-written `{#id}`
    is carried into the translation in Mintlify's native inline syntax rather than
    being replaced by a `<div id>` wrapper. Wrappers are still used for IDs the CLI
    derives from heading text.
  - Applying an anchor no longer re-stringifies the whole document, so it no longer
    HTML-escapes unrelated heading text or reformats the file.
  - An existing wrapper is recognized from the parsed tree rather than by matching
    the tag's text, so extra attributes, single quotes, a multi-line tag or a
    non-`div` element no longer cause a second wrapper to be nested inside the first.
  - An inline anchor is inserted before a heading's closing `##` sequence instead of
    after it, which previously turned the closing hashes into visible heading text.

  Anchor processing now runs after the other MD/MDX post-processing passes, which
  re-indent headings nested in JSX when they stringify.

- Updated dependencies []:
  - generaltranslation@9.1.10
  - @generaltranslation/python-extractor@0.2.43
  - @generaltranslation/supported-locales@2.1.23
  - @generaltranslation/vue-extractor@0.1.3

## 2.17.2

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.1.9
  - @generaltranslation/python-extractor@0.2.42
  - @generaltranslation/supported-locales@2.1.22
  - @generaltranslation/vue-extractor@0.1.2

## 2.17.1

### Patch Changes

- Updated dependencies [[`34845f9`](https://github.com/generaltranslation/gt/commit/34845f92d64fd9c94a712e4710e8958022066b7b)]:
  - generaltranslation@9.1.8
  - @generaltranslation/python-extractor@0.2.41
  - @generaltranslation/supported-locales@2.1.21
  - @generaltranslation/vue-extractor@0.1.1

## 2.17.0

### Minor Changes

- [#2070](https://github.com/generaltranslation/gt/pull/2070) [`b05b470`](https://github.com/generaltranslation/gt/commit/b05b4703fbbfd34a3cbee335c786e2e606346167) Thanks [@eoinest](https://github.com/eoinest)! - Add Vue source extraction through the standalone `@generaltranslation/vue-extractor` package.

### Patch Changes

- [#2092](https://github.com/generaltranslation/gt/pull/2092) [`c47eed5`](https://github.com/generaltranslation/gt/commit/c47eed504a90505490cb30cd640ca53ba0ae10e8) Thanks [@eoinest](https://github.com/eoinest)! - Generate catalogs for gt-vue module-level `t()` calls through the CLI.

- [#2044](https://github.com/generaltranslation/gt/pull/2044) [`01ba884`](https://github.com/generaltranslation/gt/commit/01ba88485971eadde117b3b31e8dea7b36cb4571) Thanks [@eoinest](https://github.com/eoinest)! - Exercise Iris prerelease publishing for the CLI.

- Updated dependencies [[`697093a`](https://github.com/generaltranslation/gt/commit/697093a5dd5777994f589cded268b719e989f8c3), [`f2204b9`](https://github.com/generaltranslation/gt/commit/f2204b990278865c54d14d337392930ea1ec31bf), [`b05b470`](https://github.com/generaltranslation/gt/commit/b05b4703fbbfd34a3cbee335c786e2e606346167), [`8178815`](https://github.com/generaltranslation/gt/commit/81788154f5e5a697cf5edd2a0151fac979ce8fce), [`8e13e37`](https://github.com/generaltranslation/gt/commit/8e13e37ec2f9c425ee2da12d641c60eca5861dea)]:
  - @generaltranslation/vue-extractor@0.1.0
  - @generaltranslation/format@0.1.8
  - generaltranslation@9.1.7
  - @generaltranslation/python-extractor@0.2.40
  - @generaltranslation/supported-locales@2.1.20

## 2.17.0-iris.1

### Patch Changes

- c47eed5: Generate catalogs for gt-vue module-level `t()` calls through the CLI.
- Updated dependencies [8178815]
  - @generaltranslation/vue-extractor@0.1.0-iris.1

## 2.17.0-iris.0

### Minor Changes

- b05b470: Add Vue source extraction through the standalone `@generaltranslation/vue-extractor` package.

### Patch Changes

- 5d8b78a: Migrate the package license from FSL-1.1-ALv2 to MIT.
- Updated dependencies [697093a]
- Updated dependencies [f2204b9]
- Updated dependencies [b05b470]
- Updated dependencies [5d8b78a]
  - @generaltranslation/vue-extractor@0.1.0-iris.0
  - @generaltranslation/format@0.1.5-iris.0
  - generaltranslation@9.1.3-iris.0
  - @generaltranslation/icu@0.1.2-iris.0
  - @generaltranslation/python-extractor@0.2.36-iris.0
  - @generaltranslation/supported-locales@2.1.16-iris.0
  - gt-remark@1.0.12-iris.0

## 2.16.3-iris.0

### Patch Changes

- 01ba884: Exercise Iris prerelease publishing for the CLI.

## 2.16.8

### Patch Changes

- Updated dependencies [[`bb08d8c`](https://github.com/generaltranslation/gt/commit/bb08d8cc5df87c71dd2a31416087821dbae38aa8)]:
  - @generaltranslation/format@0.1.7
  - generaltranslation@9.1.6
  - @generaltranslation/python-extractor@0.2.39
  - @generaltranslation/supported-locales@2.1.19

## 2.16.7

### Patch Changes

- Updated dependencies [[`d0ae632`](https://github.com/generaltranslation/gt/commit/d0ae632ac0cd53600f6b893c23754dde06fbe808)]:
  - @generaltranslation/format@0.1.6
  - generaltranslation@9.1.5
  - @generaltranslation/python-extractor@0.2.38
  - @generaltranslation/supported-locales@2.1.18

## 2.16.6

### Patch Changes

- Updated dependencies [[`6607925`](https://github.com/generaltranslation/gt/commit/660792523b15d2e43e9752ea599e5229c1b45bc7)]:
  - generaltranslation@9.1.4
  - @generaltranslation/python-extractor@0.2.37
  - @generaltranslation/supported-locales@2.1.17

## 2.16.5

### Patch Changes

- [#2074](https://github.com/generaltranslation/gt/pull/2074) [`240a65e`](https://github.com/generaltranslation/gt/commit/240a65e9305a74cdfd4df07537fb4cfae8a2eac8) Thanks [@eoinest](https://github.com/eoinest)! - Migrate the package license from FSL-1.1-ALv2 to MIT.

- Updated dependencies [[`240a65e`](https://github.com/generaltranslation/gt/commit/240a65e9305a74cdfd4df07537fb4cfae8a2eac8)]:
  - @generaltranslation/format@0.1.5
  - @generaltranslation/icu@0.1.2
  - @generaltranslation/python-extractor@0.2.36
  - @generaltranslation/supported-locales@2.1.16
  - generaltranslation@9.1.3
  - gt-remark@1.0.12

## 2.16.4

### Patch Changes

- Updated dependencies [[`b00b93e`](https://github.com/generaltranslation/gt/commit/b00b93eb3b830b8528ef3dbd5f503ff76d1b338a)]:
  - generaltranslation@9.1.2
  - @generaltranslation/python-extractor@0.2.35
  - @generaltranslation/supported-locales@2.1.15

## 2.16.3

### Patch Changes

- [#2040](https://github.com/generaltranslation/gt/pull/2040) [`79e6836`](https://github.com/generaltranslation/gt/commit/79e6836349191220ee8f5848b5e6ff287246f162) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Use the locale exactly as configured when substituting `{locale}` in file and JSON transforms, instead of canonicalizing it. Projects that configure a non-canonical tag such as `fr-ca` or `ja-jp` were getting content written to `docs/fr-CA/` while `[locale]` substitution and localized URLs used `docs/fr-ca/`, so every internal link in the translated output pointed at a directory that did not exist.

## 2.16.2

### Patch Changes

- [#2029](https://github.com/generaltranslation/gt/pull/2029) [`c1fd8a0`](https://github.com/generaltranslation/gt/commit/c1fd8a05c5325775e3ec8104e2d48d35da864de6) Thanks [@eoinest](https://github.com/eoinest)! - Configure Vite React apps with `initializeGTSPA` and bundled translation loading without adding the compiler.

## 2.16.1

### Patch Changes

- [#2019](https://github.com/generaltranslation/gt/pull/2019) [`60d154c`](https://github.com/generaltranslation/gt/commit/60d154c851d6ae0510447b7d66ec5e12104f0d1b) Thanks [@eoinest](https://github.com/eoinest)! - Save local edits before translation by default, with a `--no-save-local` flag to opt out.

- [#2028](https://github.com/generaltranslation/gt/pull/2028) [`8066d0a`](https://github.com/generaltranslation/gt/commit/8066d0ad64d4f9c3475a935e6bbb27d9f7389b20) Thanks [@eoinest](https://github.com/eoinest)! - Stop the setup wizard at monorepo workspace roots and direct users to run it from the app they want to localize.

- Updated dependencies [[`9b3eb92`](https://github.com/generaltranslation/gt/commit/9b3eb92fb1a916b5f47d15f51a9f39f6c62840a9)]:
  - generaltranslation@9.1.1
  - @generaltranslation/python-extractor@0.2.34
  - @generaltranslation/supported-locales@2.1.14

## 2.16.0

### Minor Changes

- [#1994](https://github.com/generaltranslation/gt/pull/1994) [`bd961d1`](https://github.com/generaltranslation/gt/commit/bd961d1474547f7c6d470583c1b1190dce0112ca) Thanks [@logflash](https://github.com/logflash)! - Add Lottie file support and project font syncing.
  - Support `.lottie` files as a new `LOTTIE` file format. Lottie bundles are binary (zip), so their content is carried base64-encoded end-to-end — including existing translated `.lottie` targets on `gt upload` — and skips the UTF-8 encode/decode and text merge paths (new `isBinaryFileFormat` / `BINARY_FILE_FORMATS` exports). Lottie translations are processed asynchronously and require the `gt stage` + `gt download` flow, so `gt translate` now exits with an error pointing users there when a project has Lottie files and staging isn't enabled. (As before, enabling staging makes `gt translate` download staged results rather than translating inline.)
  - Reject `.lottie` files that use After Effects expressions (executable code): the upload fails and names every offending file, since expression-driven text can't be translated safely.
  - Add `GT.uploadFonts` and a `fonts` config option (include/exclude globs) so project fonts are synced to the API before translating formats that need them (including during `gt stage`, so async Lottie jobs get the real fonts). Globs resolve from the project root. Font sync is idempotent and non-fatal on failure.
  - Keep staged lock entries staged until every configured locale has downloaded, and only require `_versionId` for `gt download` when an inline GTJSON template is part of the download and config IDs aren't omitted (staged downloads resolve versions from `gt-lock.json`, file-only projects never have a `_versionId`, and `omitConfigIds` projects use the GTJSON's own content-derived version).

### Patch Changes

- Updated dependencies [[`bd961d1`](https://github.com/generaltranslation/gt/commit/bd961d1474547f7c6d470583c1b1190dce0112ca)]:
  - generaltranslation@9.1.0
  - @generaltranslation/python-extractor@0.2.33
  - @generaltranslation/supported-locales@2.1.13

## 2.15.0

### Minor Changes

- [#1920](https://github.com/generaltranslation/gt/pull/1920) [`f2c196b`](https://github.com/generaltranslation/gt/commit/f2c196b6d37c4abb646961826f2a2154f8cabbc8) Thanks [@JoshKappler](https://github.com/JoshKappler)! - Add a global `--quiet` / `-q` flag to the CLI that suppresses informational output. Under `--quiet` the CLI drops the info/step/success/spinner chatter and the ASCII banner in both the default and `GT_LOG_FORMAT=json` paths, while warnings, errors, exit codes, and command results stay the same. In JSON mode the remaining output keeps its shape: only info/debug/trace lines are dropped, and warn/error and above still print. The flag takes precedence over `GT_LOG_LEVEL` without lowering an already-more-restrictive level, and interactive prompts still run when a command genuinely needs input.

### Patch Changes

- [#1889](https://github.com/generaltranslation/gt/pull/1889) [`29cd6b8`](https://github.com/generaltranslation/gt/commit/29cd6b89f3587d3253cfadde6bec925d8697324b) Thanks [@bgub](https://github.com/bgub)! - Allow `awaitJobs()` to poll job IDs directly and reuse that shared polling implementation for CLI and Sanity project setup.

- [#1886](https://github.com/generaltranslation/gt/pull/1886) [`7cb2dfe`](https://github.com/generaltranslation/gt/commit/7cb2dfef077ee642f211996b0d729844a18258a8) Thanks [@bgub](https://github.com/bgub)! - Flatten the CLI workflow step lifecycle by folding completion behavior into each step's `run()` method and removing the unused shared step protocol.

- Updated dependencies [[`29cd6b8`](https://github.com/generaltranslation/gt/commit/29cd6b89f3587d3253cfadde6bec925d8697324b), [`e55aaa9`](https://github.com/generaltranslation/gt/commit/e55aaa9cfdf6dfe3ab96d0eea927f255b66cd20d)]:
  - generaltranslation@9.0.5
  - @generaltranslation/icu@0.1.1
  - @generaltranslation/python-extractor@0.2.32
  - @generaltranslation/supported-locales@2.1.12
  - @generaltranslation/format@0.1.4

## 2.14.66

### Patch Changes

- [#1929](https://github.com/generaltranslation/gt/pull/1929) [`f53bb5e`](https://github.com/generaltranslation/gt/commit/f53bb5ea4b4989a2a4ad3aebf464011f01e029ad) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Replace the FormatJS ICU parser and runtime formatter dependencies with the new dependency-free `@generaltranslation/icu` package.

- Updated dependencies [[`bbf4eb0`](https://github.com/generaltranslation/gt/commit/bbf4eb0cf77160baa615776619acd7afe35697ba), [`f53bb5e`](https://github.com/generaltranslation/gt/commit/f53bb5ea4b4989a2a4ad3aebf464011f01e029ad)]:
  - generaltranslation@9.0.4
  - @generaltranslation/icu@0.1.0
  - @generaltranslation/format@0.1.3
  - @generaltranslation/python-extractor@0.2.31
  - @generaltranslation/supported-locales@2.1.11

## 2.14.65

### Patch Changes

- [#1962](https://github.com/generaltranslation/gt/pull/1962) [`99f63e6`](https://github.com/generaltranslation/gt/commit/99f63e6826244cb07c18382031cce3fd8ca4ffc2) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Clear the locale search query after selecting a locale during setup.

## 2.14.64

### Patch Changes

- Updated dependencies [[`c658e7e`](https://github.com/generaltranslation/gt/commit/c658e7e1f6929965e3752a6828e3658dd8c527a8)]:
  - generaltranslation@9.0.3
  - @generaltranslation/python-extractor@0.2.30
  - @generaltranslation/supported-locales@2.1.10

## 2.14.63

### Patch Changes

- [#1867](https://github.com/generaltranslation/gt/pull/1867) [`a7aea57`](https://github.com/generaltranslation/gt/commit/a7aea57b1c6ecdc3edc0ace4cb21a859ac6ef508) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Fix `<T $context="...">` and `<T $id="...">` string-literal props being dropped from hashing and registration. Context-carrying `<T>` components were registered under context-less hashes that the runtime never looks up, so their file translations always missed; `gt translate` now registers them under the same context-aware hashes the runtime and compiler compute.

- [#1890](https://github.com/generaltranslation/gt/pull/1890) [`6feb7b7`](https://github.com/generaltranslation/gt/commit/6feb7b79f0320d54d341f06b1482a9153e69d909) Thanks [@bgub](https://github.com/bgub)! - Inline single-use derive-expression adapters in the CLI string parser to reduce pass-through indirection.

- [#1882](https://github.com/generaltranslation/gt/pull/1882) [`288a47d`](https://github.com/generaltranslation/gt/commit/288a47dccfa7572b381bf76cc0bfc863436ae4a4) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Warn when GT React packages before version 11 may use incompatible ID-based translation keys, with an explicit suppression flag.

- Updated dependencies [[`5d93858`](https://github.com/generaltranslation/gt/commit/5d9385872eb041af0991fc273d5eddd7a032e584), [`5721267`](https://github.com/generaltranslation/gt/commit/57212672a595c8c8578366636767bcbfe8ab6e57), [`8b9b440`](https://github.com/generaltranslation/gt/commit/8b9b4404b703b552b9aa327dc0ae85fce584c97c)]:
  - generaltranslation@9.0.2
  - @generaltranslation/python-extractor@0.2.29
  - @generaltranslation/supported-locales@2.1.9

## 2.14.62

### Patch Changes

- Updated dependencies [[`3ad93f8`](https://github.com/generaltranslation/gt/commit/3ad93f89da099ef345b707bf37db425662d87e2a)]:
  - generaltranslation@9.0.1
  - @generaltranslation/python-extractor@0.2.28
  - @generaltranslation/supported-locales@2.1.8

## 2.14.61

### Patch Changes

- [#1876](https://github.com/generaltranslation/gt/pull/1876) [`ae59375`](https://github.com/generaltranslation/gt/commit/ae593758047e32396e8eb7eeca9b38b86a20a909) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Make `upload` command overwrite content

## 2.14.60

### Patch Changes

- [#1873](https://github.com/generaltranslation/gt/pull/1873) [`2e57a08`](https://github.com/generaltranslation/gt/commit/2e57a08a3f8539400f0aef5b90fff25c0a44dce1) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Retrigger package publication after repairing release workspace dependency resolution.

- Updated dependencies [[`2e57a08`](https://github.com/generaltranslation/gt/commit/2e57a08a3f8539400f0aef5b90fff25c0a44dce1)]:
  - @generaltranslation/python-extractor@0.2.27
  - @generaltranslation/supported-locales@2.1.7

## 2.14.59

### Patch Changes

- [#1866](https://github.com/generaltranslation/gt/pull/1866) [`53e61ab`](https://github.com/generaltranslation/gt/commit/53e61abbb4522631f252bcd268eae9c079dd9967) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Recover the stable releases skipped after the Odysseus version regression and publish the accumulated package changes under new npm versions.

- Updated dependencies [[`53e61ab`](https://github.com/generaltranslation/gt/commit/53e61abbb4522631f252bcd268eae9c079dd9967)]:
  - @generaltranslation/python-extractor@0.2.26
  - @generaltranslation/supported-locales@2.1.6

## 2.14.53

### Patch Changes

- [#1857](https://github.com/generaltranslation/gt/pull/1857) [`70813b2`](https://github.com/generaltranslation/gt/commit/70813b23e62ec1afbee54dd8fd41186b913242c4) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add `git setup`, merge drivers, and `omitConfigIds` flags

## 2.14.52

### Patch Changes

- [#1838](https://github.com/generaltranslation/gt/pull/1838) [`b4ef241`](https://github.com/generaltranslation/gt/commit/b4ef2412635f7bc64886b8babde475c6ea1c3503) Thanks [@bgub](https://github.com/bgub)! - Move `@babel/types` from `devDependencies` to `dependencies`. The CLI imports `@babel/types` at runtime across its parsing/JSX-injection code, but it was only declared as a dev dependency and left external in the published build. On strict/isolated installs (e.g. pnpm on Vercel) consumers hit `ERR_MODULE_NOT_FOUND: Cannot find package '@babel/types'` when running `gtx-cli translate`. It now sits alongside the other `@babel/*` runtime dependencies so it is installed for consumers.

- Updated dependencies [[`7db86bd`](https://github.com/generaltranslation/gt/commit/7db86bd92be5d09a2da10133dbb873248b0e5a5c)]:
  - @generaltranslation/supported-locales@2.1.3

## 2.14.51

### Patch Changes

- [#1818](https://github.com/generaltranslation/gt/pull/1818) [`b72c30b`](https://github.com/generaltranslation/gt/commit/b72c30bc603562310a51b656fb003f1486315a8a) Thanks [@bgub](https://github.com/bgub)! - Clean up the `generaltranslation` public API surface for the next major.

  Removes the unused `generaltranslation/core` subpath, stale endpoint types, duplicate `ApiError` accessors, and dead `/internal` exports. Moves `API_VERSION` to `generaltranslation/internal`, exports the derivation helpers from the public root, and points `gt-i18n` at that public entry.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`d48604e`](https://github.com/generaltranslation/gt/commit/d48604e2171aa84c76873cacb6eb8d43c2f17546) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Trigger an odysseus prerelease patch for all publishable packages.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`3d95277`](https://github.com/generaltranslation/gt/commit/3d95277a057b28fffc73b3fa616210bdcb447e85) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Remove unused internal exports and dead utility code.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`693288d`](https://github.com/generaltranslation/gt/commit/693288d632c42b923920a2fdd9ae2babc1bc28f5) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Remove internal source barrel exports and update imports to reference defining files directly.

- [#1822](https://github.com/generaltranslation/gt/pull/1822) [`ce8a665`](https://github.com/generaltranslation/gt/commit/ce8a665fd077ce2acb66c3f81db3bad5a781e9a7) Thanks [@bgub](https://github.com/bgub)! - Clean up the `gt-next` API surface for the next major prerelease.

  Removes the deprecated `initGT` config alias and the redundant `gt-next/types` subpath. Moves the hidden dictionary and loader subpaths under `gt-next/internal/*`, updates the Next config alias plumbing to match, and adjusts CLI setup detection so it no longer treats `initGT` as a valid existing config wrapper.

- Updated dependencies [[`b72c30b`](https://github.com/generaltranslation/gt/commit/b72c30bc603562310a51b656fb003f1486315a8a), [`72e9e16`](https://github.com/generaltranslation/gt/commit/72e9e1643797be8e4ae1453897fd0b023fce2674), [`5adeede`](https://github.com/generaltranslation/gt/commit/5adeede157922d547a33a078d0f527f572c9a8b4), [`d48604e`](https://github.com/generaltranslation/gt/commit/d48604e2171aa84c76873cacb6eb8d43c2f17546), [`88f3a2e`](https://github.com/generaltranslation/gt/commit/88f3a2e0f304fdd19891afac0b41954edc9497c6), [`e12fb17`](https://github.com/generaltranslation/gt/commit/e12fb17d41cfa5fa231e64fe70423434739ea985), [`5752fe8`](https://github.com/generaltranslation/gt/commit/5752fe81bf5b5deaae878638e0de99959bf719be), [`97dc7f4`](https://github.com/generaltranslation/gt/commit/97dc7f4818476a319a54b1519e994a62d5a9a3a5), [`693288d`](https://github.com/generaltranslation/gt/commit/693288d632c42b923920a2fdd9ae2babc1bc28f5), [`2e85ebd`](https://github.com/generaltranslation/gt/commit/2e85ebd1528a4f99a8e36e1d8d6714a639040596), [`d5cf2d3`](https://github.com/generaltranslation/gt/commit/d5cf2d34f412ad49e8b2818fe788b870a5964d65), [`4986567`](https://github.com/generaltranslation/gt/commit/498656728741898a56ae348a536107bd92f95c04), [`795edc8`](https://github.com/generaltranslation/gt/commit/795edc8a2b3e91fc9801d726f4b5cd6fbbc98fb0)]:
  - generaltranslation@9.0.0
  - @generaltranslation/format@0.1.2
  - @generaltranslation/python-extractor@0.2.23
  - @generaltranslation/supported-locales@2.1.2
  - gt-remark@1.0.11

## 2.14.51-odysseus.7

### Patch Changes

- b72c30b: Clean up the `generaltranslation` public API surface for the next major.

  Removes the unused `generaltranslation/core` subpath, stale endpoint types, duplicate `ApiError` accessors, and dead `/internal` exports. Moves `API_VERSION` to `generaltranslation/internal`, exports the derivation helpers from the public root, and points `gt-i18n` at that public entry.

- ce8a665: Clean up the `gt-next` API surface for the next major prerelease.

  Removes the deprecated `initGT` config alias and the redundant `gt-next/types` subpath. Moves the hidden dictionary and loader subpaths under `gt-next/internal/*`, updates the Next config alias plumbing to match, and adjusts CLI setup detection so it no longer treats `initGT` as a valid existing config wrapper.

- Updated dependencies [b72c30b]
- Updated dependencies [d5cf2d3]
  - generaltranslation@9.0.0-odysseus.6
  - @generaltranslation/python-extractor@0.2.23-odysseus.6
  - @generaltranslation/supported-locales@2.1.2-odysseus.6

## 2.14.51-odysseus.6

### Patch Changes

- Updated dependencies [72e9e16]
- Updated dependencies [5adeede]
- Updated dependencies [2e85ebd]
  - generaltranslation@9.0.0-odysseus.5
  - @generaltranslation/python-extractor@0.2.23-odysseus.5
  - @generaltranslation/supported-locales@2.1.2-odysseus.5

## 2.14.51-odysseus.5

### Patch Changes

- 4a5f8e8: Remove unused internal exports and dead utility code.

## 2.14.51-odysseus.4

### Patch Changes

- Updated dependencies [26faa87]
  - generaltranslation@9.0.0-odysseus.4
  - @generaltranslation/python-extractor@0.2.23-odysseus.4
  - @generaltranslation/supported-locales@2.1.2-odysseus.4

## 2.14.51-odysseus.3

### Patch Changes

- Updated dependencies [b1eef00]
  - generaltranslation@9.0.0-odysseus.3
  - @generaltranslation/python-extractor@0.2.23-odysseus.3
  - @generaltranslation/supported-locales@2.1.2-odysseus.3

## 2.14.51-odysseus.2

### Patch Changes

- Updated dependencies [[`4b97bc3`](https://github.com/generaltranslation/gt/commit/4b97bc360b2869bbb6e5f214589ef84f6d58a660), [`020c6bd`](https://github.com/generaltranslation/gt/commit/020c6bdd8c604bc07d80d75e8ea2ace1e70d7447)]:
  - @generaltranslation/format@0.1.2-odysseus.1
  - generaltranslation@9.0.0-odysseus.2
  - @generaltranslation/python-extractor@0.2.23-odysseus.2
  - @generaltranslation/supported-locales@2.1.2-odysseus.2

## 2.14.51-odysseus.1

### Patch Changes

- [#1677](https://github.com/generaltranslation/gt/pull/1677) [`87d6320`](https://github.com/generaltranslation/gt/commit/87d6320d271a1bf455f4e283dc1bb23893c7ba64) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Remove internal source barrel exports and update imports to reference defining files directly.

- Updated dependencies [[`87d6320`](https://github.com/generaltranslation/gt/commit/87d6320d271a1bf455f4e283dc1bb23893c7ba64)]:
  - generaltranslation@9.0.0-odysseus.1
  - @generaltranslation/python-extractor@0.2.23-odysseus.1
  - @generaltranslation/supported-locales@2.1.2-odysseus.1

## 2.14.51-odysseus.0

### Patch Changes

- [#1508](https://github.com/generaltranslation/gt/pull/1508) [`cc1499d`](https://github.com/generaltranslation/gt/commit/cc1499d12789ffd7ee3c6ca20d2eec734a1c9575) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Trigger an odysseus prerelease patch for all publishable packages.

- Updated dependencies [[`cc1499d`](https://github.com/generaltranslation/gt/commit/cc1499d12789ffd7ee3c6ca20d2eec734a1c9575), [`620621a`](https://github.com/generaltranslation/gt/commit/620621aceeafedbb958884cacc5495736191b065), [`bd0d788`](https://github.com/generaltranslation/gt/commit/bd0d7883601a183a31b47b36ea4ea2dca69c62d0)]:
  - @generaltranslation/format@0.1.2-odysseus.0
  - @generaltranslation/python-extractor@0.2.23-odysseus.0
  - @generaltranslation/supported-locales@2.1.2-odysseus.0
  - generaltranslation@9.0.0-odysseus.0
  - gt-remark@1.0.11-odysseus.0

## 2.14.56

### Patch Changes

- [#1724](https://github.com/generaltranslation/gt/pull/1724) [`dd0d1cd`](https://github.com/generaltranslation/gt/commit/dd0d1cd0276cd0a158fc3dd73a312502066782a7) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Fix translation file path in `gt-lock.json`

## 2.14.55

### Patch Changes

- Updated dependencies [[`a2a3dd0`](https://github.com/generaltranslation/gt/commit/a2a3dd0bcdce9abe360c406a12fc6bb3bc3ca181)]:
  - @generaltranslation/supported-locales@2.1.4

## 2.14.54

### Patch Changes

- [#1648](https://github.com/generaltranslation/gt/pull/1648) [`9709a2f`](https://github.com/generaltranslation/gt/commit/9709a2f2b97b9d8239298e39bb31e57692bbffd8) Thanks [@brian-lou](https://github.com/brian-lou)! - Use `gt-project-id` instead of `x-gt-project-id` for API request headers. Update the API key header to use standard `Authorization: Bearer <api-key>` prefix.

- Updated dependencies [[`9709a2f`](https://github.com/generaltranslation/gt/commit/9709a2f2b97b9d8239298e39bb31e57692bbffd8)]:
  - generaltranslation@8.2.18
  - @generaltranslation/python-extractor@0.2.24
  - @generaltranslation/supported-locales@2.1.3

## 2.14.53

### Patch Changes

- [#1642](https://github.com/generaltranslation/gt/pull/1642) [`28b1b59`](https://github.com/generaltranslation/gt/commit/28b1b59d13422ef665490a5500cacaabaa00541d) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Skip enqueue for already translated files

## 2.14.52

### Patch Changes

- Updated dependencies [[`3197028`](https://github.com/generaltranslation/gt/commit/319702855a7b129f95217d41be9f2402680a2f01)]:
  - generaltranslation@8.2.17
  - @generaltranslation/python-extractor@0.2.23
  - @generaltranslation/supported-locales@2.1.2

## 2.14.51

### Patch Changes

- [#1605](https://github.com/generaltranslation/gt/pull/1605) [`69172dc`](https://github.com/generaltranslation/gt/commit/69172dc72e3fe22b6072b4c60e26c3de2cd68494) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Aggregate files on `upload` command. Ensures consistency with `stage` and `translate`

## 2.14.50

### Patch Changes

- [#1586](https://github.com/generaltranslation/gt/pull/1586) [`81d0d09`](https://github.com/generaltranslation/gt/commit/81d0d09db3f0d9d8a2ce7fc45f76bf5dd34fa34a) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Refetch composite content

## 2.14.49

### Patch Changes

- Updated dependencies [[`a41729b`](https://github.com/generaltranslation/gt/commit/a41729b0f6f42ec3bccd6d99299b35eebfb0cc6e)]:
  - gt-remark@1.0.10

## 2.14.48

### Patch Changes

- [#1582](https://github.com/generaltranslation/gt/pull/1582) [`1e5e748`](https://github.com/generaltranslation/gt/commit/1e5e748b1aef33eb58f536496592a6258fc441e5) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Handle Mintlify `$ref` siblings, add omit to composite JSONs

## 2.14.47

### Patch Changes

- Updated dependencies [[`34aae81`](https://github.com/generaltranslation/gt/commit/34aae8107d69e6cc1a54cde5d7645ebcd8e14d21)]:
  - gt-remark@1.0.9

## 2.14.46

### Patch Changes

- [#1534](https://github.com/generaltranslation/gt/pull/1534) [`e64b96d`](https://github.com/generaltranslation/gt/commit/e64b96db770c0049551277b2d4ed1034ad977ce5) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Hash cooked static template literal values during CLI extraction.

## 2.14.45

### Patch Changes

- Updated dependencies [[`1245397`](https://github.com/generaltranslation/gt/commit/12453971eac9dbdea5abac0d2ad67d56e5f1580a)]:
  - gt-remark@1.0.8

## 2.14.44

### Patch Changes

- [#1523](https://github.com/generaltranslation/gt/pull/1523) [`bda984e`](https://github.com/generaltranslation/gt/commit/bda984e3351520e49314d1b3601a362ea9eb7396) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Update Mintlify `$ref` handling

## 2.14.43

### Patch Changes

- [#1502](https://github.com/generaltranslation/gt/pull/1502) [`0c5cb81`](https://github.com/generaltranslation/gt/commit/0c5cb817468acf1b140ec5371aa003c739584579) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Remove default target locales from the setup prompt.

## 2.14.42

### Patch Changes

- [#1491](https://github.com/generaltranslation/gt/pull/1491) [`205c246`](https://github.com/generaltranslation/gt/commit/205c24647b9f50a68358ee6c3332d110a77ce1b3) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Handle derived children with whitespace

## 2.14.41

### Patch Changes

- Updated dependencies [[`e041312`](https://github.com/generaltranslation/gt/commit/e04131263dd61e469db977bcc196dc1283e773d0)]:
  - generaltranslation@8.2.16
  - @generaltranslation/python-extractor@0.2.22
  - @generaltranslation/supported-locales@2.1.1

## 2.14.40

### Patch Changes

- [#1456](https://github.com/generaltranslation/gt/pull/1456) [`8094012`](https://github.com/generaltranslation/gt/commit/8094012f9827f3a35e053776946bea67492da9db) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Handling slash in Mint `url` fields

## 2.14.39

### Patch Changes

- [#1455](https://github.com/generaltranslation/gt/pull/1455) [`cd8fa50`](https://github.com/generaltranslation/gt/commit/cd8fa505c90624160d6ef4d044946b3bf230f646) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Handle Mintlify `docs.json` `directory` field

- [#1448](https://github.com/generaltranslation/gt/pull/1448) [`f19bade`](https://github.com/generaltranslation/gt/commit/f19bade4741e934505e75880218599d27873e864) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Fix CLI binary release builds by resolving Ink's devtools peer dependency and failing binary build scripts on compile errors.

## 2.14.38

### Patch Changes

- Updated dependencies [[`cc4edc1`](https://github.com/generaltranslation/gt/commit/cc4edc1e40d9977125bf6d053fb7f8cdbdd40b05)]:
  - @generaltranslation/supported-locales@2.1.0

## 2.14.58

### Patch Changes

- [#1786](https://github.com/generaltranslation/gt/pull/1786) [`6945a98`](https://github.com/generaltranslation/gt/commit/6945a9871ea260dd999dcb2246c48b21134721f6) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add `requiresReview`

- Updated dependencies [[`6945a98`](https://github.com/generaltranslation/gt/commit/6945a9871ea260dd999dcb2246c48b21134721f6)]:
  - generaltranslation@8.2.19
  - @generaltranslation/python-extractor@0.2.25
  - @generaltranslation/supported-locales@2.1.5

## 2.14.57

## 2.14.56

### Patch Changes

- [#1724](https://github.com/generaltranslation/gt/pull/1724) [`dd0d1cd`](https://github.com/generaltranslation/gt/commit/dd0d1cd0276cd0a158fc3dd73a312502066782a7) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Fix translation file path in `gt-lock.json`

## 2.14.55

### Patch Changes

- Updated dependencies [[`a2a3dd0`](https://github.com/generaltranslation/gt/commit/a2a3dd0bcdce9abe360c406a12fc6bb3bc3ca181)]:
  - @generaltranslation/supported-locales@2.1.4

## 2.14.54

### Patch Changes

- [#1648](https://github.com/generaltranslation/gt/pull/1648) [`9709a2f`](https://github.com/generaltranslation/gt/commit/9709a2f2b97b9d8239298e39bb31e57692bbffd8) Thanks [@brian-lou](https://github.com/brian-lou)! - Use `gt-project-id` instead of `x-gt-project-id` for API request headers. Update the API key header to use standard `Authorization: Bearer <api-key>` prefix.

- Updated dependencies [[`9709a2f`](https://github.com/generaltranslation/gt/commit/9709a2f2b97b9d8239298e39bb31e57692bbffd8)]:
  - generaltranslation@8.2.18
  - @generaltranslation/python-extractor@0.2.24
  - @generaltranslation/supported-locales@2.1.3

## 2.14.53

### Patch Changes

- [#1642](https://github.com/generaltranslation/gt/pull/1642) [`28b1b59`](https://github.com/generaltranslation/gt/commit/28b1b59d13422ef665490a5500cacaabaa00541d) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Skip enqueue for already translated files

## 2.14.52

### Patch Changes

- Updated dependencies [[`3197028`](https://github.com/generaltranslation/gt/commit/319702855a7b129f95217d41be9f2402680a2f01)]:
  - generaltranslation@8.2.17
  - @generaltranslation/python-extractor@0.2.23
  - @generaltranslation/supported-locales@2.1.2

## 2.14.51

### Patch Changes

- [#1605](https://github.com/generaltranslation/gt/pull/1605) [`69172dc`](https://github.com/generaltranslation/gt/commit/69172dc72e3fe22b6072b4c60e26c3de2cd68494) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Aggregate files on `upload` command. Ensures consistency with `stage` and `translate`

## 2.14.50

### Patch Changes

- [#1586](https://github.com/generaltranslation/gt/pull/1586) [`81d0d09`](https://github.com/generaltranslation/gt/commit/81d0d09db3f0d9d8a2ce7fc45f76bf5dd34fa34a) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Refetch composite content

## 2.14.49

### Patch Changes

- Updated dependencies [[`a41729b`](https://github.com/generaltranslation/gt/commit/a41729b0f6f42ec3bccd6d99299b35eebfb0cc6e)]:
  - gt-remark@1.0.10

## 2.14.48

### Patch Changes

- [#1582](https://github.com/generaltranslation/gt/pull/1582) [`1e5e748`](https://github.com/generaltranslation/gt/commit/1e5e748b1aef33eb58f536496592a6258fc441e5) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Handle Mintlify `$ref` siblings, add omit to composite JSONs

## 2.14.47

### Patch Changes

- Updated dependencies [[`34aae81`](https://github.com/generaltranslation/gt/commit/34aae8107d69e6cc1a54cde5d7645ebcd8e14d21)]:
  - gt-remark@1.0.9

## 2.14.46

### Patch Changes

- [#1534](https://github.com/generaltranslation/gt/pull/1534) [`e64b96d`](https://github.com/generaltranslation/gt/commit/e64b96db770c0049551277b2d4ed1034ad977ce5) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Hash cooked static template literal values during CLI extraction.

## 2.14.45

### Patch Changes

- Updated dependencies [[`1245397`](https://github.com/generaltranslation/gt/commit/12453971eac9dbdea5abac0d2ad67d56e5f1580a)]:
  - gt-remark@1.0.8

## 2.14.44

### Patch Changes

- [#1523](https://github.com/generaltranslation/gt/pull/1523) [`bda984e`](https://github.com/generaltranslation/gt/commit/bda984e3351520e49314d1b3601a362ea9eb7396) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Update Mintlify `$ref` handling

## 2.14.43

### Patch Changes

- [#1502](https://github.com/generaltranslation/gt/pull/1502) [`0c5cb81`](https://github.com/generaltranslation/gt/commit/0c5cb817468acf1b140ec5371aa003c739584579) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Remove default target locales from the setup prompt.

## 2.14.42

### Patch Changes

- [#1491](https://github.com/generaltranslation/gt/pull/1491) [`205c246`](https://github.com/generaltranslation/gt/commit/205c24647b9f50a68358ee6c3332d110a77ce1b3) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Handle derived children with whitespace

## 2.14.41

### Patch Changes

- Updated dependencies [[`e041312`](https://github.com/generaltranslation/gt/commit/e04131263dd61e469db977bcc196dc1283e773d0)]:
  - generaltranslation@8.2.16
  - @generaltranslation/python-extractor@0.2.22
  - @generaltranslation/supported-locales@2.1.1

## 2.14.40

### Patch Changes

- [#1456](https://github.com/generaltranslation/gt/pull/1456) [`8094012`](https://github.com/generaltranslation/gt/commit/8094012f9827f3a35e053776946bea67492da9db) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Handling slash in Mint `url` fields

## 2.14.39

### Patch Changes

- [#1455](https://github.com/generaltranslation/gt/pull/1455) [`cd8fa50`](https://github.com/generaltranslation/gt/commit/cd8fa505c90624160d6ef4d044946b3bf230f646) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Handle Mintlify `docs.json` `directory` field

- [#1448](https://github.com/generaltranslation/gt/pull/1448) [`f19bade`](https://github.com/generaltranslation/gt/commit/f19bade4741e934505e75880218599d27873e864) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Fix CLI binary release builds by resolving Ink's devtools peer dependency and failing binary build scripts on compile errors.

## 2.14.38

### Patch Changes

- Updated dependencies [[`cc4edc1`](https://github.com/generaltranslation/gt/commit/cc4edc1e40d9977125bf6d053fb7f8cdbdd40b05)]:
  - @generaltranslation/supported-locales@2.1.0

## 2.14.37

### Patch Changes

- [#1425](https://github.com/generaltranslation/gt/pull/1425) [`a5e6975`](https://github.com/generaltranslation/gt/commit/a5e697561776466763ee1d6cae1f4b905eed581d) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Resolve TypeScript path aliases that point to directory index barrel files during CLI extraction.

## 2.14.36

### Patch Changes

- [#1363](https://github.com/generaltranslation/gt/pull/1363) [`6a0e55b`](https://github.com/generaltranslation/gt/commit/6a0e55b6787b8e05f6c1fef7796e1b8b68f6d87b) Thanks [@bgub](https://github.com/bgub)! - Add an Ink-powered full-screen setup wizard for interactive CLI prompts.

- [#1419](https://github.com/generaltranslation/gt/pull/1419) [`a877a2a`](https://github.com/generaltranslation/gt/commit/a877a2a5bd5ca47b199c6caf53a6d60d96e3a300) Thanks [@bgub](https://github.com/bgub)! - Improve diagnostic messages and package-local diagnostic formatting.

- [#1423](https://github.com/generaltranslation/gt/pull/1423) [`347cb48`](https://github.com/generaltranslation/gt/commit/347cb4844bba2007c7942f3f0e6a2ede4a1aa73e) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Suppress unnecessary project detection warnings for file-only translations.

- Updated dependencies [[`bb3624e`](https://github.com/generaltranslation/gt/commit/bb3624e58546c334c04370a1f5a262238bd040fa), [`a877a2a`](https://github.com/generaltranslation/gt/commit/a877a2a5bd5ca47b199c6caf53a6d60d96e3a300)]:
  - @generaltranslation/format@0.1.1
  - generaltranslation@8.2.15
  - @generaltranslation/python-extractor@0.2.21
  - @generaltranslation/supported-locales@2.0.73

## 2.14.35

### Patch Changes

- [#1408](https://github.com/generaltranslation/gt/pull/1408) [`425d3e4`](https://github.com/generaltranslation/gt/commit/425d3e4e6c61afd108c65c27f7693ba2470b33c6) Thanks [@bgub](https://github.com/bgub)! - Use @generaltranslation/format directly for shared formatting and locale helpers.

- Updated dependencies [[`73f3ac1`](https://github.com/generaltranslation/gt/commit/73f3ac1308df11c1e6230c13c1999bfc5f6afc99), [`425d3e4`](https://github.com/generaltranslation/gt/commit/425d3e4e6c61afd108c65c27f7693ba2470b33c6)]:
  - @generaltranslation/format@0.1.0
  - generaltranslation@8.2.14
  - @generaltranslation/python-extractor@0.2.20

## 2.14.34

### Patch Changes

- [#1385](https://github.com/generaltranslation/gt/pull/1385) [`bcb2b91`](https://github.com/generaltranslation/gt/commit/bcb2b91581d1edb134a451f9713c3a899e32282a) Thanks [@bgub](https://github.com/bgub)! - Warn when duplicate source update IDs include hashless entries.

- [#1379](https://github.com/generaltranslation/gt/pull/1379) [`e88fd39`](https://github.com/generaltranslation/gt/commit/e88fd399683868d5af1fe2b0ba2974fe5b17d7a7) Thanks [@bgub](https://github.com/bgub)! - Tighten public and API metadata types, and handle metadata entries without hashes in the CLI.

- Updated dependencies [[`e88fd39`](https://github.com/generaltranslation/gt/commit/e88fd399683868d5af1fe2b0ba2974fe5b17d7a7), [`95f852a`](https://github.com/generaltranslation/gt/commit/95f852ae086ac79d2c446f4d3072d8fd18688796)]:
  - generaltranslation@8.2.13
  - @generaltranslation/python-extractor@0.2.19

## 2.14.33

### Patch Changes

- Updated dependencies [[`9eae4d9`](https://github.com/generaltranslation/gt/commit/9eae4d93476688b621c739683c8bac64cbf50bf0)]:
  - generaltranslation@8.2.12
  - @generaltranslation/python-extractor@0.2.18

## 2.14.32

### Patch Changes

- [#1338](https://github.com/generaltranslation/gt/pull/1338) [`66b5df5`](https://github.com/generaltranslation/gt/commit/66b5df57a69d224345ad0a6191437ba8aca3a19d) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Generate explicit relative import paths in `loadTranslations.js` for local
  translation files.

- [#1314](https://github.com/generaltranslation/gt/pull/1314) [`a13629f`](https://github.com/generaltranslation/gt/commit/a13629f2c5e5a2fcc22c34704507bcc591174825) Thanks [@bgub](https://github.com/bgub)! - Show a warning download status when completed files are missing from the download response.

## 2.14.31

### Patch Changes

- Updated dependencies [[`fecaf93`](https://github.com/generaltranslation/gt/commit/fecaf93d1dcae65598b3f81b8eeabaeb35be13c6)]:
  - generaltranslation@8.2.11
  - @generaltranslation/python-extractor@0.2.17

## 2.14.30

### Patch Changes

- [#1304](https://github.com/generaltranslation/gt/pull/1304) [`c15ecf5`](https://github.com/generaltranslation/gt/commit/c15ecf581821a2feac72f53c5470b5b9b163564a) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Sort JSON keys when outputting translation files for deterministic output

## 2.14.29

### Patch Changes

- Updated dependencies [[`a6c4adb`](https://github.com/generaltranslation/gt/commit/a6c4adbc46f3297bad11bf9f9d2eba7ba545c90a)]:
  - @generaltranslation/python-extractor@0.2.16

## 2.14.28

### Patch Changes

- [#1295](https://github.com/generaltranslation/gt/pull/1295) [`17cf156`](https://github.com/generaltranslation/gt/commit/17cf156403de524a665903c9d45262acf4dbe657) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Pass metadata to for tagged templates

## 2.14.27

### Patch Changes

- [#1285](https://github.com/generaltranslation/gt/pull/1285) [`0404f04`](https://github.com/generaltranslation/gt/commit/0404f04be055275048ab3db03013cecb0d3d9153) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: silent error on download file failure

- [#1277](https://github.com/generaltranslation/gt/pull/1277) [`5eae67c`](https://github.com/generaltranslation/gt/commit/5eae67c47b14edf65f7a8911559aa154db19f437) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Improve transformationFormat error message and normalize casing so lowercase values like "po" work in gt.config.json.

- Updated dependencies [[`20276d0`](https://github.com/generaltranslation/gt/commit/20276d03cc1494e79d93d9dc131eee2815a4fae6)]:
  - generaltranslation@8.2.10
  - @generaltranslation/python-extractor@0.2.15

## 2.14.26

### Patch Changes

- [#1290](https://github.com/generaltranslation/gt/pull/1290) [`7172355`](https://github.com/generaltranslation/gt/commit/71723554db498946450606442c2a42c23caf8abb) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - chore: fix release

## 2.14.25

### Patch Changes

- Updated dependencies [[`ce0933a`](https://github.com/generaltranslation/gt/commit/ce0933ab102d34a0c38634f7c2b0d634c9a620a8)]:
  - generaltranslation@8.2.9
  - @generaltranslation/python-extractor@0.2.14

## 2.14.24

### Patch Changes

- [#1287](https://github.com/generaltranslation/gt/pull/1287) [`37f9e7e`](https://github.com/generaltranslation/gt/commit/37f9e7eb2d78df4008c9b64d782f6ebe53f5ef5d) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: release versioning

## 2.14.23

### Patch Changes

- [#1282](https://github.com/generaltranslation/gt/pull/1282) [`756f963`](https://github.com/generaltranslation/gt/commit/756f963c370243ecca09cda4824d666d58c04b1c) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Add PyPI distribution support for the GT CLI.

## 2.14.22

### Patch Changes

- [#1248](https://github.com/generaltranslation/gt/pull/1248) [`b12d57d`](https://github.com/generaltranslation/gt/commit/b12d57dab1d5cb1f602c5ac24a702b48cda7f11e) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Add PO/POT file format support and transformFormat plumbing for API uploads and CLI file downloads.

- Updated dependencies [[`b12d57d`](https://github.com/generaltranslation/gt/commit/b12d57dab1d5cb1f602c5ac24a702b48cda7f11e)]:
  - generaltranslation@8.2.8
  - @generaltranslation/python-extractor@0.2.13

## 2.14.21

### Patch Changes

- [#1261](https://github.com/generaltranslation/gt/pull/1261) [`a2c5c2e`](https://github.com/generaltranslation/gt/commit/a2c5c2e8c748c9d3d81dc3c99800ea17e2f2c9b9) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix(cli): enforcement of gt-react-native and gt-react sync

## 2.14.20

### Patch Changes

- Updated dependencies [[`e3a8008`](https://github.com/generaltranslation/gt/commit/e3a8008ed0a3ab82d053f549265f9de7829e94c5), [`fc3c699`](https://github.com/generaltranslation/gt/commit/fc3c699d2c952710cc975e26629ac309063dcbc7)]:
  - generaltranslation@8.2.7
  - @generaltranslation/python-extractor@0.2.12

## 2.14.19

### Patch Changes

- [#1244](https://github.com/generaltranslation/gt/pull/1244) [`c4c8b9c`](https://github.com/generaltranslation/gt/commit/c4c8b9c0429ce10d98ebdfaabc1213bd85a572bf) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Updating Mintlify $ref handling

- Updated dependencies [[`8b75420`](https://github.com/generaltranslation/gt/commit/8b7542091233fb2c87284a365cc9ab8ce70371d3)]:
  - generaltranslation@8.2.6
  - @generaltranslation/python-extractor@0.2.11

## 2.14.18

### Patch Changes

- [#1243](https://github.com/generaltranslation/gt/pull/1243) [`a0e19f6`](https://github.com/generaltranslation/gt/commit/a0e19f64a17d1a439d2352a6bc3ca7390c4ed401) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Handling Mintlify $ref

## 2.14.17

### Patch Changes

- [#1220](https://github.com/generaltranslation/gt/pull/1220) [`d5bfe1d`](https://github.com/generaltranslation/gt/commit/d5bfe1d0768006eda5842a548651c6be73d69a55) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: cross file resolution failure on relative imports

## 2.14.16

### Patch Changes

- Updated dependencies [[`02ef6fc`](https://github.com/generaltranslation/gt/commit/02ef6fcbd979247b9157e768e5a07b3285aaa6ec)]:
  - generaltranslation@8.2.5
  - @generaltranslation/python-extractor@0.2.10

## 2.14.15

### Patch Changes

- [#1213](https://github.com/generaltranslation/gt/pull/1213) [`38e21c1`](https://github.com/generaltranslation/gt/commit/38e21c10bcbd2c5b767793b9659583cf6d03c867) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Fix inline content extraction for gt-tanstack-start projects. The CLI now correctly detects gt-tanstack-start in package.json, routes it to ReactCLI, and scans imports from gt-tanstack-start for translatable content like `<T>` components.

## 2.14.14

### Patch Changes

- Updated dependencies [[`151f516`](https://github.com/generaltranslation/gt/commit/151f51686e52e70176f659a5d297a074a17fe20f)]:
  - generaltranslation@8.2.4
  - @generaltranslation/python-extractor@0.2.9

## 2.14.13

### Patch Changes

- [#1207](https://github.com/generaltranslation/gt/pull/1207) [`792f96d`](https://github.com/generaltranslation/gt/commit/792f96d92386985f424bd40f678564b2371b8b47) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: runtime translation

- Updated dependencies [[`792f96d`](https://github.com/generaltranslation/gt/commit/792f96d92386985f424bd40f678564b2371b8b47)]:
  - generaltranslation@8.2.3
  - @generaltranslation/python-extractor@0.2.8

## 2.14.12

### Patch Changes

- [#1205](https://github.com/generaltranslation/gt/pull/1205) [`aea881c`](https://github.com/generaltranslation/gt/commit/aea881c7009eea528338872da9afe175484cec8d) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Hash postprocessed source content

## 2.14.11

### Patch Changes

- [#1196](https://github.com/generaltranslation/gt/pull/1196) [`cf8bee6`](https://github.com/generaltranslation/gt/commit/cf8bee67159eeafccf22ac06861905b0a672f64a) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Fix CLI silently creating `gt.config.json` when running commands like `gt stage` in directories without a config file. Commands that require a config now exit with a clear error message pointing users to `gt init`. Config creation is only handled by the init/setup wizard.

- [#1199](https://github.com/generaltranslation/gt/pull/1199) [`1828cd4`](https://github.com/generaltranslation/gt/commit/1828cd4eafb1f3ea868b437b914c844670d2c50f) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - chore: enable autoderive for jsx

- [#1201](https://github.com/generaltranslation/gt/pull/1201) [`fbb9d26`](https://github.com/generaltranslation/gt/commit/fbb9d268dbee58142e305b9076e44000205d5437) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - chore: customize autoderive

## 2.14.10

### Patch Changes

- [#1195](https://github.com/generaltranslation/gt/pull/1195) [`2090de3`](https://github.com/generaltranslation/gt/commit/2090de3613b9684fd43adc3b83f677bc33c1d9a6) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - refactor: standardize naming convention for "autoderive"

## 2.14.9

### Patch Changes

- [#1191](https://github.com/generaltranslation/gt/pull/1191) [`0c24b75`](https://github.com/generaltranslation/gt/commit/0c24b7563005a967a2b8916fabf60ee203466087) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: Derive JSX tracing behavior for variable declarations

## 2.14.8

### Patch Changes

- [#1187](https://github.com/generaltranslation/gt/pull/1187) [`9281fe5`](https://github.com/generaltranslation/gt/commit/9281fe5d9c2f3e35b67ccedb9c444aebbb6a8bd1) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix(cli): extend autoderive gt msg

- [#1185](https://github.com/generaltranslation/gt/pull/1185) [`121be24`](https://github.com/generaltranslation/gt/commit/121be24def7f9dc464b8589bf0be14d04ac3e6e1) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: exploration of properties for Branch and Plural during multiplication step

- [#1186](https://github.com/generaltranslation/gt/pull/1186) [`7a3c7de`](https://github.com/generaltranslation/gt/commit/7a3c7de8e5d5103bd9fec893a677a13068f822e6) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Warn when Mintlify docs.json contains unsupported $ref fields

## 2.14.7

## 2.14.6

### Patch Changes

- [#1173](https://github.com/generaltranslation/gt/pull/1173) [`6b0b56b`](https://github.com/generaltranslation/gt/commit/6b0b56b2253e389913fe67eb19f0ba6ebf2c7a53) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - add context derivation

- Updated dependencies [[`6b0b56b`](https://github.com/generaltranslation/gt/commit/6b0b56b2253e389913fe67eb19f0ba6ebf2c7a53)]:
  - @generaltranslation/python-extractor@0.2.7

## 2.14.5

### Patch Changes

- [#1174](https://github.com/generaltranslation/gt/pull/1174) [`4730814`](https://github.com/generaltranslation/gt/commit/4730814799ba5487b45477094c6ca581ac56c3ff) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: recursive string translation function resolution

## 2.14.4

### Patch Changes

- [#1158](https://github.com/generaltranslation/gt/pull/1158) [`5b85ccd`](https://github.com/generaltranslation/gt/commit/5b85ccd80b93b91eae9c873b258a13b6a57443c8) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - add auto injection for jsx translation

- Updated dependencies [[`5b85ccd`](https://github.com/generaltranslation/gt/commit/5b85ccd80b93b91eae9c873b258a13b6a57443c8)]:
  - generaltranslation@8.2.2
  - @generaltranslation/python-extractor@0.2.6

## 2.14.3

### Patch Changes

- [#1168](https://github.com/generaltranslation/gt/pull/1168) [`55d7ccd`](https://github.com/generaltranslation/gt/commit/55d7ccd82683992f8d9a0cfa9d380dd95b24b85e) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Record re-merged files for postprocessing

## 2.14.2

### Patch Changes

- [#1161](https://github.com/generaltranslation/gt/pull/1161) [`eca3d8d`](https://github.com/generaltranslation/gt/commit/eca3d8d8298969258bb4ab576b698c48cfbc318f) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Update logo blocks in READMEs

- Updated dependencies [[`eca3d8d`](https://github.com/generaltranslation/gt/commit/eca3d8d8298969258bb4ab576b698c48cfbc318f)]:
  - gt-remark@1.0.7
  - generaltranslation@8.2.1
  - @generaltranslation/python-extractor@0.2.5

## 2.14.1

### Patch Changes

- [#1162](https://github.com/generaltranslation/gt/pull/1162) [`faa90dc`](https://github.com/generaltranslation/gt/commit/faa90dca8f855712f0f99cd9c9644fb2cf69524f) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Make `git` tagging command default behavior

## 2.14.0

### Minor Changes

- [#1153](https://github.com/generaltranslation/gt/pull/1153) [`df6bea8`](https://github.com/generaltranslation/gt/commit/df6bea819a4274018d6d99c7d3e00e7c5372ccbc) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Add `<RelativeTime>` component for localized relative time formatting
  - New `<RelativeTime>` component with two usage modes:
    - Auto-select unit from a Date: `<RelativeTime>{someDate}</RelativeTime>` → "2 hours ago"
    - Explicit value + unit: `<RelativeTime value={-1} unit="day" />` → "yesterday"
  - Core: `_selectRelativeTimeUnit()` auto-selects the best unit (seconds → minutes → hours → days → weeks → months → years)
  - Core: `formatRelativeTimeFromDate()` standalone function and `GT.formatRelativeTimeFromDate()` class method
  - Week unit included in auto-selection thresholds (7-27 days)
  - CLI, compiler, and SWC plugin updated to recognize `RelativeTime` as a variable component

### Patch Changes

- [#1160](https://github.com/generaltranslation/gt/pull/1160) [`9d2349c`](https://github.com/generaltranslation/gt/commit/9d2349cfc41862d9e3d8364659b678055b9fa290) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Adding translation tagging

- Updated dependencies [[`9d2349c`](https://github.com/generaltranslation/gt/commit/9d2349cfc41862d9e3d8364659b678055b9fa290), [`df6bea8`](https://github.com/generaltranslation/gt/commit/df6bea819a4274018d6d99c7d3e00e7c5372ccbc)]:
  - generaltranslation@8.2.0
  - @generaltranslation/python-extractor@0.2.4

## 2.13.3

### Patch Changes

- [#1156](https://github.com/generaltranslation/gt/pull/1156) [`0606939`](https://github.com/generaltranslation/gt/commit/0606939da3b78c7423688fd8ee5cbb6af035c193) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add branch ID to lockfile during staging

## 2.13.2

### Patch Changes

- [#1147](https://github.com/generaltranslation/gt/pull/1147) [`d7d9b99`](https://github.com/generaltranslation/gt/commit/d7d9b9952f3a96dde2b89f206d47c491d503727f) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - chore: add support for multiple format types

- Updated dependencies [[`d7d9b99`](https://github.com/generaltranslation/gt/commit/d7d9b9952f3a96dde2b89f206d47c491d503727f)]:
  - generaltranslation@8.1.23
  - @generaltranslation/python-extractor@0.2.3

## 2.13.1

### Patch Changes

- [#1145](https://github.com/generaltranslation/gt/pull/1145) [`16521f8`](https://github.com/generaltranslation/gt/commit/16521f83be814ca75be7956b00fc644e60f72e8e) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: add string datatype formatting

- Updated dependencies [[`16521f8`](https://github.com/generaltranslation/gt/commit/16521f83be814ca75be7956b00fc644e60f72e8e)]:
  - generaltranslation@8.1.22
  - @generaltranslation/python-extractor@0.2.2

## 2.13.0

### Minor Changes

- [#1141](https://github.com/generaltranslation/gt/pull/1141) [`4820643`](https://github.com/generaltranslation/gt/commit/4820643665d5aecacc34c52707c0c81bf4da18ca) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: auto derive for the t() function

## 2.12.1

### Patch Changes

- [#1140](https://github.com/generaltranslation/gt/pull/1140) [`46e089c`](https://github.com/generaltranslation/gt/commit/46e089c63725acc2c478a4c1965bebd6f2d2cc0e) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Adding staged status to `gt-lock.json`, adding `useLatestAvailableVersion` flag to core download

- Updated dependencies [[`d688831`](https://github.com/generaltranslation/gt/commit/d688831d124f9719357100a93e5a7c37729e751e), [`46e089c`](https://github.com/generaltranslation/gt/commit/46e089c63725acc2c478a4c1965bebd6f2d2cc0e)]:
  - generaltranslation@8.1.21
  - @generaltranslation/python-extractor@0.2.1

## 2.12.0

### Minor Changes

- [#1137](https://github.com/generaltranslation/gt/pull/1137) [`f8993aa`](https://github.com/generaltranslation/gt/commit/f8993aabe07acdfaf8a97177f038c408a8fc4c45) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: object derivation

### Patch Changes

- Updated dependencies [[`f8993aa`](https://github.com/generaltranslation/gt/commit/f8993aabe07acdfaf8a97177f038c408a8fc4c45)]:
  - @generaltranslation/python-extractor@0.2.0

## 2.11.3

### Patch Changes

- [#1133](https://github.com/generaltranslation/gt/pull/1133) [`4de22d7`](https://github.com/generaltranslation/gt/commit/4de22d7548b5d34c0d7e465132878d192c2f41e0) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Extending publish step to save-local and upload commands

## 2.11.2

### Patch Changes

- [#1125](https://github.com/generaltranslation/gt/pull/1125) [`c3f8a78`](https://github.com/generaltranslation/gt/commit/c3f8a782f692fd69998a44b8116a3adfab6ea7c8) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Fix logo URLs in README files (updated to `/brand/gt-logo-*.svg`)

- [#1132](https://github.com/generaltranslation/gt/pull/1132) [`a83a130`](https://github.com/generaltranslation/gt/commit/a83a130944193ec4b9784fb7687808936e175d19) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Make CDN unpublish behavior opt-in

- Updated dependencies [[`c3f8a78`](https://github.com/generaltranslation/gt/commit/c3f8a782f692fd69998a44b8116a3adfab6ea7c8)]:
  - generaltranslation@8.1.20
  - gt-remark@1.0.6
  - @generaltranslation/python-extractor@0.1.6

## 2.11.1

### Patch Changes

- [#1129](https://github.com/generaltranslation/gt/pull/1129) [`aabe764`](https://github.com/generaltranslation/gt/commit/aabe76422bfbba80ed3453667f82f01b1a195281) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: derivation support for the t macro

- Updated dependencies [[`aabe764`](https://github.com/generaltranslation/gt/commit/aabe76422bfbba80ed3453667f82f01b1a195281), [`84c1443`](https://github.com/generaltranslation/gt/commit/84c1443bda85ccbd8d8dbf56ede341de974db522)]:
  - @generaltranslation/python-extractor@0.1.5
  - generaltranslation@8.1.19

## 2.11.0

### Minor Changes

- [#1122](https://github.com/generaltranslation/gt/pull/1122) [`6d516a7`](https://github.com/generaltranslation/gt/commit/6d516a784f1192f7758689fcf4557e8a19de740a) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Adding CDN publishing for all file types

### Patch Changes

- Updated dependencies [[`6d516a7`](https://github.com/generaltranslation/gt/commit/6d516a784f1192f7758689fcf4557e8a19de740a)]:
  - generaltranslation@8.1.18
  - @generaltranslation/python-extractor@0.1.4

## 2.10.8

### Patch Changes

- [#1123](https://github.com/generaltranslation/gt/pull/1123) [`3f6242c`](https://github.com/generaltranslation/gt/commit/3f6242cd5775ff894fecffe4c8279059eebf008a) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Move includeSourceCodeContext flag into files.gt

## 2.10.7

### Patch Changes

- [#1118](https://github.com/generaltranslation/gt/pull/1118) [`de6a2d1`](https://github.com/generaltranslation/gt/commit/de6a2d1caa150383c70844b3ee6b9b2e66f77769) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add t macro

## 2.10.6

### Patch Changes

- [#1062](https://github.com/generaltranslation/gt/pull/1062) [`2274e23`](https://github.com/generaltranslation/gt/commit/2274e23d448c8a96d661d30e5c7fc737814c1fb0) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - refactor: rename static to derive, and deprecate static

- Updated dependencies [[`2274e23`](https://github.com/generaltranslation/gt/commit/2274e23d448c8a96d661d30e5c7fc737814c1fb0)]:
  - generaltranslation@8.1.17
  - @generaltranslation/python-extractor@0.1.3

## 2.10.5

### Patch Changes

- [#1116](https://github.com/generaltranslation/gt/pull/1116) [`31d7229`](https://github.com/generaltranslation/gt/commit/31d7229e3893b712e2007369e8b3d219bcc9bde8) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Adding v2 of `gt-lock.json`

## 2.10.4

### Patch Changes

- [#1113](https://github.com/generaltranslation/gt/pull/1113) [`7e2bbc5`](https://github.com/generaltranslation/gt/commit/7e2bbc575d9d2bcc358bfa11c880a7bf4aac8636) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add string translation function t()

## 2.10.3

### Patch Changes

- [#1110](https://github.com/generaltranslation/gt/pull/1110) [`38ecda0`](https://github.com/generaltranslation/gt/commit/38ecda003b6873464e350aff0463a8dc64030565) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Adding monorepo GT package version check, remove writing to agent files

## 2.10.2

### Patch Changes

- [#1108](https://github.com/generaltranslation/gt/pull/1108) [`2dff603`](https://github.com/generaltranslation/gt/commit/2dff6036382040438a3fa8bbd4c2475da7617f93) Thanks [@brian-lou](https://github.com/brian-lou)! - Fix string behavior

## 2.10.1

### Patch Changes

- [#1105](https://github.com/generaltranslation/gt/pull/1105) [`952a515`](https://github.com/generaltranslation/gt/commit/952a51528c298ad2466ca6cb73302eae06f56c45) Thanks [@brian-lou](https://github.com/brian-lou)! - Fix --force behavior

## 2.10.0

### Minor Changes

- [#1104](https://github.com/generaltranslation/gt/pull/1104) [`51430bd`](https://github.com/generaltranslation/gt/commit/51430bd1d85a4937ff3b4dcd0090d79e3b4c1504) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Adding metadata support for keyed file types

### Patch Changes

- [#1101](https://github.com/generaltranslation/gt/pull/1101) [`437a389`](https://github.com/generaltranslation/gt/commit/437a3898f1daa0a40ac033c2cc1bb94b4a0fd86b) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: remove tw content json from init

- [#1103](https://github.com/generaltranslation/gt/pull/1103) [`7164ceb`](https://github.com/generaltranslation/gt/commit/7164ceb9785863cdf4dc659fe5bd0f87511a5bed) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Extract code metadata

## 2.9.0

### Minor Changes

- [#1099](https://github.com/generaltranslation/gt/pull/1099) [`e364093`](https://github.com/generaltranslation/gt/commit/e3640931cf0ca2df08dcadbae30b1668e14a3ed8) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add twilio json support for cli

### Patch Changes

- Updated dependencies [[`e364093`](https://github.com/generaltranslation/gt/commit/e3640931cf0ca2df08dcadbae30b1668e14a3ed8)]:
  - generaltranslation@8.1.16
  - @generaltranslation/python-extractor@0.1.2

## 2.8.2

### Patch Changes

- [#1098](https://github.com/generaltranslation/gt/pull/1098) [`612ace4`](https://github.com/generaltranslation/gt/commit/612ace4bb30aaa3406b949931c8ffdb3f43ebd9f) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: upload supporting composite json

- Updated dependencies [[`1793010`](https://github.com/generaltranslation/gt/commit/1793010ea33ceceba307832195433ff3b7f1143e)]:
  - generaltranslation@8.1.15
  - @generaltranslation/python-extractor@0.1.1

## 2.8.1

### Patch Changes

- [#1093](https://github.com/generaltranslation/gt/pull/1093) [`69a13a5`](https://github.com/generaltranslation/gt/commit/69a13a5791254ebb4a2679321d24fecebb1fef11) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: support for temporary structural transforms

## 2.8.0

### Minor Changes

- [#1088](https://github.com/generaltranslation/gt/pull/1088) [`2cad388`](https://github.com/generaltranslation/gt/commit/2cad38875e4dccdd7d90de3eba6997eb75371db3) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add python support for registration

### Patch Changes

- Updated dependencies [[`2cad388`](https://github.com/generaltranslation/gt/commit/2cad38875e4dccdd7d90de3eba6997eb75371db3)]:
  - @generaltranslation/python-extractor@0.1.0

## 2.7.1

### Patch Changes

- [#1085](https://github.com/generaltranslation/gt/pull/1085) [`dad7824`](https://github.com/generaltranslation/gt/commit/dad78246d164b201d4fc14c89213cc04f21c8b76) Thanks [@brian-lou](https://github.com/brian-lou)! - feat: Auth wizard supports both types of key creation

- [#1082](https://github.com/generaltranslation/gt/pull/1082) [`3cb3bbd`](https://github.com/generaltranslation/gt/commit/3cb3bbd13046e6c1f6f9d4b5286669b96b4a85b2) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Bumping CLI timeouts

- [#1076](https://github.com/generaltranslation/gt/pull/1076) [`19ae4eb`](https://github.com/generaltranslation/gt/commit/19ae4eb0baf7e6f15d19f9fad384621d38d73d57) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Apply style guide to error messages and warnings: remove "Please", simplify verbose phrasing, fix `in-line` → `inline`.

- Updated dependencies [[`dad7824`](https://github.com/generaltranslation/gt/commit/dad78246d164b201d4fc14c89213cc04f21c8b76)]:
  - generaltranslation@8.1.14

## 2.7.0

### Minor Changes

- [#1069](https://github.com/generaltranslation/gt/pull/1069) [`ff38c7c`](https://github.com/generaltranslation/gt/commit/ff38c7c72886882ddb8851fc8173e1ba863d0078) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add new gt package

## 2.6.31

### Patch Changes

- [#1070](https://github.com/generaltranslation/gt/pull/1070) [`516979d`](https://github.com/generaltranslation/gt/commit/516979d36cd16c4bc9080ea7dc06b7e299200919) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Handle case where all jobs fail

## 2.6.30

### Patch Changes

- [#1068](https://github.com/generaltranslation/gt/pull/1068) [`94b95ef`](https://github.com/generaltranslation/gt/commit/94b95ef662b81dac51416ecc64f3318339171f0b) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: runtime calculation for the injection of 'data-' attribute in jsx

- [#1066](https://github.com/generaltranslation/gt/pull/1066) [`7b4837f`](https://github.com/generaltranslation/gt/commit/7b4837fe44e387c4de812d9b3f7fc394cb24e49e) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Wrapping text node URLs for Mintlify MDX to align with their parser

## 2.6.29

### Patch Changes

- Updated dependencies [[`21b3304`](https://github.com/generaltranslation/gt/commit/21b33040774f9638fdf7edcfcf7170246a36fbec)]:
  - generaltranslation@8.1.13

## 2.6.28

### Patch Changes

- [#1063](https://github.com/generaltranslation/gt/pull/1063) [`e7b1bb0`](https://github.com/generaltranslation/gt/commit/e7b1bb079145809d66296c0ad6628079f784b88e) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Adding CJK parser to gt-remark, bumping CLI

- Updated dependencies [[`e7b1bb0`](https://github.com/generaltranslation/gt/commit/e7b1bb079145809d66296c0ad6628079f784b88e)]:
  - gt-remark@1.0.5

## 2.6.27

### Patch Changes

- [#1051](https://github.com/generaltranslation/gt/pull/1051) [`d36d4b8`](https://github.com/generaltranslation/gt/commit/d36d4b8459626c552c143fbdfa6d01f647a66533) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: string list registration

## 2.6.26

### Patch Changes

- [#1046](https://github.com/generaltranslation/gt/pull/1046) [`47918b7`](https://github.com/generaltranslation/gt/commit/47918b7a4c38967fe2148d972f0a3c740e0bc25d) Thanks [@brian-lou](https://github.com/brian-lou)! - Update /translate endpoint

- Updated dependencies [[`47918b7`](https://github.com/generaltranslation/gt/commit/47918b7a4c38967fe2148d972f0a3c740e0bc25d)]:
  - generaltranslation@8.1.12

## 2.6.25

### Patch Changes

- [#1040](https://github.com/generaltranslation/gt/pull/1040) [`d7bc63f`](https://github.com/generaltranslation/gt/commit/d7bc63f497534eede92138c8836bc84169600ff1) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - chore: expose enqueue and upload commands

## 2.6.24

### Patch Changes

- [#1036](https://github.com/generaltranslation/gt/pull/1036) [`5fc08d0`](https://github.com/generaltranslation/gt/commit/5fc08d0028b7936b5916a048786bedc3b13e0042) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Fix: Update composite JSONs when non-translatable content changes, fix bug where `save-local` update composite key index

## 2.6.23

### Patch Changes

- [#1034](https://github.com/generaltranslation/gt/pull/1034) [`7cd02ba`](https://github.com/generaltranslation/gt/commit/7cd02ba200c8645de01527a88f7cf32346e67d12) Thanks [@brian-lou](https://github.com/brian-lou)! - Modularize API logic; add retry for 5XX errors

- Updated dependencies [[`7cd02ba`](https://github.com/generaltranslation/gt/commit/7cd02ba200c8645de01527a88f7cf32346e67d12)]:
  - generaltranslation@8.1.11

## 2.6.22

### Patch Changes

- [#1029](https://github.com/generaltranslation/gt/pull/1029) [`c3dcd6f`](https://github.com/generaltranslation/gt/commit/c3dcd6f9390e8516c6c0c1eee373e587b38c4772) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: compatability interface issue with types

## 2.6.21

### Patch Changes

- [#1021](https://github.com/generaltranslation/gt/pull/1021) [`4cbf7da`](https://github.com/generaltranslation/gt/commit/4cbf7da4bb0d202e2b7c8a6995566538b71856e9) Thanks [@brian-lou](https://github.com/brian-lou)! - Use default branch name instead of placeholder

- Updated dependencies [[`9e99e94`](https://github.com/generaltranslation/gt/commit/9e99e945cbf9e31990930e3428468f64d7240da5)]:
  - generaltranslation@8.1.10

## 2.6.20

### Patch Changes

- [#1019](https://github.com/generaltranslation/gt/pull/1019) [`4dd02f0`](https://github.com/generaltranslation/gt/commit/4dd02f00309bfdbc8a2d49c1d4986ead1f28ac8b) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: default branch fallback

## 2.6.19

### Patch Changes

- [#1014](https://github.com/generaltranslation/gt/pull/1014) [`e421292`](https://github.com/generaltranslation/gt/commit/e421292739807db8696d7912da8b92731fb34b2b) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - refactor: library names

- [#1018](https://github.com/generaltranslation/gt/pull/1018) [`3ac2e30`](https://github.com/generaltranslation/gt/commit/3ac2e30dcd76bf5819f1a385397eb59bcc158732) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: gt-react-native inline tx

## 2.6.18

### Patch Changes

- [#1009](https://github.com/generaltranslation/gt/pull/1009) [`ffd6995`](https://github.com/generaltranslation/gt/commit/ffd6995d57e5444157071696e533ee29abcc2df4) Thanks [@pie575](https://github.com/pie575)! - added ai instructions on how to use the gt library

- [#1013](https://github.com/generaltranslation/gt/pull/1013) [`d01b29c`](https://github.com/generaltranslation/gt/commit/d01b29c0f5a4442f49a1ab6d8d5ee72403c6fa17) Thanks [@pie575](https://github.com/pie575)! - added flag to update-instructions add comments to ai files even if they weren't there before

- [#1007](https://github.com/generaltranslation/gt/pull/1007) [`7aaac80`](https://github.com/generaltranslation/gt/commit/7aaac80b67f4f6ffa8d9ef9aa00f6fc669596003) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - chore: add gt-node support

## 2.6.17

### Patch Changes

- [#1005](https://github.com/generaltranslation/gt/pull/1005) [`ca125b3`](https://github.com/generaltranslation/gt/commit/ca125b3212675b27fa756b8cad80b7a1f21f8306) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add handling of `openapi` field in group nodes for Mintlify docs

## 2.6.16

### Patch Changes

- [#1002](https://github.com/generaltranslation/gt/pull/1002) [`8f8368a`](https://github.com/generaltranslation/gt/commit/8f8368a8723f79c4ebe56129bac03cb6cb33eec8) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: branch detection vercel

## 2.6.15

### Patch Changes

- [#999](https://github.com/generaltranslation/gt/pull/999) [`09f3e68`](https://github.com/generaltranslation/gt/commit/09f3e6829243decffa795251d46c9e6a0d1ed878) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Allow `sharedStaticAssets` configuration to mirror shared asset structure

## 2.6.14

### Patch Changes

- [#996](https://github.com/generaltranslation/gt/pull/996) [`13714ba`](https://github.com/generaltranslation/gt/commit/13714ba951bd56e7b897e81ee529661da3dec01a) Thanks [@brian-lou](https://github.com/brian-lou)! - Change pino transport

- [#998](https://github.com/generaltranslation/gt/pull/998) [`9661270`](https://github.com/generaltranslation/gt/commit/966127076152d8a6d911324947942a05bd31cf6e) Thanks [@brian-lou](https://github.com/brian-lou)! - Disable branching by default

## 2.6.13

### Patch Changes

- [#995](https://github.com/generaltranslation/gt/pull/995) [`b33e1fd`](https://github.com/generaltranslation/gt/commit/b33e1fd3073b23c2cc5db900619fb4c8d4a64c1f) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Improve warning display for CLI

- Updated dependencies [[`4a66903`](https://github.com/generaltranslation/gt/commit/4a669031f74a0b20783709752ab7fc0ab40869df)]:
  - generaltranslation@8.1.9

## 2.6.12

### Patch Changes

- [#992](https://github.com/generaltranslation/gt/pull/992) [`776a12f`](https://github.com/generaltranslation/gt/commit/776a12f5ac2fbc3bb832d96ca337fcbadbf1fd49) Thanks [@brian-lou](https://github.com/brian-lou)! - Enable branching for default; graceful fallback

## 2.6.11

### Patch Changes

- [#988](https://github.com/generaltranslation/gt/pull/988) [`efdf632`](https://github.com/generaltranslation/gt/commit/efdf632acab7cdd4d1819408d808bd4ac05bc7c8) Thanks [@pie575](https://github.com/pie575)! - Added function to export errors as json from running validate

## 2.6.10

### Patch Changes

- [#986](https://github.com/generaltranslation/gt/pull/986) [`b943ac2`](https://github.com/generaltranslation/gt/commit/b943ac200d8ec41219b3c09a669f94590fec0f65) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - chore: include branchid in gt config

## 2.6.9

### Patch Changes

- [#984](https://github.com/generaltranslation/gt/pull/984) [`bfd90d5`](https://github.com/generaltranslation/gt/commit/bfd90d596f925ce0ab56d856994d1fb11cd55dc2) Thanks [@brian-lou](https://github.com/brian-lou)! - Fix versionid calculation

## 2.6.8

### Patch Changes

- [#981](https://github.com/generaltranslation/gt/pull/981) [`fca3a25`](https://github.com/generaltranslation/gt/commit/fca3a2583eb7f21bc3ef13516351d479f7bef882) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Handling source file movement to persist existing translations instead of retranslating

- Updated dependencies [[`fca3a25`](https://github.com/generaltranslation/gt/commit/fca3a2583eb7f21bc3ef13516351d479f7bef882)]:
  - generaltranslation@8.1.8

## 2.6.7

### Patch Changes

- [#975](https://github.com/generaltranslation/gt/pull/975) [`18d6672`](https://github.com/generaltranslation/gt/commit/18d6672c45d1cafe93817aec67fa60c70a1c7567) Thanks [@brian-lou](https://github.com/brian-lou)! - Add branch config options

- [#978](https://github.com/generaltranslation/gt/pull/978) [`73238cf`](https://github.com/generaltranslation/gt/commit/73238cf4d55e8b42c10c870c6a525df9ff36c338) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Fixing `save-local` behavior for composite JSONs

## 2.6.6

### Patch Changes

- [#974](https://github.com/generaltranslation/gt/pull/974) [`ba07f07`](https://github.com/generaltranslation/gt/commit/ba07f078079a4ae0d07231fb98fee1a4668a5a39) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Fixing `save-local` behavior for composite JSONs

## 2.6.5

### Patch Changes

- [#971](https://github.com/generaltranslation/gt/pull/971) [`821b0f0`](https://github.com/generaltranslation/gt/commit/821b0f05bab247e4d4c91cabc3ccfd45d672d25f) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Adding `experimentalLocalizeRelativeAssets` config option to handle asset paths

## 2.6.4

### Patch Changes

- [#969](https://github.com/generaltranslation/gt/pull/969) [`0fef5cb`](https://github.com/generaltranslation/gt/commit/0fef5cb5266a0aa6ccdf2dc8778ee913eb145b5d) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add flag for Mintlify docs to infer title from source file name when missing title in YAML frontmatter

## 2.6.3

### Patch Changes

- [#967](https://github.com/generaltranslation/gt/pull/967) [`bc52a1d`](https://github.com/generaltranslation/gt/commit/bc52a1ddc8ef11540681215b8a9b0ab54e1b3bca) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Reverting Mintlify-specific `docs.json` file filtering

## 2.6.2

### Patch Changes

- [#964](https://github.com/generaltranslation/gt/pull/964) [`e0da677`](https://github.com/generaltranslation/gt/commit/e0da677827434c5bfda945557f643c4468a2dac6) Thanks [@pie575](https://github.com/pie575)! - Refactor parseJSX and parseStringFunction

- [#966](https://github.com/generaltranslation/gt/pull/966) [`f446e01`](https://github.com/generaltranslation/gt/commit/f446e01754671d3586feb811c036d317a8693039) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add config flag to filter Mintlify files based on `docs.json` pages

## 2.6.1

### Patch Changes

- [#960](https://github.com/generaltranslation/gt/pull/960) [`eb07e8c`](https://github.com/generaltranslation/gt/commit/eb07e8ce1b610551437b40f96c72ac76d0af7b67) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - chore: upload shared id for static content

- Updated dependencies [[`eb07e8c`](https://github.com/generaltranslation/gt/commit/eb07e8ce1b610551437b40f96c72ac76d0af7b67)]:
  - generaltranslation@8.1.7

## 2.6.0

### Minor Changes

- [#958](https://github.com/generaltranslation/gt/pull/958) [`c64d5d1`](https://github.com/generaltranslation/gt/commit/c64d5d1bc7fda78294e09b93c4a4e08d576409fc) Thanks [@pie575](https://github.com/pie575)! - CLI New Default Workflow

## 2.5.49

### Patch Changes

- [#953](https://github.com/generaltranslation/gt/pull/953) [`4fca112`](https://github.com/generaltranslation/gt/commit/4fca1123d797883b8ad73a770ad177b5068a4707) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add handling for OpenAPI configurations via Mintlify's `docs.json`

## 2.5.48

### Patch Changes

- Updated dependencies [[`feada39`](https://github.com/generaltranslation/gt/commit/feada3918ad78a1584f07245ac158c2d994a38da)]:
  - generaltranslation@8.1.6

## 2.5.47

### Patch Changes

- [#947](https://github.com/generaltranslation/gt/pull/947) [`5dccb20`](https://github.com/generaltranslation/gt/commit/5dccb20c94080aba17685d0ef623882b446cb39b) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Fix to avoid anchor ID double escaping during parse fallback on MDX

## 2.5.46

### Patch Changes

- [#945](https://github.com/generaltranslation/gt/pull/945) [`3f0da49`](https://github.com/generaltranslation/gt/commit/3f0da498beaff2fe697cbf785bd1cc5fa069d93d) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add escaping of anchor ID syntax to all files passed in as MDX via gt.config.json

## 2.5.45

### Patch Changes

- [#944](https://github.com/generaltranslation/gt/pull/944) [`0a58f13`](https://github.com/generaltranslation/gt/commit/0a58f13c9d25938a5e12644349248ce18aebb796) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add option to skip file validation when passing for translation

- [#942](https://github.com/generaltranslation/gt/pull/942) [`0cb890b`](https://github.com/generaltranslation/gt/commit/0cb890b84d775b360de0d8f6ed2b1ec8aeaa0af2) Thanks [@archie-mckenzie](https://github.com/archie-mckenzie)! - Refreshed CLI setup wizard flow

## 2.5.44

### Patch Changes

- [#936](https://github.com/generaltranslation/gt/pull/936) [`45ee200`](https://github.com/generaltranslation/gt/commit/45ee20016ff82ea07008e053e296146a0e925841) Thanks [@brian-lou](https://github.com/brian-lou)! - Create Locadex AI Agent link in gtx-cli init command

## 2.5.43

### Patch Changes

- [#933](https://github.com/generaltranslation/gt/pull/933) [`a9aae8c`](https://github.com/generaltranslation/gt/commit/a9aae8c7d22a074ef490b4f4a563a64ae50cd444) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Fixing handling of [locale] placeholder in blob patterns

## 2.5.42

### Patch Changes

- [#932](https://github.com/generaltranslation/gt/pull/932) [`dcdd751`](https://github.com/generaltranslation/gt/commit/dcdd7516edfe2e51ed633c79bc2045fb14fd938b) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: compiler cli deps when installed at the same time caused an bug in npm with the esbuild version

## 2.5.41

### Patch Changes

- [#929](https://github.com/generaltranslation/gt/pull/929) [`ca7b778`](https://github.com/generaltranslation/gt/commit/ca7b7785cc28817c154900933ac7be2098a10faf) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Auto-update OpenAPI spec paths when specs are modified

## 2.5.40

### Patch Changes

- [#927](https://github.com/generaltranslation/gt/pull/927) [`f0f86f3`](https://github.com/generaltranslation/gt/commit/f0f86f3c2dbb90d43029f64def2b3dc43584bad7) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Adding YAML support for Mintlify OpenAPI configurations

## 2.5.39

### Patch Changes

- [#920](https://github.com/generaltranslation/gt/pull/920) [`3071d23`](https://github.com/generaltranslation/gt/commit/3071d2396f67e1e0a907878ec4555c314b2e5c52) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: bin release

## 2.5.38

### Patch Changes

- [#921](https://github.com/generaltranslation/gt/pull/921) [`1aece7c`](https://github.com/generaltranslation/gt/commit/1aece7c23081a0b26d6d0e58e0fc76ba18b80b47) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Bumping CLI minor version to avoid npm release conflict

## 2.5.37

### Patch Changes

- [#911](https://github.com/generaltranslation/gt/pull/911) [`6af64c0`](https://github.com/generaltranslation/gt/commit/6af64c04fa6e3d6332a206d9b68fa1a46de1c002) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Adding `experimentalCanonicalLocaleKeys` option to `gt.config.json`. It overrides alias configurations when setting keys in a JSON schema

- [#908](https://github.com/generaltranslation/gt/pull/908) [`1e7e52f`](https://github.com/generaltranslation/gt/commit/1e7e52f3a77835887ff187ffeb99d6e3dc2a9e6c) Thanks [@brian-lou](https://github.com/brian-lou)! - Fix timeout logic; Refactor upload command

- Updated dependencies [[`1e7e52f`](https://github.com/generaltranslation/gt/commit/1e7e52f3a77835887ff187ffeb99d6e3dc2a9e6c)]:
  - generaltranslation@8.1.5

## 2.5.36

### Patch Changes

- [#806](https://github.com/generaltranslation/gt/pull/806) [`d59dd40`](https://github.com/generaltranslation/gt/commit/d59dd40e7b042e2bb4e718f17f3b2e764165151f) Thanks [@archie-mckenzie](https://github.com/archie-mckenzie)! - feat: declareStatic()

- Updated dependencies [[`d59dd40`](https://github.com/generaltranslation/gt/commit/d59dd40e7b042e2bb4e718f17f3b2e764165151f)]:
  - generaltranslation@8.1.4

## 2.5.35

### Patch Changes

- [#905](https://github.com/generaltranslation/gt/pull/905) [`e73bf82`](https://github.com/generaltranslation/gt/commit/e73bf820422771a59408eb643e22ef7f99682b9f) Thanks [@brian-lou](https://github.com/brian-lou)! - Fix CLI failure handling

## 2.5.34

### Patch Changes

- [#904](https://github.com/generaltranslation/gt/pull/904) [`51d412f`](https://github.com/generaltranslation/gt/commit/51d412f503bbb838daaaca47fc8165873ce1857e) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Assign `save-local` changes to most recent download

## 2.5.33

### Patch Changes

- [#901](https://github.com/generaltranslation/gt/pull/901) [`6320663`](https://github.com/generaltranslation/gt/commit/6320663e032aa4b8a337e08423a5be7215260e87) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: release error

## 2.5.32

### Patch Changes

- [#899](https://github.com/generaltranslation/gt/pull/899) [`94edf07`](https://github.com/generaltranslation/gt/commit/94edf07fb5a05130da967ffb1e76577667e9dff0) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: bin release

## 2.5.31

### Patch Changes

- [#895](https://github.com/generaltranslation/gt/pull/895) [`a64277c`](https://github.com/generaltranslation/gt/commit/a64277cd1d633899f4ac0977b389ccfa00660512) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: support for cli execution independent of package resolution

## 2.5.30

### Patch Changes

- [#896](https://github.com/generaltranslation/gt/pull/896) [`443ee73`](https://github.com/generaltranslation/gt/commit/443ee73395a514eec448b03810cb871062bf5b2a) Thanks [@brian-lou](https://github.com/brian-lou)! - Fix dry-run error conditions

## 2.5.29

### Patch Changes

- [#892](https://github.com/generaltranslation/gt/pull/892) [`48b2771`](https://github.com/generaltranslation/gt/commit/48b2771aa7666e8f94f485f86acf32525d26bd3f) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Fixing handling of OpenAPI paths for Mintlify

## 2.5.28

### Patch Changes

- [#883](https://github.com/generaltranslation/gt/pull/883) [`e113d8d`](https://github.com/generaltranslation/gt/commit/e113d8d8fb5e37f45a4aa77544e8f4666519bfe8) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Send file paths in translation metadata

- [#885](https://github.com/generaltranslation/gt/pull/885) [`22ef3ec`](https://github.com/generaltranslation/gt/commit/22ef3ecb9c2a41a5d982684cc2d45834be11ae5b) Thanks [@brian-lou](https://github.com/brian-lou)! - Add shared flags to CLI save-local command

- [#886](https://github.com/generaltranslation/gt/pull/886) [`8ba1edf`](https://github.com/generaltranslation/gt/commit/8ba1edfa838fe9209ae6fa5fe154e7c991be9aa6) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Handle Mintlify anchor IDs containing escaped characters

- Updated dependencies [[`e113d8d`](https://github.com/generaltranslation/gt/commit/e113d8d8fb5e37f45a4aa77544e8f4666519bfe8)]:
  - generaltranslation@8.1.3

## 2.5.27

### Patch Changes

- [#880](https://github.com/generaltranslation/gt/pull/880) [`3dc7b64`](https://github.com/generaltranslation/gt/commit/3dc7b6460cd05ddcb656a247602f4f50b06312fd) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Hotfix: sending format metadata to the API during build time translation

- Updated dependencies [[`3dc7b64`](https://github.com/generaltranslation/gt/commit/3dc7b6460cd05ddcb656a247602f4f50b06312fd)]:
  - generaltranslation@8.1.2

## 2.5.26

### Patch Changes

- [#878](https://github.com/generaltranslation/gt/pull/878) [`5624f1c`](https://github.com/generaltranslation/gt/commit/5624f1c074ff9cb2065ed85dbb30fae24939f53e) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Updating Mintlify preset to include `experimentalSort`

## 2.5.25

### Patch Changes

- [#876](https://github.com/generaltranslation/gt/pull/876) [`28bd6d5`](https://github.com/generaltranslation/gt/commit/28bd6d5f1ed50658da2e3adc5b59a40804b00b02) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Adding experimental alphabetical sort for JSONs with locales as keys

## 2.5.24

### Patch Changes

- [#860](https://github.com/generaltranslation/gt/pull/860) [`37bac4c`](https://github.com/generaltranslation/gt/commit/37bac4ce11689a2f729efbcb2e052205447a7f71) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - chore: support for max char

- Updated dependencies [[`37bac4c`](https://github.com/generaltranslation/gt/commit/37bac4ce11689a2f729efbcb2e052205447a7f71)]:
  - generaltranslation@8.1.1

## 2.5.23

### Patch Changes

- Updated dependencies [[`3e8ceb4`](https://github.com/generaltranslation/gt/commit/3e8ceb4526530d38eae469b05e8bf273d5ca05ac)]:
  - generaltranslation@8.1.0

## 2.5.22

### Patch Changes

- [#870](https://github.com/generaltranslation/gt/pull/870) [`4291258`](https://github.com/generaltranslation/gt/commit/42912587a51da045c0b578ac71699fda4a8fcc26) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Persist style of YAML frontmatter when applying Mintlify OpenAPI postprocessing

## 2.5.21

### Patch Changes

- [#868](https://github.com/generaltranslation/gt/pull/868) [`34499ce`](https://github.com/generaltranslation/gt/commit/34499ce8407d4b96dea1b4db7a92225e8118fc56) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Removing `"openapi"` top level config, adding as option under `"options.mintlify.openapi"`. Also adding a `jsonSchema` preset for `openapi`.

## 2.5.20

### Patch Changes

- Updated dependencies [[`997a5df`](https://github.com/generaltranslation/gt/commit/997a5df6ac355b49a77e768935f9017af689de21)]:
  - generaltranslation@8.0.6

## 2.5.19

### Patch Changes

- [#853](https://github.com/generaltranslation/gt/pull/853) [`02abd0a`](https://github.com/generaltranslation/gt/commit/02abd0a970a09c514744982f06169f385dfdd972) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Including hash of post-processed files in `gt-lock.json` to avoid unnecessary saves when calling `save-local`

## 2.5.18

### Patch Changes

- [#851](https://github.com/generaltranslation/gt/pull/851) [`cf5f0e3`](https://github.com/generaltranslation/gt/commit/cf5f0e3f1537c304b7ea5703714ffb4956a7f6f4) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Skip anchor ID fallback in codeblocks to avoid adding anchors to comments

## 2.5.17

### Patch Changes

- [#848](https://github.com/generaltranslation/gt/pull/848) [`db4ab5c`](https://github.com/generaltranslation/gt/commit/db4ab5cad2726d78dc7c4e4dd7f3a83adaa1fcfb) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Adding OpenAPI handling via `gt.config.json`

## 2.5.16

### Patch Changes

- [#843](https://github.com/generaltranslation/gt/pull/843) [`b135cbe`](https://github.com/generaltranslation/gt/commit/b135cbed44b259619697d9a429ba61c434bed7b5) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Job polling correctly resolves locale aliases

## 2.5.15

### Patch Changes

- [#838](https://github.com/generaltranslation/gt/pull/838) [`3a3d45b`](https://github.com/generaltranslation/gt/commit/3a3d45be0b454fb017ad4b75a772df1c8aaee65e) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Adding fallback when localizing static imports

## 2.5.14

### Patch Changes

- [#837](https://github.com/generaltranslation/gt/pull/837) [`0772b57`](https://github.com/generaltranslation/gt/commit/0772b5714f1cfe8af5f5edcdf6bcb28125a1536f) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Making experimentalAddHeaderAnchorIds independent of experimentalLocalizeStaticUrls and fetching anchor IDs from source files when present

- [#835](https://github.com/generaltranslation/gt/pull/835) [`79225fb`](https://github.com/generaltranslation/gt/commit/79225fb3bbea3bb7a453cc237c619b67dd0dd3da) Thanks [@brian-lou](https://github.com/brian-lou)! - When using --force translate, also force files to re-download

## 2.5.13

### Patch Changes

- [#833](https://github.com/generaltranslation/gt/pull/833) [`30a04f9`](https://github.com/generaltranslation/gt/commit/30a04f955c64013daf2a32480fb33b3d4e08d678) Thanks [@brian-lou](https://github.com/brian-lou)! - Add txt file translation support

- Updated dependencies [[`30a04f9`](https://github.com/generaltranslation/gt/commit/30a04f955c64013daf2a32480fb33b3d4e08d678)]:
  - generaltranslation@8.0.5

## 2.5.12

### Patch Changes

- [#816](https://github.com/generaltranslation/gt/pull/816) [`e42a442`](https://github.com/generaltranslation/gt/commit/e42a44280442e588b82b3fe1aff52f1e53aa8605) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add gt-i18n, a pure js library for translation

- Updated dependencies [[`e42a442`](https://github.com/generaltranslation/gt/commit/e42a44280442e588b82b3fe1aff52f1e53aa8605)]:
  - generaltranslation@8.0.4

## 2.5.11

### Patch Changes

- [#827](https://github.com/generaltranslation/gt/pull/827) [`35197d0`](https://github.com/generaltranslation/gt/commit/35197d075670411dcdd2ddc93fd5eaf021cd924b) Thanks [@brian-lou](https://github.com/brian-lou)! - Pin @clack/prompts version

## 2.5.10

### Patch Changes

- [#825](https://github.com/generaltranslation/gt/pull/825) [`a9bdf21`](https://github.com/generaltranslation/gt/commit/a9bdf21d9ec80edc190b32b963dfe19c5fe2ea33) Thanks [@brian-lou](https://github.com/brian-lou)! - Fix init write files

## 2.5.9

### Patch Changes

- [#823](https://github.com/generaltranslation/gt/pull/823) [`afbd29a`](https://github.com/generaltranslation/gt/commit/afbd29a34b051c76fce387269c4eb4a2e00a5831) Thanks [@brian-lou](https://github.com/brian-lou)! - Deprecate old 'setup' command -> Use 'init' instead. New 'setup' command runs project setup

- Updated dependencies [[`afbd29a`](https://github.com/generaltranslation/gt/commit/afbd29a34b051c76fce387269c4eb4a2e00a5831)]:
  - generaltranslation@8.0.3

## 2.5.8

### Patch Changes

- [#821](https://github.com/generaltranslation/gt/pull/821) [`321854a`](https://github.com/generaltranslation/gt/commit/321854ad881ca07b6a0207b3b0cbc004c6c0f5a4) Thanks [@brian-lou](https://github.com/brian-lou)! - Refactor CLI Logging behavior

## 2.5.7

### Patch Changes

- [#819](https://github.com/generaltranslation/gt/pull/819) [`50338d2`](https://github.com/generaltranslation/gt/commit/50338d2192e2882a4192273a7bbf12d39939c209) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Adding sorting by locale order

## 2.5.6

### Patch Changes

- [#817](https://github.com/generaltranslation/gt/pull/817) [`80eef0e`](https://github.com/generaltranslation/gt/commit/80eef0e0f61d5a07ed850aa39b25e81bddd12b34) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: Static component resolution edge cases

## 2.5.5

### Patch Changes

- [#815](https://github.com/generaltranslation/gt/pull/815) [`e7d25b0`](https://github.com/generaltranslation/gt/commit/e7d25b06a3e1d7ca404d64257570b88e7b0d1915) Thanks [@brian-lou](https://github.com/brian-lou)! - Batch enqueue jobs

- Updated dependencies [[`e7d25b0`](https://github.com/generaltranslation/gt/commit/e7d25b06a3e1d7ca404d64257570b88e7b0d1915)]:
  - generaltranslation@8.0.2

## 2.5.4

### Patch Changes

- [#807](https://github.com/generaltranslation/gt/pull/807) [`293a5a3`](https://github.com/generaltranslation/gt/commit/293a5a3ceba2321eed7b1271ca955331995f40a7) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add handling of shared static assets

## 2.5.3

### Patch Changes

- Updated dependencies [[`f98c504`](https://github.com/generaltranslation/gt/commit/f98c504f1e025024b3e1e5e16a0271e86ed095fa)]:
  - generaltranslation@8.0.1

## 2.5.2

### Patch Changes

- [#798](https://github.com/generaltranslation/gt/pull/798) [`cf475e4`](https://github.com/generaltranslation/gt/commit/cf475e4db92199cf61f9179b7d678ed3aa116c98) Thanks [@brian-lou](https://github.com/brian-lou)! - Test OIDC

## 2.5.1

### Patch Changes

- [#796](https://github.com/generaltranslation/gt/pull/796) [`855a653`](https://github.com/generaltranslation/gt/commit/855a6538e2a080fc73d97585df2a838f02a3d00a) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: remove null vals from jsx children

## 2.5.0

### Minor Changes

- [#788](https://github.com/generaltranslation/gt/pull/788) [`99e4648`](https://github.com/generaltranslation/gt/commit/99e46486ae2046c689e0045372d63c4eb3dc5d48) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - More information: https://https://generaltranslation.com/en-US/blog/gt-next_v6_8_0

  feat: static component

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

## 2.4.15

### Patch Changes

- [#792](https://github.com/generaltranslation/gt/pull/792) [`b6d6869`](https://github.com/generaltranslation/gt/commit/b6d686917316f6ed44130a54509459a7f9ee35fa) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Skipping over JSON and YAML files with failing parse to avoid crashing

## 2.4.14

### Patch Changes

- Updated dependencies [[`3da05a1`](https://github.com/generaltranslation/gt/commit/3da05a12a37a62ace3c7e321aa2fed5a4af52ad9)]:
  - generaltranslation@7.9.1

## 2.4.13

### Patch Changes

- Updated dependencies [[`93881f1`](https://github.com/generaltranslation/gt/commit/93881f159455a9bbc13d14e7fec9befa60998ba3)]:
  - generaltranslation@7.9.0

## 2.4.12

### Patch Changes

- [#782](https://github.com/generaltranslation/gt/pull/782) [`155fc2c`](https://github.com/generaltranslation/gt/commit/155fc2c987078b2ffc12c55abb65bb7ff16eb09b) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: only throw errors in development for invalid icu strings

## 2.4.11

### Patch Changes

- [#780](https://github.com/generaltranslation/gt/pull/780) [`c048320`](https://github.com/generaltranslation/gt/commit/c048320ae0daf91bebf65145aba6fb15c2f3612d) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Fix CLI parsing for nbsp characters

## 2.4.10

### Patch Changes

- [#778](https://github.com/generaltranslation/gt/pull/778) [`0d8f414`](https://github.com/generaltranslation/gt/commit/0d8f4144696873b15f0aaa6744bdb7390d472279) Thanks [@SamEggert](https://github.com/SamEggert)! - skip dynamic expressions for HTML content props in parseJSX

## 2.4.9

### Patch Changes

- [#774](https://github.com/generaltranslation/gt/pull/774) [`87dab40`](https://github.com/generaltranslation/gt/commit/87dab40efc9469d6ba3b3dc143d7d7a27422f7b0) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Hiding saving local translations behind the --save-local flag

## 2.4.8

### Patch Changes

- Updated dependencies [[`7434c15`](https://github.com/generaltranslation/gt/commit/7434c1503c2a62bdb90d4058f903a56331276365)]:
  - generaltranslation@7.8.0

## 2.4.7

### Patch Changes

- [#767](https://github.com/generaltranslation/gt/pull/767) [`b27a947`](https://github.com/generaltranslation/gt/commit/b27a947a46d2ad802278d79d45d25cdccd7193d5) Thanks [@brian-lou](https://github.com/brian-lou)! - Fix monorepo in-line string resolution

## 2.4.6

### Patch Changes

- [#763](https://github.com/generaltranslation/gt/pull/763) [`b6a79a8`](https://github.com/generaltranslation/gt/commit/b6a79a868630725eb1106faaa2c385c305891e9c) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Allow lists for overrides in gt.config.json

## 2.4.5

### Patch Changes

- [#759](https://github.com/generaltranslation/gt/pull/759) [`cf04026`](https://github.com/generaltranslation/gt/commit/cf04026df7072af60999f281ba342a1baa58f7ff) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Migrating downloaded-versions.json to gt-lock.json, make .gt and .locadex interchangable

## 2.4.4

### Patch Changes

- Updated dependencies [[`7ba2e84`](https://github.com/generaltranslation/gt/commit/7ba2e8412b608aa3415f4865dc26adbbd3daa236)]:
  - generaltranslation@7.7.3

## 2.4.3

### Patch Changes

- [#755](https://github.com/generaltranslation/gt/pull/755) [`20ec920`](https://github.com/generaltranslation/gt/commit/20ec920ecf3fb04e464f281400429c68f3c1a701) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Passing project locales as part of translation setup process

- Updated dependencies [[`20ec920`](https://github.com/generaltranslation/gt/commit/20ec920ecf3fb04e464f281400429c68f3c1a701)]:
  - generaltranslation@7.7.2

## 2.4.2

### Patch Changes

- [#753](https://github.com/generaltranslation/gt/pull/753) [`bd0bc26`](https://github.com/generaltranslation/gt/commit/bd0bc265192d5b51618a537a92122cd6eeae6e4d) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: avoid downloading files when using --publish flag

## 2.4.1

### Patch Changes

- [#751](https://github.com/generaltranslation/gt/pull/751) [`7114780`](https://github.com/generaltranslation/gt/commit/71147803bf3e4cf21556ffb9b5f77756e283a32a) Thanks [@SamEggert](https://github.com/SamEggert)! - transform for yaml files -- retrieve file format in downloadFileBatch

- Updated dependencies [[`7114780`](https://github.com/generaltranslation/gt/commit/71147803bf3e4cf21556ffb9b5f77756e283a32a)]:
  - generaltranslation@7.7.1

## 2.4.0

### Minor Changes

- [#745](https://github.com/generaltranslation/gt/pull/745) [`5208937`](https://github.com/generaltranslation/gt/commit/520893719480b40774ccd749fe73727cf490f46c) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Adding local translation editing. Local user edits to translation will now be saved and used to inform future translations of the same file.

### Patch Changes

- Updated dependencies [[`5208937`](https://github.com/generaltranslation/gt/commit/520893719480b40774ccd749fe73727cf490f46c)]:
  - generaltranslation@7.7.0

## 2.3.15

### Patch Changes

- [#741](https://github.com/generaltranslation/gt/pull/741) [`559c0bf`](https://github.com/generaltranslation/gt/commit/559c0bfa7ff9e6664f65317eddbab419682a3c95) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Avoid localizing relative MDX links

## 2.3.14

### Patch Changes

- [#739](https://github.com/generaltranslation/gt/pull/739) [`7afed0b`](https://github.com/generaltranslation/gt/commit/7afed0bda5be08d83bbe75cca9fb657ff5a50dae) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Only post-process files downloaded by gtx-cli on current run

## 2.3.13

### Patch Changes

- Updated dependencies [[`ed93e41`](https://github.com/generaltranslation/gt/commit/ed93e419e9547e6f2353d99f896702016f8ba751)]:
  - generaltranslation@7.6.5

## 2.3.12

### Patch Changes

- [#735](https://github.com/generaltranslation/gt/pull/735) [`8e4612e`](https://github.com/generaltranslation/gt/commit/8e4612e0b2c426d64153b6ca460e619fa29cb8e8) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: auto enable gt compiler in default config

## 2.3.11

### Patch Changes

- [#732](https://github.com/generaltranslation/gt/pull/732) [`bcd8272`](https://github.com/generaltranslation/gt/commit/bcd8272576ff02432e39cf1887a48b4f566eb752) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Added freezing when fetching translations for unmodified source files. This will keep any local changes until retranslation is triggered or --force-download is used

## 2.3.10

### Patch Changes

- [#731](https://github.com/generaltranslation/gt/pull/731) [`6896570`](https://github.com/generaltranslation/gt/commit/68965708f43f1bdd0315aa96ce69b6ef6d68260d) Thanks [@SamEggert](https://github.com/SamEggert)! - check for gt.config.json in the .locadex directory

## 2.3.9

### Patch Changes

- [#715](https://github.com/generaltranslation/gt/pull/715) [`cc6c06a`](https://github.com/generaltranslation/gt/commit/cc6c06abf0ad0f00f55825e85d59d199ffbec263) Thanks [@brian-lou](https://github.com/brian-lou)! - Instead of throwing errors, CLI will now call process.exit

## 2.3.8

### Patch Changes

- [#713](https://github.com/generaltranslation/gt/pull/713) [`b8feb26`](https://github.com/generaltranslation/gt/commit/b8feb2638613f54b76b5f3768edc6039db512c53) Thanks [@SamEggert](https://github.com/SamEggert)! - rename clearLocaleFolders to clearLocaleDirs

## 2.3.7

### Patch Changes

- [#710](https://github.com/generaltranslation/gt/pull/710) [`8325bae`](https://github.com/generaltranslation/gt/commit/8325bae9a8661a0b269131ac6dadefab327c5b2c) Thanks [@SamEggert](https://github.com/SamEggert)! - add clearLocaleFolders option

## 2.3.6

### Patch Changes

- [#698](https://github.com/generaltranslation/gt/pull/698) [`9eefc14`](https://github.com/generaltranslation/gt/commit/9eefc14577013fcfa699344c4a950c12d3b3350b) Thanks [@brian-lou](https://github.com/brian-lou)! - Switch monorepo package manager to pnpm (no new features or bugs fixed). Please report issues to https://github.com/generaltranslation/gt

- Updated dependencies [[`9eefc14`](https://github.com/generaltranslation/gt/commit/9eefc14577013fcfa699344c4a950c12d3b3350b)]:
  - gt-remark@1.0.2
  - generaltranslation@7.6.4

## 2.3.5

### Patch Changes

- [#687](https://github.com/generaltranslation/gt/pull/687) [`99a1958`](https://github.com/generaltranslation/gt/commit/99a1958124d532bb3817f76a69d5232d9eb26f76) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: showing superfluous warning for composite json paths

## 2.3.4

### Patch Changes

- [#671](https://github.com/generaltranslation/gt/pull/671) [`b8c19d1`](https://github.com/generaltranslation/gt/commit/b8c19d13c0ab18a3f9376ebb940d9985cee6d961) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Fixing --force command in gtx-cli

## 2.3.3

### Patch Changes

- [#665](https://github.com/generaltranslation/gt/pull/665) [`814cb12`](https://github.com/generaltranslation/gt/commit/814cb122e68a51ea1a513e9f6e51249af345db64) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Migrating CLI to gt-remark plugin, updating plugin

- Updated dependencies [[`814cb12`](https://github.com/generaltranslation/gt/commit/814cb122e68a51ea1a513e9f6e51249af345db64)]:
  - gt-remark@1.0.1

## 2.3.2

### Patch Changes

- [#660](https://github.com/generaltranslation/gt/pull/660) [`2ddff43`](https://github.com/generaltranslation/gt/commit/2ddff430817ad61e996b516c539b6b7b944e618e) Thanks [@brian-lou](https://github.com/brian-lou)! - Update API utility functions

- Updated dependencies [[`2ddff43`](https://github.com/generaltranslation/gt/commit/2ddff430817ad61e996b516c539b6b7b944e618e)]:
  - generaltranslation@7.6.2

## 2.3.1

### Patch Changes

- [#655](https://github.com/generaltranslation/gt/pull/655) [`26a296c`](https://github.com/generaltranslation/gt/commit/26a296c113666dde77165c260dfb692bb8611ade) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Addng literal braces ('{' and '}') to list of characters to escape during AST stringify

## 2.3.0

### Minor Changes

- [#651](https://github.com/generaltranslation/gt/pull/651) [`3e5705b`](https://github.com/generaltranslation/gt/commit/3e5705bc96005441798619fec97574fa15a5a2bd) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Split up file upload into source/translation specific uploads; added project setup visibility

### Patch Changes

- Updated dependencies [[`3e5705b`](https://github.com/generaltranslation/gt/commit/3e5705bc96005441798619fec97574fa15a5a2bd)]:
  - generaltranslation@7.6.0

## 2.2.0

### Minor Changes

- [#638](https://github.com/generaltranslation/gt/pull/638) [`16bf30d`](https://github.com/generaltranslation/gt/commit/16bf30d70a0599ec863305f4f7a5a0852dd07e5d) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add locale aliasing

### Patch Changes

- Updated dependencies [[`16bf30d`](https://github.com/generaltranslation/gt/commit/16bf30d70a0599ec863305f4f7a5a0852dd07e5d)]:
  - generaltranslation@7.5.0

## 2.1.21

### Patch Changes

- [#645](https://github.com/generaltranslation/gt/pull/645) [`58cfaee`](https://github.com/generaltranslation/gt/commit/58cfaee5cc1dcd187f0b72b2761f96c19b4f313e) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Escaping HTML to avoid parsing issues from MDX consumers

## 2.1.20

### Patch Changes

- [#643](https://github.com/generaltranslation/gt/pull/643) [`4f553c0`](https://github.com/generaltranslation/gt/commit/4f553c00c119f272edc5ccb3616f2d0effec8586) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Removing custom configuration on remarkStringify

## 2.1.19

### Patch Changes

- [#641](https://github.com/generaltranslation/gt/pull/641) [`4c67f77`](https://github.com/generaltranslation/gt/commit/4c67f775ee892b47eebcc3178c00ad6547a84d84) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Encoding placeholders that break MDX parse

## 2.1.18

### Patch Changes

- [#637](https://github.com/generaltranslation/gt/pull/637) [`9c40a3c`](https://github.com/generaltranslation/gt/commit/9c40a3c729bf690381959679078c11c9c29bcdf2) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Skipping over empty files when sending for translation

## 2.1.17

### Patch Changes

- [#635](https://github.com/generaltranslation/gt/pull/635) [`10aa051`](https://github.com/generaltranslation/gt/commit/10aa051592cea43f772615da200c8615d4dd1a78) Thanks [@brian-lou](https://github.com/brian-lou)! - Create dictionary with uuid to reduce flakiness

## 2.1.16

### Patch Changes

- [#630](https://github.com/generaltranslation/gt/pull/630) [`1f0dc1b`](https://github.com/generaltranslation/gt/commit/1f0dc1b17f22737263938998f5c516e0aa136b1a) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Adding localization of import paths to MDX files

## 2.1.15

### Patch Changes

- [#622](https://github.com/generaltranslation/gt/pull/622) [`f5f888d`](https://github.com/generaltranslation/gt/commit/f5f888d79319ac79f3cde12588d1e24ec2003b25) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Skipping invalid (cannot be parsed by AST) MDX files when generating translations

## 2.1.14

### Patch Changes

- [#623](https://github.com/generaltranslation/gt/pull/623) [`288d2c6`](https://github.com/generaltranslation/gt/commit/288d2c657ff46eb5f4a5cdbc76ecc3f9be85228f) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add --force flag for overwriting cached translations

- Updated dependencies [[`288d2c6`](https://github.com/generaltranslation/gt/commit/288d2c657ff46eb5f4a5cdbc76ecc3f9be85228f)]:
  - generaltranslation@7.4.2

## 2.1.13

### Patch Changes

- [#620](https://github.com/generaltranslation/gt/pull/620) [`1404b8f`](https://github.com/generaltranslation/gt/commit/1404b8feda21acdfba42483d496c61816babd327) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Display warning on MDX header mismatch instead of failure

## 2.1.12

### Patch Changes

- [#618](https://github.com/generaltranslation/gt/pull/618) [`195b65f`](https://github.com/generaltranslation/gt/commit/195b65fcbdebc027156ba04409b48f3ad175e20f) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: src sepcification

## 2.1.11

### Patch Changes

- [#610](https://github.com/generaltranslation/gt/pull/610) [`bfb4f53`](https://github.com/generaltranslation/gt/commit/bfb4f53658c785520373af53a1e9fadb6eca2d0b) Thanks [@SamEggert](https://github.com/SamEggert)! - create loadTranslations.js when user specifies local translations in gtx-cli init

## 2.1.10

### Patch Changes

- [#600](https://github.com/generaltranslation/gt/pull/600) [`e94aac2`](https://github.com/generaltranslation/gt/commit/e94aac2b2554a279245d090b0872f6f64eb71c62) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Added handling of fragment URLs (i.e. href="#my-mdx-id") for correct routing across locales.

## 2.1.9

### Patch Changes

- [#604](https://github.com/generaltranslation/gt/pull/604) [`43c6a76`](https://github.com/generaltranslation/gt/commit/43c6a76be3d3be420e892b86188ef41c45ae8ffe) Thanks [@archie-mckenzie](https://github.com/archie-mckenzie)! - Refactored useGT and useMessages in order to make useMessages function like an unlintable useGT

## 2.1.8

### Patch Changes

- [#599](https://github.com/generaltranslation/gt/pull/599) [`5950592`](https://github.com/generaltranslation/gt/commit/5950592ca44197915216ec5c8e26f9714cb4f55c) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: msg() function

## 2.1.8

### Patch Changes

- [#594](https://github.com/generaltranslation/gt/pull/594) [`3fa9c41`](https://github.com/generaltranslation/gt/commit/3fa9c41e2e37933b04e6c3d6c0f94271a07d0ff6) Thanks [@brian-lou](https://github.com/brian-lou)! - Fix <GTProvider> wizard scan behavior

## 2.1.7

### Patch Changes

- [#579](https://github.com/generaltranslation/gt/pull/579) [`a485533`](https://github.com/generaltranslation/gt/commit/a4855336dfe5242cfdb24fd2e981f86b0bffdf05) Thanks [@SamEggert](https://github.com/SamEggert)! - fix localize static urls, add baseDomain functionality

## 2.1.6

### Patch Changes

- [#584](https://github.com/generaltranslation/gt/pull/584) [`fd3d958`](https://github.com/generaltranslation/gt/commit/fd3d958dab3d14a7f1f9b49c5c49fba191077a57) Thanks [@brian-lou](https://github.com/brian-lou)! - Fix version

## 2.1.5

### Patch Changes

- [#580](https://github.com/generaltranslation/gt/pull/580) [`9b05fda`](https://github.com/generaltranslation/gt/commit/9b05fda9959f9e24491c02f357bc2a2c49ba0276) Thanks [@brian-lou](https://github.com/brian-lou)! - Update API schema, combine files and JSX translation endpoints

- Updated dependencies [[`9b05fda`](https://github.com/generaltranslation/gt/commit/9b05fda9959f9e24491c02f357bc2a2c49ba0276)]:
  - generaltranslation@7.4.1

## 2.1.5

### Patch Changes

- [#576](https://github.com/generaltranslation/gt/pull/576) [`be9c1ff`](https://github.com/generaltranslation/gt/commit/be9c1ff24c9a15a35e3f0da26e9ec941e5b41eea) Thanks [@SamEggert](https://github.com/SamEggert)! - Fix url localization

## 2.1.4

### Patch Changes

- [#536](https://github.com/generaltranslation/gt/pull/536) [`468b0b7`](https://github.com/generaltranslation/gt/commit/468b0b7c660fd1ab9e8c2611a26ade63ba268e80) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Added locale selection based on region
  Added compile time hashing
  Added es lint plugin for gt-next (in alpha)
  Fix CLI validation (used to error for {<JSX/>} inside <T>)
- Updated dependencies [[`468b0b7`](https://github.com/generaltranslation/gt/commit/468b0b7c660fd1ab9e8c2611a26ade63ba268e80)]:
  - generaltranslation@7.4.0

## 2.1.3

### Patch Changes

- [#564](https://github.com/generaltranslation/gt/pull/564) [`7251fc5`](https://github.com/generaltranslation/gt/commit/7251fc5d2474ad71b2da9ae5b71e37aed8199bce) Thanks [@brian-lou](https://github.com/brian-lou)! - Fix CLI validation (used to error for {<JSX/>} inside <T>)

## 2.1.2

### Patch Changes

- [#562](https://github.com/generaltranslation/gt/pull/562) [`8461c5e`](https://github.com/generaltranslation/gt/commit/8461c5ee2ca25cf50d4e366cb4d1e765107851fd) Thanks [@SamEggert](https://github.com/SamEggert)! - localStaticImports gracefully handles invalid MDX

## 2.1.1

### Patch Changes

- [#554](https://github.com/generaltranslation/gt/pull/554) [`77fb048`](https://github.com/generaltranslation/gt/commit/77fb048ab2e4432739df1c4fbabe165712e84fb3) Thanks [@SamEggert](https://github.com/SamEggert)! - use MDX AST for static imports/urls

## 2.1.0

### Minor Changes

- [#556](https://github.com/generaltranslation/gt/pull/556) [`c52d896`](https://github.com/generaltranslation/gt/commit/c52d896f83fb4f6e58921286320a524885c8a52d) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Adding modelProvider field to gt.config

### Patch Changes

- Updated dependencies [[`c52d896`](https://github.com/generaltranslation/gt/commit/c52d896f83fb4f6e58921286320a524885c8a52d)]:
  - generaltranslation@7.3.0

## 2.0.24

### Patch Changes

- [#552](https://github.com/generaltranslation/gt/pull/552) [`65acf00`](https://github.com/generaltranslation/gt/commit/65acf0085a2b2c89f46b6b4685d94815a16467e6) Thanks [@brian-lou](https://github.com/brian-lou)! - Remove wizard auto-add T components

## 2.0.23

### Patch Changes

- [#539](https://github.com/generaltranslation/gt/pull/539) [`b88e468`](https://github.com/generaltranslation/gt/commit/b88e4684be9cd82a7d23e38fc893c2a8b7f0165f) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add ability to exclude import paths and url paths from localization

## 2.0.22

### Patch Changes

- [#527](https://github.com/generaltranslation/gt/pull/527) [`d209aa9`](https://github.com/generaltranslation/gt/commit/d209aa99dbae8627ea85b240b60d4bbb5a53dbd6) Thanks [@brian-lou](https://github.com/brian-lou)! - Bump form-data version to address CVE-2025-7783

## 2.0.21

### Patch Changes

- [#524](https://github.com/generaltranslation/gt/pull/524) [`39b36e5`](https://github.com/generaltranslation/gt/commit/39b36e56f50fff663826c66022d798147a622898) Thanks [@brian-lou](https://github.com/brian-lou)! - Add support for translating YAML files via the General Translation API

## 2.0.20

### Patch Changes

- [#521](https://github.com/generaltranslation/gt/pull/521) [`6b137bc`](https://github.com/generaltranslation/gt/commit/6b137bcf0b2aaf50adacd5fb03ed64525fb12473) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - refactor: add support for experimental flags in config file

## 2.0.19

### Patch Changes

- [#519](https://github.com/generaltranslation/gt/pull/519) [`2ba4848`](https://github.com/generaltranslation/gt/commit/2ba48486603ef5e8e4026d89dc36311ce6505b81) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: exclude files with the [locales] tag

## 2.0.18

### Patch Changes

- [#507](https://github.com/generaltranslation/gt/pull/507) [`8f80795`](https://github.com/generaltranslation/gt/commit/8f80795daf862f769be728c044d48e5e28d7b126) Thanks [@SamEggert](https://github.com/SamEggert)! - Setup wizard detects and matches your module system when modifying the next.config

- [#517](https://github.com/generaltranslation/gt/pull/517) [`452da1e`](https://github.com/generaltranslation/gt/commit/452da1e1f0f6d7825b82bc66fb5d3dd6e7a6ad92) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add support for yaml

## 2.0.17

### Patch Changes

- [#514](https://github.com/generaltranslation/gt/pull/514) [`4beab58`](https://github.com/generaltranslation/gt/commit/4beab58142fa014bed5dbfc0acab03a1d1536b05) Thanks [@brian-lou](https://github.com/brian-lou)! - Fix jsonSchema conflict with transform option

## 2.0.16

### Patch Changes

- [#512](https://github.com/generaltranslation/gt/pull/512) [`7c01ee8`](https://github.com/generaltranslation/gt/commit/7c01ee8af1e882d222fc3b0224b17f459ec5243b) Thanks [@brian-lou](https://github.com/brian-lou)! - Add new CLI command 'upload', add additional transform options for file translations

## 2.0.15

### Patch Changes

- [#510](https://github.com/generaltranslation/gt/pull/510) [`e69c23b`](https://github.com/generaltranslation/gt/commit/e69c23bb55062e91804f52379e231626573df30f) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: backwards compatability

## 2.0.14

### Patch Changes

- [#508](https://github.com/generaltranslation/gt/pull/508) [`5375e2c`](https://github.com/generaltranslation/gt/commit/5375e2c1b17fba3ca52291e7d79f8d78a585ed49) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add zh-Hans and zh-Hant

## 2.0.13

### Patch Changes

- [#505](https://github.com/generaltranslation/gt/pull/505) [`e8c5650`](https://github.com/generaltranslation/gt/commit/e8c5650c163119301d2f9d6b946c0ed8383c57e1) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: json translation for composite arrays where there are multiple default locale items

## 2.0.12

### Patch Changes

- [#503](https://github.com/generaltranslation/gt/pull/503) [`9549d88`](https://github.com/generaltranslation/gt/commit/9549d88485af4dc57fb19847016d53aa3375b380) Thanks [@brian-lou](https://github.com/brian-lou)! - Fix path resolution mechanism for useGT/getGT usage scanning

## 2.0.11

### Patch Changes

- [#501](https://github.com/generaltranslation/gt/pull/501) [`d353c84`](https://github.com/generaltranslation/gt/commit/d353c84aaa159dbc77cff3ac29953adef4c64597) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add localization for href

## 2.0.10

### Patch Changes

- [#499](https://github.com/generaltranslation/gt/pull/499) [`0793ef7`](https://github.com/generaltranslation/gt/commit/0793ef7f0d5b391805d072ff0c251fe43fa58b29) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add localization for imports

## 2.0.9

### Patch Changes

- [#497](https://github.com/generaltranslation/gt/pull/497) [`0f44ba0`](https://github.com/generaltranslation/gt/commit/0f44ba0eb1b31f339a43854efe4c64ca2df7e4ca) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add customizability for localize static url

## 2.0.8

### Patch Changes

- [#495](https://github.com/generaltranslation/gt/pull/495) [`a7eca74`](https://github.com/generaltranslation/gt/commit/a7eca74677356b392c7c1a431f664c8e28adbf0c) Thanks [@brian-lou](https://github.com/brian-lou)! - Add support for translating arbitrary JSON files (all strings). Add support for partially translating JSON files via jsonSchema config setting. Add support for composite JSON files (where there is a single JSON containing data for all translated languages). Add support for preset jsonSchemas.

- Updated dependencies [[`a7eca74`](https://github.com/generaltranslation/gt/commit/a7eca74677356b392c7c1a431f664c8e28adbf0c)]:
  - generaltranslation@7.1.4

## 2.0.7

### Patch Changes

- [#490](https://github.com/generaltranslation/gt/pull/490) [`03b3367`](https://github.com/generaltranslation/gt/commit/03b3367e98b155a21a723f0a645999f3efb40d18) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: add internal header when necessary

- Updated dependencies [[`03b3367`](https://github.com/generaltranslation/gt/commit/03b3367e98b155a21a723f0a645999f3efb40d18)]:
  - generaltranslation@7.1.2

## 2.0.6

### Patch Changes

- [#444](https://github.com/generaltranslation/gt/pull/444) [`c206a11`](https://github.com/generaltranslation/gt/commit/c206a1158516a0d815b1570d77e6dd62acdcedc4) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add translation interface for generaltranslation

- Updated dependencies [[`c206a11`](https://github.com/generaltranslation/gt/commit/c206a1158516a0d815b1570d77e6dd62acdcedc4)]:
  - generaltranslation@7.1.0

## 2.0.5

### Patch Changes

- [#467](https://github.com/generaltranslation/gt/pull/467) [`e043f07`](https://github.com/generaltranslation/gt/commit/e043f07decb426c2b275b67ad955b4ddca7d20ee) Thanks [@brian-lou](https://github.com/brian-lou)! - Add async errors for useGT/getGT to translate

## 2.0.4

### Patch Changes

- [#464](https://github.com/generaltranslation/gt/pull/464) [`a10331c`](https://github.com/generaltranslation/gt/commit/a10331c6854d60f3328d4ce6c307acc0c28e8ef4) Thanks [@brian-lou](https://github.com/brian-lou)! - Add success message for validate

- [#464](https://github.com/generaltranslation/gt/pull/464) [`a10331c`](https://github.com/generaltranslation/gt/commit/a10331c6854d60f3328d4ce6c307acc0c28e8ef4) Thanks [@brian-lou](https://github.com/brian-lou)! - Fix glob pattern for validate files

## 2.0.3

### Patch Changes

- [#462](https://github.com/generaltranslation/gt/pull/462) [`678e9e7`](https://github.com/generaltranslation/gt/commit/678e9e70dd57a38ee10dcf9deb78cdd5dcfb759b) Thanks [@brian-lou](https://github.com/brian-lou)! - Revert adding version to cli tool

## 2.0.2

### Patch Changes

- [#458](https://github.com/generaltranslation/gt/pull/458) [`aff4b95`](https://github.com/generaltranslation/gt/commit/aff4b95f582ec9fcb28f1395d2eba907c93e4e31) Thanks [@brian-lou](https://github.com/brian-lou)! - Add individual file support to validate

## 2.0.1

### Patch Changes

- [#440](https://github.com/generaltranslation/gt/pull/440) [`e6fdedf`](https://github.com/generaltranslation/gt/commit/e6fdedffcdfbac5d257ea35140cbb81de6aa2729) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fixes to breaking changes

- Updated dependencies [[`e6fdedf`](https://github.com/generaltranslation/gt/commit/e6fdedffcdfbac5d257ea35140cbb81de6aa2729)]:
  - generaltranslation@7.0.1

## 2.0.0

### Major Changes

- [#436](https://github.com/generaltranslation/gt/pull/436) [`08377f3`](https://github.com/generaltranslation/gt/commit/08377f3b5b3b600efb1e232a7b9361e8c85ea4ae) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Breaking changes

### Patch Changes

- Updated dependencies [[`08377f3`](https://github.com/generaltranslation/gt/commit/08377f3b5b3b600efb1e232a7b9361e8c85ea4ae)]:
  - generaltranslation@7.0.0

## 1.2.34

### Patch Changes

- [#428](https://github.com/generaltranslation/gt/pull/428) [`54036f5`](https://github.com/generaltranslation/gt/commit/54036f54308bdb9f9e6dcec93871e004dcf1be4c) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add experimental options to translate

## 1.2.33

### Patch Changes

- [#426](https://github.com/generaltranslation/gt/pull/426) [`ce57545`](https://github.com/generaltranslation/gt/commit/ce575454301185c663cfb93345d3058c9ceb25dd) Thanks [@brian-lou](https://github.com/brian-lou)! - Improve file pattern matching

## 1.2.31

### Patch Changes

- [#423](https://github.com/generaltranslation/gt/pull/423) [`0ed08c7`](https://github.com/generaltranslation/gt/commit/0ed08c7bb1e63c99296b74138e4d44b718681fc8) Thanks [@brian-lou](https://github.com/brian-lou)! - Add setting configuration options

## 1.2.30

### Patch Changes

- [#409](https://github.com/generaltranslation/gt/pull/409) [`557f74d`](https://github.com/generaltranslation/gt/commit/557f74da58ebd84ca50c1961fc6dfecd63bb7797) Thanks [@brian-lou](https://github.com/brian-lou)! - Make locadex more reliable + improve validation

## 1.2.29

### Patch Changes

- [#400](https://github.com/generaltranslation/gt/pull/400) [`cf9c724`](https://github.com/generaltranslation/gt/commit/cf9c72488f74db5ccd7c4dca2650d75e3484d1f2) Thanks [@brian-lou](https://github.com/brian-lou)! - Reorder linter detection preference

## 1.2.28

### Patch Changes

- [#397](https://github.com/generaltranslation/gt/pull/397) [`80a1395`](https://github.com/generaltranslation/gt/commit/80a13955db9ff46e5883ac8b0909ab294c63d001) Thanks [@brian-lou](https://github.com/brian-lou)! - Run translate after i18n

## 1.2.27

### Patch Changes

- [#392](https://github.com/generaltranslation/gt/pull/392) [`cebc905`](https://github.com/generaltranslation/gt/commit/cebc905cb5364bdcc218d4e93a6aee606d804419) Thanks [@brian-lou](https://github.com/brian-lou)! - Fix require not being present in ESM package

## 1.2.26

### Patch Changes

- [#391](https://github.com/generaltranslation/gt/pull/391) [`dd41343`](https://github.com/generaltranslation/gt/commit/dd413435742930d995c9fdb84368a91381da3d65) Thanks [@brian-lou](https://github.com/brian-lou)! - Improve logs for cli; Improve QOL setup for locadex

## 1.2.25

### Patch Changes

- [#368](https://github.com/generaltranslation/gt/pull/368) [`86f5a18`](https://github.com/generaltranslation/gt/commit/86f5a188439864244b74d590d07bfd6a52c193f9) Thanks [@brian-lou](https://github.com/brian-lou)! - Add new 'validate' command to gtx-cli

## 1.2.24

### Patch Changes

- [#358](https://github.com/generaltranslation/gt/pull/358) [`b0ea226`](https://github.com/generaltranslation/gt/commit/b0ea226310abb04ef5aa9ef1af23ee37b9e18cd1) Thanks [@brian-lou](https://github.com/brian-lou)! - Release Locadex (Beta) version

## 1.2.23

### Patch Changes

- [#336](https://github.com/generaltranslation/gt/pull/336) [`d22c287`](https://github.com/generaltranslation/gt/commit/d22c2871f1b474bc6cf981621a37400a92b4bbff) Thanks [@brian-lou](https://github.com/brian-lou)! - Fix string translation fallback function tracing when translating

## 1.2.22

### Patch Changes

- [#316](https://github.com/generaltranslation/gt/pull/316) [`274a88e`](https://github.com/generaltranslation/gt/commit/274a88e2ac2e4d60360bf950f56c4ee2850804fe) Thanks [@michellee-wang](https://github.com/michellee-wang)! - updated localeselector

- Updated dependencies [[`274a88e`](https://github.com/generaltranslation/gt/commit/274a88e2ac2e4d60360bf950f56c4ee2850804fe)]:
  - generaltranslation@6.2.10

## 1.2.21

### Patch Changes

- [#324](https://github.com/generaltranslation/gt/pull/324) [`34a8c97`](https://github.com/generaltranslation/gt/commit/34a8c97a9d4c9efb3b441eecf0f7ea77ccc1ad7a) Thanks [@brian-lou](https://github.com/brian-lou)! - Add support for passing useGT and getGT function callback into other functions

## 1.2.20

### Patch Changes

- [#318](https://github.com/generaltranslation/gt/pull/318) [`5e6fabd`](https://github.com/generaltranslation/gt/commit/5e6fabdecd692ea26b1e709cc9a3dc5d22387410) Thanks [@brian-lou](https://github.com/brian-lou)! - Fix wrapping behavior for JSX fragments

## 1.2.19

### Patch Changes

- [#311](https://github.com/generaltranslation/gt/pull/311) [`d2bb9f5`](https://github.com/generaltranslation/gt/commit/d2bb9f5caa5b7366af3d3f8110a9f1586c9f58e7) Thanks [@michellee-wang](https://github.com/michellee-wang)! - added qbr and emojis + bumped verison

- Updated dependencies [[`d2bb9f5`](https://github.com/generaltranslation/gt/commit/d2bb9f5caa5b7366af3d3f8110a9f1586c9f58e7)]:
  - generaltranslation@6.2.9

## 1.2.18

### Patch Changes

- [#305](https://github.com/generaltranslation/gt/pull/305) [`5991569`](https://github.com/generaltranslation/gt/commit/59915699154fa0b442c4460c7c8d586fdc8020f9) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Bump downstream

- Updated dependencies [[`5991569`](https://github.com/generaltranslation/gt/commit/59915699154fa0b442c4460c7c8d586fdc8020f9)]:
  - generaltranslation@6.2.8

## 1.2.17

### Patch Changes

- [#302](https://github.com/generaltranslation/gt/pull/302) [`1b4a90c`](https://github.com/generaltranslation/gt/commit/1b4a90c60c1d8c974de3f098f95a20e88a55edb7) Thanks [@archie-mckenzie](https://github.com/archie-mckenzie)! - bump version

## 1.2.15

### Patch Changes

- [#289](https://github.com/generaltranslation/gt/pull/289) [`0a5f385`](https://github.com/generaltranslation/gt/commit/0a5f38560a2ef175b5f01e6e9e75538be3962f0a) Thanks [@brian-lou](https://github.com/brian-lou)! - Test Changesets
