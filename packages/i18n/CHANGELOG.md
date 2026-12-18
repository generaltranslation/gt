# gt-i18n

## 12.0.0

### Major Changes

- [#2815](https://github.com/generaltranslation/gt/pull/2815) [`346b23e`](https://github.com/generaltranslation/gt/commit/346b23eedf321946521c98a9e8e4c0eab50a0b27) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The web SDKs share credential resolution, request negotiation, browser cookies and Vite integration through `@generaltranslation/web`. `gtReact()` still exposes `GT_PROJECT_ID` to client code, and `GT_API_KEY` only while the dev server runs, and production browser code still drops an API key with a warning. Vite preview no longer receives development credentials.

  Each Vite dev server supplies its own `.env` credentials to the code it transforms without writing them to `process.env`. Server code that Vite leaves external needs explicit credentials or shell environment variables.

  Vite SSR builds using the framework plugin retain the build's `GT_PROJECT_ID` without embedding `GT_API_KEY`.

  For internal integrations, replace `gt-i18n/internal/request` with `@generaltranslation/web/server`. Move browser cookie reads and writes from `gt-i18n/internal/cookies` to `@generaltranslation/web/client`, and cookie names and `getCookieValue` to `@generaltranslation/web/cookies`. Application imports from the framework SDKs are unchanged.

- [#3302](https://github.com/generaltranslation/gt/pull/3302) [`be8f9b0`](https://github.com/generaltranslation/gt/commit/be8f9b053c2c41248d59ce0057d6549c0345c104) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - React production clients read translation snapshots instead of creating a runtime translation cache and store. The browser loads a locale on demand, shares pending loads and picks up translations that arrive in chunks. Servers, React Native and dictionary integrations still use the cache. No new app configuration is required.

  The ICU, format, core and i18n packages preserve module boundaries in their ESM builds so bundlers can leave out the parser and runtime translation code that an app does not use.

  For callers of `InternalGTProvider`, replace `translations={{}} i18nStore={sourceOnlyI18nStore}` with `translations={null}` and remove the `sourceOnlyI18nStore` import from `@generaltranslation/react-core/pure`. On the public `GTProvider`, omit `translations` and pass a `fallback` as before.

  For callers of `gt-i18n/internal`:

  - Replace `await config.getTranslationRuntime()` with `new GTRuntime(getTranslationRuntimeParams(config))`. Import `GTRuntime` from `generaltranslation/runtime` and `getTranslationRuntimeParams` from `gt-i18n/internal`.
  - Replace `config.isDevHotReloadEnabled()` with `isDevHotReloadEnabled(config)` and `cache.getVersionId()` with `config.getVersionId()`.
  - Pass `lookupTranslation` to `createGT` and `createMessages`. Use `lookupCachedTranslation` for the previous cache behavior.

- [#2563](https://github.com/generaltranslation/gt/pull/2563) [`63b6748`](https://github.com/generaltranslation/gt/commit/63b6748a6031e2189db539af6600fae2443f98f9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add the `generaltranslation/config-schema` entry point. It exports `GTConfigSchema`, a [valibot](https://valibot.dev) schema with a description for every `gt.config.json` key that more than one package reads, its `files.gt` subschema, `validateGTConfig()`, which checks a value against `GTConfigSchema` and returns the parsed config or the diagnostic fields of `describeConfigIssues()`, and `describeConfigIssues()`, which turns validation issues into the `whatHappened`, `fix` and `details` of one diagnostic message, naming the config that failed and the invalid key inside a union option, and never prints the values of `apiKey` or `devApiKey`. `describeConfigParseError()` does the same for a file that is not valid JSON and leaves out the part of the file that the JSON parser quotes, which can hold credentials. The entry point is Node-only and is the only one that loads valibot; browser bundles do not change.

  `GTConfig`, `GTFilesConfig`, `GTOutputFileConfig` and `GTParsingFlags` are now inferred from these schemas, so `valibot` is a dependency of `generaltranslation`. `GTConfig` now also lists `renderSettings`. Keys only one library reads stay in that library: gt-next's routing keys are in gt-next. The schema also describes the file's `dictionary` path, but `GTConfig` leaves it out so a `GTConfig` still passes to `initializeGT()`, whose `dictionary` is the loaded dictionary. `GTConfigSchema`, `files` and `parsingFlags` accept unknown keys so every reader accepts the whole file, but the inferred types list only the known ones.

  **Breaking:** `GTConfig.modelProvider` and gt-i18n's `I18nCacheConstructorParams.modelProvider` are typed as `ModelProvider` (the values of `ModelProvider` from `generaltranslation/api`) instead of `string`, and `GTConfig.renderSettings.method` as `'skeleton' | 'replace' | 'default'`. A `gt.config.json` imported in TypeScript widens these values to `string`, so cast it (`config as GTConfig`) or check it with `GTConfigSchema` where a `GTConfig` is expected; `satisfies GTConfig` only narrows object literals written in TypeScript. `I18nCacheConstructorParams` now picks the `GTConfig` keys it reads instead of omitting the ones it does not, so keys it does not read are not accepted there.

- [#2674](https://github.com/generaltranslation/gt/pull/2674) [`016ace7`](https://github.com/generaltranslation/gt/commit/016ace732fbb4cabea73d29525fb7033890be719) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove the `devApiKey` option. One `apiKey` now covers both uses: in development it enables hot reload translation, and in production it lets server code translate at runtime. Pass your key as `apiKey` wherever you passed `devApiKey`, for example `initializeGT({ apiKey })` in gt-node.

  gt-react ignores an `apiKey` that reaches production browser code and logs a warning, because anyone can read a key from a browser bundle. Translate at runtime on your server instead.

- [#2555](https://github.com/generaltranslation/gt/pull/2555) [`bb107a8`](https://github.com/generaltranslation/gt/commit/bb107a80392a877076b96baed72cb14184b39a54) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove `typesVersions`. Subpath types such as `gt-next/server` now resolve only through `exports`, which needs `moduleResolution` `bundler` (TypeScript 5.0+) or `node16`/`nodenext` (TypeScript 4.7+). `moduleResolution` `node` (node10) is no longer supported, including its implicit use with `module: commonjs` in TypeScript 5.9 and earlier and in create-next-app projects from Next.js 13.4.10 and earlier.

- [#2556](https://github.com/generaltranslation/gt/pull/2556) [`3832c15`](https://github.com/generaltranslation/gt/commit/3832c1538258281f066cc35a1851f897525d80a5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `determineLocale` now follows standard locale matching, selected by a new `localeMatcher` option (`'lookup' | 'best fit'`, default `'best fit'`) on `LocaleConfig`, `GTConfig`, gt-i18n's `I18nConfig` params, and gt-next's `withGTConfig` / `gt.config.json`. The `LocaleMatcher` type is exported next to `LocaleConfig` and limits the option to these values; gt-next, the gt CLI, the compiler and gt-react-native reject any other value when they load `gt.config.json` or `withGTConfig()` props.

  Requested and configured locales are canonicalized the same way (`customMapping` alias → code, invalid tags skipped, standardized; a requested tag only needs a valid language-script-region base, so extension and private-use subtags are allowed), and the result is always the configured spelling. `determineLocale` never applies `defaultLocale`; callers keep owning the fallback.

  - `'lookup'` (RFC 4647 §3.4 Lookup): for each requested locale in priority order, truncate it from the end (a single-letter subtag is removed with the subtag after it, so `zh-Hant-CN-x-private1-private2` → `zh-Hant-CN-x-private1` → `zh-Hant-CN` → `zh-Hant` → `zh`) and return the first configured locale equal to a truncation; `*` is skipped.
  - `'best fit'`: take the requested languages in order of first appearance. For each language, run Lookup over the requested locales of that language against the configured locales of that language, accepting only a match with the same likely script (`Intl.Locale.prototype.maximize`); if nothing matches, return the first configured locale of that language (configured order) whose likely script equals the script of a requested locale of that language, trying requested locales in order. If no configured locale of that language shares a script, plain Lookup applies, so `zh-TW` resolves to `zh-Hant` when it is configured and to a bare `zh` only when it is not. Then move to the next language. A region difference is acceptable; a script difference is not (no `sr-Latn` ↔ `sr-Cyrl` exception). Tags without a derivable script, such as `qaa`, compare as an empty script.

  The standalone `determineLocale(locales, approvedLocales, customMapping)` now delegates to `new GTIntl({ locales: approvedLocales, customMapping }).determineLocale(locales)`, so it resolves aliases and returns the configured spelling. It always uses `'best fit'`. gt-vue's `initializeGTSPA()` accepts `localeMatcher` too, so a `gt.config.json` object passed to it keeps its matcher.

  Behavior changes (before → after, default `'best fit'`):

  | Requested → configured                      | Before      | After       |
  | ------------------------------------------- | ----------- | ----------- |
  | ------------------------------------------- | ----------- | ----------- |
  | `en` → `en-GB, fr-FR`                       | `undefined` | `en-GB`     |
  | `['en', 'fr']` → `en-GB, fr-FR`             | `fr-FR`     | `en-GB`     |
  | `en-AU` → `en-GB`                           | `undefined` | `en-GB`     |
  | `['en-AU', 'en-GB']` → `en-US, en-GB`       | `en-US`     | `en-GB`     |
  | `zh-TW` → `zh-CN, en`                       | `zh-CN`     | `undefined` |
  | `sr-Latn` → `sr-Cyrl`                       | `sr-Cyrl`   | `undefined` |
  | `en` → `en-GB, en-US`                       | `en-US`     | `en-GB`     |
  | standalone, `brand-fr` aliased and approved | `brand-FR`  | `brand-fr`  |

- [#2590](https://github.com/generaltranslation/gt/pull/2590) [`cf7029c`](https://github.com/generaltranslation/gt/commit/cf7029cd9159768261517eea9d5a708640d383b8) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The dictionary (key-based) API moves to the framework `/compat` entries. The `Dictionary*` types and `TFunctionType` leave the `gt-i18n` root and are exported from `gt-i18n/internal/compat`, beside `getTranslations()` and the new `DictionaryManager` singleton (`initializeDictionaryManager()`, `getDictionaryManager()`, `setDictionaryManager()`, `isDictionaryManagerInitialized()`). `I18nCache` no longer loads or stores dictionaries: `I18nCacheConstructorParams` no longer accepts `dictionary` or `loadDictionary`.

  Migration:

  | Before                                                                         | After                                                                                                                                               |
  | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `import type { Dictionary, DictionaryEntry, …, TFunctionType } from 'gt-i18n'` | import the `Dictionary*` types and `TFunctionType` from `gt-i18n/internal/compat`, or the `Dictionary*` types from your framework's `/compat` entry |

- [#2888](https://github.com/generaltranslation/gt/pull/2888) [`cdee423`](https://github.com/generaltranslation/gt/commit/cdee4235e61fa8e4ca35ab8ee002a634a2a30b9e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A message tree formats in the locale of the translation alone: the default locale is no longer tried behind it when `Intl` has no data for that locale.

  A translation of text alone renders for any locale, since it reaches no formatter. A locale that `Intl` rejects, like `fr_FR`, used to render the source for it with a warning; it still does for a translation that formats a number, a date or a plural.

- [#2505](https://github.com/generaltranslation/gt/pull/2505) [`13dae8a`](https://github.com/generaltranslation/gt/commit/13dae8a080865f0f5527bc9a0dd7ba5245733184) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove the remaining backward compatibility:

  - `TranslationMetadata` (and `RuntimeTranslationOptions`) drop the deprecated `$_source`.
  - `runtimeTranslation.metadata` accepts only `sourceLocale` and `modelProvider`.
  - `runtimeTranslation.timeout: 0` is a zero timeout; omit `timeout` for the default.
  - The re-exported `GTConfig` drops `devApiKey`, `files.gt.includeSourceCodeContext`, and `parsingFlags.legacyGtReactImportSource`.
  - Runtime translation uses `generaltranslation` 10's `GTRuntime`, created per request from the configured `projectId` and `apiKey`. gt-i18n reads neither `GT_PROJECT_ID` nor `GT_API_KEY`: the framework package reads them once, when it is initialized, and passes them in. Without a `projectId` or an API key, each runtime translation request rejects with gt-i18n's configuration guidance.
  - `gt-i18n/internal`: `getI18nConfig()` is a `GTIntl` (the one from `generaltranslation`) instead of a `LocaleConfig`, so its helpers take the target locale in the options object: `requiresTranslation(locale)` → `requiresTranslation({ locale })`, `determineLocale(candidates, approved)` → `determineLocale(candidates)`, `formatNum(n, locale, options)` → `formatNum(n, { ...options, locale })`. `I18nConfig.determineLocale(candidates)` takes no `approvedLocales` and uses the configured locales. `getGTClass()` → `new GTRuntime(getTranslationRuntimeParams())`, with `GTRuntime` from `generaltranslation/runtime` and `getTranslationRuntimeParams` from `gt-i18n/internal`.

- [#2573](https://github.com/generaltranslation/gt/pull/2573) [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Each name is now exported from one entry, and types are exported from the same entry as their values:

  - `gt-i18n/types` is removed. Import `GTFunctionType`, `MFunctionType`, `RegisterableMessages`, `GTTranslationOptions` and `EncodedTranslationOptions` from `gt-i18n/internal/string`, and `TranslationVariables` and `JsxLookupOptions` (formerly `JsxTranslationOptions`) from `gt-i18n/internal`. The `Dictionary*` types, `DictionaryEntryOptions` and `TFunctionType` moved to `gt-i18n/internal/compat`; the `Dictionary*` types and `DictionaryEntryOptions` are also on the framework `/compat` entries (see the dictionary API changeset). `SyncResolutionFunction`, `SyncResolutionFunctionWithFallback`, `RegisteredMessage`, `LookupOptionsFor` and `RuntimeTranslationOptions` are removed with the string functions (see the tagged-template API changeset).
  - `gt-i18n/internal/types` is removed. Import `GTTranslationOptions` and `EncodedTranslationOptions` from `gt-i18n/internal/string`, and the rest (including `TranslationVariables`, `JsxLookupOptions`, `TranslationMetadata`, `TranslationOptions`, `LookupOptions` and `NormalizedLookupOptions`) from `gt-i18n/internal`; `LookupOptionsFor` and `RuntimeTranslationOptions` are removed. The dictionary types and `DictionaryEntryOptions` come from `gt-i18n/internal/compat` and the framework `/compat` entries (see the dictionary API changeset); `DictionaryLookupOptions` is no longer exported. Import `GTConfig` from `generaltranslation`. `JsxTranslationOptions` is renamed `JsxLookupOptions`.
  - `getVersionId` is no longer exported from `gt-i18n/internal`. Import it from `gt-i18n`.
  - `getCookieValue` is no longer exported from `gt-i18n/internal`. Import it from `@generaltranslation/web/cookies`.
  - `isEncodedTranslationOptions` is no longer exported from `gt-i18n/internal`. Import it from `gt-i18n/internal/string`.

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

- [#3170](https://github.com/generaltranslation/gt/pull/3170) [`4353e1b`](https://github.com/generaltranslation/gt/commit/4353e1bad3268f50b750a6226f595cf44106da31) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** there is one kind of condition store. The "readonly" and "writable" names said nothing any more: both contracts had `getLocale()` and `setLocale()`, and every accessor read the same slot.

  - `gt-i18n/internal`: `ReadonlyConditionStoreInterface` and `WritableConditionStoreInterface` are one `ConditionStoreInterface`. `WritableConditionStore` is `ConditionStore`, and `ReadonlyConditionStore`, whose `setLocale()` did nothing, is removed: the testing entries, its one user, keep a store of their own.
  - `@generaltranslation/react-core/pure`: `getReadonlyConditionStore()` and `setReadonlyConditionStore()` are `getConditionStore()` and `setConditionStore()`, with `isConditionStoreInitialized()`.

  To migrate, rename the imports. Nothing behaves differently.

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

- [#3164](https://github.com/generaltranslation/gt/pull/3164) [`5854cdd`](https://github.com/generaltranslation/gt/commit/5854cdd5cbf22c919d6b6486cd44e2ed6c158130) Thanks [@eoinest](https://github.com/eoinest)! - **Breaking:** translation can no longer be turned off at runtime. The condition store keeps only the locale, and content always renders in it. To show the source text, render the default locale.

  - `enableI18n` in `gt.config.json` and in `withGTConfig()` from `gt-next`: removed. Delete it; translation is always on. It is gone from `GTConfig` and `GTConfigSchema` in `generaltranslation`, from the hosted schema at https://assets.gtx.dev/config-schema.json, and from the `config-schema.json` of `gt-next`, `gt-react`, `gt-react-native`, `gt-tanstack-start`, `gt-node`, `gt-vue` and `gt-svelte`, so an editor that validates `gt.config.json` against its `$schema` reports it as an unknown key, and `withGTConfig({ enableI18n })` is a type error. Loading a `gt.config.json` that still has it does not fail: the CLI, `gt-next` and the other loaders accept unknown keys and ignore this one.
  - `useEnableI18n()` and `useSetEnableI18n()` from `gt-react`, `gt-react-native`, `gt-tanstack-start` and `@generaltranslation/react-core/hooks`: removed.
  - `getEnableI18n()` from `gt-tanstack-start`: removed.
  - `setEnableI18n()` from `gt-i18n/internal`: removed. `onLocaleChange()` listeners are no longer told when translation is turned on or off. They still hear each locale change, and once when the starting locale's translations arrive after the store started in source text.
  - `enableI18n` prop of `<GTProvider>`: removed. `<GTProvider enableI18n={false}>` becomes `<GTProvider locale={defaultLocale}>`, which renders source text unless the provider is given `translations` with entries for the default locale; leave those out to guarantee source text.
  - `enableI18n` and `_getEnableI18n` options of `initializeGTSPA()` from `gt-react/spa` and of `createOrUpdateBrowserConditionStore()` from `gt-react`: removed. Delete them. A `_reload` callback now receives `{ locale }`, without `enableI18n`.
  - `enableI18nCookieName` option of `initializeGT()` from `gt-react` and `gt-react-native`, of `initializeGTSPA()` from `gt-react/spa`, of `ReactI18nConfig`, and of the `gt-tanstack-start` plugin: removed. `ReactI18nConfig.getEnableI18nCookieName()` is removed too.
  - `headersAndCookies.enableI18nCookieName` option of `withGTConfig()` from `gt-next`: removed.
  - `defaultEnableI18nCookieName` from `gt-i18n/internal/cookies`: removed. The `generaltranslation.enable-i18n` cookie is no longer read or written, and the chunk translations startup script of `@generaltranslation/compiler` no longer reads it.
  - `withGTServerSideProps()` from `gt-next` no longer returns an `enableI18n` prop.
  - `gt-i18n/internal`: `getGT({ locale, enableI18n })` → `getGT({ locale })`, and the same for `getMessages()`, `loadCreateGTParams()`, `createTx()` and `getTranslationsInternal()` from `gt-i18n/internal/compat`. `getEnableI18n` is removed from `CreateGTParams`, `renderCachedMessage()` no longer takes `enabled`, and condition stores no longer have `getEnableI18n()` or `setEnableI18n()`, nor take `enableI18n`.
  - `@generaltranslation/react-core`: `enableI18n` and `setEnableI18n` props of `InternalGTProvider` and the `enableI18n` prop of `SelfLoadingGTProvider`: removed. The RSC `T` and `Tx` and the `Resolved…Props` types no longer take `_enableI18n`. `getFormatLocales({ locale, enableI18n })` from `@generaltranslation/react-core/pure` → `getFormatLocales(locale)`.
  - gt-node's internal `AsyncConditionStore` no longer has `getEnableI18n()` or `setEnableI18n()`.
  - `@generaltranslation/react-core-linter`: `translation-function-placement` no longer checks `getEnableI18n()`.

- [#3164](https://github.com/generaltranslation/gt/pull/3164) [`5854cdd`](https://github.com/generaltranslation/gt/commit/5854cdd5cbf22c919d6b6486cd44e2ed6c158130) Thanks [@eoinest](https://github.com/eoinest)! - **Breaking:** the region condition is removed. The condition store keeps the locale, and nothing reads or saves a region. Keep a region the visitor chooses in your own state.

  - `getRegion()` from `gt-i18n` and `gt-next/server`: removed, with no replacement.
  - `setRegion()` from `gt-i18n/internal`: removed.
  - `useRegion()` from `gt-react`, `gt-react-native`, `gt-next` and `@generaltranslation/react-core/hooks`, and `useSetRegion()` from `gt-react`, `gt-react-native` and `@generaltranslation/react-core/hooks`: removed.
  - `<RegionSelector>` from `gt-react` and `gt-next`, and `useRegionSelector()` from `gt-react` and `gt-react-native`: removed. `<InternalRegionSelector>` and `useInternalRegionSelector()` from `@generaltranslation/react-core`, with the types `InternalRegionSelectorOptions`, `InternalRegionSelectorResult` and `RegionData`: removed. To show region names, use the `getRegionProperties()` method of `GTIntl` from `generaltranslation`.
  - `region` prop of `<GTProvider>`, and `region` in the conditions of a condition store: removed. `<GTProvider region='US'>` becomes `<GTProvider>`.
  - `region` and `_getRegion` options of `initializeGTSPA()` from `gt-react/spa` and of `createOrUpdateBrowserConditionStore()` from `gt-react`: removed. Delete them; a region your app keeps lives in its own state. A `_reload` callback now receives `{ locale }`, without `region`: read your app's region from its own state there.
  - `regionCookieName` option of `initializeGT()` from `gt-react` and `gt-react-native`, of `initializeGTSPA()` from `gt-react/spa`, of `ReactI18nConfig`, and of the `gt-tanstack-start` plugin: removed. `ReactI18nConfig.getRegionCookieName()` is removed too.
  - `defaultRegionCookieName` from `gt-i18n/internal/cookies`: removed. The `generaltranslation.region` cookie is no longer read or written.
  - gt-next's custom `getRegion()` request function: `getRegionPath` in `withGTConfig()` and `gt.config.json`, a `getRegion.ts` file, and the `gt-next/internal/_getRegion` subpath are removed. gt-next no longer reads either: delete the file and the option. With `cacheComponents`, gt-next now warns only about a missing `getLocale()`.
  - gt-node's internal `AsyncConditionStore` no longer has `getRegion()` or `setRegion()`.
  - `@generaltranslation/react-core-linter`: `translation-function-placement` no longer checks `getRegion()`.

- [#3103](https://github.com/generaltranslation/gt/pull/3103) [`1028161`](https://github.com/generaltranslation/gt/commit/10281611f27d6a4a99a6368ae9d3592d43a7e8ca) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `mFallback` is renamed `mSource`, after what it is for: rendering the source text of a message on purpose, whatever the current locale. Use it for text that must not follow the user's locale, such as a search index, a log line or an analytics label. It formats in the default locale of the config, so it runs after GT is set up.

  ```ts
  import { mSource, msg } from 'gt-react';

  const title = msg('Keyboard shortcuts');

  // After initializeGT()
  const searchText = mSource(title).toLowerCase();
  ```

  It is not a stand-in for a translated `m`. To render the current locale, use `useMessages()` in a component, `const m = await getMessages()` outside components, which is also what `gt-node` has, and the exported `m` in a `gt-i18n` program and in an `initializeGTSPA()` app.

  Migration: `mFallback` → `mSource`, from the same package. Call it after GT is set up: `mFallback()` fell back to English before that, and `mSource()` throws.

- [#3135](https://github.com/generaltranslation/gt/pull/3135) [`9c0ad37`](https://github.com/generaltranslation/gt/commit/9c0ad378c2d91a285b89aa975ef7328357430964) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** a config has to name its `defaultLocale`. GT no longer assumes that source text is written in English when the config says nothing.

  - `initializeGT()` of every package, `initializeGTSPA()` and `gtPlugin()` of `gt-sanity` throw an error that says so when the config has no `defaultLocale`. Their types require it, and so does the `GTConfig` type and the schema of `gt.config.json`.
  - `withGTConfig()` of `gt-next` takes it from its options or from `gt.config.json`, and fails the build when neither names it. A module that imports `gt-next` outside a build that went through `withGTConfig()`, as a unit test does, is no longer set up with English: what needs a locale there says that GT is not initialized.
  - `mSource()` formats in the config's default locale, so it needs GT set up first. A message can still be written with `msg()` before that.
  - The `/testing` entries of `gt-react` and `gt-react-native` no longer set themselves up when they are imported. Call their `initializeGT({ defaultLocale })` once, in the setup file of the tests.
  - The Babel plugin of `gt-react-native` adds no `Intl` polyfill when it finds no locale to add the data of. It used to add them with the data of English.
  - `gtPlugin()` of `gt-sanity` requires `sourceLocale` or `defaultLocale` in its type too.
  - A config file that lacks a required key is reported as `key: Required, but missing`.

  To migrate, add `"defaultLocale"`, the locale your source text is written in, to `gt.config.json` or to the config you pass in.

- [#2700](https://github.com/generaltranslation/gt/pull/2700) [`1a5e9ae`](https://github.com/generaltranslation/gt/commit/1a5e9ae91f560ed2507cdbcf12a7c639fda4568f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `GT_PROJECT_ID` and `GT_API_KEY` are read once, when GT is initialized, and never after. Each option wins over its variable, and an empty string counts as unset.

  - gt-i18n no longer reads `GT_API_KEY` when a runtime translation is requested. A variable set after initialization is not picked up: load your `.env` file before you call `initializeGT()`, or pass `apiKey`.
  - gt-node: `initializeGT()` reads both variables when it is called.
  - gt-payload: `gtPlugin()` reads both variables when it is called, not when the first translation runs. An empty-string `apiKey` or `projectId` option now falls back to the variable. A missing key still fails the run that needs it, not the Payload config.
  - gt-react: `initializeGT()` from the `react-server` entry reads both variables, like the server and client entries. Before, it read neither.
  - gt-next: a `projectId` in `gt.config.json` or `withGTConfig()` props now reaches the runtime, where it is used before `GT_PROJECT_ID`, as in every other package. Before, production read only `GT_PROJECT_ID`, so a project ID set only in `gt.config.json` loaded no translations. `withGTConfig()` accepts `projectId` again, and throws when the configured project ID and `GT_PROJECT_ID` differ. A project ID set only through `GT_PROJECT_ID` is not built into the app, so each deployment still reads its own. The API key is still read only from `GT_API_KEY`.
  - The CLI behaves as before.

- [#2701](https://github.com/generaltranslation/gt/pull/2701) [`e29f6f9`](https://github.com/generaltranslation/gt/commit/e29f6f991145fb02691ecdd98514844f131e212c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Resolve option defaults once, where the options are accepted, and pass required values to the code below. No behaviour change for apps.

  - `@generaltranslation/api` exports `DEFAULT_TIMEOUT_MS`, the default request timeout.
  - `gt-i18n/internal`: `I18nConfig`'s `resolveSupportedLocale(candidates)` no longer takes a config override and uses the configuration GT was initialized with. `determineSupportedLocale(candidates)` is removed; use `determineLocale(candidates)`, which matches the same way. `LocaleResolverConfig` is no longer exported.
  - `gt-i18n/internal/compat`: `new DictionaryManager()` takes a config with `dictionary`, `loadDictionary` and `cacheExpiryTime` all set. `initializeDictionaryManager()` still accepts the optional params and fills in the defaults.

- [#3272](https://github.com/generaltranslation/gt/pull/3272) [`d933cfb`](https://github.com/generaltranslation/gt/commit/d933cfb58cdd949f6cee0ac7f47317b627610209) Thanks [@eoinest](https://github.com/eoinest)! - Every General Translation package now releases under one shared version number, starting at 12.0.0. A package whose number jumps, such as `gt` from 3 to 12, has no extra changes because of the jump.

### Minor Changes

- [#2679](https://github.com/generaltranslation/gt/pull/2679) [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `num()`, `date()` and the new `time()` split their options. Message options (`style`, `unit`, date and time fields) are part of the message and must be one literal. `date()` and `time()` name their style `style`, as `num()` does: `date({ due }, { style: 'medium' })` and `time({ start }, { style: 'short' })`, not Intl's `dateStyle` and `timeStyle`. Formatting context, such as `currency` or `timeZone`, may be any value and never changes the message's hash, so `currency: order.currency` is translated once; a `Msg` carries it in `formats`, which is `{}` when there is none. A `timeZone` in `gt.config.json`, `initializeGT()` or `withGTConfig()` sets the default time zone of every date and time formatted without one, in a message or in `<DateTime>`; the `GT` class takes the same `timeZone`. A message without placeholders is one string tree, so its hash changes once.

- [#2631](https://github.com/generaltranslation/gt/pull/2631) [`5ccf4ef`](https://github.com/generaltranslation/gt/commit/5ccf4ef589432942728b68bd1884021931eeb723) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add deferred messages to `gt-i18n`. `msg` registers a message to translate later: `msg('Save')` returns the string unchanged, typed as the literal `'Save'`, and `` msg`Save` `` without values or options returns `'Save'`. A template with values or options (`` msg`Hello, ${{ name }}!` ``, `` msg({ context: 'button' })`Save` ``) returns a `Msg`: a plain object with the message tree, its hash and options, and the values as captured, so `date()`, `num()` and the other helpers work as in `t`. A `Msg` can be passed from a server component to a client component; React serializes its dates and bigints. `mSource` renders the source text of a message on purpose. `gt-i18n/internal` adds `createMessages` and `getMessages`, which return an `m` (type `M`) that renders a `Msg` with its captured values, which per-call values override, through the same lookup as `t`. `m` checks a `Msg`'s shape, since it can come from props or storage, and throws for an object that is not one. A string is literal text with the same hash as `` t`...` `` of that text; ICU syntax such as `{`, `#` and `'` stays as written. `null` and `undefined` are returned unchanged.

- [#2546](https://github.com/generaltranslation/gt/pull/2546) [`cc73381`](https://github.com/generaltranslation/gt/commit/cc73381cc669133956a183e776a14d4beaaa3920) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add tagged-template messages to `gt-i18n`. `t` is a tagged template (`` t`Hello, ${{ name }}!` `` or `` t({ context })`Save` ``) that builds a message tree from the template, hashes it with `hashSource`, and formats loaded tree translations without the ICU string parser. Helpers `plural`, `ordinal`, `select`, `num`, `date`, `part`, `derive`, and `n` are exported from `gt-i18n`; framework packages use `createGT` and `getGT` from `gt-i18n/internal`. Missing tree translations render the source message and, in dev hot reload, are sent for runtime translation like string and JSX messages. Template text is always literal, including ICU syntax such as `#`. A bare value (`` t`Hi ${name}` ``) is an anonymous variable and `${{ name }}` a named one; either renders like a template literal (`true` as `'true'`, `12n` as `'12'`, `null` and `undefined` as nothing), and a `Date` is a type error that points to `date()`; helpers take either form, as in `plural({ count }, ...)` or `plural(count, ...)`. Plural and select branches are strings, or `part` templates when they hold placeholders, and a plain template literal with values in a branch is a type error; `n` is the count of the nearest plural (`` part`${n} items` ``). `derive()` inlines static text chosen in code; its argument must be typed as a string literal or a union of them, so the CLI can read every variant from the type.

  `Content` from `@generaltranslation/format` and `generaltranslation` replaces the `Translation` type, which `gt-i18n/types` no longer exports. Loaded catalogs, translation loaders, and the translations passed to React Core providers, gt-react-native's `LocaleTranslations`, and gt-svelte's `loadTranslations()` and `<GTProvider>` can hold message trees alongside string and JSX entries. Translation lookups and runtime translation take message trees with `$format: 'MESSAGE_TREE'`, like any other format.

- [#2744](https://github.com/generaltranslation/gt/pull/2744) [`f88a4dc`](https://github.com/generaltranslation/gt/commit/f88a4dcaa0e97ab9f0da9ad7f87e8c66026d5bce) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Rename the `message` field of translation lookups to `content`, to match `GLOSSARY.md`: it holds content in any data format, JSX and message trees included, not only string messages. No behavior changes.

  - `gt-i18n/internal`: the variant of `TranslateListenerLookup` that carries the source is `{ locale, content, options }`; the `{ locale, hash }` variant is unchanged. The entries passed to a lookup's `prefetchEntries` are `{ content, options }`.
  - `@generaltranslation/react-core`: `TranslateLookup` is `{ locale, content, options }`.

- [#3062](https://github.com/generaltranslation/gt/pull/3062) [`1c1fd0a`](https://github.com/generaltranslation/gt/commit/1c1fd0a5979a88184d3c096eb2f1b64a94b7f6a9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `isMsg` is exported from `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next`, `gt-tanstack-start` and `gt-node`, and from the `/testing` entries of `gt-react` and `gt-react-native`. It is the check `m()` uses to accept a `Msg`, so a `Msg` that arrives as JSON, from storage or across a schema can be validated before rendering: `isMsg(JSON.parse(body))`. It checks structure only, not that the value came from `msg()` or that `m()` can render its values with its formats. It checks the name and type of each formatting option, not its value: `{ hourCycle: 'h13' }` passes, and Intl rejects it with a `RangeError` when `m()` renders the message. The `Msg` type says the same: each option in `formats` is typed as a string, number or boolean, not as one of the values Intl allows. `msg('Save')` returns a string, which is not a `Msg`; to accept anything `msg()` returns, check `typeof value === 'string' || isMsg(value)`. `isMsg` and `m()` now also reject a message whose `values` or `formats` is an array, whose `maxChars` is `null`, or whose `formats` holds an entry that is not a formatting context: an option of the wrong type, like `{ currency: 123 }`, or an option that belongs to the message, like `style`.

- [#3039](https://github.com/generaltranslation/gt/pull/3039) [`8335dab`](https://github.com/generaltranslation/gt/commit/8335dabbd1809e0be625bd17ab46224dc52e69c3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The API client for runtime translation is loaded by the first runtime translation request instead of with the app. A production browser never holds an API key, so it never sends one, and its app did not need the client, about 18 kB minified. A bundler that splits code, such as Vite, webpack or Turbopack, now writes the client to a chunk of its own, which an app on gt-react, gt-next or gt-tanstack-start no longer loads up front. Metro keeps it in the one bundle and runs it on first use. A server loads it on the first request that translates at runtime.

  A request without a project ID or an API key rejects before loading the runtime client.

- [#3004](https://github.com/generaltranslation/gt/pull/3004) [`d170ec4`](https://github.com/generaltranslation/gt/commit/d170ec4403a962ef5b4b816e3393a7c5a17b4dfc) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt-i18n` can now set itself up, for a program that serves one user in one locale at a time, such as a script, a worker or an Electron main process:

  ```ts
  import { initializeGT, setLocale, onLocaleChange, t } from 'gt-i18n';

  await initializeGT({ ...gtConfig, loadTranslations, locale: 'de' });
  t`Save`; // 'Speichern'
  ```

  - `initializeGT()` resolves once the starting locale's translations have loaded, so `t` and `m` from `gt-i18n` are translated from the first call. When they fail to load, it warns and the program starts in source text; a later `setLocale()` to that locale loads them and runs the listeners. Translations never expire here, so `cacheExpiryTime` is ignored.
  - `setLocale(locale)` changes the locale once its translations have loaded. When calls overlap, the latest one wins. When the translations fail to load, the promise rejects and the locale stays as it was, so a later call can try again.
  - `onLocaleChange(listener)` runs a function after each change, for text that was already produced, such as a native menu, and returns a function that stops the calls. A listener that throws, or an async one that rejects, is reported, and the others still run.

  A server that answers requests in several locales still uses gt-node.

- [#3040](https://github.com/generaltranslation/gt/pull/3040) [`25de010`](https://github.com/generaltranslation/gt/commit/25de010f11444b51953d21d56ded5031b59344aa) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A translated message tree read from a catalog is checked against the `MessageTree` type in development only. A production build no longer ships the validator for `t`, `useGT()` and `getGT()`, about 3 kB minified; a catalog comes from `gt translate` or the GT CDN, which write valid trees. A tree that does not format still renders the source, with the warning that formatting it failed in place of the one that it is not a message tree. `m()` still checks the shape of a `Msg`, which can arrive from props or storage.

  `formatMessageTree` throws for three things it rendered without complaint, in a tree that was not validated: an array without a placeholder, such as `[]` or `['Save']`, as the message, a selected branch or a tag's children; a node of a kind it does not know; and a plural count outside a plural or selectordinal branch. A production catalog entry with any of them now renders the source. Text without placeholders is a string, as `validateMessageTree` requires. `formatIcu` is unchanged: the tree it builds from an ICU string keeps such arrays.

  gt-react keeps its `localStorage` cache of runtime translations to the builds that validate what they read from it. A production build that Vite runs with `--mode development` no longer reads it.

- [#2731](https://github.com/generaltranslation/gt/pull/2731) [`ada6894`](https://github.com/generaltranslation/gt/commit/ada6894744c2c8b32bb2866bc2cf80aaca035626) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Rename three names to match `GLOSSARY.md`. No behavior changes.

  - The `Message` type in `gt-i18n/types`, a string message with its metadata as passed to `getGT()` and `useGT()`, was renamed `RegisteredMessage` and then removed, since those functions take no messages now (see the tagged-template API changeset). `Message` is left to mean a message tree and its formats.
  - `hashMessage` in `gt-i18n/internal` is now `hashContent`: it hashes content in any data format, JSX included.
  - `LocaleConfig.formatMessageTree()` takes the data for its variables as `values`, not `variables`, as `formatMessageTree` does everywhere else. This also applies to `LocaleConfig` in `generaltranslation` and `I18nConfig` in `gt-i18n`.

- [#2716](https://github.com/generaltranslation/gt/pull/2716) [`886232a`](https://github.com/generaltranslation/gt/commit/886232a680c8d384ff4c293743080e3c31c996aa) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The data format of a message tree is named `MESSAGE_TREE`. It was `ICU_TREE`, which reads as the ICU parser's syntax tree, the one tree it is not; everything else already calls it a message tree (`MessageTree`, `formatMessageTree`, `messageTreeToIcu`).

  The name is part of what `hashSource` hashes, so every tagged-template message gets a new hash: regenerate the translations of tagged-template messages. A server that still expects `ICU_TREE` rejects the new name, and the other way round.

- [#2871](https://github.com/generaltranslation/gt/pull/2871) [`99a2528`](https://github.com/generaltranslation/gt/commit/99a252831f2d315a60845c2093a9066dc6e6ff72) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Tidy the `<T>` props and the message type exports:

  - `<T>` no longer declares or reads the internal props `_locale`, `_enableI18n`, and `_renderPreparedT`; it always renders in the locale from context. The RSC `T` and `Tx` from `@generaltranslation/react-core/components-rsc` still take `_locale` and `_renderPreparedT`, and gt-next passes them there.
  - `gt-i18n` and the framework entries export the type of a `` part`...` `` value as `Part` instead of `Fragment`, which collided with React's `Fragment`.

- [#2835](https://github.com/generaltranslation/gt/pull/2835) [`28a2e47`](https://github.com/generaltranslation/gt/commit/28a2e4762f6636f93f75cd88c5fd07e37dcc3e05) Thanks [@eoinest](https://github.com/eoinest)! - Add a global `m`, the `useMessages()` counterpart of `t`: ``m(msg`Hello, ${{ name }}!`)`` renders a message from `msg()` with the current locale, without calling a hook. `gt-i18n` exports an `m` bound to the condition store. `@generaltranslation/react-core/pure` and `gt-react`'s browser entry export an `m` that, like `t`, works only in client-rendered (SPA) apps, including at module level. In server-rendered apps, it throws in development and logs an error and renders the source in production; use `useMessages()` or `getMessages()` instead. Server components and `gt-react-native` do not export it, for the same reasons as `t`.

- [#2633](https://github.com/generaltranslation/gt/pull/2633) [`e6ef0c0`](https://github.com/generaltranslation/gt/commit/e6ef0c0bd8b8d1203981866ac4fa715d0f3433c4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add a tagged `tx` for runtime translation: `` await tx`Hello, ${{ name }}!` `` or `` await tx({ context: 'button' })`Save` ``. It builds and hashes the message tree like `getGT()`, sends a missing translation for runtime translation and waits for it, then renders through the same path, so validation, fallbacks, and warnings match. It renders the source when i18n is disabled or the locale needs no translation. Like other runtime lookups, a failed request renders the source in production and throws in development. `gt-next/server` exports `tx` for the request locale, and `gt-node` exports `tx` for the current `withGT()` locale. Framework packages build it with `createTx()` from `gt-i18n/internal`, which also exports a `tx` bound to the condition store. Both entries also export `dyn()` for text known only at runtime, such as a database value: `` await tx`${dyn(greeting)}, ${{ name }}!` `` translates the greeting with the sentence in one request, while `name` stays a variable. `dyn()` also works inside `part` branches of `tx` messages; `gt`, `t`, and `msg` reject it at the type level because they render from the catalog.

### Patch Changes

- [#2708](https://github.com/generaltranslation/gt/pull/2708) [`96f428a`](https://github.com/generaltranslation/gt/commit/96f428a194a915560cef68d1d25169e061e87372) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove duplicate and unused type exports.

  - `import type { UseTranslationsFunction } from 'gt-react/compat'` (also `gt-react-native/compat` and `gt-tanstack-start/compat`): use `TFunctionType` from the same entry. From `gt-next/compat`, use `TFunctionType` from `gt-next/compat/server`; from `@generaltranslation/react-core/compat`, use `TFunctionType` from `gt-i18n/internal/compat`.
  - `@generaltranslation/react-core/pure` no longer exports the `OnMissingTranslation` and `VariableProps` types.
  - `@generaltranslation/react-core/components-rsc` no longer exports the `RenderDefaultChildrenArgs`, `RenderPreparedTParams` and `RenderTranslatedChildrenArgs` types.
  - `I18nCacheConfig` from `gt-i18n/internal` no longer has `projectId`, `apiKey` and `runtimeUrl`; `I18nCache` never read them.

- [#2590](https://github.com/generaltranslation/gt/pull/2590) [`cf7029c`](https://github.com/generaltranslation/gt/commit/cf7029cd9159768261517eea9d5a708640d383b8) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Move the dictionary (compat) internals to their own internal subpaths, `gt-i18n/internal/compat` and `@generaltranslation/react-core/compat`, so CommonJS builds of the native entries no longer load the dictionary runtime. `gt-i18n/internal` and `@generaltranslation/react-core/{pure,hooks,components}` no longer export it. No public API change.

- [#3187](https://github.com/generaltranslation/gt/pull/3187) [`fe4db82`](https://github.com/generaltranslation/gt/commit/fe4db8263a53990c0645a54034a789a945443812) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** a condition store keeps the locale it is given and no longer matches it to a configured locale: its constructor, its `setLocale()`, and `updateLocale()` on the browser store. Whatever takes the locale from outside matches it before the store sees it: `setLocale()` from `gt-i18n`, `gt-react` and `gt-react-native`, `useSetLocale()`, `initializeGT()` and `createOrUpdateBrowserConditionStore()`. An app that changes the locale through them sees no difference.

  To migrate a direct call on the store that `createOrUpdateBrowserConditionStore()` returns, or on a `StoredConditionStore` subclass: to ask for a change, call the public `await setLocale('fr-FR')`, which matches the locale and changes nothing when it is already the current one; to keep writing the store directly, pass it a configured locale: `store.setLocale('fr')`, which in the browser always reloads, or `store.updateLocale('fr')`, which saves it without a reload.

- [#3195](https://github.com/generaltranslation/gt/pull/3195) [`2e3cb1c`](https://github.com/generaltranslation/gt/commit/2e3cb1c61fb9c697fbf7b7a5dbfc27182666c9f2) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A condition store's `setLocale()`, and `updateLocale()` on the browser store, are now typed to take a locale the config has matched. Passing a raw string to the store that `createOrUpdateBrowserConditionStore()` returns is a type error; call `setLocale()` from `gt-react`, which matches it. Inside gt-next and gt-tanstack-start, the locale registered for a request and the locale a link is prefixed with are typed the same way. Everything an app passes in or reads back (`setLocale()`, `getLocale()`, `getDefaultLocale()`, the hooks) is still a plain `string`.

- [#3105](https://github.com/generaltranslation/gt/pull/3105) [`6482d96`](https://github.com/generaltranslation/gt/commit/6482d96c2911ccc3764ea3139eca278b34a5fe7a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The READMEs say which function to use where: `<T>`, `useGT()` and `useMessages()` in components; `await getGT()` and `await getMessages()` outside them; `onLocaleChange()` for text that was already produced; `msg()` at module level; `t` and `m` from `gt-react/spa` in an app that reloads the page to change locale; and `mSource()` for source text on purpose. They explain the condition store that `initializeGT()` creates and `<GTProvider>` follows, and how to run the linter in oxlint.

- [#2561](https://github.com/generaltranslation/gt/pull/2561) [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `parseAcceptLanguage` reads at most the first 32 entries of an Accept-Language header, bounding the work a request-controlled header can cause.

- [#2892](https://github.com/generaltranslation/gt/pull/2892) [`5e95a50`](https://github.com/generaltranslation/gt/commit/5e95a5053824c896b3de50160a55dfb45237412b) Thanks [@guo-ai-guo](https://github.com/guo-ai-guo)! - `initializeGT()` takes effect when it runs again. gt-i18n kept the first configuration and translation cache it was given, so after a Vite dev server restart the server kept calling the `loadTranslations` of the closed module runner, and every non-default locale failed with `Vite module runner has been closed` until the process restarted.

  A second `initializeGT()` in `gt-svelte`, `gt-vue`, `gt-react`, `gt-react-native` or `gt-node` now replaces the configuration and the translation cache, and cached translations load again through the new loader. Call it once per module, not once per request. `gt-next` initializes itself on import and keeps its first initialization, as before.

  gt-i18n no longer logs when a second instance is set, and no longer reads the `_GENERALTRANSLATION_LOG_LEVEL` environment variable, which only gated that log.

- [#3026](https://github.com/generaltranslation/gt/pull/3026) [`8936615`](https://github.com/generaltranslation/gt/commit/893661524bc1143295b4e3b9f0dc71ead77a8a31) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `setI18nCache()` and `getI18nCache()` from `gt-i18n/internal` take and return an `I18nCache<Content>`, without a type parameter, since one cache holds content of every data format. gt-node's `initializeGT()` registers an `I18nCache<Content>` instead of an `I18nCache<string>`.

- [#3092](https://github.com/generaltranslation/gt/pull/3092) [`d0e7543`](https://github.com/generaltranslation/gt/commit/d0e7543267e575f7e7e55e832c39ffe0350441aa) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Loading a locale is faster, most of all in React Native.

  The translations cache copies a locale's catalog when it loads it and again for each caller that asks for it, so a provider that loads a locale copies it twice. Both copies were made with `structuredClone`, and are now made by a copy written for JSON, which a catalog is.

  - **React Native** has no native `structuredClone`: Expo installs a polyfill written in JavaScript, which writes a record for every value and looks each one up in a map, once to serialize and once to deserialize. For a catalog of 5,275 entries it took 13 ms a copy on Hermes; the new copy takes about 1 ms. Both share the catalog's strings, so memory is unchanged there (487 KiB a copy).
  - **V8**: copying a catalog of 10,554 entries goes from 4.3 ms to 1.0 ms. The native `structuredClone` also copies every string, so a copy of that catalog kept 1,559 KiB alive and now keeps 742 KiB.

  Nothing changes for callers: every array and object in a copy is still new.

- [#2419](https://github.com/generaltranslation/gt/pull/2419) [`85eab51`](https://github.com/generaltranslation/gt/commit/85eab51866b70b107690dff7b50af9a2d887dee5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `I18nConfig`'s `determineLocale()` and `resolveSupportedLocale()` always accept the configured default locale, even when `locales` does not list it. In gt-tanstack-start, a visitor whose browser prefers another locale can now switch to the default locale.

- [#3108](https://github.com/generaltranslation/gt/pull/3108) [`fd203cc`](https://github.com/generaltranslation/gt/commit/fd203cc20588a090d997fd6ccca43b36a4dfc99c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A development build is recognized in a browser bundle made by webpack, Rollup or esbuild. These bundlers write the mode in place of `process.env.NODE_ENV` and give the browser no `process` object, which the check looked for first, so the build was taken for a production one. In a `gt-react` app that meant the development API key was dropped with the warning "An API key reached production browser code", translations did not hot-reload, and errors that throw in development were only logged. Vite builds were not affected.

- [#3014](https://github.com/generaltranslation/gt/pull/3014) [`a8c5d19`](https://github.com/generaltranslation/gt/commit/a8c5d197830afb5715f5502af44e5b947575404c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A locale whose translations fail to load renders its content as source content. In production, `getLookupTranslation()` returned the source as if it were the translation, so it formatted in the reader's locale and picked its plural branches by that locale's rules: with English source shown in `fr`, a count of 0 rendered `0 file` where an empty catalog renders `0 files`. A lookup in that locale is now a miss, as `lookupTranslationWithFallback()` already reports one. A lookup that names another locale in `$locale` resolves as before.

- [#3069](https://github.com/generaltranslation/gt/pull/3069) [`c5273e3`](https://github.com/generaltranslation/gt/commit/c5273e3ee4de5ea9162201d7e53620929c82de83) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `t` from `useGT()`, `m` from `useMessages()` and the `m` from `getCurrentMessages()` no longer hash a message in the default locale. Under a `<GTProvider>` they hashed every message, a SHA-256 for each new string on its first render, to look it up where the source is what renders. They now ask nothing there, as `getGT()` already did, unless the provider was given an entry for the default locale, which is still found. In a production build the hooks also no longer build a listener key on every lookup, which only dev hot reload uses.

- [#2570](https://github.com/generaltranslation/gt/pull/2570) [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove internal pass-through modules: the dictionary types and `GTConfig` are imported from their defining modules. The public entries export the same names; no public API change.

- [#3256](https://github.com/generaltranslation/gt/pull/3256) [`568b308`](https://github.com/generaltranslation/gt/commit/568b3082c06eabf60565a865bbaf1a43c86f493e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Move `parseAcceptLanguage` from `gt-i18n/internal` to `@generaltranslation/web/server` and update internal callers. `gt-next/middleware` no longer loads `gt-i18n/internal`, `generaltranslation/runtime` or `@generaltranslation/api`, which makes it about 40% smaller.

- [#3070](https://github.com/generaltranslation/gt/pull/3070) [`22a0875`](https://github.com/generaltranslation/gt/commit/22a0875cb42410697b7f252c86a2762a793e70dc) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A template with a helper, such as `` t`${plural({ count }, { one: 'One file', other: part`${n} files` })}` ``, now builds its message once per call site, as a template with only values already did. It was built and hashed again on every render. A site's message is reused while the template's text, the names of its values, and the branches and options of its helpers stay the same; a helper given a value without a name, like `plural(count, …)`, is still built on each render. `msg` templates use the same call sites, so a `msg` returned from a function is hashed once and not on every call.

- [#2563](https://github.com/generaltranslation/gt/pull/2563) [`63b6748`](https://github.com/generaltranslation/gt/commit/63b6748a6031e2189db539af6600fae2443f98f9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `I18nConfig` reports invalid locales once, in the error it throws, instead of also logging each one with an `I18nConfig:` prefix. A `null` `customMapping` entry no longer crashes locale validation. `I18nConfig` no longer checks `localeMatcher` at runtime: the `LocaleMatcher` type and the `gt.config.json` validation in gt-next, the gt CLI, the compiler and gt-react-native cover it.

- [#3026](https://github.com/generaltranslation/gt/pull/3026) [`8936615`](https://github.com/generaltranslation/gt/commit/893661524bc1143295b4e3b9f0dc71ead77a8a31) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A malformed ICU translation falls back to its source, formatted in the source locale, instead of being shown raw. When the source cannot be formatted either, such as when a variable is missing from the call, the translation is still shown raw.

- [#2977](https://github.com/generaltranslation/gt/pull/2977) [`da7213c`](https://github.com/generaltranslation/gt/commit/da7213ce0275762885384baff6074a77c1cb8d5d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `mSource` formats in the configured default locale. It used the library default, `en`, even after `initializeGT()`: with `defaultLocale: 'de'`, ``mSource(msg`${num({ price: 1234.5 })}`)`` returned `1,234.5` where `m` with i18n disabled returns `1.234,5`. Without a config it still formats in `en`.

- [#3026](https://github.com/generaltranslation/gt/pull/3026) [`8936615`](https://github.com/generaltranslation/gt/commit/893661524bc1143295b4e3b9f0dc71ead77a8a31) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Concurrent misses for one message notify the translations cache miss listener once, as they already make one request, instead of once per caller.

- [#3045](https://github.com/generaltranslation/gt/pull/3045) [`99eb3e9`](https://github.com/generaltranslation/gt/commit/99eb3e9561772d1b05b0461c6c902475ed345eb4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `m()` hashes a plain-text message once, not on every call. `msg('Save')` is the string itself, so it carries no hash, and each `m()` of it, from `gt-i18n` or from `useMessages()`, computed a SHA-256 to find its translation. The hash is now kept by the text, for up to 5,000 texts of at most 256 characters; a longer text is hashed each time, as before. On Hermes, where that hash runs without a JIT, it was a measurable part of rendering a screen with many labels.

  `t` and `m` from `gt-i18n`, and the ones `getGT()` and `getMessages()` return, also skip the lookup, and with it the hash, where the source is what renders: in the default locale, and when i18n is off. A template is hashed by the first render that looks it up, so not at all in those two cases; that includes a template with a helper such as `plural()`, which is hashed on every such render. A `createGT()` or `createMessages()` with its own `lookupTranslation` is still asked in the default locale.

- [#2855](https://github.com/generaltranslation/gt/pull/2855) [`fcc6f14`](https://github.com/generaltranslation/gt/commit/fcc6f14a7ea72c7825c01d0aa553ec1e68d8bb54) Thanks [@eoinest](https://github.com/eoinest)! - The exported `t`, and the one `useGT()` and `getGT()` return, render the precomputed messages `@generaltranslation/compiler` now emits for static templates.

- [#2561](https://github.com/generaltranslation/gt/pull/2561) [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `I18nConfig.resolveLocale()` throws a gt-i18n diagnostic for an invalid locale.

- [#3263](https://github.com/generaltranslation/gt/pull/3263) [`7bcbcc0`](https://github.com/generaltranslation/gt/commit/7bcbcc0503f103582fc2a07898a126d8ca46a3bb) Thanks [@eoinest](https://github.com/eoinest)! - When a custom `loadTranslations()` returns the same object it returned last time for a locale, gt-i18n reuses its copy instead of copying it again, which makes each server read cheaper with `cacheExpiryTime: 0` (gt-next under `cacheComponents`). A reloaded locale still starts from the loader's translations. To change a memoized table, return a new object rather than editing it in place.

- [#3186](https://github.com/generaltranslation/gt/pull/3186) [`02b8fa2`](https://github.com/generaltranslation/gt/commit/02b8fa29605da48fceb788ffd6e1ed900c66d7bc) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - String interpolation resolves a custom locale alias once per message, and skips truncation when no `$maxChars` is set. `mSource` returns literal text without formatting it.

- [#3130](https://github.com/generaltranslation/gt/pull/3130) [`1c369b6`](https://github.com/generaltranslation/gt/commit/1c369b61be4c4f3e634a0b40f94e51d6b0cd6f05) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `onLocaleChange()` listeners are not told of a `setLocale()` that the condition store did not take.

  `gt-i18n/internal` has `markStartedInSource()`, for a package built on `gt-i18n` whose setup cannot wait for its starting locale to load. Listeners of a store marked that way hear once, when the cache has that locale's translations, whoever loaded them.

- [#2848](https://github.com/generaltranslation/gt/pull/2848) [`550e8ca`](https://github.com/generaltranslation/gt/commit/550e8caf7e83ee81103a229f8f2992193866b7bd) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `t` builds the message tree of a call site once. While every value in the template is a plain value or a named variable, later renders reuse the tree and only bind the values. Without a compiler, the tree's hash is also computed once per call site instead of on every render.

- [#2848](https://github.com/generaltranslation/gt/pull/2848) [`550e8ca`](https://github.com/generaltranslation/gt/commit/550e8caf7e83ee81103a229f8f2992193866b7bd) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `t` returns a message or translation without placeholders as it is, without calling the formatter, once formatting has accepted the locale. A translated tree from the catalog is validated the first time it renders instead of on every render.

- [#2890](https://github.com/generaltranslation/gt/pull/2890) [`3bedb87`](https://github.com/generaltranslation/gt/commit/3bedb8730bfe6607c80b10d26f5aba1c65295ccc) Thanks [@eoinest](https://github.com/eoinest)! - `I18nCache.updateTranslations()` adds entries to a locale's table in place instead of copying the whole table on every call. Adding 100 files of 300 entries to a locale that holds 30,000 took 939 ms and allocated 508 MB in Node; it now takes 6 ms and allocates 5 MB. Lookups, loaded snapshots and the objects you pass in behave as before.

- [#2678](https://github.com/generaltranslation/gt/pull/2678) [`3c013b5`](https://github.com/generaltranslation/gt/commit/3c013b5bb8f572a4014df12bd78dba243b24099b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `@generaltranslation/icu` and `@generaltranslation/format` share one cache of Intl formatters, and take what they format with as arguments.

  - `formatMessage` and `formatMessageTree` cache the locale they resolve and the Intl formatters they build, instead of creating them on every call, and return a plain-text message tree as is. Messages that format a number, a plural or a date render about 20 times faster.
  - `@generaltranslation/icu` and `@generaltranslation/format` apply no defaults to their own parameters and read neither the host's time zone nor the clock. The `locales`, a message's `variables`, the `timeZone` of dates and times, and the `baseDate` of `formatRelativeTimeFromDate` are required, as are `LocaleConfig`'s `defaultLocale`, `locales` and `timeZone`.
  - `generaltranslation` is the only package that resolves what a caller leaves out: its formatting functions and `LocaleConfig` keep their optional arguments, and it reads the host's time zone, once for the process. gt-i18n formats through it and no longer fills in a default itself.
  - The cache holds at most 256 instances of each constructor. It had no limit.
  - gt-i18n cuts an ICU message with `$maxChars` using the terminator of its locale, as it does a plain string. It used the English one.

- [#3071](https://github.com/generaltranslation/gt/pull/3071) [`12b611f`](https://github.com/generaltranslation/gt/commit/12b611f4467ffd13c4749a038c5ae967f5b534c1) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A plural or ordinal now asks `Intl.PluralRules` for the category of a count once, and keeps the answer for the next render of that count in that locale. Where `Intl.PluralRules` is a polyfill, as on Hermes in React Native, each `select()` runs in JavaScript and took most of the time of rendering a plural. Each locale's rules keep up to 256 counts.

- [#3197](https://github.com/generaltranslation/gt/pull/3197) [`f612925`](https://github.com/generaltranslation/gt/commit/f612925b2a2684603e8be19f920e4781a769ec68) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The `Locale` type exported from `gt-i18n/internal` is renamed `LocaleKey`. It is still a plain `string`: the key a translation cache, a snapshot or a dictionary is stored under.

- [#2839](https://github.com/generaltranslation/gt/pull/2839) [`7d49a34`](https://github.com/generaltranslation/gt/commit/7d49a344ba71f5a3e58db4b1e2bc93342a0f850d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The function returned by `useGT()` and `getGT()` is now named `t` throughout GT: `const t = useGT()`. Messages that named it `gt` say `t` instead: the `static-string` lint rule, the CLI's extraction warnings and the setup instructions it writes for AI agents, gt-i18n's tagged-template errors, and the Vue extractor's dynamic-content error. Nothing changes at runtime, and existing code that names it `gt` keeps working.

- [#3038](https://github.com/generaltranslation/gt/pull/3038) [`fe4122c`](https://github.com/generaltranslation/gt/commit/fe4122c428c7e279ba5efd3e27b1cc0d521693ca) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `generaltranslation` and `@generaltranslation/format` no longer format ICU strings. `formatMessage` is removed from both, as a function and as a method of `GTIntl`, with the `FormatVariables` type. They format values and message trees; an ICU string is formatted by `formatIcu` from `@generaltranslation/icu/parser`, which an app that calls it adds to its own dependencies.

  `GTIntl.formatMessage()` also kept the ICU string parser, about 21 kB minified, in the bundle of every app built on gt-react, gt-next, gt-react-native or gt-tanstack-start, through the configuration that extends `GTIntl`. A bundle that tree-shakes no longer holds the parser unless the app uses the dictionary API under `/compat` or imports the parser itself.

  - `formatMessage(icu, { locales, variables })` → `formatIcu(icu, locales, variables, { timeZone })` from `@generaltranslation/icu/parser`. It takes every argument: `locales`, the values, which may be `{}`, and the time zone of the ICU string's dates and times, such as `Intl.DateTimeFormat().resolvedOptions().timeZone` for the host's.
  - `intl.formatMessage(icu, { variables })` on a `GTIntl` → `formatIcu(icu, intl.resolveCanonicalLocale(intl.locale || intl.defaultLocale), variables, { timeZone: intl.timeZone })`, which formats in the instance's locale and time zone as the method did.
  - With `dataFormat: 'STRING'`, `formatMessage` returned the text as it was. A string that is not ICU needs no formatting, so do not call it.
  - The `FormatVariables` type has no replacement: `formatIcu` types its own values.

  **If you used a `samsara` prerelease,** this is `formatIcu` and `GTIntl.formatIcu()` from `generaltranslation` and `@generaltranslation/format`, and the `FormatValues` type: the same replacements apply, with `values` where these lines say `variables`.

- [#3107](https://github.com/generaltranslation/gt/pull/3107) [`cfc18b7`](https://github.com/generaltranslation/gt/commit/cfc18b7a75901e621d609f93426ddb5eb55d5545) Thanks [@eoinest](https://github.com/eoinest)! - Speed up unhashed `<T>` rendering and production `<T>` re-renders:

  - `<T>` skips translation lookups, store subscriptions, and JSX serialization when translation is not needed (`!shouldTranslate`), while still computing the tag hash when `_tagIds` is enabled.
  - `useTranslate` reads snapshots directly in production (`NODE_ENV === 'production'`) without mounting `useSyncExternalStore` listeners or dev hot-reload refs.
  - `hashContent()` caches canonical serialized payload hashes in a bounded cache (5,000 entries, 2,048-char key cap), eliminating repeated SHA-256 hashing on unhashed `<T>` re-renders without colliding nested `<Var>`, `<Plural>`, `<Select>`, or element trees.

- [#3064](https://github.com/generaltranslation/gt/pull/3064) [`acb0627`](https://github.com/generaltranslation/gt/commit/acb062706f35378e184a1b142615a356e7f1c5d5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A `<GTProvider>` that loads its own translations now renders its children in its first commit when nothing has to load: the locale is the default locale, or its translations were already loaded, for example with `getTranslationsSnapshot()` or by an earlier mount. Before, it always rendered `fallback` first, which left an empty frame at startup and flashed the fallback on a remount. A locale that still has to load shows `fallback` first as before, and hydrating server-rendered HTML still renders the fallback, as the server did.

- [#3007](https://github.com/generaltranslation/gt/pull/3007) [`0f56da8`](https://github.com/generaltranslation/gt/commit/0f56da8ce40caf08de1fda870a250f665da0045f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `getGT()` and `getMessages()` to `gt-react` and `gt-react-native`, for code that no component calls, such as a notification handler:

  ```ts
  const t = await getGT();
  notify(t`Download finished`);

  const m = await getMessages();
  notify(m(downloadFinished)); // a message from msg()
  ```

  Each resolves once the translations of the locale on screen have loaded; when they fail to load, what it returns renders source text. They read that locale from the mounted `<GTProvider>`, the outer one when providers are nested, along with the translations that provider holds, which they read before the cache as its hooks do. They can be called from the first `useEffect` of the components below it; a `useLayoutEffect` there runs before the provider is ready. With no provider mounted, they read the locale an app set up with `initializeGTSPA()` has, and otherwise reject. In components, keep using `useGT()` and `useMessages()`; text that is defined outside a component is still best registered with `msg()` and rendered by a component.

  `getLocale()` from `gt-react-native` now returns the locale on screen while a `<GTProvider>` is mounted. It used to return the saved locale, then the device's, whatever the provider rendered, so under a `locale` prop the two disagreed. With no provider mounted it returns what it did, and `getLocale({ localeStoreKey })` and `getLocaleFromNativeStore()` still read what was saved.

  `@generaltranslation/react-core/pure` exports `getGT`, `getMessages` and `readPublishedConditions`, and `gt-i18n/internal` exports `loadCreateGTParams`.

  The error of `t()` and `m()` outside an `initializeGTSPA()` app now points code outside components to these getters, where it named only the server.

- [#3029](https://github.com/generaltranslation/gt/pull/3029) [`464490d`](https://github.com/generaltranslation/gt/commit/464490d52bf7d7e0160e750928efded964656dde) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove dead and duplicated code. No behavior change.

  - `gt-i18n/internal` no longer exports the `CreateGTParams`, `TxConditions`, `TranslationsCacheMissEvent`, `ReadonlyConditionStoreParams` and `GlobalSingleton` types, and its `JsxTranslationOptions` type is renamed `JsxLookupOptions`.
  - `@generaltranslation/icu/internal` exports `IntlCache` as a type only; use the `intlCache` instance.
  - `gt-vue` uses the shared `isVariable` from `generaltranslation/internal`.

- [#2561](https://github.com/generaltranslation/gt/pull/2561) [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove runtime checks that TypeScript already guarantees and duplicated locale resolution. gt-react's browser condition store now resolves the locale once on initialization and server updates, and gt-vue's `initializeGTSPA()` builds its locale matcher once instead of on every lookup. Translation hashes do not change.

  Two observable changes:

  - `generaltranslation`: runtime translation results from the General Translation API are no longer shape-checked on the client; their type comes from the generated API client. A successful result whose `translation` did not match its `dataFormat` used to become `{ success: false, error: 'Invalid translation returned', code: 500 }`; it is now returned as the service sent it. Failed requests, missing entries (`'No translation returned'`) and network errors behave as before.
  - `gt-tanstack-start`: request locales are now resolved against the configuration that `initializeGT()` already loaded, instead of a copy rebuilt on every request. That configuration always includes `defaultLocale` among the supported locales, so with `defaultLocale: 'en'`, `locales: ['fr']` and `Accept-Language: en, fr`, the request locale is now `en` (previously `fr`), matching path-based locale detection.

- [#2902](https://github.com/generaltranslation/gt/pull/2902) [`e70da5f`](https://github.com/generaltranslation/gt/commit/e70da5fc7443ab89cf3d2f10151b090725af31bc) Thanks [@eoinest](https://github.com/eoinest)! - The exported `t` renders a precomputed message in the default locale without a cache lookup, reads the locale and the enabled flag once per call, and in the browser matches the locale once per task. `initializeGTSPA()` waits for the locale's translations without copying them out of the cache.

- [#3332](https://github.com/generaltranslation/gt/pull/3332) [`20222d5`](https://github.com/generaltranslation/gt/commit/20222d5ca9e6f5a196fa17a1cdd9cb1e5264d808) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Clarify parameter, option and component prop descriptions and defaults in IntelliSense and the v12 SDK reference. Runtime behavior is unchanged.

- [#3060](https://github.com/generaltranslation/gt/pull/3060) [`8e0bda7`](https://github.com/generaltranslation/gt/commit/8e0bda7d6ef2c3851c859fec6a8f0f1e28c752d4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `select()` accepts an `other` branch when every value of a finite union already has a branch, as a fallback for a value outside the declared type, such as data from a server: `select({ method }, { merge: 'Merge', squash: 'Squash', other: 'Update' })`. This includes a typed branch map whose `other` is optional. Before, TypeScript rejected that `other` as never used, so the message rendered no text for such a value. Leaving `other` out stays valid, and a `select()` over any string still needs it. Messages without `other` keep their hashes, as does `other: ''`, the empty branch the message tree adds when `other` is left out; a nonempty `other` changes the message, so its hash and translations change. A branch typed as a string with values or a `part`, such as `string | Part`, is now a type error in `select()`, `plural()` and `ordinal()`, like a string with values alone, because its hash would depend on runtime text.
- Updated dependencies [[`346b23e`](https://github.com/generaltranslation/gt/commit/346b23eedf321946521c98a9e8e4c0eab50a0b27), [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07), [`568b308`](https://github.com/generaltranslation/gt/commit/568b3082c06eabf60565a865bbaf1a43c86f493e), [`8525f79`](https://github.com/generaltranslation/gt/commit/8525f79a1cced1f57ab7a1e6e383d56a9f1f96df), [`0a1d1aa`](https://github.com/generaltranslation/gt/commit/0a1d1aa169049e6e5a5f08a7fd9ce6476df239b4), [`8de189a`](https://github.com/generaltranslation/gt/commit/8de189a8b4f4cc54af63fb412ef26b39deb389d7), [`96f428a`](https://github.com/generaltranslation/gt/commit/96f428a194a915560cef68d1d25169e061e87372), [`22b6915`](https://github.com/generaltranslation/gt/commit/22b6915da8334ed93e0c53d5ebc5b11906de33df), [`be8f9b0`](https://github.com/generaltranslation/gt/commit/be8f9b053c2c41248d59ce0057d6549c0345c104), [`8954422`](https://github.com/generaltranslation/gt/commit/8954422d08e79e40fa71856c2d8b6f75375c85c6), [`f3ed76d`](https://github.com/generaltranslation/gt/commit/f3ed76d6ea74c1f17f00d18076d8987de9801270), [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`2c3f4f6`](https://github.com/generaltranslation/gt/commit/2c3f4f63d93b5427ee39c007f12add558597ffd5), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`63b6748`](https://github.com/generaltranslation/gt/commit/63b6748a6031e2189db539af6600fae2443f98f9), [`ea429a2`](https://github.com/generaltranslation/gt/commit/ea429a2735d3bc7364db9254b8efc4bd1f2cf1c5), [`8f82244`](https://github.com/generaltranslation/gt/commit/8f822443ec1e91fa3fddde0e9ddca92178a13ecf), [`da7213c`](https://github.com/generaltranslation/gt/commit/da7213ce0275762885384baff6074a77c1cb8d5d), [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b), [`4b6ea22`](https://github.com/generaltranslation/gt/commit/4b6ea2280aa54d1b9008c71eed664ab1bcead635), [`da7af80`](https://github.com/generaltranslation/gt/commit/da7af805d46b3f7085b1dd3c3f1fd1783db4df3c), [`fa6bee9`](https://github.com/generaltranslation/gt/commit/fa6bee9f4b5015e4f6d354b8edfb84d6f4ec1006), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`fcf06f1`](https://github.com/generaltranslation/gt/commit/fcf06f1fa1ca79e5e28b464fa1824dee124b701d), [`e43db74`](https://github.com/generaltranslation/gt/commit/e43db745b64eb982709ac7a72ca8199e53a9211f), [`3a8cb11`](https://github.com/generaltranslation/gt/commit/3a8cb11ae99ae5d1e4deed499e5c556aecf7461b), [`2c3f4f6`](https://github.com/generaltranslation/gt/commit/2c3f4f63d93b5427ee39c007f12add558597ffd5), [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf), [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67), [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67), [`bb107a8`](https://github.com/generaltranslation/gt/commit/bb107a80392a877076b96baed72cb14184b39a54), [`90042b1`](https://github.com/generaltranslation/gt/commit/90042b1fd35a046fe144d31f4f526682a51a3470), [`57f0acb`](https://github.com/generaltranslation/gt/commit/57f0acb1b3331dd1b8b0fb44b3665a9bbdb2b5e6), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b), [`96f428a`](https://github.com/generaltranslation/gt/commit/96f428a194a915560cef68d1d25169e061e87372), [`3832c15`](https://github.com/generaltranslation/gt/commit/3832c1538258281f066cc35a1851f897525d80a5), [`da7213c`](https://github.com/generaltranslation/gt/commit/da7213ce0275762885384baff6074a77c1cb8d5d), [`cdee423`](https://github.com/generaltranslation/gt/commit/cdee4235e61fa8e4ca35ab8ee002a634a2a30b9e), [`90042b1`](https://github.com/generaltranslation/gt/commit/90042b1fd35a046fe144d31f4f526682a51a3470), [`c30676f`](https://github.com/generaltranslation/gt/commit/c30676f5117c50016bd32ebda7f0d37c35109475), [`6440bd1`](https://github.com/generaltranslation/gt/commit/6440bd10bada166a09960c515615009b4705bc21), [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf), [`95bec0c`](https://github.com/generaltranslation/gt/commit/95bec0c37201aa0edbb2eb5acfc993c8207ab8b3), [`f7b407b`](https://github.com/generaltranslation/gt/commit/f7b407b5a7a2ee1d1da1d15dbf6326f3e26aad92), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`cc73381`](https://github.com/generaltranslation/gt/commit/cc73381cc669133956a183e776a14d4beaaa3920), [`25de010`](https://github.com/generaltranslation/gt/commit/25de010f11444b51953d21d56ded5031b59344aa), [`930e443`](https://github.com/generaltranslation/gt/commit/930e443a98646b72cbcdb09ce25da9b62a8bf160), [`b1b9d26`](https://github.com/generaltranslation/gt/commit/b1b9d26d806698d73c80b2e049fc6cc5d5266840), [`fe7b0cc`](https://github.com/generaltranslation/gt/commit/fe7b0cc48902fa421252c89c8bcf8152f6310266), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`2a5fe85`](https://github.com/generaltranslation/gt/commit/2a5fe85e9f9ff5593d3e8495f157b83b83794615), [`27c26cd`](https://github.com/generaltranslation/gt/commit/27c26cd0a5952b69446d5dd6c9cdb5dbc5a81e2b), [`b2aaf5e`](https://github.com/generaltranslation/gt/commit/b2aaf5e71b80c5295e4703e8d694a292db208a9c), [`7b5075a`](https://github.com/generaltranslation/gt/commit/7b5075ad2ff0e833774b5930b6dff5977d7c68c1), [`8dde4bb`](https://github.com/generaltranslation/gt/commit/8dde4bbebdb0f78cd3ef32c3cdf287963baee79b), [`3c013b5`](https://github.com/generaltranslation/gt/commit/3c013b5bb8f572a4014df12bd78dba243b24099b), [`06ccdfd`](https://github.com/generaltranslation/gt/commit/06ccdfdf09c8116cfd59ea30a50f255b0c799c60), [`2eec421`](https://github.com/generaltranslation/gt/commit/2eec4214df34bab355cb1812ae1ca866982281a4), [`12b611f`](https://github.com/generaltranslation/gt/commit/12b611f4467ffd13c4749a038c5ae967f5b534c1), [`48db495`](https://github.com/generaltranslation/gt/commit/48db495f25fedfb645e3e06cc98a61d1dc7ffe05), [`c7ae5e3`](https://github.com/generaltranslation/gt/commit/c7ae5e3642265c59a83f759f8b7e644ee231fa69), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`884e499`](https://github.com/generaltranslation/gt/commit/884e499aeabd6c844b92c2299b1d3951cb616980), [`48db495`](https://github.com/generaltranslation/gt/commit/48db495f25fedfb645e3e06cc98a61d1dc7ffe05), [`726168a`](https://github.com/generaltranslation/gt/commit/726168a36d149b60dccb3c84d59cda64c8413460), [`a186111`](https://github.com/generaltranslation/gt/commit/a186111888bbbfae113dce5959cb58667ea592dd), [`984147d`](https://github.com/generaltranslation/gt/commit/984147dae92df972946e24afed690790ae4fe9df), [`63851ee`](https://github.com/generaltranslation/gt/commit/63851eef55282dbd05fca6987a51b122e2bd5995), [`2eadfe1`](https://github.com/generaltranslation/gt/commit/2eadfe1a5093159fb64cf1eaf599c17e2b74208e), [`84d0104`](https://github.com/generaltranslation/gt/commit/84d01049dfc755b2644f61c8e2dfcca88eb20eeb), [`550e8ca`](https://github.com/generaltranslation/gt/commit/550e8caf7e83ee81103a229f8f2992193866b7bd), [`2a5fe85`](https://github.com/generaltranslation/gt/commit/2a5fe85e9f9ff5593d3e8495f157b83b83794615), [`7d841de`](https://github.com/generaltranslation/gt/commit/7d841de0fa7887c536ebcabad1142316aa35a0e7), [`b7fdac5`](https://github.com/generaltranslation/gt/commit/b7fdac5ee8163e42a6d0f8c1cfabca3953345281), [`67eeb1d`](https://github.com/generaltranslation/gt/commit/67eeb1d720d272e5b138d1c45f815ce24f8e1f45), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279), [`5cb51b4`](https://github.com/generaltranslation/gt/commit/5cb51b453238dae971e85b5437ab63902fffddf6), [`c0f8d3d`](https://github.com/generaltranslation/gt/commit/c0f8d3db3f41915ab1cf677537fe2776f9cbaf84), [`b078069`](https://github.com/generaltranslation/gt/commit/b0780694a444ac3c8a08b91ad7753758c3e79e05), [`a191c9a`](https://github.com/generaltranslation/gt/commit/a191c9a9793f4f402b23bc3be4920af8c734f6d1), [`ada6894`](https://github.com/generaltranslation/gt/commit/ada6894744c2c8b32bb2866bc2cf80aaca035626), [`886232a`](https://github.com/generaltranslation/gt/commit/886232a680c8d384ff4c293743080e3c31c996aa), [`fe4122c`](https://github.com/generaltranslation/gt/commit/fe4122c428c7e279ba5efd3e27b1cc0d521693ca), [`b6ff9c3`](https://github.com/generaltranslation/gt/commit/b6ff9c341902333f14652b3964e7af42e3b21d93), [`b05e6d7`](https://github.com/generaltranslation/gt/commit/b05e6d7133ad445d1a484fe8fe7557d67cdb7d49), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279), [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67), [`7d841de`](https://github.com/generaltranslation/gt/commit/7d841de0fa7887c536ebcabad1142316aa35a0e7), [`85454c2`](https://github.com/generaltranslation/gt/commit/85454c2fdd6cf64da718bbd0a340df729410dc23), [`c8e2b0b`](https://github.com/generaltranslation/gt/commit/c8e2b0baecfcbd450eaa4930af9c1f41c4173d52), [`d666481`](https://github.com/generaltranslation/gt/commit/d666481034f5b2a359293bf03ff5a82e62fda904), [`464490d`](https://github.com/generaltranslation/gt/commit/464490d52bf7d7e0160e750928efded964656dde), [`5854cdd`](https://github.com/generaltranslation/gt/commit/5854cdd5cbf22c919d6b6486cd44e2ed6c158130), [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f), [`9c0ad37`](https://github.com/generaltranslation/gt/commit/9c0ad378c2d91a285b89aa975ef7328357430964), [`1a5e9ae`](https://github.com/generaltranslation/gt/commit/1a5e9ae91f560ed2507cdbcf12a7c639fda4568f), [`e29f6f9`](https://github.com/generaltranslation/gt/commit/e29f6f991145fb02691ecdd98514844f131e212c), [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07), [`0604209`](https://github.com/generaltranslation/gt/commit/0604209bed808215a4f2489bd05af0e1973f69d8), [`20222d5`](https://github.com/generaltranslation/gt/commit/20222d5ca9e6f5a196fa17a1cdd9cb1e5264d808), [`1a8e58d`](https://github.com/generaltranslation/gt/commit/1a8e58d5dbbe130294ef9f3facfe06748fd0b68e), [`297c199`](https://github.com/generaltranslation/gt/commit/297c1992d1d9af20d9ea1cd63e1c8fa2bdff2855), [`002f579`](https://github.com/generaltranslation/gt/commit/002f579af9bdd0585d27a7aaa43eb0a72d253843), [`d933cfb`](https://github.com/generaltranslation/gt/commit/d933cfb58cdd949f6cee0ac7f47317b627610209), [`a8cafdf`](https://github.com/generaltranslation/gt/commit/a8cafdf44d53fb67eb071b044196977f74657146), [`1754055`](https://github.com/generaltranslation/gt/commit/17540550bcc88a0c8fd563085ca35350da8728c0), [`cf23e00`](https://github.com/generaltranslation/gt/commit/cf23e0084160dbe3a98f0f7dc91b0224b8a5dc08), [`040ea63`](https://github.com/generaltranslation/gt/commit/040ea63fbf42e33e5a51611af8aa32b2bc4f025c), [`27c26cd`](https://github.com/generaltranslation/gt/commit/27c26cd0a5952b69446d5dd6c9cdb5dbc5a81e2b), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279)]:
  - generaltranslation@12.0.0
  - @generaltranslation/format@12.0.0
  - @generaltranslation/icu@12.0.0

## 12.0.0-samsara.23

### Patch Changes

- generaltranslation@12.0.0-samsara.23
  - @generaltranslation/format@12.0.0-samsara.23
  - @generaltranslation/icu@12.0.0-samsara.23

## 12.0.0-samsara.22

### Patch Changes

- 20222d5: Clarify parameter, option and component prop descriptions and defaults in IntelliSense and the v12 SDK reference. Runtime behavior is unchanged.
- Updated dependencies [20222d5]
  - @generaltranslation/format@12.0.0-samsara.22
  - @generaltranslation/icu@12.0.0-samsara.22
  - generaltranslation@12.0.0-samsara.22

## 12.0.0-samsara.21

### Patch Changes

- Updated dependencies [297c199]
  - @generaltranslation/icu@12.0.0-samsara.21
  - generaltranslation@12.0.0-samsara.21
  - @generaltranslation/format@12.0.0-samsara.21

## 12.0.0-samsara.20

### Patch Changes

- generaltranslation@12.0.0-samsara.20
  - @generaltranslation/format@12.0.0-samsara.20
  - @generaltranslation/icu@12.0.0-samsara.20

## 12.0.0-samsara.19

### Major Changes

- be8f9b0: React production clients read translation snapshots instead of creating a runtime translation cache and store. The browser loads a locale on demand, shares pending loads and picks up translations that arrive in chunks. Servers, React Native and dictionary integrations still use the cache. No new app configuration is required.

  The ICU, format, core and i18n packages preserve module boundaries in their ESM builds so bundlers can leave out the parser and runtime translation code that an app does not use.

  For callers of `InternalGTProvider`, replace `translations={{}} i18nStore={sourceOnlyI18nStore}` with `translations={null}` and remove the `sourceOnlyI18nStore` import from `@generaltranslation/react-core/pure`. On the public `GTProvider`, omit `translations` and pass a `fallback` as before.

  For callers of `gt-i18n/internal`:

  - Replace `await config.getTranslationRuntime()` with `new GTRuntime(getTranslationRuntimeParams(config))`. Import `GTRuntime` from `generaltranslation/runtime` and `getTranslationRuntimeParams` from `gt-i18n/internal`.
  - Replace `config.isDevHotReloadEnabled()` with `isDevHotReloadEnabled(config)` and `cache.getVersionId()` with `config.getVersionId()`.
  - Pass `lookupTranslation` to `createGT` and `createMessages`. Use `lookupCachedTranslation` for the previous cache behavior.

### Patch Changes

- Updated dependencies [be8f9b0]
- Updated dependencies [d666481]
  - generaltranslation@12.0.0-samsara.19
  - @generaltranslation/format@12.0.0-samsara.19
  - @generaltranslation/icu@12.0.0-samsara.19

## 12.0.0-samsara.18

### Patch Changes

- Updated dependencies [8525f79]
  - generaltranslation@12.0.0-samsara.18
  - @generaltranslation/format@12.0.0-samsara.18
  - @generaltranslation/icu@12.0.0-samsara.18

## 12.0.0-samsara.17

### Major Changes

- 4353e1b: **Breaking:** there is one kind of condition store. The "readonly" and "writable" names said nothing any more: both contracts had `getLocale()` and `setLocale()`, and every accessor read the same slot.

  - `gt-i18n/internal`: `ReadonlyConditionStoreInterface` and `WritableConditionStoreInterface` are one `ConditionStoreInterface`. `WritableConditionStore` is `ConditionStore`, and `ReadonlyConditionStore`, whose `setLocale()` did nothing, is removed: the testing entries, its one user, keep a store of their own.
  - `@generaltranslation/react-core/pure`: `getReadonlyConditionStore()` and `setReadonlyConditionStore()` are `getConditionStore()` and `setConditionStore()`, with `isConditionStoreInitialized()`.

  To migrate, rename the imports. Nothing behaves differently.

- 5854cdd: **Breaking:** translation can no longer be turned off at runtime. The condition store keeps only the locale, and content always renders in it. To show the source text, render the default locale.

  - `enableI18n` in `gt.config.json` and in `withGTConfig()` from `gt-next`: removed. Delete it; translation is always on. It is gone from `GTConfig` and `GTConfigSchema` in `generaltranslation`, from the hosted schema at https://assets.gtx.dev/config-schema.json, and from the `config-schema.json` of `gt-next`, `gt-react`, `gt-react-native`, `gt-tanstack-start`, `gt-node`, `gt-vue` and `gt-svelte`, so an editor that validates `gt.config.json` against its `$schema` reports it as an unknown key, and `withGTConfig({ enableI18n })` is a type error. Loading a `gt.config.json` that still has it does not fail: the CLI, `gt-next` and the other loaders accept unknown keys and ignore this one.
  - `useEnableI18n()` and `useSetEnableI18n()` from `gt-react`, `gt-react-native`, `gt-tanstack-start` and `@generaltranslation/react-core/hooks`: removed.
  - `getEnableI18n()` from `gt-tanstack-start`: removed.
  - `setEnableI18n()` from `gt-i18n/internal`: removed. `onLocaleChange()` listeners are no longer told when translation is turned on or off. They still hear each locale change, and once when the starting locale's translations arrive after the store started in source text.
  - `enableI18n` prop of `<GTProvider>`: removed. `<GTProvider enableI18n={false}>` becomes `<GTProvider locale={defaultLocale}>`, which renders source text unless the provider is given `translations` with entries for the default locale; leave those out to guarantee source text.
  - `enableI18n` and `_getEnableI18n` options of `initializeGTSPA()` from `gt-react/spa` and of `createOrUpdateBrowserConditionStore()` from `gt-react`: removed. Delete them. A `_reload` callback now receives `{ locale }`, without `enableI18n`.
  - `enableI18nCookieName` option of `initializeGT()` from `gt-react` and `gt-react-native`, of `initializeGTSPA()` from `gt-react/spa`, of `ReactI18nConfig`, and of the `gt-tanstack-start` plugin: removed. `ReactI18nConfig.getEnableI18nCookieName()` is removed too.
  - `headersAndCookies.enableI18nCookieName` option of `withGTConfig()` from `gt-next`: removed.
  - `defaultEnableI18nCookieName` from `gt-i18n/internal/cookies`: removed. The `generaltranslation.enable-i18n` cookie is no longer read or written, and the chunk translations startup script of `@generaltranslation/compiler` no longer reads it.
  - `withGTServerSideProps()` from `gt-next` no longer returns an `enableI18n` prop.
  - `gt-i18n/internal`: `getGT({ locale, enableI18n })` → `getGT({ locale })`, and the same for `getMessages()`, `loadCreateGTParams()`, `createTx()` and `getTranslationsInternal()` from `gt-i18n/internal/compat`. `getEnableI18n` is removed from `CreateGTParams`, `renderCachedMessage()` no longer takes `enabled`, and condition stores no longer have `getEnableI18n()` or `setEnableI18n()`, nor take `enableI18n`.
  - `@generaltranslation/react-core`: `enableI18n` and `setEnableI18n` props of `InternalGTProvider` and the `enableI18n` prop of `SelfLoadingGTProvider`: removed. The RSC `T` and `Tx` and the `Resolved…Props` types no longer take `_enableI18n`. `getFormatLocales({ locale, enableI18n })` from `@generaltranslation/react-core/pure` → `getFormatLocales(locale)`.
  - gt-node's internal `AsyncConditionStore` no longer has `getEnableI18n()` or `setEnableI18n()`.
  - `@generaltranslation/react-core-linter`: `translation-function-placement` no longer checks `getEnableI18n()`.

- 5854cdd: **Breaking:** the region condition is removed. The condition store keeps the locale, and nothing reads or saves a region. Keep a region the visitor chooses in your own state.

  - `getRegion()` from `gt-i18n` and `gt-next/server`: removed, with no replacement.
  - `setRegion()` from `gt-i18n/internal`: removed.
  - `useRegion()` from `gt-react`, `gt-react-native`, `gt-next` and `@generaltranslation/react-core/hooks`, and `useSetRegion()` from `gt-react`, `gt-react-native` and `@generaltranslation/react-core/hooks`: removed.
  - `<RegionSelector>` from `gt-react` and `gt-next`, and `useRegionSelector()` from `gt-react` and `gt-react-native`: removed. `<InternalRegionSelector>` and `useInternalRegionSelector()` from `@generaltranslation/react-core`, with the types `InternalRegionSelectorOptions`, `InternalRegionSelectorResult` and `RegionData`: removed. To show region names, use the `getRegionProperties()` method of `GTIntl` from `generaltranslation`.
  - `region` prop of `<GTProvider>`, and `region` in the conditions of a condition store: removed. `<GTProvider region='US'>` becomes `<GTProvider>`.
  - `region` and `_getRegion` options of `initializeGTSPA()` from `gt-react/spa` and of `createOrUpdateBrowserConditionStore()` from `gt-react`: removed. Delete them; a region your app keeps lives in its own state. A `_reload` callback now receives `{ locale }`, without `region`: read your app's region from its own state there.
  - `regionCookieName` option of `initializeGT()` from `gt-react` and `gt-react-native`, of `initializeGTSPA()` from `gt-react/spa`, of `ReactI18nConfig`, and of the `gt-tanstack-start` plugin: removed. `ReactI18nConfig.getRegionCookieName()` is removed too.
  - `defaultRegionCookieName` from `gt-i18n/internal/cookies`: removed. The `generaltranslation.region` cookie is no longer read or written.
  - gt-next's custom `getRegion()` request function: `getRegionPath` in `withGTConfig()` and `gt.config.json`, a `getRegion.ts` file, and the `gt-next/internal/_getRegion` subpath are removed. gt-next no longer reads either: delete the file and the option. With `cacheComponents`, gt-next now warns only about a missing `getLocale()`.
  - gt-node's internal `AsyncConditionStore` no longer has `getRegion()` or `setRegion()`.
  - `@generaltranslation/react-core-linter`: `translation-function-placement` no longer checks `getRegion()`.

- 1028161: **Breaking:** `mFallback` is renamed `mSource`, after what it is for: rendering the source text of a message on purpose, whatever the current locale. Use it for text that must not follow the user's locale, such as a search index, a log line or an analytics label. It formats in the default locale of the config, so it runs after GT is set up.

  ```ts
  import { mSource, msg } from 'gt-react';

  const title = msg('Keyboard shortcuts');

  // After initializeGT()
  const searchText = mSource(title).toLowerCase();
  ```

  It is not a stand-in for a translated `m`. To render the current locale, use `useMessages()` in a component, `const m = await getMessages()` outside components, which is also what `gt-node` has, and the exported `m` in a `gt-i18n` program and in an `initializeGTSPA()` app.

  Migration: `mFallback` → `mSource`, from the same package. Call it after GT is set up: `mFallback()` fell back to English before that, and `mSource()` throws.

- 9c0ad37: **Breaking:** a config has to name its `defaultLocale`. GT no longer assumes that source text is written in English when the config says nothing.

  - `initializeGT()` of every package, `initializeGTSPA()`, `createGT()` of `gt-vue` and `gtPlugin()` of `gt-sanity` throw an error that says so when the config has no `defaultLocale`. Their types require it, and so does the `GTConfig` type and the schema of `gt.config.json`.
  - `withGTConfig()` of `gt-next` takes it from its options or from `gt.config.json`, and fails the build when neither names it. A module that imports `gt-next` outside a build that went through `withGTConfig()`, as a unit test does, is no longer set up with English: what needs a locale there says that GT is not initialized.
  - `mSource()` formats in the config's default locale, so it needs GT set up first. A message can still be written with `msg()` before that.
  - The `/testing` entries of `gt-react` and `gt-react-native` no longer set themselves up when they are imported. Call their `initializeGT({ defaultLocale })` once, in the setup file of the tests.
  - The Babel plugin of `gt-react-native` adds no `Intl` polyfill when it finds no locale to add the data of. It used to add them with the data of English.
  - `gtPlugin()` of `gt-sanity` requires `sourceLocale` or `defaultLocale` in its type too.
  - A config file that lacks a required key is reported as `key: Required, but missing`.

  To migrate, add `"defaultLocale"`, the locale your source text is written in, to `gt.config.json` or to the config you pass in.

- d933cfb: Every General Translation package now releases under one shared version number, starting at 12.0.0. A package whose number jumps, such as `gt` from 3 to 12, has no extra changes because of the jump.

### Patch Changes

- fe4db82: **Breaking:** a condition store keeps the locale it is given and no longer matches it to a configured locale: its constructor, its `setLocale()`, and `updateLocale()` on the browser store. Whatever takes the locale from outside matches it before the store sees it: `setLocale()` from `gt-i18n`, `gt-react` and `gt-react-native`, `useSetLocale()`, `initializeGT()` and `createOrUpdateBrowserConditionStore()`. An app that changes the locale through them sees no difference.

  To migrate a direct call on the store that `createOrUpdateBrowserConditionStore()` returns, or on a `StoredConditionStore` subclass: to ask for a change, call the public `await setLocale('fr-FR')`, which matches the locale and changes nothing when it is already the current one; to keep writing the store directly, pass it a configured locale: `store.setLocale('fr')`, which in the browser always reloads, or `store.updateLocale('fr')`, which saves it without a reload.

- 2e3cb1c: A condition store's `setLocale()`, and `updateLocale()` on the browser store, are now typed to take a locale the config has matched. Passing a raw string to the store that `createOrUpdateBrowserConditionStore()` returns is a type error; call `setLocale()` from `gt-react`, which matches it. Inside gt-next and gt-tanstack-start, the locale registered for a request and the locale a link is prefixed with are typed the same way. Everything an app passes in or reads back (`setLocale()`, `getLocale()`, `getDefaultLocale()`, the hooks) is still a plain `string`.
- 6482d96: The READMEs say which function to use where: `<T>`, `useGT()` and `useMessages()` in components; `await getGT()` and `await getMessages()` outside them; `onLocaleChange()` for text that was already produced; `msg()` at module level; `t` and `m` from `gt-react/spa` in an app that reloads the page to change locale; and `mSource()` for source text on purpose. They explain the condition store that `initializeGT()` creates and `<GTProvider>` follows, and how to run the linter in oxlint.
- fd203cc: A development build is recognized in a browser bundle made by webpack, Rollup or esbuild. These bundlers write the mode in place of `process.env.NODE_ENV` and give the browser no `process` object, which the check looked for first, so the build was taken for a production one. In a `gt-react` app that meant the development API key was dropped with the warning "An API key reached production browser code", translations did not hot-reload, and errors that throw in development were only logged. Vite builds were not affected.
- 568b308: Move `parseAcceptLanguage` from `gt-i18n/internal` to `gt-i18n/internal/request` and update internal callers. `gt-next/middleware` no longer loads `gt-i18n/internal`, `generaltranslation/runtime` or `@generaltranslation/api`, which makes it about 40% smaller.
- 7bcbcc0: When a custom `loadTranslations()` returns the same object it returned last time for a locale, gt-i18n reuses its copy instead of copying it again, which makes each server read cheaper with `cacheExpiryTime: 0` (gt-next under `cacheComponents`). A reloaded locale still starts from the loader's translations. To change a memoized table, return a new object rather than editing it in place.
- 02b8fa2: String interpolation resolves a custom locale alias once per message, and skips truncation when no `$maxChars` is set. `mSource` returns literal text without formatting it.
- 1c369b6: `onLocaleChange()` listeners are not told of a `setLocale()` that the condition store did not take.

  `gt-i18n/internal` has `markStartedInSource()`, for a package built on `gt-i18n` whose setup cannot wait for its starting locale to load. Listeners of a store marked that way hear once, when the cache has that locale's translations, whoever loaded them.

- f612925: The `Locale` type exported from `gt-i18n/internal` is renamed `LocaleKey`. It is still a plain `string`: the key a translation cache, a snapshot or a dictionary is stored under.
- cfc18b7: Speed up unhashed `<T>` rendering and production `<T>` re-renders:

  - `<T>` skips translation lookups, store subscriptions, and JSX serialization when translation is not needed (`!shouldTranslate`), while still computing the tag hash when `_tagIds` is enabled.
  - `useTranslate` reads snapshots directly in production (`NODE_ENV === 'production'`) without mounting `useSyncExternalStore` listeners or dev hot-reload refs.
  - `hashContent()` caches canonical serialized payload hashes in a bounded cache (5,000 entries, 2,048-char key cap), eliminating repeated SHA-256 hashing on unhashed `<T>` re-renders without colliding nested `<Var>`, `<Plural>`, `<Select>`, or element trees.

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
  - generaltranslation@12.0.0-samsara.17
  - @generaltranslation/format@12.0.0-samsara.17
  - @generaltranslation/icu@12.0.0-samsara.17

## 2.0.0-samsara.15

### Patch Changes

- d0e7543: Loading a locale is faster, most of all in React Native.

  The translations cache copies a locale's catalog when it loads it and again for each caller that asks for it, so a provider that loads a locale copies it twice. Both copies were made with `structuredClone`, and are now made by a copy written for JSON, which a catalog is.
  - **React Native** has no native `structuredClone`: Expo installs a polyfill written in JavaScript, which writes a record for every value and looks each one up in a map, once to serialize and once to deserialize. For a catalog of 5,275 entries it took 13 ms a copy on Hermes; the new copy takes about 1 ms. Both share the catalog's strings, so memory is unchanged there (487 KiB a copy).
  - **V8**: copying a catalog of 10,554 entries goes from 4.3 ms to 1.0 ms. The native `structuredClone` also copies every string, so a copy of that catalog kept 1,559 KiB alive and now keeps 742 KiB.

  Nothing changes for callers: every array and object in a copy is still new.

- Updated dependencies [8954422]
  - generaltranslation@10.0.0-samsara.14

## 2.0.0-samsara.14

### Minor Changes

- 1c1fd0a: `isMsg` is exported from `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next`, `gt-tanstack-start` and `gt-node`, and from the `/testing` entries of `gt-react` and `gt-react-native`. It is the check `m()` uses to accept a `Msg`, so a `Msg` that arrives as JSON, from storage or across a schema can be validated before rendering: `isMsg(JSON.parse(body))`. It checks structure only, not that the value came from `msg()` or that `m()` can render its values with its formats. It checks the name and type of each formatting option, not its value: `{ hourCycle: 'h13' }` passes, and Intl rejects it with a `RangeError` when `m()` renders the message. The `Msg` type says the same: each option in `formats` is typed as a string, number or boolean, not as one of the values Intl allows. `msg('Save')` returns a string, which is not a `Msg`; to accept anything `msg()` returns, check `typeof value === 'string' || isMsg(value)`. `isMsg` and `m()` now also reject a message whose `values` or `formats` is an array, whose `maxChars` is `null`, or whose `formats` holds an entry that is not a formatting context: an option of the wrong type, like `{ currency: 123 }`, or an option that belongs to the message, like `style`.

### Patch Changes

- c5273e3: `t` from `useGT()`, `m` from `useMessages()` and the `m` from `getCurrentMessages()` no longer hash a message in the default locale. Under a `<GTProvider>` they hashed every message, a SHA-256 for each new string on its first render, to look it up where the source is what renders. They now ask nothing there, as `getGT()` already did, unless the provider was given an entry for the default locale, which is still found. In a production build the hooks also no longer build a listener key on every lookup, which only dev hot reload uses.
- 22a0875: A template with a helper, such as `` t`${plural({ count }, { one: 'One file', other: part`${n} files` })}` ``, now builds its message once per call site, as a template with only values already did. It was built and hashed again on every render. A site's message is reused while the template's text, the names of its values, and the branches and options of its helpers stay the same; a helper given a value without a name, like `plural(count, …)`, is still built on each render. `msg` templates use the same call sites, so a `msg` returned from a function is hashed once and not on every call.
- 12b611f: A plural or ordinal now asks `Intl.PluralRules` for the category of a count once, and keeps the answer for the next render of that count in that locale. Where `Intl.PluralRules` is a polyfill, as on Hermes in React Native, each `select()` runs in JavaScript and took most of the time of rendering a plural. Each locale's rules keep up to 256 counts.
- acb0627: A `<GTProvider>` that loads its own translations now renders its children in its first commit when nothing has to load: the locale is the default locale, or its translations were already loaded, for example with `getTranslationsSnapshot()` or by an earlier mount. Before, it always rendered `fallback` first, which left an empty frame at startup and flashed the fallback on a remount. A locale that still has to load shows `fallback` first as before, and hydrating server-rendered HTML still renders the fallback, as the server did.
- 8e0bda7: `select()` accepts an `other` branch when every value of a finite union already has a branch, as a fallback for a value outside the declared type, such as data from a server: `select({ method }, { merge: 'Merge', squash: 'Squash', other: 'Update' })`. This includes a typed branch map whose `other` is optional. Before, TypeScript rejected that `other` as never used, so the message rendered no text for such a value. Leaving `other` out stays valid, and a `select()` over any string still needs it. Messages without `other` keep their hashes, as does `other: ''`, the empty branch the message tree adds when `other` is left out; a nonempty `other` changes the message, so its hash and translations change. A branch typed as a string with values or a `part`, such as `string | Part`, is now a type error in `select()`, `plural()` and `ordinal()`, like a string with values alone, because its hash would depend on runtime text.
- Updated dependencies [12b611f]
  - @generaltranslation/icu@1.0.0-samsara.11
  - generaltranslation@10.0.0-samsara.13
  - @generaltranslation/format@1.0.0-samsara.13

## 2.0.0-samsara.13

### Minor Changes

- d170ec4: `gt-i18n` can now set itself up, for a program that serves one user in one locale at a time, such as a script, a worker or an Electron main process:

  ```ts
  import { initializeGT, setLocale, onLocaleChange, t } from 'gt-i18n';

  await initializeGT({ ...gtConfig, loadTranslations, locale: 'de' });
  t`Save`; // 'Speichern'
  ```

  - `initializeGT()` resolves once the starting locale's translations have loaded, so `t` and `m` from `gt-i18n` are translated from the first call. When they fail to load, it warns and the program starts in source text; a later `setLocale()` to that locale loads them and runs the listeners. Translations never expire here, so `cacheExpiryTime` is ignored.
  - `setLocale(locale)` changes the locale once its translations have loaded. When calls overlap, the latest one wins. When the translations fail to load, the promise rejects and the locale stays as it was, so a later call can try again.
  - `onLocaleChange(listener)` runs a function after each change, for text that was already produced, such as a native menu, and returns a function that stops the calls. A listener that throws, or an async one that rejects, is reported, and the others still run.

  A server that answers requests in several locales still uses gt-node.

### Patch Changes

- 99eb3e9: `m()` hashes a plain-text message once, not on every call. `msg('Save')` is the string itself, so it carries no hash, and each `m()` of it, from `gt-i18n` or from `useMessages()`, computed a SHA-256 to find its translation. The hash is now kept by the text, for up to 5,000 texts of at most 256 characters; a longer text is hashed each time, as before. On Hermes, where that hash runs without a JIT, it was a measurable part of rendering a screen with many labels.

  `t` and `m` from `gt-i18n`, and the ones `getGT()` and `getMessages()` return, also skip the lookup, and with it the hash, where the source is what renders: in the default locale, and when i18n is off. A template is hashed by the first render that looks it up, so not at all in those two cases; that includes a template with a helper such as `plural()`, which is hashed on every such render. A `createGT()` or `createMessages()` with its own `lookupTranslation` is still asked in the default locale.

- 0f56da8: Add `getGT()` and `getMessages()` to `gt-react` and `gt-react-native`, for code that no component calls, such as a notification handler:

  ```ts
  const t = await getGT();
  notify(t`Download finished`);

  const m = await getMessages();
  notify(m(downloadFinished)); // a message from msg()
  ```

  Each resolves once the translations of the locale on screen have loaded; when they fail to load, what it returns renders source text. They read that locale from the mounted `<GTProvider>`, the outer one when providers are nested, along with the translations that provider holds, which they read before the cache as its hooks do. They can be called from the first `useEffect` of the components below it; a `useLayoutEffect` there runs before the provider is ready. With no provider mounted, they read the locale an app set up with `initializeGTSPA()` has, and otherwise reject. In components, keep using `useGT()` and `useMessages()`; text that is defined outside a component is still best registered with `msg()` and rendered by a component.

  `getLocale()` from `gt-react-native` now returns the locale on screen while a `<GTProvider>` is mounted. It used to return the saved locale, then the device's, whatever the provider rendered, so under a `locale` prop the two disagreed. With no provider mounted it returns what it did, and `getLocale({ localeStoreKey })` and `getLocaleFromNativeStore()` still read what was saved.

  `@generaltranslation/react-core/pure` exports `getGT`, `getMessages` and `readPublishedConditions`, and `gt-i18n/internal` exports `loadCreateGTParams`.

  The error of `t()` and `m()` outside an `initializeGTSPA()` app now points code outside components to these getters, where it named only the server.

## 2.0.0-samsara.12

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

### Minor Changes

- 8335dab: The API client for runtime translation is loaded by the first runtime translation request instead of with the app. A production browser never holds an API key, so it never sends one, and its app did not need the client, about 18 kB minified. A bundler that splits code, such as Vite, webpack or Turbopack, now writes the client to a chunk of its own, which an app on gt-react, gt-next or gt-tanstack-start no longer loads up front. Metro keeps it in the one bundle and runs it on first use. A server loads it on the first request that translates at runtime.

  `I18nConfig.getTranslationRuntime()` in `gt-i18n/internal` returns a promise: `getI18nConfig().getTranslationRuntime()` → `await getI18nConfig().getTranslationRuntime()`. Without a projectId or an API key it rejects where it used to throw.

- 25de010: A translated message tree read from a catalog is checked against the `MessageTree` type in development only. A production build no longer ships the validator for `t`, `useGT()` and `getGT()`, about 3 kB minified; a catalog comes from `gt translate` or the GT CDN, which write valid trees. A tree that does not format still renders the source, with the warning that formatting it failed in place of the one that it is not a message tree. `m()` still checks the shape of a `Msg`, which can arrive from props or storage.

  `formatMessageTree` throws for three things it rendered without complaint, in a tree that was not validated: an array without a placeholder, such as `[]` or `['Save']`, as the message, a selected branch or a tag's children; a node of a kind it does not know; and a plural count outside a plural or selectordinal branch. A production catalog entry with any of them now renders the source. Text without placeholders is a string, as `validateMessageTree` requires. `formatIcu` is unchanged: the tree it builds from an ICU string keeps such arrays.

  gt-react keeps its `localStorage` cache of runtime translations to the builds that validate what they read from it. A production build that Vite runs with `--mode development` no longer reads it.

### Patch Changes

- 8936615: `setI18nCache()` and `getI18nCache()` from `gt-i18n/internal` take and return an `I18nCache<Content>`, without a type parameter, since one cache holds content of every data format. gt-node's `initializeGT()` registers an `I18nCache<Content>` instead of an `I18nCache<string>`.
- a8c5d19: A locale whose translations fail to load renders its content as source content. In production, `getLookupTranslation()` returned the source as if it were the translation, so it formatted in the reader's locale and picked its plural branches by that locale's rules: with English source shown in `fr`, a count of 0 rendered `0 file` where an empty catalog renders `0 files`. A lookup in that locale is now a miss, as `lookupTranslationWithFallback()` already reports one. A lookup that names another locale in `$locale` resolves as before.
- 8936615: A malformed ICU translation falls back to its source, formatted in the source locale, instead of being shown raw. When the source cannot be formatted either, such as when a variable is missing from the call, the translation is still shown raw.
- da7213c: `mFallback` formats in the configured default locale. It used the library default, `en`, even after `initializeGT()`: with `defaultLocale: 'de'`, ``mFallback(msg`${num({ price: 1234.5 })}`)`` returned `1,234.5` where `m` with i18n disabled returns `1.234,5`. Without a config it still formats in `en`.
- 8936615: Concurrent misses for one message notify the translations cache miss listener once, as they already make one request, instead of once per caller.
- fe4122c: **Breaking:** `generaltranslation` and `@generaltranslation/format` no longer format ICU strings. `formatMessage` is removed from both, as a function and as a method of `GTIntl`, with the `FormatVariables` type. They format values and message trees; an ICU string is formatted by `formatIcu` from `@generaltranslation/icu/parser`, which an app that calls it adds to its own dependencies.

  `GTIntl.formatMessage()` also kept the ICU string parser, about 21 kB minified, in the bundle of every app built on gt-react, gt-next, gt-react-native or gt-tanstack-start, through the configuration that extends `GTIntl`. A bundle that tree-shakes no longer holds the parser unless the app uses the dictionary API under `/compat` or imports the parser itself.
  - `formatMessage(icu, { locales, variables })` → `formatIcu(icu, locales, variables, { timeZone })` from `@generaltranslation/icu/parser`. It takes every argument: `locales`, the values, which may be `{}`, and the time zone of the ICU string's dates and times, such as `Intl.DateTimeFormat().resolvedOptions().timeZone` for the host's.
  - `intl.formatMessage(icu, { variables })` on a `GTIntl` → `formatIcu(icu, intl.resolveCanonicalLocale(intl.locale || intl.defaultLocale), variables, { timeZone: intl.timeZone })`, which formats in the instance's locale and time zone as the method did.
  - With `dataFormat: 'STRING'`, `formatMessage` returned the text as it was. A string that is not ICU needs no formatting, so do not call it.
  - The `FormatVariables` type has no replacement: `formatIcu` types its own values.

  **If you used a `samsara` prerelease,** this is `formatIcu` and `GTIntl.formatIcu()` from `generaltranslation` and `@generaltranslation/format`, and the `FormatValues` type: the same replacements apply, with `values` where these lines say `variables`.

- 464490d: Remove dead and duplicated code. No behavior change.
  - `gt-i18n/internal` no longer exports the `CreateGTParams`, `TxConditions`, `TranslationsCacheMissEvent`, `ReadonlyConditionStoreParams` and `GlobalSingleton` types, and its `JsxTranslationOptions` type is renamed `JsxLookupOptions`.
  - `@generaltranslation/icu/internal` exports `IntlCache` as a type only; use the `intlCache` instance.
  - `gt-vue` uses the shared `isVariable` from `generaltranslation/internal`.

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
  - generaltranslation@10.0.0-samsara.12
  - @generaltranslation/format@1.0.0-samsara.12
  - @generaltranslation/icu@1.0.0-samsara.10

## 2.0.0-samsara.11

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

### Patch Changes

- fcc6f14: The exported `t`, and the one `useGT()` and `getGT()` return, render the precomputed messages `@generaltranslation/compiler` now emits for static templates.
- 3bedb87: `I18nCache.updateTranslations()` adds entries to a locale's table in place instead of copying the whole table on every call. Adding 100 files of 300 entries to a locale that holds 30,000 took 939 ms and allocated 508 MB in Node; it now takes 6 ms and allocates 5 MB. Lookups, loaded snapshots and the objects you pass in behave as before.
- e70da5f: The exported `t` renders a precomputed message in the default locale without a cache lookup, reads the locale and the enabled flag once per call, and in the browser matches the locale once per task. `initializeGTSPA()` waits for the locale's translations without copying them out of the cache.
- Updated dependencies [622199e]
- Updated dependencies [7d841de]
- Updated dependencies [7d841de]
- Updated dependencies [c8e2b0b]
  - @generaltranslation/format@1.0.0-samsara.11
  - @generaltranslation/icu@1.0.0-samsara.9
  - generaltranslation@10.0.0-samsara.11

## 2.0.0-samsara.10

### Major Changes

- cdee423: A message tree formats in the locale of the translation alone: the default locale is no longer tried behind it when `Intl` has no data for that locale.

  A translation of text alone renders for any locale, since it reaches no formatter. A locale that `Intl` rejects, like `fr_FR`, used to render the source for it with a warning; it still does for a translation that formats a number, a date or a plural.

### Minor Changes

- 99a2528: Tidy the `<T>` props and the `/unstable` type exports:
  - `<T>` no longer declares or reads the internal props `_locale`, `_enableI18n`, and `_renderPreparedT`; it always renders in the locale from context. The RSC `T` and `Tx` from `@generaltranslation/react-core/components-rsc` still take them, and gt-next passes them there.
  - `gt-i18n/unstable` and the framework `/unstable` entries export the type of a `` part`...` `` value as `Part` instead of `Fragment`, which collided with React's `Fragment`.

- 28a2e47: Add an experimental global `m` to `/unstable` entries, the `useMessages()` counterpart of `t`: ``m(msg`Hello, ${{ name }}!`)`` renders a message from `msg()` with the current locale, without calling a hook. `gt-i18n/unstable` exports an `m` bound to the condition store. `@generaltranslation/react-core/unstable` and `gt-react/unstable` export an `m` that, like `t`, works only in client-rendered (SPA) apps, including at module level. In server-rendered apps, it throws in development and logs an error and renders the source in production; use `useMessages()` or `getMessages()` instead. Server components and `gt-react-native/unstable` do not export it, for the same reasons as `t`.

### Patch Changes

- 5e95a50: `initializeGT()` takes effect when it runs again. gt-i18n kept the first configuration and translation cache it was given, so after a Vite dev server restart the server kept calling the `loadTranslations` of the closed module runner, and every non-default locale failed with `Vite module runner has been closed` until the process restarted.

  A second `initializeGT()` in `gt-svelte`, `gt-react`, `gt-react-native` or `gt-node` now replaces the configuration and the translation cache, and cached translations load again through the new loader. Call it once per module, not once per request. `gt-next` initializes itself on import and keeps its first initialization, as before.

  gt-i18n no longer logs when a second instance is set, and no longer reads the `_GENERALTRANSLATION_LOG_LEVEL` environment variable, which only gated that log.

- 550e8ca: The `t` from `/unstable` builds the message tree of a call site once. While every value in the template is a plain value or a named variable, later renders reuse the tree and only bind the values. Without a compiler, the tree's hash is also computed once per call site instead of on every render.
- 550e8ca: The `t` from `/unstable` returns a message or translation without placeholders as it is, without calling the formatter, once formatting has accepted the locale. A translated tree from the catalog is validated the first time it renders instead of on every render.
- 7d49a34: The function returned by `useGT()` and `getGT()` is now named `t` throughout GT: `const t = useGT()`. Messages that named it `gt` say `t` instead: the `static-string` lint rule, the CLI's extraction warnings and the setup instructions it writes for AI agents, gt-i18n's tagged-template errors, and the Vue extractor's dynamic-content error. Nothing changes at runtime, and existing code that names it `gt` keeps working.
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
  - generaltranslation@10.0.0-samsara.10
  - @generaltranslation/format@1.0.0-samsara.10
  - @generaltranslation/icu@1.0.0-samsara.8

## 2.0.0-samsara.9

### Major Changes

- 63b6748: Add the `generaltranslation/config-schema` entry point. It exports `GTConfigSchema`, a [valibot](https://valibot.dev) schema with a description for every `gt.config.json` key that more than one package reads, its `files.gt` subschema, `validateGTConfig()`, which checks a value against `GTConfigSchema` and returns the parsed config or the diagnostic fields of `describeConfigIssues()`, and `describeConfigIssues()`, which turns validation issues into the `whatHappened`, `fix` and `details` of one diagnostic message, naming the config that failed and the invalid key inside a union option, and never prints the values of `apiKey` or `devApiKey`. `describeConfigParseError()` does the same for a file that is not valid JSON and leaves out the part of the file that the JSON parser quotes, which can hold credentials. The entry point is Node-only and is the only one that loads valibot; browser bundles do not change.

  `GTConfig`, `GTFilesConfig`, `GTOutputFileConfig` and `GTParsingFlags` are now inferred from these schemas, so `valibot` is a dependency of `generaltranslation`. `GTConfig` now also lists `renderSettings`. Keys only one library reads stay in that library: gt-next's routing keys are in gt-next. The schema also describes the file's `dictionary` path, but `GTConfig` leaves it out so a `GTConfig` still passes to `initializeGT()`, whose `dictionary` is the loaded dictionary. `GTConfigSchema`, `files` and `parsingFlags` accept unknown keys so every reader accepts the whole file, but the inferred types list only the known ones.

  **Breaking:** `GTConfig.modelProvider` and gt-i18n's `I18nCacheConstructorParams.modelProvider` are typed as `ModelProvider` (the values of `ModelProvider` from `generaltranslation/api`) instead of `string`, and `GTConfig.renderSettings.method` as `'skeleton' | 'replace' | 'default'`. A `gt.config.json` imported in TypeScript widens these values to `string`, so cast it (`config as GTConfig`) or check it with `GTConfigSchema` where a `GTConfig` is expected; `satisfies GTConfig` only narrows object literals written in TypeScript. `I18nCacheConstructorParams` now picks the `GTConfig` keys it reads instead of omitting the ones it does not, so keys it does not read are not accepted there.

- 016ace7: Remove the `devApiKey` option. One `apiKey` now covers both uses: in development it enables hot reload translation, and in production it lets server code translate at runtime. Pass your key as `apiKey` wherever you passed `devApiKey`, for example `initializeGT({ apiKey })` in gt-node.

  gt-react ignores an `apiKey` that reaches production browser code and logs a warning, because anyone can read a key from a browser bundle. Translate at runtime on your server instead.

- 3832c15: `determineLocale` now follows standard locale matching, selected by a new `localeMatcher` option (`'lookup' | 'best fit'`, default `'best fit'`) on `LocaleConfig`, `GTConfig`, gt-i18n's `I18nConfig` params, and gt-next's `withGTConfig` / `gt.config.json`. The `LocaleMatcher` type is exported next to `LocaleConfig` and limits the option to these values; gt-next, the gt CLI, the compiler and gt-react-native reject any other value when they load `gt.config.json` or `withGTConfig()` props.

  Requested and configured locales are canonicalized the same way (`customMapping` alias → code, invalid tags skipped, standardized; a requested tag only needs a valid language-script-region base, so extension and private-use subtags are allowed), and the result is always the configured spelling. `determineLocale` never applies `defaultLocale`; callers keep owning the fallback.
  - `'lookup'` (RFC 4647 §3.4 Lookup): for each requested locale in priority order, truncate it from the end (a single-letter subtag is removed with the subtag after it, so `zh-Hant-CN-x-private1-private2` → `zh-Hant-CN-x-private1` → `zh-Hant-CN` → `zh-Hant` → `zh`) and return the first configured locale equal to a truncation; `*` is skipped.
  - `'best fit'`: take the requested languages in order of first appearance. For each language, run Lookup over the requested locales of that language against the configured locales of that language, accepting only a match with the same likely script (`Intl.Locale.prototype.maximize`); if nothing matches, return the first configured locale of that language (configured order) whose likely script equals the script of a requested locale of that language, trying requested locales in order. If no configured locale of that language shares a script, plain Lookup applies, so `zh-TW` resolves to `zh-Hant` when it is configured and to a bare `zh` only when it is not. Then move to the next language. A region difference is acceptable; a script difference is not (no `sr-Latn` ↔ `sr-Cyrl` exception). Tags without a derivable script, such as `qaa`, compare as an empty script.

  The standalone `determineLocale(locales, approvedLocales, customMapping)` now delegates to `new GTIntl({ locales: approvedLocales, customMapping }).determineLocale(locales)`, so it resolves aliases and returns the configured spelling. It always uses `'best fit'`. gt-vue's `initializeGTSPA()` accepts `localeMatcher` too, so a `gt.config.json` object passed to it keeps its matcher.

  Behavior changes (before → after, default `'best fit'`):

  | Requested → configured                      | Before      | After       |
  | ------------------------------------------- | ----------- | ----------- |
  | ------------------------------------------- | ----------- | ----------- |
  | `en` → `en-GB, fr-FR`                       | `undefined` | `en-GB`     |
  | `['en', 'fr']` → `en-GB, fr-FR`             | `fr-FR`     | `en-GB`     |
  | `en-AU` → `en-GB`                           | `undefined` | `en-GB`     |
  | `['en-AU', 'en-GB']` → `en-US, en-GB`       | `en-US`     | `en-GB`     |
  | `zh-TW` → `zh-CN, en`                       | `zh-CN`     | `undefined` |
  | `sr-Latn` → `sr-Cyrl`                       | `sr-Cyrl`   | `undefined` |
  | `en` → `en-GB, en-US`                       | `en-US`     | `en-GB`     |
  | standalone, `brand-fr` aliased and approved | `brand-FR`  | `brand-fr`  |

- cf7029c: The dictionary (key-based) API moves to the framework `/compat` entries. The `Dictionary*` types and `TFunctionType` leave the `gt-i18n` root and are exported from `gt-i18n/internal/compat`, beside `getTranslations()` and the new `DictionaryManager` singleton (`initializeDictionaryManager()`, `getDictionaryManager()`, `setDictionaryManager()`, `isDictionaryManagerInitialized()`). `I18nCache` no longer loads or stores dictionaries: `I18nCacheConstructorParams` no longer accepts `dictionary` or `loadDictionary`.

  Migration:

  | Before                                                                         | After                                                                                                                                               |
  | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `import type { Dictionary, DictionaryEntry, …, TFunctionType } from 'gt-i18n'` | import the `Dictionary*` types and `TFunctionType` from `gt-i18n/internal/compat`, or the `Dictionary*` types from your framework's `/compat` entry |

- 13dae8a: Remove the remaining backward compatibility:
  - `TranslationMetadata` (and `RuntimeTranslationOptions`) drop the deprecated `$_source`.
  - `runtimeTranslation.metadata` accepts only `sourceLocale` and `modelProvider`.
  - `runtimeTranslation.timeout: 0` is a zero timeout; omit `timeout` for the default.
  - The re-exported `GTConfig` drops `devApiKey`, `files.gt.includeSourceCodeContext`, and `parsingFlags.legacyGtReactImportSource`.
  - Runtime translation uses `generaltranslation` 10's `GTRuntime`, created per request from the configured `projectId` and `apiKey`. gt-i18n reads neither `GT_PROJECT_ID` nor `GT_API_KEY`: the framework package reads them once, when it is initialized, and passes them in. Without a `projectId` or an API key, each runtime translation request rejects with gt-i18n's configuration guidance.
  - `gt-i18n/internal`: `getI18nConfig()` is a `GTIntl` (the one from `generaltranslation`) instead of a `LocaleConfig`, so its helpers take the target locale in the options object: `requiresTranslation(locale)` → `requiresTranslation({ locale })`, `determineLocale(candidates, approved)` → `determineLocale(candidates)`, `formatNum(n, locale, options)` → `formatNum(n, { ...options, locale })`. `I18nConfig.determineLocale(candidates)` takes no `approvedLocales` and uses the configured locales. `getGTClass()` → `getTranslationRuntime()`, which returns a `GTRuntime` and throws the missing-`projectId` or missing-API-key error otherwise.

- 943c094: Each name is now exported from one entry, and types are exported from the same entry as their values:
  - `gt-i18n/types` is removed. Import its types from `gt-i18n`, except the `Dictionary*` types, `DictionaryEntryOptions` and `TFunctionType`, which moved to `gt-i18n/internal/compat`. The `Dictionary*` types and `DictionaryEntryOptions` are also on the framework `/compat` entries (see the dictionary API changeset).
  - `gt-i18n/internal/types` is removed. Import `TranslationVariables`, `GTTranslationOptions`, `EncodedTranslationOptions`, `JsxTranslationOptions`, `LookupOptionsFor` and `RuntimeTranslationOptions` from `gt-i18n`, and the rest (including `TranslationMetadata`, `TranslationOptions`, `LookupOptions` and `NormalizedLookupOptions`) from `gt-i18n/internal`. The dictionary types and `DictionaryEntryOptions` come from `gt-i18n/internal/compat` and the framework `/compat` entries (see the dictionary API changeset); `DictionaryLookupOptions` is no longer exported. Import `GTConfig` from `generaltranslation`.
  - `getVersionId` is no longer exported from `gt-i18n/internal`. Import it from `gt-i18n`.
  - `getCookieValue` is no longer exported from `gt-i18n/internal`. Import it from `gt-i18n/internal/cookies`.
  - `isEncodedTranslationOptions` is no longer exported from `gt-i18n/internal`. Import it from `gt-i18n/internal/string`.
  - `decodeOptions` is no longer exported from `gt-i18n/internal/string`. Import it from `gt-i18n`.

- 1a5e9ae: `GT_PROJECT_ID` and `GT_API_KEY` are read once, when GT is initialized, and never after. Each option wins over its variable, and an empty string counts as unset.
  - gt-i18n no longer reads `GT_API_KEY` when a runtime translation is requested. A variable set after initialization is not picked up: load your `.env` file before you call `initializeGT()`, or pass `apiKey`.
  - gt-node: `initializeGT()` reads both variables when it is called.
  - gt-payload: `gtPlugin()` reads both variables when it is called, not when the first translation runs. An empty-string `apiKey` or `projectId` option now falls back to the variable. A missing key still fails the run that needs it, not the Payload config.
  - gt-react: `initializeGT()` from the `react-server` entry reads both variables, like the server and client entries. Before, it read neither.
  - gt-next: a `projectId` in `gt.config.json` or `withGTConfig()` props now reaches the runtime, where it is used before `GT_PROJECT_ID`, as in every other package. Before, production read only `GT_PROJECT_ID`, so a project ID set only in `gt.config.json` loaded no translations. `withGTConfig()` accepts `projectId` again, and throws when the configured project ID and `GT_PROJECT_ID` differ. A project ID set only through `GT_PROJECT_ID` is not built into the app, so each deployment still reads its own. The API key is still read only from `GT_API_KEY`.
  - The CLI behaves as before.

- e29f6f9: Resolve option defaults once, where the options are accepted, and pass required values to the code below. No behaviour change for apps.
  - `@generaltranslation/api` exports `DEFAULT_TIMEOUT_MS`, the default request timeout.
  - `gt-i18n/internal`: `I18nConfig`'s `resolveSupportedLocale(candidates)` no longer takes a config override and uses the configuration GT was initialized with. `determineSupportedLocale(candidates)` is removed; use `determineLocale(candidates)`, which matches the same way. `LocaleResolverConfig` is no longer exported.
  - `gt-i18n/internal/compat`: `new DictionaryManager()` takes a config with `dictionary`, `loadDictionary` and `cacheExpiryTime` all set. `initializeDictionaryManager()` still accepts the optional params and fills in the defaults.

### Patch Changes

- 96f428a: Remove duplicate and unused type exports.
  - `import type { UseTranslationsFunction } from 'gt-react/compat'` (also `gt-react-native/compat` and `gt-tanstack-start/compat`): use `TFunctionType` from the same entry. From `gt-next/compat`, use `TFunctionType` from `gt-next/compat/server`; from `@generaltranslation/react-core/compat`, use `TFunctionType` from `gt-i18n/internal/compat`.
  - `@generaltranslation/react-core/pure` no longer exports the `OnMissingTranslation` and `VariableProps` types.
  - `@generaltranslation/react-core/components-rsc` no longer exports the `RenderDefaultChildrenArgs`, `RenderPreparedTParams` and `RenderTranslatedChildrenArgs` types.
  - `I18nCacheConfig` from `gt-i18n/internal` no longer has `projectId`, `apiKey` and `runtimeUrl`; `I18nCache` never read them.

- cf7029c: Move the dictionary (compat) internals to their own internal subpaths, `gt-i18n/internal/compat` and `@generaltranslation/react-core/compat`, so CommonJS builds of the native entries no longer load the dictionary runtime. `gt-i18n/internal` and `@generaltranslation/react-core/{pure,hooks,components}` no longer export it. No public API change.
- 2d7f9bd: `parseAcceptLanguage` reads at most the first 32 entries of an Accept-Language header, bounding the work a request-controlled header can cause.
- 82999f0: Remove internal pass-through modules: the dictionary types and `GTConfig` are imported from their defining modules. The public entries export the same names; no public API change.
- 63b6748: `I18nConfig` reports invalid locales once, in the error it throws, instead of also logging each one with an `I18nConfig:` prefix. A `null` `customMapping` entry no longer crashes locale validation. `I18nConfig` no longer checks `localeMatcher` at runtime: the `LocaleMatcher` type and the `gt.config.json` validation in gt-next, the gt CLI, the compiler and gt-react-native cover it.
- 2d7f9bd: `I18nConfig.resolveLocale()` throws a gt-i18n diagnostic for an invalid locale.
- 2d7f9bd: Remove runtime checks that TypeScript already guarantees and duplicated locale resolution. gt-react's browser condition store now resolves the locale once on initialization and server updates, and gt-vue's `initializeGTSPA()` builds its locale matcher once instead of on every lookup. Translation hashes do not change.

  Two observable changes:
  - `generaltranslation`: runtime translation results from the General Translation API are no longer shape-checked on the client; their type comes from the generated API client. A successful result whose `translation` did not match its `dataFormat` used to become `{ success: false, error: 'Invalid translation returned', code: 500 }`; it is now returned as the service sent it. Failed requests, missing entries (`'No translation returned'`) and network errors behave as before.
  - `gt-tanstack-start`: request locales are now resolved against the configuration that `initializeGT()` already loaded, instead of a copy rebuilt on every request. That configuration always includes `defaultLocale` among the supported locales, so with `defaultLocale: 'en'`, `locales: ['fr']` and `Accept-Language: en, fr`, the request locale is now `en` (previously `fr`), matching path-based locale detection.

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
- Updated dependencies [06ccdfd]
- Updated dependencies [a191c9a]
- Updated dependencies [2d7f9bd]
- Updated dependencies [1a5e9ae]
- Updated dependencies [e29f6f9]
  - generaltranslation@10.0.0-samsara.9
  - @generaltranslation/format@1.0.0-samsara.9
  - @generaltranslation/icu@0.2.0-samsara.7

## 2.0.0-samsara.8

### Patch Changes

- Updated dependencies [fe7b0cc]
- Updated dependencies [2a5fe85]
- Updated dependencies [2a5fe85]
  - @generaltranslation/icu@0.2.0-samsara.6
  - generaltranslation@10.0.0-samsara.8
  - @generaltranslation/format@1.0.0-samsara.8

## 2.0.0-samsara.7

### Patch Changes

- 27c26cd: perf(i18n): `I18nCache` uses the locale it is given as the translation and dictionary cache key, without negotiating, validating or aliasing it on every lookup. Pass the configured locale string. A canonical spelling of an aliased locale (for example `en-GB` when `en-gb` is configured), an unconfigured dialect (`fr-FR` when only `fr` is configured) and an invalid locale are no longer mapped to a configured locale or reported as errors; they read as cache misses and fall back to source content. Request locale detection (`Accept-Language`, cookies, browser preferences) is unchanged.
- Updated dependencies [b1b9d26]
- Updated dependencies [27c26cd]
- Updated dependencies [27c26cd]
  - @generaltranslation/icu@0.2.0-samsara.5
  - @generaltranslation/format@1.0.0-samsara.7
  - generaltranslation@10.0.0-samsara.7

## 2.0.0-samsara.6

### Minor Changes

- f88a4dc: Rename the `message` field of translation lookups to `content`, to match `GLOSSARY.md`: it holds content in any data format, JSX and message trees included, not only string messages. No behavior changes.
  - `gt-i18n/internal`: the variant of `TranslateListenerLookup` that carries the source is `{ locale, content, options }`; the `{ locale, hash }` variant is unchanged. The entries passed to a lookup's `prefetchEntries` are `{ content, options }`.
  - `@generaltranslation/react-core`: `TranslateLookup` is `{ locale, content, options }`.

  `RegisteredMessage.message` is unchanged: it is a string message.

- ada6894: Rename three names to match `GLOSSARY.md`. No behavior changes.
  - The `Message` type in `gt-i18n/types`, a string message with its metadata as passed to `getGT()` and `useGT()`, is now `RegisteredMessage`. `Message` is left to mean a message tree and its formats.
  - `hashMessage` in `gt-i18n/internal` is now `hashContent`: it hashes content in any data format, JSX included.
  - `LocaleConfig.formatMessageTree()` takes the data for its variables as `values`, not `variables`, as `formatMessageTree` does everywhere else. This also applies to `LocaleConfig` in `generaltranslation` and `I18nConfig` in `gt-i18n`.

### Patch Changes

- Updated dependencies [6440bd1]
- Updated dependencies [930e443]
- Updated dependencies [8dde4bb]
- Updated dependencies [84d0104]
- Updated dependencies [ada6894]
  - @generaltranslation/format@1.0.0-samsara.6
  - generaltranslation@10.0.0-samsara.6
  - @generaltranslation/icu@0.2.0-samsara.4

## 2.0.0-samsara.5

### Minor Changes

- 886232a: The data format of a message tree is named `MESSAGE_TREE`. It was `ICU_TREE`, which reads as the ICU parser's syntax tree, the one tree it is not; everything else already calls it a message tree (`MessageTree`, `formatMessageTree`, `messageTreeToIcu`).

  The name is part of what `hashSource` hashes, so every tagged-template message gets a new hash: regenerate the translations of `/unstable` messages. A server that still expects `ICU_TREE` rejects the new name, and the other way round.

### Patch Changes

- Updated dependencies [886232a]
  - generaltranslation@10.0.0-samsara.5
  - @generaltranslation/format@1.0.0-samsara.5

## 2.0.0-samsara.4

### Minor Changes

- 7ef8d91: In the `/unstable` entries, `number()`, `date()` and the new `time()` split their options. Message options (`style`, `unit`, date and time fields) are part of the message and must be one literal. `date()` and `time()` name their style `style`, as `number()` does: `date({ due }, { style: 'medium' })` and `time({ start }, { style: 'short' })`, not Intl's `dateStyle` and `timeStyle`. Formatting context, such as `currency` or `timeZone`, may be any value and never changes the message's hash, so `currency: order.currency` is translated once; a `Msg` carries it in `formats`, which is `{}` when there is none. A `timeZone` in `gt.config.json`, `initializeGT()` or `withGTConfig()` sets the default time zone of every date and time formatted without one, in a message or in `<DateTime>`; the `GT` class takes the same `timeZone`. A message without placeholders is one string tree, so its hash changes once.

### Patch Changes

- 3c013b5: `@generaltranslation/icu` and `@generaltranslation/format` share one cache of Intl formatters, and take what they format with as arguments.
  - `formatMessage` and `formatMessageTree` cache the locale they resolve and the Intl formatters they build, instead of creating them on every call, and return a plain-text message tree as is. Messages that format a number, a plural or a date render about 20 times faster.
  - `@generaltranslation/icu` and `@generaltranslation/format` apply no defaults to their own parameters and read neither the host's time zone nor the clock. The `locales`, a message's `variables`, the `timeZone` of dates and times, and the `baseDate` of `formatRelativeTimeFromDate` are required, as are `LocaleConfig`'s `defaultLocale`, `locales` and `timeZone`.
  - `generaltranslation` is the only package that resolves what a caller leaves out: its formatting functions and `LocaleConfig` keep their optional arguments, and it reads the host's time zone, once for the process. gt-i18n formats through it and no longer fills in a default itself.
  - The cache holds at most 256 instances of each constructor. It had no limit.
  - gt-i18n cuts an ICU message with `$maxChars` using the terminator of its locale, as it does a plain string. It used the English one.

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

## 2.0.0-samsara.3

### Patch Changes

- Updated dependencies [cf23e00]
  - generaltranslation@10.0.0-samsara.3

## 2.0.0-samsara.2

### Patch Changes

- Updated dependencies [b2aaf5e]
  - @generaltranslation/icu@0.2.0-samsara.2
  - generaltranslation@10.0.0-samsara.2
  - @generaltranslation/format@1.0.0-samsara.3

## 2.0.0-samsara.1

### Minor Changes

- 5ccf4ef: Add deferred messages to `gt-i18n/unstable`. `msg` registers a message to translate later: `msg('Save')` returns the string unchanged, typed as the literal `'Save'`, and `` msg`Save` `` without values or options returns `'Save'`. A template with values or options (`` msg`Hello, ${{ name }}!` ``, `` msg({ context: 'button' })`Save` ``) returns a `Msg`: a plain object with the message tree, its hash and options, and the values as captured, so `date()`, `number()` and the other helpers work as in `t`. A `Msg` can be passed from a server component to a client component; React serializes its dates and bigints. `mFallback` renders messages untranslated for code without i18n. `gt-i18n/unstable/internal` adds `createMessages` and `getMessages`, which return an `m` (type `M`) that renders a `Msg` with its captured values, which per-call values override, through the same lookup as `t`. `m` checks a `Msg`'s shape, since it can come from props or storage, and throws for an object that is not one. A string, including legacy `msg()` output, is literal text with the same hash as `` t`...` `` of that text; ICU syntax such as `{`, `#` and `'` stays as written. `null` and `undefined` are returned unchanged.
- cc73381: Add experimental `gt-i18n/unstable` and `gt-i18n/unstable/internal` entries. Their API may change in any minor release and is not covered by semver. `t` is a tagged template (`` t`Hello, ${{ name }}!` `` or `` t({ context })`Save` ``) that builds a message tree from the template, hashes it with `hashSource`, and formats loaded tree translations without the ICU string parser. Helpers `plural`, `selectordinal`, `select`, `number`, `date`, `part`, `derive`, and `n` are exported from `gt-i18n/unstable`; framework packages use `createGT` and `getGT` from `gt-i18n/unstable/internal`. Missing tree translations render the source message and, in dev hot reload, are sent for runtime translation like string and JSX messages. Template text is always literal, including ICU syntax such as `#`. A bare value (`` t`Hi ${name}` ``) is an anonymous variable and `${{ name }}` a named one; either renders like a template literal (`true` as `'true'`, `12n` as `'12'`, `null` and `undefined` as nothing), and a `Date` is a type error that points to `date()`; helpers take either form, as in `plural({ count }, ...)` or `plural(count, ...)`. Plural and select branches are strings, or `part` templates when they hold placeholders, and a plain template literal with values in a branch is a type error; `n` is the count of the nearest plural (`` part`${n} items` ``). `derive()` inlines static text chosen in code; its argument must be typed as a string literal or a union of them, so the CLI can read every variant from the type.

  `Content` from `@generaltranslation/format/types` and `generaltranslation/types` replaces the `Translation` type, which `gt-i18n/types` no longer exports. Loaded catalogs, translation loaders, and the translations passed to React Core providers, gt-react-native's `LocaleTranslations`, and gt-svelte's `loadTranslations()` and `<GTProvider>` can hold message trees alongside string and JSX entries. Translation lookups and runtime translation take message trees with `$format: 'ICU_TREE'`, like any other format.

- e6ef0c0: Add an experimental tagged `tx` to `/unstable` entries for runtime translation: `` await tx`Hello, ${{ name }}!` `` or `` await tx({ context: 'button' })`Save` ``. It builds and hashes the message tree like `getGT()`, sends a missing translation for runtime translation and waits for it, then renders through the same path, so validation, fallbacks, and warnings match. It renders the source when i18n is disabled or the locale needs no translation. Like other runtime lookups, a failed request renders the source in production and throws in development. `gt-next/unstable/server` exports `tx` for the request locale, and `gt-node/unstable` exports `tx` for the current `withGT()` locale. Framework packages build it with `createTx()` from `gt-i18n/unstable/internal`, which also exports a `tx` bound to the condition store. Both entries also export `dyn()` for text known only at runtime, such as a database value: `` await tx`${dyn(greeting)}, ${{ name }}!` `` translates the greeting with the sentence in one request, while `name` stays a variable. `dyn()` also works inside `part` branches of `tx` messages; `gt`, `t`, and `msg` reject it at the type level because they render from the catalog. The plain `tx(string)` on root entries is unchanged.

### Patch Changes

- Updated dependencies [22b6915]
- Updated dependencies [f3ed76d]
- Updated dependencies [4b6ea22]
- Updated dependencies [cc73381]
- Updated dependencies [726168a]
- Updated dependencies [040ea63]
  - generaltranslation@10.0.0-samsara.1
  - @generaltranslation/format@1.0.0-samsara.2
  - @generaltranslation/icu@0.2.0-samsara.1

## 2.0.0-samsara.0

### Major Changes

- bb107a8: Remove `typesVersions`. Subpath types such as `gt-next/server` now resolve only through `exports`, which needs `moduleResolution` `bundler` (TypeScript 5.0+) or `node16`/`nodenext` (TypeScript 4.7+). `moduleResolution` `node` (node10) is no longer supported, including its implicit use with `module: commonjs` in TypeScript 5.9 and earlier and in create-next-app projects from Next.js 13.4.10 and earlier.

### Patch Changes

- 85eab51: `resolveSupportedLocale()` and `determineSupportedLocale()` now always accept the default locale when given a one-off locale config, as `I18nConfig` already does. In gt-tanstack-start, a visitor whose browser prefers another locale can now switch to the default locale.
- Updated dependencies [da7af80]
- Updated dependencies [bb107a8]
- Updated dependencies [002f579]
  - generaltranslation@10.0.0-samsara.0
  - @generaltranslation/format@1.0.0-samsara.1

## 1.0.47

### Patch Changes

- Updated dependencies [[`1629092`](https://github.com/generaltranslation/gt/commit/16290925bb73460be5c05cfb5a7ba79d9b6eb60f)]:
  - @generaltranslation/format@0.1.13
  - generaltranslation@9.5.15

## 1.0.46

### Patch Changes

- [#3124](https://github.com/generaltranslation/gt/pull/3124) [`a812817`](https://github.com/generaltranslation/gt/commit/a81281746b2624c95c685a40bfc0ec0297f2b0b7) Thanks [@eoinest](https://github.com/eoinest)! - Cap the shared Intl instance cache and the number of Accept-Language entries read per request, so request-supplied locale strings can no longer grow server memory without bound.

- Updated dependencies [[`a812817`](https://github.com/generaltranslation/gt/commit/a81281746b2624c95c685a40bfc0ec0297f2b0b7), [`b7547d9`](https://github.com/generaltranslation/gt/commit/b7547d9b175143c0431fa575022d390827cb46db)]:
  - @generaltranslation/format@0.1.12
  - generaltranslation@9.5.14

## 1.0.45

### Patch Changes

- Updated dependencies [[`622199e`](https://github.com/generaltranslation/gt/commit/622199edeb5376a4667ef544f44dba1a7096ae0b)]:
  - @generaltranslation/format@0.1.11
  - generaltranslation@9.5.13

## 1.0.44

### Patch Changes

- [#2727](https://github.com/generaltranslation/gt/pull/2727) [`25a88c9`](https://github.com/generaltranslation/gt/commit/25a88c9ffd6c8b6c68adc871e8b572ce590c0d9c) Thanks [@eoinest](https://github.com/eoinest)! - perf(i18n): `I18nCache` uses the locale it is given as the translation and dictionary cache key, without negotiating, validating or aliasing it on every lookup. Pass the configured locale string. A canonical spelling of an aliased locale (for example `en-GB` when `en-gb` is configured), an unconfigured dialect (`fr-FR` when only `fr` is configured) and an invalid locale are no longer mapped to a configured locale or reported as errors; they read as cache misses and fall back to source content. Request locale detection (`Accept-Language`, cookies, browser preferences) is unchanged.

## 1.0.43

### Patch Changes

- Updated dependencies [[`7aae545`](https://github.com/generaltranslation/gt/commit/7aae545bd9e65148b8cbf98a4df3ce750ab1cdbf)]:
  - @generaltranslation/format@0.1.10
  - generaltranslation@9.5.12

## 1.0.42

### Patch Changes

- Updated dependencies [[`b3c3647`](https://github.com/generaltranslation/gt/commit/b3c3647239a6c44c3549e722b7001b83624865f8)]:
  - generaltranslation@9.5.11

## 1.0.41

### Patch Changes

- Updated dependencies [[`e1c64a3`](https://github.com/generaltranslation/gt/commit/e1c64a3c27c7a05ffeb81eb2d04ace795d0c3ab5)]:
  - generaltranslation@9.5.10

## 1.0.40

### Patch Changes

- Updated dependencies [[`c460193`](https://github.com/generaltranslation/gt/commit/c46019337dda8440a7174d783ad94a0f9b15f79a)]:
  - generaltranslation@9.5.9

## 1.0.39

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.8

## 1.0.39-samsara.0

### Patch Changes

- generaltranslation@9.5.8-samsara.0
- @generaltranslation/format@0.1.10-samsara.0

## 1.0.38

### Patch Changes

- Updated dependencies [[`c220f39`](https://github.com/generaltranslation/gt/commit/c220f39182a61be3d8139bfe18c5bced0f2956dc)]:
  - generaltranslation@9.5.7

## 1.0.37

### Patch Changes

- Updated dependencies [[`fe9f4b8`](https://github.com/generaltranslation/gt/commit/fe9f4b898548b94d7809be18f5e0dd9e80987428)]:
  - generaltranslation@9.5.6

## 1.0.36

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.5

## 1.0.35

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.4

## 1.0.34

### Patch Changes

- Updated dependencies [[`24db902`](https://github.com/generaltranslation/gt/commit/24db9022171bb47160545d94691ba528d93a08f3)]:
  - generaltranslation@9.5.3

## 1.0.33

### Patch Changes

- Updated dependencies [[`458398d`](https://github.com/generaltranslation/gt/commit/458398de6b89cb7124a838581cc5660aac25574b)]:
  - generaltranslation@9.5.2

## 1.0.32

### Patch Changes

- Updated dependencies [[`5d75eb4`](https://github.com/generaltranslation/gt/commit/5d75eb475a9e36a61845f0368566a9d40466251c)]:
  - generaltranslation@9.5.1

## 1.0.31

### Patch Changes

- Updated dependencies [[`87fa5b1`](https://github.com/generaltranslation/gt/commit/87fa5b17cc2dcd265bc96ab77259e4bc4a6c987f), [`78e3a57`](https://github.com/generaltranslation/gt/commit/78e3a57c19caffe8fbce2e9bc74e573071d662e8), [`0e87e42`](https://github.com/generaltranslation/gt/commit/0e87e42ac5d93a1c9ee1f5993d074d4c9a4ae387), [`370c31f`](https://github.com/generaltranslation/gt/commit/370c31f975cd1d2bfa9609ea1827c2900f812665), [`c734b08`](https://github.com/generaltranslation/gt/commit/c734b084f0a50d1b2787c86ec790403f88803650), [`322e927`](https://github.com/generaltranslation/gt/commit/322e9279b7efb17faf220e626a5a3696efc5d863), [`052d499`](https://github.com/generaltranslation/gt/commit/052d499556f3dcf7c6801d2ba91399783608e70b), [`d5649a4`](https://github.com/generaltranslation/gt/commit/d5649a4d9711c3f752a1706348398935bf44e8e1), [`abc7fea`](https://github.com/generaltranslation/gt/commit/abc7feaeb8be41709178d34db550d7af36c809af)]:
  - generaltranslation@9.5.0

## 1.0.30

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.4.3

## 1.0.29

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.4.2

## 1.0.28

### Patch Changes

- [#2288](https://github.com/generaltranslation/gt/pull/2288) [`90109bf`](https://github.com/generaltranslation/gt/commit/90109bf9ec4900819023176320629a5069fd7b51) Thanks [@eoinest](https://github.com/eoinest)! - Preserve configured locale identities across negotiation, routing, hooks, cookies, translation loaders, and caches, including when GT services are enabled. For example, configuring `en-gb` keeps that spelling in application-facing values while GT service requests and formatting use `en-GB`.

  Locale negotiation accepts equivalent spellings and returns a configured identity, preserving exact matches between distinct aliases for the same language. This also applies to request-header negotiation: an `Accept-Language` preference of `fr` can resolve to a configured `brand-french` alias. Preserve support for legacy tags such as `sh` and `cnr`, and retain existing custom mappings when validating partial `setConfig()` updates.

  Translation loaders and local filenames must use the configured identity: a loader for configured `en-gb` receives `en-gb`, not `en-GB`. Configure canonical spelling instead if the application requires it. Custom mapping `code` values must use canonical spelling, for example `'en-gb': { code: 'en-GB' }`. Canonicalize locales at GT service boundaries, including nested source-file locales in translation uploads and requests through the shared CLI/Sanity adapter. Require canonical locale codes or explicit custom mappings for CLI commands that use GT translation services. For example, using `en-us` with the API requires `customMapping: { "en-us": { "code": "en-US" } }`; otherwise the command exits with guidance before running the translation workflow. Local-only commands and dry runs retain their existing validation. Restore configured identities in service metadata; without a corresponding requested identity, use the first matching configured locale.

  Align server/browser locale values and expose the configured locale list through `useLocales()`. In Next.js, preserve configured identities in localized paths, route overrides, and locale availability. Resolve unsupported locale preferences before deciding whether to prefix the default locale, and cache locale resolution during middleware initialization.

  For Next.js App Router, read locale and region from server-provided conditions. Setters write request cookies and retain pending values for the refresh callback; hooks keep reading the current server conditions until a new snapshot arrives, including when a locale switch is rejected. Use `router.refresh()` on Next.js 16.1 and newer and a document reload on older versions to avoid stale layout/provider snapshots after middleware redirects. Detect this capability at build time, retain the existing document reload when returning to the default locale, and leave other React integrations' cookie-backed behavior unchanged. This adds no request-time cookie reads and does not change App Router's existing `enableI18n` behavior.

- Updated dependencies [[`90109bf`](https://github.com/generaltranslation/gt/commit/90109bf9ec4900819023176320629a5069fd7b51)]:
  - @generaltranslation/format@0.1.9
  - generaltranslation@9.4.1

## 1.0.27

### Patch Changes

- Updated dependencies [[`50098c6`](https://github.com/generaltranslation/gt/commit/50098c68e33b13585dde418e227cfca1cef3bf7e), [`5f5843b`](https://github.com/generaltranslation/gt/commit/5f5843b94066d9ee9c0703722105a189d2a4e3d5)]:
  - generaltranslation@9.4.0

## 1.0.26

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.3.1

## 1.0.25

### Patch Changes

- Updated dependencies [[`8e59be2`](https://github.com/generaltranslation/gt/commit/8e59be28c129b4b9509ce8897156de3282b2a295)]:
  - generaltranslation@9.3.0

## 1.0.24

### Patch Changes

- Updated dependencies [[`8725a5c`](https://github.com/generaltranslation/gt/commit/8725a5c9235926cf1653a9306cca44045874c0dc), [`0e5d7e0`](https://github.com/generaltranslation/gt/commit/0e5d7e0efd48f98659a8229f7e48273070981f5b), [`3c33a75`](https://github.com/generaltranslation/gt/commit/3c33a75c738c2f433cfdf4e19d75b189c0100f38), [`4496e16`](https://github.com/generaltranslation/gt/commit/4496e161d7885f329bdfd7f4d04a7a58ed12d9d1), [`6ac4ba3`](https://github.com/generaltranslation/gt/commit/6ac4ba33a0230fb8aecae7c7677cfd38c361bd9c)]:
  - generaltranslation@9.2.0

## 1.0.23

### Patch Changes

- Updated dependencies [[`de66e5f`](https://github.com/generaltranslation/gt/commit/de66e5f41e05f22d51661faacae78b4fb3d86035)]:
  - generaltranslation@9.1.13

## 1.0.22

### Patch Changes

- Updated dependencies [[`44aabc7`](https://github.com/generaltranslation/gt/commit/44aabc734d99fab4fcab7faedc84d20b5772bde3)]:
  - generaltranslation@9.1.12

## 1.0.21

### Patch Changes

- Updated dependencies [[`091c964`](https://github.com/generaltranslation/gt/commit/091c964b45eba191d6e35bc1cdb93cc3683a3f71), [`b8a9679`](https://github.com/generaltranslation/gt/commit/b8a96797860f2bb7b12f3c307d47c9b1fead2096)]:
  - generaltranslation@9.1.11

## 1.0.20

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.1.10

## 1.0.19

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.1.9

## 1.0.18

### Patch Changes

- Updated dependencies [[`34845f9`](https://github.com/generaltranslation/gt/commit/34845f92d64fd9c94a712e4710e8958022066b7b)]:
  - generaltranslation@9.1.8

## 1.0.17

### Patch Changes

- [#2012](https://github.com/generaltranslation/gt/pull/2012) [`8d376e2`](https://github.com/generaltranslation/gt/commit/8d376e23c80828dfd8756e2f0fbf0f7725e0f178) Thanks [@eoinest](https://github.com/eoinest)! - Make `msg(..., { $format: 'STRING' })` preserve source text literally instead
  of applying ICU interpolation. For example, `msg('Hello {name}', {
  $format: 'STRING', name: 'Ada' })` now encodes `Hello {name}` rather than
  `Hello Ada`. Add lightweight shared helpers for registering, hashing, and
  decoding literal STRING messages, browser cookie access, and canonical GT
  cookie names, and validate encoded fields by type.
- Updated dependencies [[`f2204b9`](https://github.com/generaltranslation/gt/commit/f2204b990278865c54d14d337392930ea1ec31bf), [`b05b470`](https://github.com/generaltranslation/gt/commit/b05b4703fbbfd34a3cbee335c786e2e606346167)]:
  - @generaltranslation/format@0.1.8
  - generaltranslation@9.1.7

## 1.0.13-iris.0

### Patch Changes

- 5d8b78a: Migrate the package license from FSL-1.1-ALv2 to MIT.
- Updated dependencies [f2204b9]
- Updated dependencies [b05b470]
- Updated dependencies [5d8b78a]
  - @generaltranslation/format@0.1.5-iris.0
  - generaltranslation@9.1.3-iris.0

## 1.0.12-iris.0

### Patch Changes

- 8d376e2: Make `msg(..., { $format: 'STRING' })` preserve source text literally instead
  of applying ICU interpolation. For example, `msg('Hello {name}', {
  $format: 'STRING', name: 'Ada' })` now encodes `Hello {name}` rather than
  `Hello Ada`. Add lightweight shared helpers for registering, hashing, and
  decoding literal STRING messages, browser cookie access, and canonical GT
  cookie names, and validate encoded fields by type.

## 1.0.16

### Patch Changes

- Updated dependencies [[`bb08d8c`](https://github.com/generaltranslation/gt/commit/bb08d8cc5df87c71dd2a31416087821dbae38aa8)]:
  - @generaltranslation/format@0.1.7
  - generaltranslation@9.1.6

## 1.0.15

### Patch Changes

- Updated dependencies [[`d0ae632`](https://github.com/generaltranslation/gt/commit/d0ae632ac0cd53600f6b893c23754dde06fbe808)]:
  - @generaltranslation/format@0.1.6
  - generaltranslation@9.1.5

## 1.0.14

### Patch Changes

- Updated dependencies [[`6607925`](https://github.com/generaltranslation/gt/commit/660792523b15d2e43e9752ea599e5229c1b45bc7)]:
  - generaltranslation@9.1.4

## 1.0.13

### Patch Changes

- [#2074](https://github.com/generaltranslation/gt/pull/2074) [`240a65e`](https://github.com/generaltranslation/gt/commit/240a65e9305a74cdfd4df07537fb4cfae8a2eac8) Thanks [@eoinest](https://github.com/eoinest)! - Migrate the package license from FSL-1.1-ALv2 to MIT.

- Updated dependencies [[`240a65e`](https://github.com/generaltranslation/gt/commit/240a65e9305a74cdfd4df07537fb4cfae8a2eac8)]:
  - @generaltranslation/format@0.1.5
  - generaltranslation@9.1.3

## 1.0.12

### Patch Changes

- [#2017](https://github.com/generaltranslation/gt/pull/2017) [`b00b93e`](https://github.com/generaltranslation/gt/commit/b00b93eb3b830b8528ef3dbd5f503ff76d1b338a) Thanks [@logflash](https://github.com/logflash)! - Add opt-in `<T>` id-tagging (`_tagIds`). When enabled via `withGTConfig(config, { _tagIds: true })`, each `<T>`/`<Tx>` exposes its published-translation hash as a `data-_gt-hash` attribute, so tooling (localized replay, in-context QA) can map a rendered DOM node back to its published translation. Off by default; apps not using it pay nothing. No effect on `gt()` strings, and DOM-only — skipped on React Native.

  Span injection is kept to the minimum necessary: when a `<T>` renders a single host element the attribute is placed directly on that element (no wrapper), so `<T>` keeps copying the source 1:1 and stays valid inside parents that reject a `<span>` (e.g. `<tr>`/`<select>`/`<ul>`). A layout-neutral `display:contents` span is injected only when there is no element to carry the attribute (bare text or a fragment).

- Updated dependencies [[`b00b93e`](https://github.com/generaltranslation/gt/commit/b00b93eb3b830b8528ef3dbd5f503ff76d1b338a)]:
  - generaltranslation@9.1.2

## 1.0.11

### Patch Changes

- Updated dependencies [[`9b3eb92`](https://github.com/generaltranslation/gt/commit/9b3eb92fb1a916b5f47d15f51a9f39f6c62840a9)]:
  - generaltranslation@9.1.1

## 1.0.10

### Patch Changes

- Updated dependencies [[`bd961d1`](https://github.com/generaltranslation/gt/commit/bd961d1474547f7c6d470583c1b1190dce0112ca)]:
  - generaltranslation@9.1.0

## 1.0.9

### Patch Changes

- Updated dependencies [[`29cd6b8`](https://github.com/generaltranslation/gt/commit/29cd6b89f3587d3253cfadde6bec925d8697324b)]:
  - generaltranslation@9.0.5
  - @generaltranslation/format@0.1.4

## 1.0.8

### Patch Changes

- Updated dependencies [[`bbf4eb0`](https://github.com/generaltranslation/gt/commit/bbf4eb0cf77160baa615776619acd7afe35697ba), [`f53bb5e`](https://github.com/generaltranslation/gt/commit/f53bb5ea4b4989a2a4ad3aebf464011f01e029ad)]:
  - generaltranslation@9.0.4
  - @generaltranslation/format@0.1.3

## 1.0.7

### Patch Changes

- [#1916](https://github.com/generaltranslation/gt/pull/1916) [`c658e7e`](https://github.com/generaltranslation/gt/commit/c658e7e1f6929965e3752a6828e3658dd8c527a8) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Unify `gt.config.json` types so complete config objects can be spread into compiler plugins and runtime initializers while file settings remain optional.

- Updated dependencies [[`c658e7e`](https://github.com/generaltranslation/gt/commit/c658e7e1f6929965e3752a6828e3658dd8c527a8)]:
  - generaltranslation@9.0.3

## 1.0.6

### Patch Changes

- [#1901](https://github.com/generaltranslation/gt/pull/1901) [`8836fbd`](https://github.com/generaltranslation/gt/commit/8836fbda088b5192b2eaa8e2109a724256458bc2) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Forward the top-level `modelProvider` configuration to runtime translation requests while allowing explicit runtime metadata to override it.

- Updated dependencies [[`5d93858`](https://github.com/generaltranslation/gt/commit/5d9385872eb041af0991fc273d5eddd7a032e584), [`5721267`](https://github.com/generaltranslation/gt/commit/57212672a595c8c8578366636767bcbfe8ab6e57), [`8b9b440`](https://github.com/generaltranslation/gt/commit/8b9b4404b703b552b9aa327dc0ae85fce584c97c)]:
  - generaltranslation@9.0.2

## 1.0.5

### Patch Changes

- Updated dependencies [[`3ad93f8`](https://github.com/generaltranslation/gt/commit/3ad93f89da099ef345b707bf37db425662d87e2a)]:
  - generaltranslation@9.0.1

## 1.0.4

### Patch Changes

- [#1856](https://github.com/generaltranslation/gt/pull/1856) [`b742df9`](https://github.com/generaltranslation/gt/commit/b742df9f0684c6ea12da140c4fd73eebb42f897a) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Flatten the internal i18n cache structure: the locale-cache layer is inlined into `I18nCache`, the in-flight promise dedupe shared by the caches is extracted into one helper, and the dev-only prefetch machinery is statically gated behind `process.env.NODE_ENV !== 'production'` so production bundles drop it. No public API changes; `gt-i18n/internal` and `gt-i18n/internal/types` exports are unchanged.

- [#1855](https://github.com/generaltranslation/gt/pull/1855) [`a148737`](https://github.com/generaltranslation/gt/commit/a1487377728b662dfd749ecfbd449a1e8d47db49) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Collapse the I18nCache constructor-time validation layer into a single helper. Observable behavior is unchanged: the same warnings are logged when a custom `runtimeUrl` is configured without GT credentials, and providing `loadDictionary` without a source `dictionary` still throws. The unreachable validation branches are removed, slightly shrinking browser bundles.

## 1.0.3

### Patch Changes

- [#1861](https://github.com/generaltranslation/gt/pull/1861) [`6345dc5`](https://github.com/generaltranslation/gt/commit/6345dc5e3fe0a1e3ead9a3c30a0adaa4037d50a8) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Skip interpolation in compiler-injected string prefetch calls so dev hot reload no longer logs "String interpolation failed" for messages with placeholders

## 1.0.2

### Patch Changes

- [#1858](https://github.com/generaltranslation/gt/pull/1858) [`006e071`](https://github.com/generaltranslation/gt/commit/006e071bf87ffe80f2d18958ddfa8f18cc2d85d2) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Accept parsed `gt.config.json` objects in the compiler and React SPA configuration types.

- [#1846](https://github.com/generaltranslation/gt/pull/1846) [`7fb4a74`](https://github.com/generaltranslation/gt/commit/7fb4a74c52065694a40deafcf4596acc09e17f58) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Add `parseLocale(request)` to resolve server-rendered React locales from the configured cookie, the `Accept-Language` header, or the default locale.

  Share cookie and `Accept-Language` parsing across the framework packages.

- [#1848](https://github.com/generaltranslation/gt/pull/1848) [`1f33d5f`](https://github.com/generaltranslation/gt/commit/1f33d5f76ffc879d2d21aa2508e07e1d3b66c4e3) Thanks [@bgub](https://github.com/bgub)! - Remove unused dependencies: `@generaltranslation/supported-locales` from gt-react, gt-next, gt-i18n, and @generaltranslation/react-core, and `@generaltranslation/format` from gt-react. Nothing in these packages imports them, so this only reduces install weight.

## 1.0.1

### Patch Changes

- Updated dependencies [[`7db86bd`](https://github.com/generaltranslation/gt/commit/7db86bd92be5d09a2da10133dbb873248b0e5a5c)]:
  - @generaltranslation/supported-locales@2.1.3

## 1.0.0

### Major Changes

- [#1816](https://github.com/generaltranslation/gt/pull/1816) [`463a8db`](https://github.com/generaltranslation/gt/commit/463a8dbb03bde35f2f229dfdabfe117197d4527b) Thanks [@bgub](https://github.com/bgub)! - Add a config-aware `resolveCanonicalLocale` helper and remove the public `getGTClass` helper.

- [#1820](https://github.com/generaltranslation/gt/pull/1820) [`1f53e42`](https://github.com/generaltranslation/gt/commit/1f53e420e9a6475f85cf27e1cd0c9c89f4beeb36) Thanks [@bgub](https://github.com/bgub)! - Clean up the `gt-i18n` public API surface by removing dead subpaths, internal exports, and unused types.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`e12fb17`](https://github.com/generaltranslation/gt/commit/e12fb17d41cfa5fa231e64fe70423434739ea985) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Prepare Odysseus major releases for core runtime packages.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`c1e0a0f`](https://github.com/generaltranslation/gt/commit/c1e0a0f837da440eeed84af10b553dee24bfc936) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Remove deprecated translation options. The `context` dictionary option has been removed in favor of `$context`, and the `$_locales` inline option has been removed in favor of `$locale`.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`8a2f7ee`](https://github.com/generaltranslation/gt/commit/8a2f7ee79f4b890fb1aaf47f42bb844334899793) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Simplify translation option types. Replace deprecated inline and dictionary option aliases with `GTTranslationOptions`, use interpolation variables for dictionary `t()` options, and trim higher-level type exports to avoid exposing internal translation option fields.

### Minor Changes

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`b3bb391`](https://github.com/generaltranslation/gt/commit/b3bb391d33041680e2d62b6a7c9b05662946544f) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Store cookie names in I18nConfig so custom cookie names work before the condition store is initialized.
  - `gt-i18n`: Removed the unused React locale cookie name from the shared GT config type.
  - `@generaltranslation/react-core`: `ReactI18nConfig` now accepts `localeCookieName`, `regionCookieName`, and `enableI18nCookieName`, exposes getters that fall back to the default names, and exports the default storage names from the `pure` entrypoint.
  - `gt-next`: Imports default cookie names from the React Core `pure` entrypoint instead of the removed React Core cookie constants subpath.
  - `gt-react`: The browser condition store now resolves cookie names from `I18nConfig` instead of hardcoding the defaults, so custom cookie names passed to `initializeGT()` are honored for both reads and writes.
  - `gt-react-native`: Native condition storage now resolves its store keys from `I18nConfig`, matching `gt-react` behavior.
  - `gt-tanstack-start`: `parseLocale()` reads and writes the locale cookie using the configured cookie name instead of the default.

### Patch Changes

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`8870496`](https://github.com/generaltranslation/gt/commit/88704963eb74e81401994681ce7cdae3ba91b6c0) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Use Next.js caching semantics for Cache Components by disabling GT cache expiry and development hot reload runtime translation.

  Async translation and dictionary lookup boundaries now keep synchronous access to the loaded snapshot, so APIs like `getGT` and `getTranslations` can still resolve strings after cache expiry is delegated to Next.js.

  Global singleton setup now preserves the first initialized instance instead of replacing it on later initialization attempts.

- [#1818](https://github.com/generaltranslation/gt/pull/1818) [`b72c30b`](https://github.com/generaltranslation/gt/commit/b72c30bc603562310a51b656fb003f1486315a8a) Thanks [@bgub](https://github.com/bgub)! - Clean up the `generaltranslation` public API surface for the next major.

  Removes the unused `generaltranslation/core` subpath, stale endpoint types, duplicate `ApiError` accessors, and dead `/internal` exports. Moves `API_VERSION` to `generaltranslation/internal`, exports the derivation helpers from the public root, and points `gt-i18n` at that public entry.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`72e9e16`](https://github.com/generaltranslation/gt/commit/72e9e1643797be8e4ae1453897fd0b023fce2674) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Split the runtime surface of the GT class (locale management, formatting, runtime translation) into a GTRuntime base class exported from the new `generaltranslation/runtime` entry point. The SDK runtime (gt-i18n's I18nConfig, gt-next middleware) now constructs GTRuntime, so production browser bundles no longer ship the project/file management API client (enqueueFiles, uploads, downloads, etc.). The GT class extends GTRuntime and keeps its full API for the CLI and other tooling. Also import getLocaleProperties from @generaltranslation/format directly in react-core so client bundles don't reach the full core entry.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`42a440f`](https://github.com/generaltranslation/gt/commit/42a440ff3420bdbdb35ed24f9a5af1c9040eaf66) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Gate duplicate singleton initialization warnings behind `_GENERALTRANSLATION_LOG_LEVEL=DEBUG`.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`fd22c68`](https://github.com/generaltranslation/gt/commit/fd22c68978af50ce519dc06c7b887d3fa67181ae) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Defer the missing-projectId and missing-translation-loader warnings from I18nCache construction to the first translation loader invocation. Clients of server-rendered apps receive translations via updateTranslations() and never invoke the fallback loader, so they no longer log spurious warnings on initialization. Explicitly disabling translation loading with cacheUrl: null no longer logs at all, and explicitly setting cacheUrl to the default GT CDN URL alongside a projectId is now classified as GT remote loading.

- [#1811](https://github.com/generaltranslation/gt/pull/1811) [`bea8233`](https://github.com/generaltranslation/gt/commit/bea8233d8b055980483cb2e226157f6adcbd8c2b) Thanks [@bgub](https://github.com/bgub)! - Statically gate dev hot-reload code paths (tracked resolver invalidation, missing-translation queue, T hot-reload fallbacks, getGT dev preload) behind `process.env.NODE_ENV !== 'production'` so bundlers can drop them from production builds. Behavior is unchanged: the existing runtime `isDevHotReloadEnabled()` check still applies in development.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`8870496`](https://github.com/generaltranslation/gt/commit/88704963eb74e81401994681ce7cdae3ba91b6c0) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Support dev hot reload lookups for server `getGT` strings.

  `getGT` can now receive compiler-injected message metadata and prefetch missing translations through the runtime cache in development. `gt-next` forwards the server request conditions into this path so App Router server strings can participate in hot reload translation updates.

  Compiler-injected `getGT` and `useGT` preload messages now emit the same sugar metadata keys used by runtime lookup options.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`04b5064`](https://github.com/generaltranslation/gt/commit/04b50645675abb9e927a82056b249b50f0907fcc) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Restore namespace scoping for getTranslations and server useTranslations.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`328795b`](https://github.com/generaltranslation/gt/commit/328795bf730296658a57b7132bbd1e0bbff2fd62) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Store the GT services enabled flag on the i18n config singleton.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`d48604e`](https://github.com/generaltranslation/gt/commit/d48604e2171aa84c76873cacb6eb8d43c2f17546) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Trigger an odysseus prerelease patch for all publishable packages.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`3d95277`](https://github.com/generaltranslation/gt/commit/3d95277a057b28fffc73b3fa616210bdcb447e85) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Remove unused internal exports and dead utility code.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`693288d`](https://github.com/generaltranslation/gt/commit/693288d632c42b923920a2fdd9ae2babc1bc28f5) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Remove internal source barrel exports and update imports to reference defining files directly.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`c5364f9`](https://github.com/generaltranslation/gt/commit/c5364f977ffb4b387ad39206e6ed626bbeec56f3) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Slim the i18n cache event surface by replacing the generic EventEmitter base class with a single cache-miss listener and removing unused cache helper methods.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`d863bcf`](https://github.com/generaltranslation/gt/commit/d863bcf05770c336c98b2b2fae8534c90f00df51) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Remove deprecated i18n cache lifecycle hooks and unused cache events.

  The cache subscription surface now only exposes `translations-cache-miss`, which is used for runtime translation updates. Deprecated lifecycle constructor callbacks and unused locale/dictionary cache hit/miss events have been removed.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`11ecf87`](https://github.com/generaltranslation/gt/commit/11ecf876a1221b9dbce9fc0c0f0804101558c8a7) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Remove the unused `condition-store/localeResolver` module from `gt-i18n/internal`.

  `determineSupportedLocale`, `resolveSupportedLocale`, and `createLocaleResolver` were thin wrappers over `getI18nConfig().<method>()`. They had no consumers — callers (e.g. tanstack-start) use the `I18nConfig` methods directly via `getI18nConfig()`. Removing the module trims dead indirection from the `/internal` entry; the `LocaleCandidates` type re-export is unaffected (re-exported from its real source).

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`03bae6d`](https://github.com/generaltranslation/gt/commit/03bae6d3b4791107781cb800c1ae7ac4f675705c) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Remove the unused `validateLocales` config validator from `gt-i18n`.

  `validateLocales` was defined but never called (config validation runs `validateLoadTranslations`, `validateTranslationApi`, and `validateDictionary`) and had no consumers anywhere. Dead code removed.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`5d42608`](https://github.com/generaltranslation/gt/commit/5d426089f04f37dd7369620e9db3e6512f06eee8) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Remove deprecated methods from `gt-i18n`'s `I18nCache`.

  Dropped the long-`@deprecated` cache methods that duplicated `I18nConfig`/loader APIs: `getDefaultLocale`, `getLocales`, `getCustomMapping`, `getGTClass`, `getTranslationLoader`, `resolveTranslationSync`, `getTranslations`, and `getTranslationResolver`. None were called anywhere (consumers use `getI18nConfig()` / `lookupTranslation` / `loadTranslations`). Removes the methods, their now-unused imports, and the tests that covered them.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`9804aa4`](https://github.com/generaltranslation/gt/commit/9804aa460c07ec36d2e667d79a839720a1e011e8) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Remove three orphaned, never-imported files:
  - `gt-tanstack-start`: `condition-store/WritableConditionStore.ts` (an orphaned local copy; the package uses gt-i18n's writable condition store).
  - `gt-react-native`: `utils/utils.ts` (`readAuthFromEnv`, no consumers).
  - `gt-i18n`: `i18n-cache/translations-manager/utils/types/translations-manager.ts` (unreferenced `TranslationsManagerConfig` type).

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`2ca78ec`](https://github.com/generaltranslation/gt/commit/2ca78ec4805639c10c7b200c8dee660b55eddf15) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Read Vite runtime credentials during React initialization while keeping dev API keys out of production bundles.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`195f009`](https://github.com/generaltranslation/gt/commit/195f00910c2a675a6f9da327e19e3d3c5e44e26b) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: make singleton not-initialized errors consistent and descriptive, and stop error paths from masking the original failure when I18nConfig is also uninitialized

- Updated dependencies [[`b72c30b`](https://github.com/generaltranslation/gt/commit/b72c30bc603562310a51b656fb003f1486315a8a), [`72e9e16`](https://github.com/generaltranslation/gt/commit/72e9e1643797be8e4ae1453897fd0b023fce2674), [`5adeede`](https://github.com/generaltranslation/gt/commit/5adeede157922d547a33a078d0f527f572c9a8b4), [`d48604e`](https://github.com/generaltranslation/gt/commit/d48604e2171aa84c76873cacb6eb8d43c2f17546), [`88f3a2e`](https://github.com/generaltranslation/gt/commit/88f3a2e0f304fdd19891afac0b41954edc9497c6), [`e12fb17`](https://github.com/generaltranslation/gt/commit/e12fb17d41cfa5fa231e64fe70423434739ea985), [`5752fe8`](https://github.com/generaltranslation/gt/commit/5752fe81bf5b5deaae878638e0de99959bf719be), [`97dc7f4`](https://github.com/generaltranslation/gt/commit/97dc7f4818476a319a54b1519e994a62d5a9a3a5), [`693288d`](https://github.com/generaltranslation/gt/commit/693288d632c42b923920a2fdd9ae2babc1bc28f5), [`2e85ebd`](https://github.com/generaltranslation/gt/commit/2e85ebd1528a4f99a8e36e1d8d6714a639040596), [`d5cf2d3`](https://github.com/generaltranslation/gt/commit/d5cf2d34f412ad49e8b2818fe788b870a5964d65), [`4986567`](https://github.com/generaltranslation/gt/commit/498656728741898a56ae348a536107bd92f95c04), [`795edc8`](https://github.com/generaltranslation/gt/commit/795edc8a2b3e91fc9801d726f4b5cd6fbbc98fb0)]:
  - generaltranslation@9.0.0
  - @generaltranslation/format@0.1.2
  - @generaltranslation/supported-locales@2.1.2

## 1.0.0-odysseus.9

### Major Changes

- 463a8db: Add a config-aware `resolveCanonicalLocale` helper and remove the public `getGTClass` helper.
- 1f53e42: Clean up the `gt-i18n` public API surface by removing dead subpaths, internal exports, and unused types.

### Patch Changes

- b72c30b: Clean up the `generaltranslation` public API surface for the next major.

  Removes the unused `generaltranslation/core` subpath, stale endpoint types, duplicate `ApiError` accessors, and dead `/internal` exports. Moves `API_VERSION` to `generaltranslation/internal`, exports the derivation helpers from the public root, and points `gt-i18n` at that public entry.

- bea8233: Statically gate dev hot-reload code paths (tracked resolver invalidation, missing-translation queue, T hot-reload fallbacks, getGT dev preload) behind `process.env.NODE_ENV !== 'production'` so bundlers can drop them from production builds. Behavior is unchanged: the existing runtime `isDevHotReloadEnabled()` check still applies in development.
- Updated dependencies [b72c30b]
- Updated dependencies [d5cf2d3]
  - generaltranslation@9.0.0-odysseus.6
  - @generaltranslation/supported-locales@2.1.2-odysseus.6

## 1.0.0-odysseus.8

### Patch Changes

- 72e9e16: Split the runtime surface of the GT class (locale management, formatting, runtime translation) into a GTRuntime base class exported from the new `generaltranslation/runtime` entry point. The SDK runtime (gt-i18n's I18nConfig, gt-next middleware) now constructs GTRuntime, so production browser bundles no longer ship the project/file management API client (enqueueFiles, uploads, downloads, etc.). The GT class extends GTRuntime and keeps its full API for the CLI and other tooling. Also import getLocaleProperties from @generaltranslation/format directly in react-core so client bundles don't reach the full core entry.
- 42a440f: Gate duplicate singleton initialization warnings behind `_GENERALTRANSLATION_LOG_LEVEL=DEBUG`.
- c5364f9: Slim the i18n cache event surface by replacing the generic EventEmitter base class with a single cache-miss listener and removing unused cache helper methods.
- 195f009: fix: make singleton not-initialized errors consistent and descriptive, and stop error paths from masking the original failure when I18nConfig is also uninitialized
- Updated dependencies [72e9e16]
- Updated dependencies [5adeede]
- Updated dependencies [2e85ebd]
  - generaltranslation@9.0.0-odysseus.5
  - @generaltranslation/supported-locales@2.1.2-odysseus.5

## 1.0.0-odysseus.7

### Minor Changes

- 0cd7813: Store cookie names in I18nConfig so custom cookie names work before the condition store is initialized.
  - `gt-i18n`: Removed the unused React locale cookie name from the shared GT config type.
  - `@generaltranslation/react-core`: `ReactI18nConfig` now accepts `localeCookieName`, `regionCookieName`, and `enableI18nCookieName`, exposes getters that fall back to the default names, and exports the default storage names from the `pure` entrypoint.
  - `gt-next`: Imports default cookie names from the React Core `pure` entrypoint instead of the removed React Core cookie constants subpath.
  - `gt-react`: The browser condition store now resolves cookie names from `I18nConfig` instead of hardcoding the defaults, so custom cookie names passed to `initializeGT()` are honored for both reads and writes.
  - `gt-react-native`: Native condition storage now resolves its store keys from `I18nConfig`, matching `gt-react` behavior.
  - `gt-tanstack-start`: `parseLocale()` reads and writes the locale cookie using the configured cookie name instead of the default.

### Patch Changes

- ab61565: Defer the missing-projectId and missing-translation-loader warnings from I18nCache construction to the first translation loader invocation. Clients of server-rendered apps receive translations via updateTranslations() and never invoke the fallback loader, so they no longer log spurious warnings on initialization. Explicitly disabling translation loading with cacheUrl: null no longer logs at all, and explicitly setting cacheUrl to the default GT CDN URL alongside a projectId is now classified as GT remote loading.

## 1.0.0-odysseus.6

### Patch Changes

- a2b9677: Restore namespace scoping for getTranslations and server useTranslations.
- 41371e0: Read Vite runtime credentials during React initialization while keeping dev API keys out of production bundles.

## 1.0.0-odysseus.5

### Patch Changes

- 432fa49: Use Next.js caching semantics for Cache Components by disabling GT cache expiry and development hot reload runtime translation.

  Async translation and dictionary lookup boundaries now keep synchronous access to the loaded snapshot, so APIs like `getGT` and `getTranslations` can still resolve strings after cache expiry is delegated to Next.js.

  Global singleton setup now preserves the first initialized instance instead of replacing it on later initialization attempts.

- 432fa49: Support dev hot reload lookups for server `getGT` strings.

  `getGT` can now receive compiler-injected message metadata and prefetch missing translations through the runtime cache in development. `gt-next` forwards the server request conditions into this path so App Router server strings can participate in hot reload translation updates.

  Compiler-injected `getGT` and `useGT` preload messages now emit the same sugar metadata keys used by runtime lookup options.

- 933916e: Store the GT services enabled flag on the i18n config singleton.
- 4a5f8e8: Remove unused internal exports and dead utility code.
- 083d306: Remove deprecated i18n cache lifecycle hooks and unused cache events.

  The cache subscription surface now only exposes `translations-cache-miss`, which is used for runtime translation updates. Deprecated lifecycle constructor callbacks and unused locale/dictionary cache hit/miss events have been removed.

## 1.0.0-odysseus.4

### Patch Changes

- 270b821: Remove the unused `condition-store/localeResolver` module from `gt-i18n/internal`.

  `determineSupportedLocale`, `resolveSupportedLocale`, and `createLocaleResolver` were thin wrappers over `getI18nConfig().<method>()`. They had no consumers — callers (e.g. tanstack-start) use the `I18nConfig` methods directly via `getI18nConfig()`. Removing the module trims dead indirection from the `/internal` entry; the `LocaleCandidates` type re-export is unaffected (re-exported from its real source).

- bffaa67: Remove the unused `validateLocales` config validator from `gt-i18n`.

  `validateLocales` was defined but never called (config validation runs `validateLoadTranslations`, `validateTranslationApi`, and `validateDictionary`) and had no consumers anywhere. Dead code removed.

- d602065: Remove deprecated methods from `gt-i18n`'s `I18nCache`.

  Dropped the long-`@deprecated` cache methods that duplicated `I18nConfig`/loader APIs: `getDefaultLocale`, `getLocales`, `getCustomMapping`, `getGTClass`, `getTranslationLoader`, `resolveTranslationSync`, `getTranslations`, and `getTranslationResolver`. None were called anywhere (consumers use `getI18nConfig()` / `lookupTranslation` / `loadTranslations`). Removes the methods, their now-unused imports, and the tests that covered them.

- Updated dependencies [26faa87]
  - generaltranslation@9.0.0-odysseus.4
  - @generaltranslation/supported-locales@2.1.2-odysseus.4

## 1.0.0-odysseus.3

### Patch Changes

- b765174: Remove three orphaned, never-imported files:
  - `gt-tanstack-start`: `condition-store/WritableConditionStore.ts` (an orphaned local copy; the package uses gt-i18n's writable condition store).
  - `gt-react-native`: `utils/utils.ts` (`readAuthFromEnv`, no consumers).
  - `gt-i18n`: `i18n-cache/translations-manager/utils/types/translations-manager.ts` (unreferenced `TranslationsManagerConfig` type).

- Updated dependencies [b1eef00]
  - generaltranslation@9.0.0-odysseus.3
  - @generaltranslation/supported-locales@2.1.2-odysseus.3

## 1.0.0-odysseus.2

### Major Changes

- [#1687](https://github.com/generaltranslation/gt/pull/1687) [`41c938c`](https://github.com/generaltranslation/gt/commit/41c938c0d00f4b76faa7a2805ad0015891e0740e) Thanks [@bgub](https://github.com/bgub)! - Remove deprecated translation options. The `context` dictionary option has been removed in favor of `$context`, and the `$_locales` inline option has been removed in favor of `$locale`.

- [#1690](https://github.com/generaltranslation/gt/pull/1690) [`b3c3b9a`](https://github.com/generaltranslation/gt/commit/b3c3b9af39f1b2abec2c2b6bf2c2a40fe76db5ce) Thanks [@bgub](https://github.com/bgub)! - Simplify translation option types. Replace deprecated inline and dictionary option aliases with `GTTranslationOptions`, use interpolation variables for dictionary `t()` options, and trim higher-level type exports to avoid exposing internal translation option fields.

### Patch Changes

- Updated dependencies [[`4b97bc3`](https://github.com/generaltranslation/gt/commit/4b97bc360b2869bbb6e5f214589ef84f6d58a660), [`020c6bd`](https://github.com/generaltranslation/gt/commit/020c6bdd8c604bc07d80d75e8ea2ace1e70d7447)]:
  - @generaltranslation/format@0.1.2-odysseus.1
  - generaltranslation@9.0.0-odysseus.2
  - @generaltranslation/supported-locales@2.1.2-odysseus.2

## 1.0.0-odysseus.1

### Patch Changes

- [#1677](https://github.com/generaltranslation/gt/pull/1677) [`87d6320`](https://github.com/generaltranslation/gt/commit/87d6320d271a1bf455f4e283dc1bb23893c7ba64) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Remove internal source barrel exports and update imports to reference defining files directly.

- Updated dependencies [[`87d6320`](https://github.com/generaltranslation/gt/commit/87d6320d271a1bf455f4e283dc1bb23893c7ba64)]:
  - generaltranslation@9.0.0-odysseus.1
  - @generaltranslation/supported-locales@2.1.2-odysseus.1

## 1.0.0-odysseus.0

### Major Changes

- [#1627](https://github.com/generaltranslation/gt/pull/1627) [`bd0d788`](https://github.com/generaltranslation/gt/commit/bd0d7883601a183a31b47b36ea4ea2dca69c62d0) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Prepare Odysseus major releases for core runtime packages.

### Patch Changes

- [#1508](https://github.com/generaltranslation/gt/pull/1508) [`cc1499d`](https://github.com/generaltranslation/gt/commit/cc1499d12789ffd7ee3c6ca20d2eec734a1c9575) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Trigger an odysseus prerelease patch for all publishable packages.

- Updated dependencies [[`cc1499d`](https://github.com/generaltranslation/gt/commit/cc1499d12789ffd7ee3c6ca20d2eec734a1c9575), [`620621a`](https://github.com/generaltranslation/gt/commit/620621aceeafedbb958884cacc5495736191b065), [`bd0d788`](https://github.com/generaltranslation/gt/commit/bd0d7883601a183a31b47b36ea4ea2dca69c62d0)]:
  - @generaltranslation/format@0.1.2-odysseus.0
  - @generaltranslation/supported-locales@2.1.2-odysseus.0
  - generaltranslation@9.0.0-odysseus.0

## 0.9.8

### Patch Changes

- Updated dependencies [[`a2a3dd0`](https://github.com/generaltranslation/gt/commit/a2a3dd0bcdce9abe360c406a12fc6bb3bc3ca181)]:
  - @generaltranslation/supported-locales@2.1.4

## 0.9.7

### Patch Changes

- Updated dependencies [[`9709a2f`](https://github.com/generaltranslation/gt/commit/9709a2f2b97b9d8239298e39bb31e57692bbffd8)]:
  - generaltranslation@8.2.18
  - @generaltranslation/supported-locales@2.1.3

## 0.9.6

### Patch Changes

- Updated dependencies [[`3197028`](https://github.com/generaltranslation/gt/commit/319702855a7b129f95217d41be9f2402680a2f01)]:
  - generaltranslation@8.2.17
  - @generaltranslation/supported-locales@2.1.2

## 0.9.5

### Patch Changes

- Updated dependencies [[`e041312`](https://github.com/generaltranslation/gt/commit/e04131263dd61e469db977bcc196dc1283e773d0)]:
  - generaltranslation@8.2.16
  - @generaltranslation/supported-locales@2.1.1

## 0.9.4

### Patch Changes

- Updated dependencies [[`cc4edc1`](https://github.com/generaltranslation/gt/commit/cc4edc1e40d9977125bf6d053fb7f8cdbdd40b05)]:
  - @generaltranslation/supported-locales@2.1.0

## 0.9.9

### Patch Changes

- [#1786](https://github.com/generaltranslation/gt/pull/1786) [`6945a98`](https://github.com/generaltranslation/gt/commit/6945a9871ea260dd999dcb2246c48b21134721f6) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add `requiresReview`

- Updated dependencies [[`6945a98`](https://github.com/generaltranslation/gt/commit/6945a9871ea260dd999dcb2246c48b21134721f6)]:
  - generaltranslation@8.2.19
  - @generaltranslation/supported-locales@2.1.5

## 0.9.8

### Patch Changes

- Updated dependencies [[`a2a3dd0`](https://github.com/generaltranslation/gt/commit/a2a3dd0bcdce9abe360c406a12fc6bb3bc3ca181)]:
  - @generaltranslation/supported-locales@2.1.4

## 0.9.7

### Patch Changes

- Updated dependencies [[`9709a2f`](https://github.com/generaltranslation/gt/commit/9709a2f2b97b9d8239298e39bb31e57692bbffd8)]:
  - generaltranslation@8.2.18
  - @generaltranslation/supported-locales@2.1.3

## 0.9.6

### Patch Changes

- Updated dependencies [[`3197028`](https://github.com/generaltranslation/gt/commit/319702855a7b129f95217d41be9f2402680a2f01)]:
  - generaltranslation@8.2.17
  - @generaltranslation/supported-locales@2.1.2

## 0.9.5

### Patch Changes

- Updated dependencies [[`e041312`](https://github.com/generaltranslation/gt/commit/e04131263dd61e469db977bcc196dc1283e773d0)]:
  - generaltranslation@8.2.16
  - @generaltranslation/supported-locales@2.1.1

## 0.9.4

### Patch Changes

- Updated dependencies [[`cc4edc1`](https://github.com/generaltranslation/gt/commit/cc4edc1e40d9977125bf6d053fb7f8cdbdd40b05)]:
  - @generaltranslation/supported-locales@2.1.0

## 0.9.3

### Patch Changes

- [#1419](https://github.com/generaltranslation/gt/pull/1419) [`a877a2a`](https://github.com/generaltranslation/gt/commit/a877a2a5bd5ca47b199c6caf53a6d60d96e3a300) Thanks [@bgub](https://github.com/bgub)! - Improve diagnostic messages and package-local diagnostic formatting.

- Updated dependencies [[`bb3624e`](https://github.com/generaltranslation/gt/commit/bb3624e58546c334c04370a1f5a262238bd040fa), [`a877a2a`](https://github.com/generaltranslation/gt/commit/a877a2a5bd5ca47b199c6caf53a6d60d96e3a300)]:
  - @generaltranslation/format@0.1.1
  - generaltranslation@8.2.15
  - @generaltranslation/supported-locales@2.0.73

## 0.9.2

### Patch Changes

- [#1397](https://github.com/generaltranslation/gt/pull/1397) [`73f3ac1`](https://github.com/generaltranslation/gt/commit/73f3ac1308df11c1e6230c13c1999bfc5f6afc99) Thanks [@bgub](https://github.com/bgub)! - Extract locale and formatting primitives into the new `@generaltranslation/format` package and update `generaltranslation/core` to re-export the shared helpers.

- [#1409](https://github.com/generaltranslation/gt/pull/1409) [`8650ae9`](https://github.com/generaltranslation/gt/commit/8650ae9ced69755bf3eebc1bafdf7743ba0c5136) Thanks [@bgub](https://github.com/bgub)! - Prevent callers from mutating internal translation caches through `getInternalCache()` and start locale cache TTLs after async loads complete.

- Updated dependencies [[`73f3ac1`](https://github.com/generaltranslation/gt/commit/73f3ac1308df11c1e6230c13c1999bfc5f6afc99), [`425d3e4`](https://github.com/generaltranslation/gt/commit/425d3e4e6c61afd108c65c27f7693ba2470b33c6)]:
  - @generaltranslation/format@0.1.0
  - generaltranslation@8.2.14
  - @generaltranslation/supported-locales@2.0.72

## 0.9.1

### Patch Changes

- [#1374](https://github.com/generaltranslation/gt/pull/1374) [`4d77edf`](https://github.com/generaltranslation/gt/commit/4d77edf7cb2bca5c20911c20c58f702803c9acc9) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - chore(gt-i18n): add comment documentation for t.obj()

- [#1380](https://github.com/generaltranslation/gt/pull/1380) [`feffb35`](https://github.com/generaltranslation/gt/commit/feffb35f75b3deee12e29878792461b8d32fad3e) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Export i18n manager cache-miss event-name constants from `gt-i18n/internal` so downstream packages such as `@generaltranslation/react-core` can consume one shared source of truth.

- [#1375](https://github.com/generaltranslation/gt/pull/1375) [`86263b3`](https://github.com/generaltranslation/gt/commit/86263b3aa8f2d283200515d609d69f570b97a84f) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Fix dictionary getTranslations fallback to use loaded translations when a target dictionary entry is missing.

- Updated dependencies [[`e88fd39`](https://github.com/generaltranslation/gt/commit/e88fd399683868d5af1fe2b0ba2974fe5b17d7a7), [`95f852a`](https://github.com/generaltranslation/gt/commit/95f852ae086ac79d2c446f4d3072d8fd18688796)]:
  - generaltranslation@8.2.13
  - @generaltranslation/supported-locales@2.0.71

## 0.9.0

### Minor Changes

- [#1359](https://github.com/generaltranslation/gt/pull/1359) [`528bb4a`](https://github.com/generaltranslation/gt/commit/528bb4a34b3eeab6f676137ab0f09e85dff213b0) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Enable dictionary-backed getTranslations with t and t.obj, and expose it from gt-node.

### Patch Changes

- [#1354](https://github.com/generaltranslation/gt/pull/1354) [`663af94`](https://github.com/generaltranslation/gt/commit/663af94207bc244de30046d96130e913f48c9add) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Add dictionary lookup with runtime fallback.

- [#1355](https://github.com/generaltranslation/gt/pull/1355) [`a88c86d`](https://github.com/generaltranslation/gt/commit/a88c86df7842299063f1a2f6f7404e021c905016) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Add dictionary cache object get and set primitives.

- [#1358](https://github.com/generaltranslation/gt/pull/1358) [`0f252ff`](https://github.com/generaltranslation/gt/commit/0f252fff408c701811cba61565beaf15bf9cdd95) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Add dictionary object lookup with runtime fallback.

- [#1356](https://github.com/generaltranslation/gt/pull/1356) [`ee3a6ee`](https://github.com/generaltranslation/gt/commit/ee3a6eea113fbc5c2f5f0e8771d878a305f7bc7f) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Add dictionary object lookup on the i18n manager.

- [#1357](https://github.com/generaltranslation/gt/pull/1357) [`375d75f`](https://github.com/generaltranslation/gt/commit/375d75f7a6525d83e19a5cf015a375a0f50537d2) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Add runtime fallback primitives for dictionary object cache misses.

- [#1349](https://github.com/generaltranslation/gt/pull/1349) [`e123485`](https://github.com/generaltranslation/gt/commit/e12348563700ed886f64b2e00d7964355fb4558a) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Return dictionary metadata from dictionary cache lookups.

- [#1351](https://github.com/generaltranslation/gt/pull/1351) [`40e26b9`](https://github.com/generaltranslation/gt/commit/40e26b914295101d1be00f738fc33eb4ba9c495a) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Add runtime translation fallback for dictionary cache misses.

- Updated dependencies [[`9eae4d9`](https://github.com/generaltranslation/gt/commit/9eae4d93476688b621c739683c8bac64cbf50bf0)]:
  - generaltranslation@8.2.12
  - @generaltranslation/supported-locales@2.0.70

## 0.8.14

### Patch Changes

- [#1328](https://github.com/generaltranslation/gt/pull/1328) [`cb2e106`](https://github.com/generaltranslation/gt/commit/cb2e1066f975dce8e90b166c51f763a3778c3861) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Add dictionary lookup.

- [#1329](https://github.com/generaltranslation/gt/pull/1329) [`b907d87`](https://github.com/generaltranslation/gt/commit/b907d8799670e9e22355b5664da4c9f6f323b8f4) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Add dictionary cache lifecycle events.

- [#1346](https://github.com/generaltranslation/gt/pull/1346) [`bf0386b`](https://github.com/generaltranslation/gt/commit/bf0386b38b8a9342619eb2f8b4e5f043dcba4d8f) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Add dictionary metadata entry types without applying metadata at lookup time.

## 0.8.13

### Patch Changes

- [#1325](https://github.com/generaltranslation/gt/pull/1325) [`c7f8dbe`](https://github.com/generaltranslation/gt/commit/c7f8dbe7841b772358e4e0391fd7782e223cbec8) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Add dictionary cache primitives.

- [#1310](https://github.com/generaltranslation/gt/pull/1310) [`3af2461`](https://github.com/generaltranslation/gt/commit/3af2461b5456a87883431561712615fdb4f8c89e) Thanks [@bgub](https://github.com/bgub)! - Fix dialect translation cache keys for fallback and custom alias locales.

- [#1326](https://github.com/generaltranslation/gt/pull/1326) [`6f56c52`](https://github.com/generaltranslation/gt/commit/6f56c52d2d6687b614b3eee7226f886c8eac9a96) Thanks [@bgub](https://github.com/bgub)! - Fix runtime translation metadata for max character limits.

- [#1327](https://github.com/generaltranslation/gt/pull/1327) [`a5b18eb`](https://github.com/generaltranslation/gt/commit/a5b18eb39f6f74e77df78b58f11f065cc7dbdbda) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Wire dictionary loading into the i18n manager.

- [#1311](https://github.com/generaltranslation/gt/pull/1311) [`4976fc6`](https://github.com/generaltranslation/gt/commit/4976fc682c84fa95b7deace431b2235ca1fccf24) Thanks [@bgub](https://github.com/bgub)! - Route gt-next cached and runtime translation lookups through I18nManager.

## 0.8.12

### Patch Changes

- [#1308](https://github.com/generaltranslation/gt/pull/1308) [`fecaf93`](https://github.com/generaltranslation/gt/commit/fecaf93d1dcae65598b3f81b8eeabaeb35be13c6) Thanks [@bgub](https://github.com/bgub)! - Add shared cache expiry, batching, and runtime translation configuration to I18nManager.

- Updated dependencies [[`fecaf93`](https://github.com/generaltranslation/gt/commit/fecaf93d1dcae65598b3f81b8eeabaeb35be13c6)]:
  - generaltranslation@8.2.11
  - @generaltranslation/supported-locales@2.0.69

## 0.8.11

### Patch Changes

- [#1296](https://github.com/generaltranslation/gt/pull/1296) [`b8045ad`](https://github.com/generaltranslation/gt/commit/b8045ad0a6bf58ab39a0a1f632ed7250b670e401) Thanks [@bgub](https://github.com/bgub)! - Require explicit locales for I18nManager translation/cache operations, move current-locale lookup into higher-level helpers, and keep runtime condition storage in wrapper runtimes.

## 0.8.10

### Patch Changes

- [#1301](https://github.com/generaltranslation/gt/pull/1301) [`a5a109c`](https://github.com/generaltranslation/gt/commit/a5a109ceab5790af1dd621578cae7b597cfd26f2) Thanks [@bgub](https://github.com/bgub)! - Fix source-locale interpolation for missing translations and resolve custom locale aliases consistently in browser and TanStack Start locale detection.

## 0.8.9

### Patch Changes

- Updated dependencies [[`20276d0`](https://github.com/generaltranslation/gt/commit/20276d03cc1494e79d93d9dc131eee2815a4fae6)]:
  - generaltranslation@8.2.10
  - @generaltranslation/supported-locales@2.0.68

## 0.8.8

### Patch Changes

- [#1278](https://github.com/generaltranslation/gt/pull/1278) [`ce0933a`](https://github.com/generaltranslation/gt/commit/ce0933ab102d34a0c38634f7c2b0d634c9a620a8) Thanks [@bgub](https://github.com/bgub)! - Add a `generaltranslation/core` entrypoint for locale and formatting helpers, and update `gt-i18n` to consume it where possible.

- Updated dependencies [[`ce0933a`](https://github.com/generaltranslation/gt/commit/ce0933ab102d34a0c38634f7c2b0d634c9a620a8)]:
  - generaltranslation@8.2.9
  - @generaltranslation/supported-locales@2.0.67

## 0.8.7

### Patch Changes

- Updated dependencies [[`b12d57d`](https://github.com/generaltranslation/gt/commit/b12d57dab1d5cb1f602c5ac24a702b48cda7f11e)]:
  - generaltranslation@8.2.8
  - @generaltranslation/supported-locales@2.0.66

## 0.8.6

### Patch Changes

- [#1262](https://github.com/generaltranslation/gt/pull/1262) [`5af18c1`](https://github.com/generaltranslation/gt/commit/5af18c13c2c2ad341ec67c2b4f6f6ef29320123b) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - refactor(gt-i18n): move over to subscription system

## 0.8.5

### Patch Changes

- [#1252](https://github.com/generaltranslation/gt/pull/1252) [`47ad56b`](https://github.com/generaltranslation/gt/commit/47ad56bb23a70382ba98a900d968e9a48beee2b8) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - fix: pass `maxChars` (not `$maxChars`) to `hashSource` so it factors into the hash

- [#1251](https://github.com/generaltranslation/gt/pull/1251) [`fc3c699`](https://github.com/generaltranslation/gt/commit/fc3c699d2c952710cc975e26629ac309063dcbc7) Thanks [@bgub](https://github.com/bgub)! - Declare `sideEffects` in each package's `package.json` to enable tree-shaking in consumer bundlers (webpack, esbuild, Rollup). Packages with no module-scope side effects are marked `"sideEffects": false`. Packages with intentional side-effect entry points (`gt-react/browser`, `gt-react/macros`, `gt-next` server entries, `gt-react-native` TurboModule spec) list those files explicitly so they are preserved.

- [#1249](https://github.com/generaltranslation/gt/pull/1249) [`50d7628`](https://github.com/generaltranslation/gt/commit/50d7628e23b056e91abf8fa05f6577b74cb91569) Thanks [@bgub](https://github.com/bgub)! - chore: migrate build from Rollup to tsdown

- Updated dependencies [[`e3a8008`](https://github.com/generaltranslation/gt/commit/e3a8008ed0a3ab82d053f549265f9de7829e94c5), [`fc3c699`](https://github.com/generaltranslation/gt/commit/fc3c699d2c952710cc975e26629ac309063dcbc7), [`50d7628`](https://github.com/generaltranslation/gt/commit/50d7628e23b056e91abf8fa05f6577b74cb91569)]:
  - generaltranslation@8.2.7
  - @generaltranslation/supported-locales@2.0.65

## 0.8.4

### Patch Changes

- Updated dependencies [[`8b75420`](https://github.com/generaltranslation/gt/commit/8b7542091233fb2c87284a365cc9ab8ce70371d3)]:
  - generaltranslation@8.2.6
  - @generaltranslation/supported-locales@2.0.64

## 0.8.3

### Patch Changes

- [#1218](https://github.com/generaltranslation/gt/pull/1218) [`02ef6fc`](https://github.com/generaltranslation/gt/commit/02ef6fcbd979247b9157e768e5a07b3285aaa6ec) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat(react/browser): dev hot reload

- Updated dependencies [[`02ef6fc`](https://github.com/generaltranslation/gt/commit/02ef6fcbd979247b9157e768e5a07b3285aaa6ec)]:
  - generaltranslation@8.2.5
  - @generaltranslation/supported-locales@2.0.63

## 0.8.2

### Patch Changes

- Updated dependencies [[`151f516`](https://github.com/generaltranslation/gt/commit/151f51686e52e70176f659a5d297a074a17fe20f)]:
  - generaltranslation@8.2.4
  - @generaltranslation/supported-locales@2.0.62

## 0.8.1

### Patch Changes

- [#1207](https://github.com/generaltranslation/gt/pull/1207) [`792f96d`](https://github.com/generaltranslation/gt/commit/792f96d92386985f424bd40f678564b2371b8b47) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: runtime translation

- Updated dependencies [[`792f96d`](https://github.com/generaltranslation/gt/commit/792f96d92386985f424bd40f678564b2371b8b47)]:
  - generaltranslation@8.2.3
  - @generaltranslation/supported-locales@2.0.61

## 0.8.0

### Minor Changes

- [#1173](https://github.com/generaltranslation/gt/pull/1173) [`6b0b56b`](https://github.com/generaltranslation/gt/commit/6b0b56b2253e389913fe67eb19f0ba6ebf2c7a53) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - add context derivation

## 0.7.10

### Patch Changes

- [#1158](https://github.com/generaltranslation/gt/pull/1158) [`5b85ccd`](https://github.com/generaltranslation/gt/commit/5b85ccd80b93b91eae9c873b258a13b6a57443c8) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - add auto injection for jsx translation

- Updated dependencies [[`5b85ccd`](https://github.com/generaltranslation/gt/commit/5b85ccd80b93b91eae9c873b258a13b6a57443c8)]:
  - @generaltranslation/supported-locales@2.0.60
  - generaltranslation@8.2.2

## 0.7.9

### Patch Changes

- [#1161](https://github.com/generaltranslation/gt/pull/1161) [`eca3d8d`](https://github.com/generaltranslation/gt/commit/eca3d8d8298969258bb4ab576b698c48cfbc318f) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Update logo blocks in READMEs

- Updated dependencies [[`eca3d8d`](https://github.com/generaltranslation/gt/commit/eca3d8d8298969258bb4ab576b698c48cfbc318f)]:
  - generaltranslation@8.2.1
  - @generaltranslation/supported-locales@2.0.59

## 0.7.8

### Patch Changes

- Updated dependencies [[`9d2349c`](https://github.com/generaltranslation/gt/commit/9d2349cfc41862d9e3d8364659b678055b9fa290), [`df6bea8`](https://github.com/generaltranslation/gt/commit/df6bea819a4274018d6d99c7d3e00e7c5372ccbc)]:
  - generaltranslation@8.2.0
  - @generaltranslation/supported-locales@2.0.58

## 0.7.7

### Patch Changes

- [#1154](https://github.com/generaltranslation/gt/pull/1154) [`10a0f2e`](https://github.com/generaltranslation/gt/commit/10a0f2ef28003c2767129ba8ba88a61f8d6c3f04) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Restore `GTFunctionType` return type to `string`

## 0.7.6

### Patch Changes

- [#1147](https://github.com/generaltranslation/gt/pull/1147) [`d7d9b99`](https://github.com/generaltranslation/gt/commit/d7d9b9952f3a96dde2b89f206d47c491d503727f) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - chore: add support for multiple format types

- Updated dependencies [[`d7d9b99`](https://github.com/generaltranslation/gt/commit/d7d9b9952f3a96dde2b89f206d47c491d503727f)]:
  - generaltranslation@8.1.23
  - @generaltranslation/supported-locales@2.0.57

## 0.7.5

### Patch Changes

- Updated dependencies [[`16521f8`](https://github.com/generaltranslation/gt/commit/16521f83be814ca75be7956b00fc644e60f72e8e)]:
  - generaltranslation@8.1.22
  - @generaltranslation/supported-locales@2.0.56

## 0.7.4

### Patch Changes

- Updated dependencies [[`d688831`](https://github.com/generaltranslation/gt/commit/d688831d124f9719357100a93e5a7c37729e751e), [`46e089c`](https://github.com/generaltranslation/gt/commit/46e089c63725acc2c478a4c1965bebd6f2d2cc0e)]:
  - generaltranslation@8.1.21
  - @generaltranslation/supported-locales@2.0.55

## 0.7.3

### Patch Changes

- Updated dependencies [[`881edc4`](https://github.com/generaltranslation/gt/commit/881edc4ccb5c9685c137da98aa5123b0e645686c)]:
  - @generaltranslation/supported-locales@2.0.54

## 0.7.2

### Patch Changes

- [#1125](https://github.com/generaltranslation/gt/pull/1125) [`c3f8a78`](https://github.com/generaltranslation/gt/commit/c3f8a782f692fd69998a44b8116a3adfab6ea7c8) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Fix logo URLs in README files (updated to `/brand/gt-logo-*.svg`)

- Updated dependencies [[`c3f8a78`](https://github.com/generaltranslation/gt/commit/c3f8a782f692fd69998a44b8116a3adfab6ea7c8)]:
  - generaltranslation@8.1.20
  - @generaltranslation/supported-locales@2.0.53

## 0.7.1

### Patch Changes

- [#1129](https://github.com/generaltranslation/gt/pull/1129) [`aabe764`](https://github.com/generaltranslation/gt/commit/aabe76422bfbba80ed3453667f82f01b1a195281) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: derivation support for the t macro

- Updated dependencies [[`aabe764`](https://github.com/generaltranslation/gt/commit/aabe76422bfbba80ed3453667f82f01b1a195281)]:
  - @generaltranslation/supported-locales@2.0.52
  - generaltranslation@8.1.19

## 0.7.0

### Minor Changes

- [#1121](https://github.com/generaltranslation/gt/pull/1121) [`b6a58de`](https://github.com/generaltranslation/gt/commit/b6a58de76998b28ce3247aa1a7005fffaeb210a5) Thanks [@pie575](https://github.com/pie575)! - Added a versionId hook for users to better access what Version their GT translations are on

### Patch Changes

- Updated dependencies [[`6d516a7`](https://github.com/generaltranslation/gt/commit/6d516a784f1192f7758689fcf4557e8a19de740a)]:
  - generaltranslation@8.1.18
  - @generaltranslation/supported-locales@2.0.51

## 0.6.2

### Patch Changes

- [#1118](https://github.com/generaltranslation/gt/pull/1118) [`de6a2d1`](https://github.com/generaltranslation/gt/commit/de6a2d1caa150383c70844b3ee6b9b2e66f77769) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add t macro

## 0.6.1

### Patch Changes

- [#1062](https://github.com/generaltranslation/gt/pull/1062) [`2274e23`](https://github.com/generaltranslation/gt/commit/2274e23d448c8a96d661d30e5c7fc737814c1fb0) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - refactor: rename static to derive, and deprecate static

- Updated dependencies [[`2274e23`](https://github.com/generaltranslation/gt/commit/2274e23d448c8a96d661d30e5c7fc737814c1fb0)]:
  - generaltranslation@8.1.17
  - @generaltranslation/supported-locales@2.0.50

## 0.6.0

### Minor Changes

- [#1113](https://github.com/generaltranslation/gt/pull/1113) [`7e2bbc5`](https://github.com/generaltranslation/gt/commit/7e2bbc575d9d2bcc358bfa11c880a7bf4aac8636) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add string translation function t()

## 0.5.2

### Patch Changes

- Updated dependencies [[`e364093`](https://github.com/generaltranslation/gt/commit/e3640931cf0ca2df08dcadbae30b1668e14a3ed8)]:
  - generaltranslation@8.1.16
  - @generaltranslation/supported-locales@2.0.49

## 0.5.1

### Patch Changes

- Updated dependencies [[`1793010`](https://github.com/generaltranslation/gt/commit/1793010ea33ceceba307832195433ff3b7f1143e)]:
  - generaltranslation@8.1.15
  - @generaltranslation/supported-locales@2.0.48

## 0.5.0

### Minor Changes

- [#1090](https://github.com/generaltranslation/gt/pull/1090) [`7846d06`](https://github.com/generaltranslation/gt/commit/7846d0672ba357081793706fdf55313b4f5428e0) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add locale utilities

## 0.4.2

### Patch Changes

- Updated dependencies [[`dad7824`](https://github.com/generaltranslation/gt/commit/dad78246d164b201d4fc14c89213cc04f21c8b76)]:
  - generaltranslation@8.1.14
  - @generaltranslation/supported-locales@2.0.47

## 0.4.1

### Patch Changes

- Updated dependencies [[`21b3304`](https://github.com/generaltranslation/gt/commit/21b33040774f9638fdf7edcfcf7170246a36fbec)]:
  - generaltranslation@8.1.13
  - @generaltranslation/supported-locales@2.0.46

## 0.4.0

### Minor Changes

- [#1051](https://github.com/generaltranslation/gt/pull/1051) [`d36d4b8`](https://github.com/generaltranslation/gt/commit/d36d4b8459626c552c143fbdfa6d01f647a66533) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: string list registration

### Patch Changes

- [#1048](https://github.com/generaltranslation/gt/pull/1048) [`065cfaf`](https://github.com/generaltranslation/gt/commit/065cfaf4e6ac220755a9667b58731520d64fef85) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: declareVar support for gt-i18n

## 0.3.12

### Patch Changes

- Updated dependencies [[`47918b7`](https://github.com/generaltranslation/gt/commit/47918b7a4c38967fe2148d972f0a3c740e0bc25d)]:
  - generaltranslation@8.1.12
  - @generaltranslation/supported-locales@2.0.45

## 0.3.11

### Patch Changes

- Updated dependencies [[`7cd02ba`](https://github.com/generaltranslation/gt/commit/7cd02ba200c8645de01527a88f7cf32346e67d12)]:
  - generaltranslation@8.1.11
  - @generaltranslation/supported-locales@2.0.44

## 0.3.10

### Patch Changes

- Updated dependencies [[`573287c`](https://github.com/generaltranslation/gt/commit/573287cb6ac3429c8dd276230e7f5bebf9077230)]:
  - @generaltranslation/supported-locales@2.0.43

## 0.3.9

### Patch Changes

- Updated dependencies [[`06104b0`](https://github.com/generaltranslation/gt/commit/06104b075e14b2299490e645ce1d313224aac639)]:
  - @generaltranslation/supported-locales@2.0.42

## 0.3.8

### Patch Changes

- [#1023](https://github.com/generaltranslation/gt/pull/1023) [`c66bbe1`](https://github.com/generaltranslation/gt/commit/c66bbe125f3fbba7a97604d3c2ca6b7d7a065f31) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: tanstack start i18n support

- Updated dependencies [[`9e99e94`](https://github.com/generaltranslation/gt/commit/9e99e945cbf9e31990930e3428468f64d7240da5)]:
  - generaltranslation@8.1.10
  - @generaltranslation/supported-locales@2.0.41

## 0.3.7

### Patch Changes

- [#1008](https://github.com/generaltranslation/gt/pull/1008) [`7c0a319`](https://github.com/generaltranslation/gt/commit/7c0a31917215bd77528f9e8f01c29a113f8f25c6) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - refactor: gt-node translation interface

## 0.3.6

### Patch Changes

- [#989](https://github.com/generaltranslation/gt/pull/989) [`4a66903`](https://github.com/generaltranslation/gt/commit/4a669031f74a0b20783709752ab7fc0ab40869df) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - chore: set up i18n base

- [#991](https://github.com/generaltranslation/gt/pull/991) [`8b65862`](https://github.com/generaltranslation/gt/commit/8b65862c33ecb62fa0d9b80ec3fba55dbfe04719) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: support for node environments

- Updated dependencies [[`4a66903`](https://github.com/generaltranslation/gt/commit/4a669031f74a0b20783709752ab7fc0ab40869df)]:
  - generaltranslation@8.1.9
  - @generaltranslation/supported-locales@2.0.40

## 0.3.5

### Patch Changes

- Updated dependencies [[`fca3a25`](https://github.com/generaltranslation/gt/commit/fca3a2583eb7f21bc3ef13516351d479f7bef882)]:
  - generaltranslation@8.1.8
  - @generaltranslation/supported-locales@2.0.39

## 0.3.4

### Patch Changes

- Updated dependencies [[`eb07e8c`](https://github.com/generaltranslation/gt/commit/eb07e8ce1b610551437b40f96c72ac76d0af7b67)]:
  - generaltranslation@8.1.7
  - @generaltranslation/supported-locales@2.0.38

## 0.3.3

### Patch Changes

- Updated dependencies [[`feada39`](https://github.com/generaltranslation/gt/commit/feada3918ad78a1584f07245ac158c2d994a38da)]:
  - generaltranslation@8.1.6
  - @generaltranslation/supported-locales@2.0.37

## 0.3.2

### Patch Changes

- Updated dependencies [[`4def431`](https://github.com/generaltranslation/gt/commit/4def4316c4e9fe0de02d091a2320667a0f86284a)]:
  - @generaltranslation/supported-locales@2.0.36

## 0.3.1

### Patch Changes

- Updated dependencies [[`1e7e52f`](https://github.com/generaltranslation/gt/commit/1e7e52f3a77835887ff187ffeb99d6e3dc2a9e6c)]:
  - generaltranslation@8.1.5
  - @generaltranslation/supported-locales@2.0.35

## 0.3.0

### Minor Changes

- [#806](https://github.com/generaltranslation/gt/pull/806) [`d59dd40`](https://github.com/generaltranslation/gt/commit/d59dd40e7b042e2bb4e718f17f3b2e764165151f) Thanks [@archie-mckenzie](https://github.com/archie-mckenzie)! - feat: declareStatic()

### Patch Changes

- Updated dependencies [[`d59dd40`](https://github.com/generaltranslation/gt/commit/d59dd40e7b042e2bb4e718f17f3b2e764165151f)]:
  - generaltranslation@8.1.4
  - @generaltranslation/supported-locales@2.0.34

## 0.2.2

### Patch Changes

- Updated dependencies [[`e113d8d`](https://github.com/generaltranslation/gt/commit/e113d8d8fb5e37f45a4aa77544e8f4666519bfe8)]:
  - generaltranslation@8.1.3
  - @generaltranslation/supported-locales@2.0.33

## 0.2.1

### Patch Changes

- Updated dependencies [[`3dc7b64`](https://github.com/generaltranslation/gt/commit/3dc7b6460cd05ddcb656a247602f4f50b06312fd)]:
  - generaltranslation@8.1.2
  - @generaltranslation/supported-locales@2.0.32

## 0.2.0

### Minor Changes

- [#859](https://github.com/generaltranslation/gt/pull/859) [`b585745`](https://github.com/generaltranslation/gt/commit/b585745b64e005a977b837cd1f59be6d61c681ab) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: max char support

### Patch Changes

- Updated dependencies [[`37bac4c`](https://github.com/generaltranslation/gt/commit/37bac4ce11689a2f729efbcb2e052205447a7f71)]:
  - generaltranslation@8.1.1
  - @generaltranslation/supported-locales@2.0.31

## 0.1.3

### Patch Changes

- Updated dependencies [[`3e8ceb4`](https://github.com/generaltranslation/gt/commit/3e8ceb4526530d38eae469b05e8bf273d5ca05ac)]:
  - generaltranslation@8.1.0
  - @generaltranslation/supported-locales@2.0.30

## 0.1.2

### Patch Changes

- Updated dependencies [[`997a5df`](https://github.com/generaltranslation/gt/commit/997a5df6ac355b49a77e768935f9017af689de21)]:
  - generaltranslation@8.0.6
  - @generaltranslation/supported-locales@2.0.29

## 0.1.1

### Patch Changes

- Updated dependencies [[`30a04f9`](https://github.com/generaltranslation/gt/commit/30a04f955c64013daf2a32480fb33b3d4e08d678)]:
  - generaltranslation@8.0.5
  - @generaltranslation/supported-locales@2.0.28

## 0.1.0

### Minor Changes

- [#816](https://github.com/generaltranslation/gt/pull/816) [`e42a442`](https://github.com/generaltranslation/gt/commit/e42a44280442e588b82b3fe1aff52f1e53aa8605) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add gt-i18n, a pure js library for translation

### Patch Changes

- Updated dependencies [[`e42a442`](https://github.com/generaltranslation/gt/commit/e42a44280442e588b82b3fe1aff52f1e53aa8605)]:
  - @generaltranslation/supported-locales@2.0.27
  - generaltranslation@8.0.4
