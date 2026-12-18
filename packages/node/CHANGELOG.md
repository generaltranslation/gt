# gt-node

## 12.0.0

### Major Changes

- [#2674](https://github.com/generaltranslation/gt/pull/2674) [`016ace7`](https://github.com/generaltranslation/gt/commit/016ace732fbb4cabea73d29525fb7033890be719) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove the `devApiKey` option. One `apiKey` now covers both uses: in development it enables hot reload translation, and in production it lets server code translate at runtime. Pass your key as `apiKey` wherever you passed `devApiKey`, for example `initializeGT({ apiKey })` in gt-node.

  gt-react ignores an `apiKey` that reaches production browser code and logs a warning, because anyone can read a key from a browser bundle. Translate at runtime on your server instead.

- [#2555](https://github.com/generaltranslation/gt/pull/2555) [`bb107a8`](https://github.com/generaltranslation/gt/commit/bb107a80392a877076b96baed72cb14184b39a54) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove `typesVersions`. Subpath types such as `gt-next/server` now resolve only through `exports`, which needs `moduleResolution` `bundler` (TypeScript 5.0+) or `node16`/`nodenext` (TypeScript 4.7+). `moduleResolution` `node` (node10) is no longer supported, including its implicit use with `module: commonjs` in TypeScript 5.9 and earlier and in create-next-app projects from Next.js 13.4.10 and earlier.

- [#2590](https://github.com/generaltranslation/gt/pull/2590) [`cf7029c`](https://github.com/generaltranslation/gt/commit/cf7029cd9159768261517eea9d5a708640d383b8) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Move the dictionary (key-based) API to `gt-node/compat`. `getTranslations()` and `TFunctionType` leave the `gt-node` root, and `initializeGT()` (`InitializeGTParams`) no longer accepts `dictionary` or `loadDictionary`. Call `initializeGT()`, then `initializeGTDictionary({ dictionary, loadDictionary })` from `gt-node/compat`, which also exports the `Dictionary*` types.

  Migration:

  | Before                                                          | After                                                                                                                                                                                |
  | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
  | `import { getTranslations, type TFunctionType } from 'gt-node'` | `import { getTranslations, type TFunctionType } from 'gt-node/compat'`                                                                                                               |
  | `initializeGT({ …, dictionary, loadDictionary })` (gt-node)     | `initializeGT({ … })`, then `initializeGTDictionary({ dictionary, loadDictionary, cacheExpiryTime })` from `gt-node/compat`, with the `cacheExpiryTime` you pass to `initializeGT()` |

- [#2505](https://github.com/generaltranslation/gt/pull/2505) [`13dae8a`](https://github.com/generaltranslation/gt/commit/13dae8a080865f0f5527bc9a0dd7ba5245733184) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Pick up the backward-compatibility removals from generaltranslation and gt-i18n:

  - The re-exported `GTConfig` drops `devApiKey`, `files.gt.includeSourceCodeContext` (use `files.gt.parsingFlags.includeSourceCodeContext`), and `parsingFlags.legacyGtReactImportSource`.
  - `runtimeTranslation.metadata` accepts only `sourceLocale` and `modelProvider`.
  - `runtimeTranslation.timeout: 0` is a zero timeout; omit `timeout` for the default.
  - `RuntimeTranslationOptions` drops the deprecated `$_source`.
  - `initializeGT()` still reads `GT_PROJECT_ID` and `GT_API_KEY`.

- [#2573](https://github.com/generaltranslation/gt/pull/2573) [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt-node/types` is removed. Import its types from `gt-node`, except `TFunctionType`, which moved to `gt-node/compat` (see the dictionary API changeset).

  `gt-node/internal` no longer re-exports `getI18nCache`, `setI18nCache` and `I18nCache`. Import them from `gt-i18n/internal`.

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

- [#2638](https://github.com/generaltranslation/gt/pull/2638) [`b32ce03`](https://github.com/generaltranslation/gt/commit/b32ce038404e57000ac49e6b4719f58eed2878cd) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The only credential variables Next.js and gt-node read are `GT_PROJECT_ID` and `GT_API_KEY`. In development, `GT_API_KEY` is also the hot-reload key.

  - gt-next no longer reads `NEXT_PUBLIC_GT_PROJECT_ID` or `NEXT_PUBLIC_GT_DEV_API_KEY`. Rename them to `GT_PROJECT_ID` and `GT_API_KEY`, or rerun `npx gt init`.
  - gt-node no longer reads `GT_DEV_API_KEY`. Rename it to `GT_API_KEY`.
  - `gt init` saves `GT_PROJECT_ID` and `GT_API_KEY` for every framework, and no longer accepts a `NEXT_PUBLIC_GT_DEV_API_KEY` or `NEXT_PUBLIC_GT_PROJECT_ID` as existing Next.js credentials.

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

- [#3272](https://github.com/generaltranslation/gt/pull/3272) [`d933cfb`](https://github.com/generaltranslation/gt/commit/d933cfb58cdd949f6cee0ac7f47317b627610209) Thanks [@eoinest](https://github.com/eoinest)! - Every General Translation package now releases under one shared version number, starting at 12.0.0. A package whose number jumps, such as `gt` from 3 to 12, has no extra changes because of the jump.

### Minor Changes

- [#2547](https://github.com/generaltranslation/gt/pull/2547) [`c5275b4`](https://github.com/generaltranslation/gt/commit/c5275b4cd6961f7e6237f0ba95e4fe46c37117bd) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add tagged-template message trees from `gt-i18n` to the framework entries. Each main entry exports the `plural`, `ordinal`, `select`, `num`, `date`, `part`, and `derive` helpers, `n` for the plural count, and the `GT`, `GTOptions`, `Placeholder`, and `Part` types. The `t` tag is only for client-rendered (SPA) apps, so only `gt-react`'s browser entry and `@generaltranslation/react-core/pure` export it; server-rendered apps use `useGT()` in components and `getGT()` on the server.

  - `@generaltranslation/react-core`: `useGT()` from `/hooks` returns a GT bound to the render locale. It reads the provider's translations, then the translation cache, and in dev hot reload it sends misses for runtime translation and re-renders when they arrive. `t` from `/pure` works only in client-rendered (SPA) apps, where module-level calls work too; in a server-rendered app every call throws in development and renders the source with an error in production. Messages render untranslated when i18n is disabled or the requested locale needs no translation.
  - `gt-react` and `gt-react-native`: the react-core client surface, without `t` in React Native. Under `react-server`, `gt-react` resolves to an RSC variant, where `useGT()` waits for the request locale's translations and `t` is not exported.
  - `gt-next` exports `useGT()` instead of `t`. `gt-next/server` exports an async `getGT()` for the request locale.
  - `gt-tanstack-start` exports an async `getGT()` bound to the request on the server and to the browser locale in the browser. It exports no `t`, since TanStack Start renders on the server.
  - `gt-node`: an async `getGT()` for the current `withGT()` locale.

- [#2631](https://github.com/generaltranslation/gt/pull/2631) [`5ccf4ef`](https://github.com/generaltranslation/gt/commit/5ccf4ef589432942728b68bd1884021931eeb723) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add deferred messages to the framework entries. Each main entry exports `msg`, `mSource` and the `M` and `Msg` types from `gt-i18n`, plus an `m` beside each `GT`: `useMessages()` wherever `useGT()` is exported (react-core, gt-react, gt-react-native, gt-next and gt-tanstack-start, with the gt-react and gt-next RSC variants waiting for the request locale's translations), and an async `getMessages()` wherever `getGT()` is (`gt-next/server`, `gt-node` and `gt-tanstack-start`). ``m(msg`...`)`` renders the message in the bound locale like `useGT()` and `getGT()` do.

- [#2679](https://github.com/generaltranslation/gt/pull/2679) [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `num()`, `date()` and the new `time()` split their options. Message options (`style`, `unit`, date and time fields) are part of the message and must be one literal. `date()` and `time()` name their style `style`, as `num()` does: `date({ due }, { style: 'medium' })` and `time({ start }, { style: 'short' })`, not Intl's `dateStyle` and `timeStyle`. Formatting context, such as `currency` or `timeZone`, may be any value and never changes the message's hash, so `currency: order.currency` is translated once; a `Msg` carries it in `formats`, which is `{}` when there is none. A `timeZone` in `gt.config.json`, `initializeGT()` or `withGTConfig()` sets the default time zone of every date and time formatted without one, in a message or in `<DateTime>`; the `GT` class takes the same `timeZone`. A message without placeholders is one string tree, so its hash changes once.

- [#3062](https://github.com/generaltranslation/gt/pull/3062) [`1c1fd0a`](https://github.com/generaltranslation/gt/commit/1c1fd0a5979a88184d3c096eb2f1b64a94b7f6a9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `isMsg` is exported from `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next`, `gt-tanstack-start` and `gt-node`, and from the `/testing` entries of `gt-react` and `gt-react-native`. It is the check `m()` uses to accept a `Msg`, so a `Msg` that arrives as JSON, from storage or across a schema can be validated before rendering: `isMsg(JSON.parse(body))`. It checks structure only, not that the value came from `msg()` or that `m()` can render its values with its formats. It checks the name and type of each formatting option, not its value: `{ hourCycle: 'h13' }` passes, and Intl rejects it with a `RangeError` when `m()` renders the message. The `Msg` type says the same: each option in `formats` is typed as a string, number or boolean, not as one of the values Intl allows. `msg('Save')` returns a string, which is not a `Msg`; to accept anything `msg()` returns, check `typeof value === 'string' || isMsg(value)`. `isMsg` and `m()` now also reject a message whose `values` or `formats` is an array, whose `maxChars` is `null`, or whose `formats` holds an entry that is not a formatting context: an option of the wrong type, like `{ currency: 123 }`, or an option that belongs to the message, like `style`.

- [#2563](https://github.com/generaltranslation/gt/pull/2563) [`63b6748`](https://github.com/generaltranslation/gt/commit/63b6748a6031e2189db539af6600fae2443f98f9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Each package ships `config-schema.json`, the JSON Schema of a `gt.config.json` for a project that uses it: the gt CLI's keys and the package's own, and no others. Point `$schema` at it, as `gt init` does: `"$schema": "./node_modules/gt-next/config-schema.json"`.

- [#2871](https://github.com/generaltranslation/gt/pull/2871) [`99a2528`](https://github.com/generaltranslation/gt/commit/99a252831f2d315a60845c2093a9066dc6e6ff72) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Tidy the `<T>` props and the message type exports:

  - `<T>` no longer declares or reads the internal props `_locale`, `_enableI18n`, and `_renderPreparedT`; it always renders in the locale from context. The RSC `T` and `Tx` from `@generaltranslation/react-core/components-rsc` still take `_locale` and `_renderPreparedT`, and gt-next passes them there.
  - `gt-i18n` and the framework entries export the type of a `` part`...` `` value as `Part` instead of `Fragment`, which collided with React's `Fragment`.

- [#2633](https://github.com/generaltranslation/gt/pull/2633) [`e6ef0c0`](https://github.com/generaltranslation/gt/commit/e6ef0c0bd8b8d1203981866ac4fa715d0f3433c4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add a tagged `tx` for runtime translation: `` await tx`Hello, ${{ name }}!` `` or `` await tx({ context: 'button' })`Save` ``. It builds and hashes the message tree like `getGT()`, sends a missing translation for runtime translation and waits for it, then renders through the same path, so validation, fallbacks, and warnings match. It renders the source when i18n is disabled or the locale needs no translation. Like other runtime lookups, a failed request renders the source in production and throws in development. `gt-next/server` exports `tx` for the request locale, and `gt-node` exports `tx` for the current `withGT()` locale. Framework packages build it with `createTx()` from `gt-i18n/internal`, which also exports a `tx` bound to the condition store. Both entries also export `dyn()` for text known only at runtime, such as a database value: `` await tx`${dyn(greeting)}, ${{ name }}!` `` translates the greeting with the sentence in one request, while `name` stays a variable. `dyn()` also works inside `part` branches of `tx` messages; `gt`, `t`, and `msg` reject it at the type level because they render from the catalog.

### Patch Changes

- [#2815](https://github.com/generaltranslation/gt/pull/2815) [`346b23e`](https://github.com/generaltranslation/gt/commit/346b23eedf321946521c98a9e8e4c0eab50a0b27) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The web SDKs share credential resolution, request negotiation, browser cookies and Vite integration through `@generaltranslation/web`. `gtReact()` still exposes `GT_PROJECT_ID` to client code, and `GT_API_KEY` only while the dev server runs, and production browser code still drops an API key with a warning. Vite preview no longer receives development credentials.

  Each Vite dev server supplies its own `.env` credentials to the code it transforms without writing them to `process.env`. Server code that Vite leaves external needs explicit credentials or shell environment variables.

  Vite SSR builds using the framework plugin retain the build's `GT_PROJECT_ID` without embedding `GT_API_KEY`.

  For internal integrations, replace `gt-i18n/internal/request` with `@generaltranslation/web/server`. Move browser cookie reads and writes from `gt-i18n/internal/cookies` to `@generaltranslation/web/client`, and cookie names and `getCookieValue` to `@generaltranslation/web/cookies`. Application imports from the framework SDKs are unchanged.

- [#2590](https://github.com/generaltranslation/gt/pull/2590) [`cf7029c`](https://github.com/generaltranslation/gt/commit/cf7029cd9159768261517eea9d5a708640d383b8) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Move the dictionary (compat) internals to their own internal subpaths, `gt-i18n/internal/compat` and `@generaltranslation/react-core/compat`, so CommonJS builds of the native entries no longer load the dictionary runtime. `gt-i18n/internal` and `@generaltranslation/react-core/{pure,hooks,components}` no longer export it. No public API change.

- [#2892](https://github.com/generaltranslation/gt/pull/2892) [`5e95a50`](https://github.com/generaltranslation/gt/commit/5e95a5053824c896b3de50160a55dfb45237412b) Thanks [@guo-ai-guo](https://github.com/guo-ai-guo)! - `initializeGT()` takes effect when it runs again. gt-i18n kept the first configuration and translation cache it was given, so after a Vite dev server restart the server kept calling the `loadTranslations` of the closed module runner, and every non-default locale failed with `Vite module runner has been closed` until the process restarted.

  A second `initializeGT()` in `gt-svelte`, `gt-vue`, `gt-react`, `gt-react-native` or `gt-node` now replaces the configuration and the translation cache, and cached translations load again through the new loader. Call it once per module, not once per request. `gt-next` initializes itself on import and keeps its first initialization, as before.

  gt-i18n no longer logs when a second instance is set, and no longer reads the `_GENERALTRANSLATION_LOG_LEVEL` environment variable, which only gated that log.

- [#3026](https://github.com/generaltranslation/gt/pull/3026) [`8936615`](https://github.com/generaltranslation/gt/commit/893661524bc1143295b4e3b9f0dc71ead77a8a31) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `setI18nCache()` and `getI18nCache()` from `gt-i18n/internal` take and return an `I18nCache<Content>`, without a type parameter, since one cache holds content of every data format. gt-node's `initializeGT()` registers an `I18nCache<Content>` instead of an `I18nCache<string>`.

- [#3256](https://github.com/generaltranslation/gt/pull/3256) [`568b308`](https://github.com/generaltranslation/gt/commit/568b3082c06eabf60565a865bbaf1a43c86f493e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Move `parseAcceptLanguage` from `gt-i18n/internal` to `@generaltranslation/web/server` and update internal callers. `gt-next/middleware` no longer loads `gt-i18n/internal`, `generaltranslation/runtime` or `@generaltranslation/api`, which makes it about 40% smaller.

- [#3039](https://github.com/generaltranslation/gt/pull/3039) [`8335dab`](https://github.com/generaltranslation/gt/commit/8335dabbd1809e0be625bd17ab46224dc52e69c3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The API client for runtime translation is loaded by the first runtime translation request instead of with the app. A production browser never holds an API key, so it never sends one, and its app did not need the client, about 18 kB minified. A bundler that splits code, such as Vite, webpack or Turbopack, now writes the client to a chunk of its own, which an app on gt-react, gt-next or gt-tanstack-start no longer loads up front. Metro keeps it in the one bundle and runs it on first use. A server loads it on the first request that translates at runtime.

  A request without a project ID or an API key rejects before loading the runtime client.

- [#2570](https://github.com/generaltranslation/gt/pull/2570) [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Re-export `GTConfig` and `TranslationsLoader` directly from the `gt-node` entry, instead of through internal modules. No public API change.

- [#3186](https://github.com/generaltranslation/gt/pull/3186) [`02b8fa2`](https://github.com/generaltranslation/gt/commit/02b8fa29605da48fceb788ffd6e1ed900c66d7bc) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `withGT()` matches its locale against your configured locales once, when the scope starts, and every translation inside the scope reads that locale without matching it again. A custom `AsyncLocalStorage` passed to `AsyncConditionStore` (from `gt-node/internal`) must now hold a configured locale: its locale is returned as written.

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

- [#3332](https://github.com/generaltranslation/gt/pull/3332) [`20222d5`](https://github.com/generaltranslation/gt/commit/20222d5ca9e6f5a196fa17a1cdd9cb1e5264d808) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Clarify parameter, option and component prop descriptions and defaults in IntelliSense and the v12 SDK reference. Runtime behavior is unchanged.
- Updated dependencies [[`346b23e`](https://github.com/generaltranslation/gt/commit/346b23eedf321946521c98a9e8e4c0eab50a0b27), [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07), [`568b308`](https://github.com/generaltranslation/gt/commit/568b3082c06eabf60565a865bbaf1a43c86f493e), [`8525f79`](https://github.com/generaltranslation/gt/commit/8525f79a1cced1f57ab7a1e6e383d56a9f1f96df), [`0a1d1aa`](https://github.com/generaltranslation/gt/commit/0a1d1aa169049e6e5a5f08a7fd9ce6476df239b4), [`8de189a`](https://github.com/generaltranslation/gt/commit/8de189a8b4f4cc54af63fb412ef26b39deb389d7), [`96f428a`](https://github.com/generaltranslation/gt/commit/96f428a194a915560cef68d1d25169e061e87372), [`96f428a`](https://github.com/generaltranslation/gt/commit/96f428a194a915560cef68d1d25169e061e87372), [`22b6915`](https://github.com/generaltranslation/gt/commit/22b6915da8334ed93e0c53d5ebc5b11906de33df), [`be8f9b0`](https://github.com/generaltranslation/gt/commit/be8f9b053c2c41248d59ce0057d6549c0345c104), [`cf7029c`](https://github.com/generaltranslation/gt/commit/cf7029cd9159768261517eea9d5a708640d383b8), [`8954422`](https://github.com/generaltranslation/gt/commit/8954422d08e79e40fa71856c2d8b6f75375c85c6), [`f3ed76d`](https://github.com/generaltranslation/gt/commit/f3ed76d6ea74c1f17f00d18076d8987de9801270), [`fe4db82`](https://github.com/generaltranslation/gt/commit/fe4db8263a53990c0645a54034a789a945443812), [`2e3cb1c`](https://github.com/generaltranslation/gt/commit/2e3cb1c61fb9c697fbf7b7a5dbfc27182666c9f2), [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`2c3f4f6`](https://github.com/generaltranslation/gt/commit/2c3f4f63d93b5427ee39c007f12add558597ffd5), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`63b6748`](https://github.com/generaltranslation/gt/commit/63b6748a6031e2189db539af6600fae2443f98f9), [`ea429a2`](https://github.com/generaltranslation/gt/commit/ea429a2735d3bc7364db9254b8efc4bd1f2cf1c5), [`8f82244`](https://github.com/generaltranslation/gt/commit/8f822443ec1e91fa3fddde0e9ddca92178a13ecf), [`da7213c`](https://github.com/generaltranslation/gt/commit/da7213ce0275762885384baff6074a77c1cb8d5d), [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b), [`4b6ea22`](https://github.com/generaltranslation/gt/commit/4b6ea2280aa54d1b9008c71eed664ab1bcead635), [`da7af80`](https://github.com/generaltranslation/gt/commit/da7af805d46b3f7085b1dd3c3f1fd1783db4df3c), [`fa6bee9`](https://github.com/generaltranslation/gt/commit/fa6bee9f4b5015e4f6d354b8edfb84d6f4ec1006), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`fcf06f1`](https://github.com/generaltranslation/gt/commit/fcf06f1fa1ca79e5e28b464fa1824dee124b701d), [`e43db74`](https://github.com/generaltranslation/gt/commit/e43db745b64eb982709ac7a72ca8199e53a9211f), [`3a8cb11`](https://github.com/generaltranslation/gt/commit/3a8cb11ae99ae5d1e4deed499e5c556aecf7461b), [`2c3f4f6`](https://github.com/generaltranslation/gt/commit/2c3f4f63d93b5427ee39c007f12add558597ffd5), [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf), [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67), [`6482d96`](https://github.com/generaltranslation/gt/commit/6482d96c2911ccc3764ea3139eca278b34a5fe7a), [`016ace7`](https://github.com/generaltranslation/gt/commit/016ace732fbb4cabea73d29525fb7033890be719), [`bb107a8`](https://github.com/generaltranslation/gt/commit/bb107a80392a877076b96baed72cb14184b39a54), [`90042b1`](https://github.com/generaltranslation/gt/commit/90042b1fd35a046fe144d31f4f526682a51a3470), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`3832c15`](https://github.com/generaltranslation/gt/commit/3832c1538258281f066cc35a1851f897525d80a5), [`da7213c`](https://github.com/generaltranslation/gt/commit/da7213ce0275762885384baff6074a77c1cb8d5d), [`cdee423`](https://github.com/generaltranslation/gt/commit/cdee4235e61fa8e4ca35ab8ee002a634a2a30b9e), [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f), [`6440bd1`](https://github.com/generaltranslation/gt/commit/6440bd10bada166a09960c515615009b4705bc21), [`5e95a50`](https://github.com/generaltranslation/gt/commit/5e95a5053824c896b3de50160a55dfb45237412b), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`5ccf4ef`](https://github.com/generaltranslation/gt/commit/5ccf4ef589432942728b68bd1884021931eeb723), [`cc73381`](https://github.com/generaltranslation/gt/commit/cc73381cc669133956a183e776a14d4beaaa3920), [`f88a4dc`](https://github.com/generaltranslation/gt/commit/f88a4dcaa0e97ab9f0da9ad7f87e8c66026d5bce), [`8936615`](https://github.com/generaltranslation/gt/commit/893661524bc1143295b4e3b9f0dc71ead77a8a31), [`cf7029c`](https://github.com/generaltranslation/gt/commit/cf7029cd9159768261517eea9d5a708640d383b8), [`d0e7543`](https://github.com/generaltranslation/gt/commit/d0e7543267e575f7e7e55e832c39ffe0350441aa), [`85eab51`](https://github.com/generaltranslation/gt/commit/85eab51866b70b107690dff7b50af9a2d887dee5), [`fd203cc`](https://github.com/generaltranslation/gt/commit/fd203cc20588a090d997fd6ccca43b36a4dfc99c), [`1c1fd0a`](https://github.com/generaltranslation/gt/commit/1c1fd0a5979a88184d3c096eb2f1b64a94b7f6a9), [`a8c5d19`](https://github.com/generaltranslation/gt/commit/a8c5d197830afb5715f5502af44e5b947575404c), [`cdee423`](https://github.com/generaltranslation/gt/commit/cdee4235e61fa8e4ca35ab8ee002a634a2a30b9e), [`c5273e3`](https://github.com/generaltranslation/gt/commit/c5273e3ee4de5ea9162201d7e53620929c82de83), [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b), [`568b308`](https://github.com/generaltranslation/gt/commit/568b3082c06eabf60565a865bbaf1a43c86f493e), [`22a0875`](https://github.com/generaltranslation/gt/commit/22a0875cb42410697b7f252c86a2762a793e70dc), [`8335dab`](https://github.com/generaltranslation/gt/commit/8335dabbd1809e0be625bd17ab46224dc52e69c3), [`63b6748`](https://github.com/generaltranslation/gt/commit/63b6748a6031e2189db539af6600fae2443f98f9), [`8936615`](https://github.com/generaltranslation/gt/commit/893661524bc1143295b4e3b9f0dc71ead77a8a31), [`da7213c`](https://github.com/generaltranslation/gt/commit/da7213ce0275762885384baff6074a77c1cb8d5d), [`8936615`](https://github.com/generaltranslation/gt/commit/893661524bc1143295b4e3b9f0dc71ead77a8a31), [`99eb3e9`](https://github.com/generaltranslation/gt/commit/99eb3e9561772d1b05b0461c6c902475ed345eb4), [`fcc6f14`](https://github.com/generaltranslation/gt/commit/fcc6f14a7ea72c7825c01d0aa553ec1e68d8bb54), [`13dae8a`](https://github.com/generaltranslation/gt/commit/13dae8a080865f0f5527bc9a0dd7ba5245733184), [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f), [`7bcbcc0`](https://github.com/generaltranslation/gt/commit/7bcbcc0503f103582fc2a07898a126d8ca46a3bb), [`d170ec4`](https://github.com/generaltranslation/gt/commit/d170ec4403a962ef5b4b816e3393a7c5a17b4dfc), [`02b8fa2`](https://github.com/generaltranslation/gt/commit/02b8fa29605da48fceb788ffd6e1ed900c66d7bc), [`1c369b6`](https://github.com/generaltranslation/gt/commit/1c369b61be4c4f3e634a0b40f94e51d6b0cd6f05), [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf), [`550e8ca`](https://github.com/generaltranslation/gt/commit/550e8caf7e83ee81103a229f8f2992193866b7bd), [`550e8ca`](https://github.com/generaltranslation/gt/commit/550e8caf7e83ee81103a229f8f2992193866b7bd), [`3bedb87`](https://github.com/generaltranslation/gt/commit/3bedb8730bfe6607c80b10d26f5aba1c65295ccc), [`25de010`](https://github.com/generaltranslation/gt/commit/25de010f11444b51953d21d56ded5031b59344aa), [`3c013b5`](https://github.com/generaltranslation/gt/commit/3c013b5bb8f572a4014df12bd78dba243b24099b), [`12b611f`](https://github.com/generaltranslation/gt/commit/12b611f4467ffd13c4749a038c5ae967f5b534c1), [`726168a`](https://github.com/generaltranslation/gt/commit/726168a36d149b60dccb3c84d59cda64c8413460), [`67eeb1d`](https://github.com/generaltranslation/gt/commit/67eeb1d720d272e5b138d1c45f815ce24f8e1f45), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279), [`5cb51b4`](https://github.com/generaltranslation/gt/commit/5cb51b453238dae971e85b5437ab63902fffddf6), [`c0f8d3d`](https://github.com/generaltranslation/gt/commit/c0f8d3db3f41915ab1cf677537fe2776f9cbaf84), [`b078069`](https://github.com/generaltranslation/gt/commit/b0780694a444ac3c8a08b91ad7753758c3e79e05), [`f612925`](https://github.com/generaltranslation/gt/commit/f612925b2a2684603e8be19f920e4781a769ec68), [`a191c9a`](https://github.com/generaltranslation/gt/commit/a191c9a9793f4f402b23bc3be4920af8c734f6d1), [`ada6894`](https://github.com/generaltranslation/gt/commit/ada6894744c2c8b32bb2866bc2cf80aaca035626), [`886232a`](https://github.com/generaltranslation/gt/commit/886232a680c8d384ff4c293743080e3c31c996aa), [`7d49a34`](https://github.com/generaltranslation/gt/commit/7d49a344ba71f5a3e58db4b1e2bc93342a0f850d), [`fe4122c`](https://github.com/generaltranslation/gt/commit/fe4122c428c7e279ba5efd3e27b1cc0d521693ca), [`b6ff9c3`](https://github.com/generaltranslation/gt/commit/b6ff9c341902333f14652b3964e7af42e3b21d93), [`b05e6d7`](https://github.com/generaltranslation/gt/commit/b05e6d7133ad445d1a484fe8fe7557d67cdb7d49), [`4353e1b`](https://github.com/generaltranslation/gt/commit/4353e1bad3268f50b750a6226f595cf44106da31), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279), [`cfc18b7`](https://github.com/generaltranslation/gt/commit/cfc18b7a75901e621d609f93426ddb5eb55d5545), [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67), [`7d841de`](https://github.com/generaltranslation/gt/commit/7d841de0fa7887c536ebcabad1142316aa35a0e7), [`85454c2`](https://github.com/generaltranslation/gt/commit/85454c2fdd6cf64da718bbd0a340df729410dc23), [`c8e2b0b`](https://github.com/generaltranslation/gt/commit/c8e2b0baecfcbd450eaa4930af9c1f41c4173d52), [`acb0627`](https://github.com/generaltranslation/gt/commit/acb062706f35378e184a1b142615a356e7f1c5d5), [`0f56da8`](https://github.com/generaltranslation/gt/commit/0f56da8ce40caf08de1fda870a250f665da0045f), [`d666481`](https://github.com/generaltranslation/gt/commit/d666481034f5b2a359293bf03ff5a82e62fda904), [`464490d`](https://github.com/generaltranslation/gt/commit/464490d52bf7d7e0160e750928efded964656dde), [`5854cdd`](https://github.com/generaltranslation/gt/commit/5854cdd5cbf22c919d6b6486cd44e2ed6c158130), [`5854cdd`](https://github.com/generaltranslation/gt/commit/5854cdd5cbf22c919d6b6486cd44e2ed6c158130), [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f), [`1028161`](https://github.com/generaltranslation/gt/commit/10281611f27d6a4a99a6368ae9d3592d43a7e8ca), [`e70da5f`](https://github.com/generaltranslation/gt/commit/e70da5fc7443ab89cf3d2f10151b090725af31bc), [`9c0ad37`](https://github.com/generaltranslation/gt/commit/9c0ad378c2d91a285b89aa975ef7328357430964), [`1a5e9ae`](https://github.com/generaltranslation/gt/commit/1a5e9ae91f560ed2507cdbcf12a7c639fda4568f), [`e29f6f9`](https://github.com/generaltranslation/gt/commit/e29f6f991145fb02691ecdd98514844f131e212c), [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07), [`20222d5`](https://github.com/generaltranslation/gt/commit/20222d5ca9e6f5a196fa17a1cdd9cb1e5264d808), [`1a8e58d`](https://github.com/generaltranslation/gt/commit/1a8e58d5dbbe130294ef9f3facfe06748fd0b68e), [`8e0bda7`](https://github.com/generaltranslation/gt/commit/8e0bda7d6ef2c3851c859fec6a8f0f1e28c752d4), [`002f579`](https://github.com/generaltranslation/gt/commit/002f579af9bdd0585d27a7aaa43eb0a72d253843), [`d933cfb`](https://github.com/generaltranslation/gt/commit/d933cfb58cdd949f6cee0ac7f47317b627610209), [`a8cafdf`](https://github.com/generaltranslation/gt/commit/a8cafdf44d53fb67eb071b044196977f74657146), [`1754055`](https://github.com/generaltranslation/gt/commit/17540550bcc88a0c8fd563085ca35350da8728c0), [`cf23e00`](https://github.com/generaltranslation/gt/commit/cf23e0084160dbe3a98f0f7dc91b0224b8a5dc08), [`040ea63`](https://github.com/generaltranslation/gt/commit/040ea63fbf42e33e5a51611af8aa32b2bc4f025c), [`99a2528`](https://github.com/generaltranslation/gt/commit/99a252831f2d315a60845c2093a9066dc6e6ff72), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279), [`28a2e47`](https://github.com/generaltranslation/gt/commit/28a2e4762f6636f93f75cd88c5fd07e37dcc3e05), [`e6ef0c0`](https://github.com/generaltranslation/gt/commit/e6ef0c0bd8b8d1203981866ac4fa715d0f3433c4)]:
  - @generaltranslation/web@12.0.0
  - gt-i18n@12.0.0
  - generaltranslation@12.0.0

## 12.0.0-samsara.23

### Patch Changes

- generaltranslation@12.0.0-samsara.23
  - gt-i18n@12.0.0-samsara.23

## 12.0.0-samsara.22

### Patch Changes

- 20222d5: Clarify parameter, option and component prop descriptions and defaults in IntelliSense and the v12 SDK reference. Runtime behavior is unchanged.
- Updated dependencies [20222d5]
  - generaltranslation@12.0.0-samsara.22
  - gt-i18n@12.0.0-samsara.22

## 12.0.0-samsara.21

### Patch Changes

- generaltranslation@12.0.0-samsara.21
  - gt-i18n@12.0.0-samsara.21

## 12.0.0-samsara.20

### Patch Changes

- generaltranslation@12.0.0-samsara.20
  - gt-i18n@12.0.0-samsara.20

## 12.0.0-samsara.19

### Patch Changes

- Updated dependencies [be8f9b0]
- Updated dependencies [d666481]
  - gt-i18n@12.0.0-samsara.19
  - generaltranslation@12.0.0-samsara.19

## 12.0.0-samsara.18

### Patch Changes

- Updated dependencies [8525f79]
  - generaltranslation@12.0.0-samsara.18
  - gt-i18n@12.0.0-samsara.18

## 12.0.0-samsara.17

### Major Changes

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

- 568b308: Move `parseAcceptLanguage` from `gt-i18n/internal` to `gt-i18n/internal/request` and update internal callers. `gt-next/middleware` no longer loads `gt-i18n/internal`, `generaltranslation/runtime` or `@generaltranslation/api`, which makes it about 40% smaller.
- 02b8fa2: `withGT()` matches its locale against your configured locales once, when the scope starts, and every translation inside the scope reads that locale without matching it again. A custom `AsyncLocalStorage` passed to `AsyncConditionStore` (from `gt-node/internal`) must now hold a configured locale: its locale is returned as written.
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

- Updated dependencies [03cd970]
- Updated dependencies [568b308]
- Updated dependencies [0a1d1aa]
- Updated dependencies [8de189a]
- Updated dependencies [fe4db82]
- Updated dependencies [2e3cb1c]
- Updated dependencies [6482d96]
- Updated dependencies [fd203cc]
- Updated dependencies [568b308]
- Updated dependencies [7bcbcc0]
- Updated dependencies [02b8fa2]
- Updated dependencies [1c369b6]
- Updated dependencies [67eeb1d]
- Updated dependencies [f612925]
- Updated dependencies [b6ff9c3]
- Updated dependencies [4353e1b]
- Updated dependencies [cfc18b7]
- Updated dependencies [5854cdd]
- Updated dependencies [5854cdd]
- Updated dependencies [1028161]
- Updated dependencies [9c0ad37]
- Updated dependencies [03cd970]
- Updated dependencies [d933cfb]
- Updated dependencies [a8cafdf]
- Updated dependencies [1754055]
  - generaltranslation@12.0.0-samsara.17
  - gt-i18n@12.0.0-samsara.17

## 2.0.0-samsara.15

### Patch Changes

- Updated dependencies [8954422]
- Updated dependencies [d0e7543]
  - generaltranslation@10.0.0-samsara.14
  - gt-i18n@2.0.0-samsara.15

## 2.0.0-samsara.14

### Minor Changes

- 1c1fd0a: `isMsg` is exported from `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next`, `gt-tanstack-start` and `gt-node`, and from the `/testing` entries of `gt-react` and `gt-react-native`. It is the check `m()` uses to accept a `Msg`, so a `Msg` that arrives as JSON, from storage or across a schema can be validated before rendering: `isMsg(JSON.parse(body))`. It checks structure only, not that the value came from `msg()` or that `m()` can render its values with its formats. It checks the name and type of each formatting option, not its value: `{ hourCycle: 'h13' }` passes, and Intl rejects it with a `RangeError` when `m()` renders the message. The `Msg` type says the same: each option in `formats` is typed as a string, number or boolean, not as one of the values Intl allows. `msg('Save')` returns a string, which is not a `Msg`; to accept anything `msg()` returns, check `typeof value === 'string' || isMsg(value)`. `isMsg` and `m()` now also reject a message whose `values` or `formats` is an array, whose `maxChars` is `null`, or whose `formats` holds an entry that is not a formatting context: an option of the wrong type, like `{ currency: 123 }`, or an option that belongs to the message, like `style`.

### Patch Changes

- Updated dependencies [1c1fd0a]
- Updated dependencies [c5273e3]
- Updated dependencies [22a0875]
- Updated dependencies [12b611f]
- Updated dependencies [acb0627]
- Updated dependencies [8e0bda7]
  - gt-i18n@2.0.0-samsara.14
  - generaltranslation@10.0.0-samsara.13

## 2.0.0-samsara.13

### Patch Changes

- Updated dependencies [99eb3e9]
- Updated dependencies [d170ec4]
- Updated dependencies [0f56da8]
  - gt-i18n@2.0.0-samsara.13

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

### Patch Changes

- 8936615: `setI18nCache()` and `getI18nCache()` from `gt-i18n/internal` take and return an `I18nCache<Content>`, without a type parameter, since one cache holds content of every data format. gt-node's `initializeGT()` registers an `I18nCache<Content>` instead of an `I18nCache<string>`.
- 8335dab: The API client for runtime translation is loaded by the first runtime translation request instead of with the app. A production browser never holds an API key, so it never sends one, and its app did not need the client, about 18 kB minified. A bundler that splits code, such as Vite, webpack or Turbopack, now writes the client to a chunk of its own, which an app on gt-react, gt-next or gt-tanstack-start no longer loads up front. Metro keeps it in the one bundle and runs it on first use. A server loads it on the first request that translates at runtime.

  `I18nConfig.getTranslationRuntime()` in `gt-i18n/internal` returns a promise: `getI18nConfig().getTranslationRuntime()` → `await getI18nConfig().getTranslationRuntime()`. Without a projectId or an API key it rejects where it used to throw.

- Updated dependencies [8f82244]
- Updated dependencies [da7213c]
- Updated dependencies [fa6bee9]
- Updated dependencies [fcf06f1]
- Updated dependencies [e43db74]
- Updated dependencies [3a8cb11]
- Updated dependencies [a43f5a2]
- Updated dependencies [90042b1]
- Updated dependencies [da7213c]
- Updated dependencies [8936615]
- Updated dependencies [a8c5d19]
- Updated dependencies [8335dab]
- Updated dependencies [8936615]
- Updated dependencies [da7213c]
- Updated dependencies [8936615]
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
  - gt-i18n@2.0.0-samsara.12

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

- Updated dependencies [fcc6f14]
- Updated dependencies [3bedb87]
- Updated dependencies [7d841de]
- Updated dependencies [c8e2b0b]
- Updated dependencies [e70da5f]
  - gt-i18n@2.0.0-samsara.11
  - generaltranslation@10.0.0-samsara.11

## 2.0.0-samsara.10

### Minor Changes

- 99a2528: Tidy the `<T>` props and the `/unstable` type exports:
  - `<T>` no longer declares or reads the internal props `_locale`, `_enableI18n`, and `_renderPreparedT`; it always renders in the locale from context. The RSC `T` and `Tx` from `@generaltranslation/react-core/components-rsc` still take them, and gt-next passes them there.
  - `gt-i18n/unstable` and the framework `/unstable` entries export the type of a `` part`...` `` value as `Part` instead of `Fragment`, which collided with React's `Fragment`.

### Patch Changes

- 5e95a50: `initializeGT()` takes effect when it runs again. gt-i18n kept the first configuration and translation cache it was given, so after a Vite dev server restart the server kept calling the `loadTranslations` of the closed module runner, and every non-default locale failed with `Vite module runner has been closed` until the process restarted.

  A second `initializeGT()` in `gt-svelte`, `gt-react`, `gt-react-native` or `gt-node` now replaces the configuration and the translation cache, and cached translations load again through the new loader. Call it once per module, not once per request. `gt-next` initializes itself on import and keeps its first initialization, as before.

  gt-i18n no longer logs when a second instance is set, and no longer reads the `_GENERALTRANSLATION_LOG_LEVEL` environment variable, which only gated that log.

- Updated dependencies [2c3f4f6]
- Updated dependencies [2c3f4f6]
- Updated dependencies [cdee423]
- Updated dependencies [5e95a50]
- Updated dependencies [cdee423]
- Updated dependencies [550e8ca]
- Updated dependencies [550e8ca]
- Updated dependencies [5cb51b4]
- Updated dependencies [c0f8d3d]
- Updated dependencies [b078069]
- Updated dependencies [7d49a34]
- Updated dependencies [99a2528]
- Updated dependencies [28a2e47]
  - generaltranslation@10.0.0-samsara.10
  - gt-i18n@2.0.0-samsara.10

## 2.0.0-samsara.9

### Major Changes

- 016ace7: Remove the `devApiKey` option. One `apiKey` now covers both uses: in development it enables hot reload translation, and in production it lets server code translate at runtime. Pass your key as `apiKey` wherever you passed `devApiKey`, for example `initializeGT({ apiKey })` in gt-node.

  gt-react ignores an `apiKey` that reaches production browser code and logs a warning, because anyone can read a key from a browser bundle. Translate at runtime on your server instead.

- cf7029c: Move the dictionary (key-based) API to `gt-node/compat`. `getTranslations()` and `TFunctionType` leave the `gt-node` root, and `initializeGT()` (`InitializeGTParams`) no longer accepts `dictionary` or `loadDictionary`. Call `initializeGT()`, then `initializeGTDictionary({ dictionary, loadDictionary })` from `gt-node/compat`, which also exports the `Dictionary*` types.

  Migration:

  | Before                                                          | After                                                                                                                                                                                |
  | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
  | `import { getTranslations, type TFunctionType } from 'gt-node'` | `import { getTranslations, type TFunctionType } from 'gt-node/compat'`                                                                                                               |
  | `initializeGT({ …, dictionary, loadDictionary })` (gt-node)     | `initializeGT({ … })`, then `initializeGTDictionary({ dictionary, loadDictionary, cacheExpiryTime })` from `gt-node/compat`, with the `cacheExpiryTime` you pass to `initializeGT()` |

- 13dae8a: Pick up the backward-compatibility removals from generaltranslation and gt-i18n:
  - The re-exported `GTConfig` drops `devApiKey`, `files.gt.includeSourceCodeContext` (use `files.gt.parsingFlags.includeSourceCodeContext`), and `parsingFlags.legacyGtReactImportSource`.
  - `runtimeTranslation.metadata` accepts only `sourceLocale` and `modelProvider`.
  - `runtimeTranslation.timeout: 0` is a zero timeout; omit `timeout` for the default.
  - `RuntimeTranslationOptions` drops the deprecated `$_source`.
  - `initializeGT()` still reads `GT_PROJECT_ID` and `GT_API_KEY`.

- 943c094: `gt-node/types` is removed. Import its types from `gt-node`, except `TFunctionType`, which moved to `gt-node/compat` (see the dictionary API changeset).

  `gt-node/internal` no longer re-exports `getI18nCache`, `setI18nCache` and `I18nCache`. Import them from `gt-i18n/internal`.

- 1a5e9ae: `GT_PROJECT_ID` and `GT_API_KEY` are read once, when GT is initialized, and never after. Each option wins over its variable, and an empty string counts as unset.
  - gt-i18n no longer reads `GT_API_KEY` when a runtime translation is requested. A variable set after initialization is not picked up: load your `.env` file before you call `initializeGT()`, or pass `apiKey`.
  - gt-node: `initializeGT()` reads both variables when it is called.
  - gt-payload: `gtPlugin()` reads both variables when it is called, not when the first translation runs. An empty-string `apiKey` or `projectId` option now falls back to the variable. A missing key still fails the run that needs it, not the Payload config.
  - gt-react: `initializeGT()` from the `react-server` entry reads both variables, like the server and client entries. Before, it read neither.
  - gt-next: a `projectId` in `gt.config.json` or `withGTConfig()` props now reaches the runtime, where it is used before `GT_PROJECT_ID`, as in every other package. Before, production read only `GT_PROJECT_ID`, so a project ID set only in `gt.config.json` loaded no translations. `withGTConfig()` accepts `projectId` again, and throws when the configured project ID and `GT_PROJECT_ID` differ. A project ID set only through `GT_PROJECT_ID` is not built into the app, so each deployment still reads its own. The API key is still read only from `GT_API_KEY`.
  - The CLI behaves as before.

### Minor Changes

- 63b6748: Each package ships `config-schema.json`, the JSON Schema of a `gt.config.json` for a project that uses it: the gt CLI's keys and the package's own, and no others. Point `$schema` at it, as `gt init` does: `"$schema": "./node_modules/gt-next/config-schema.json"`.

### Patch Changes

- cf7029c: Move the dictionary (compat) internals to their own internal subpaths, `gt-i18n/internal/compat` and `@generaltranslation/react-core/compat`, so CommonJS builds of the native entries no longer load the dictionary runtime. `gt-i18n/internal` and `@generaltranslation/react-core/{pure,hooks,components}` no longer export it. No public API change.
- 82999f0: Re-export `derive`, `declareVar`, and `decodeVars` from `generaltranslation`, and `GTConfig` and `TranslationsLoader` directly from the `gt-node` entry, instead of through internal modules. No public API change.
- Updated dependencies [96f428a]
- Updated dependencies [96f428a]
- Updated dependencies [cf7029c]
- Updated dependencies [2d7f9bd]
- Updated dependencies [ba09ee2]
- Updated dependencies [ba09ee2]
- Updated dependencies [63b6748]
- Updated dependencies [ea429a2]
- Updated dependencies [82999f0]
- Updated dependencies [ba09ee2]
- Updated dependencies [ba09ee2]
- Updated dependencies [943c094]
- Updated dependencies [016ace7]
- Updated dependencies [3832c15]
- Updated dependencies [2d7f9bd]
- Updated dependencies [cf7029c]
- Updated dependencies [82999f0]
- Updated dependencies [63b6748]
- Updated dependencies [13dae8a]
- Updated dependencies [2d7f9bd]
- Updated dependencies [943c094]
- Updated dependencies [a191c9a]
- Updated dependencies [2d7f9bd]
- Updated dependencies [1a5e9ae]
- Updated dependencies [e29f6f9]
  - generaltranslation@10.0.0-samsara.9
  - gt-i18n@2.0.0-samsara.9

## 2.0.0-samsara.8

### Patch Changes

- generaltranslation@10.0.0-samsara.8
- gt-i18n@2.0.0-samsara.8

## 2.0.0-samsara.7

### Patch Changes

- Updated dependencies [27c26cd]
  - gt-i18n@2.0.0-samsara.7
  - generaltranslation@10.0.0-samsara.7

## 2.0.0-samsara.6

### Patch Changes

- Updated dependencies [6440bd1]
- Updated dependencies [f88a4dc]
- Updated dependencies [ada6894]
  - generaltranslation@10.0.0-samsara.6
  - gt-i18n@2.0.0-samsara.6

## 2.0.0-samsara.5

### Patch Changes

- Updated dependencies [886232a]
  - generaltranslation@10.0.0-samsara.5
  - gt-i18n@2.0.0-samsara.5

## 2.0.0-samsara.4

### Minor Changes

- 7ef8d91: In the `/unstable` entries, `number()`, `date()` and the new `time()` split their options. Message options (`style`, `unit`, date and time fields) are part of the message and must be one literal. `date()` and `time()` name their style `style`, as `number()` does: `date({ due }, { style: 'medium' })` and `time({ start }, { style: 'short' })`, not Intl's `dateStyle` and `timeStyle`. Formatting context, such as `currency` or `timeZone`, may be any value and never changes the message's hash, so `currency: order.currency` is translated once; a `Msg` carries it in `formats`, which is `{}` when there is none. A `timeZone` in `gt.config.json`, `initializeGT()` or `withGTConfig()` sets the default time zone of every date and time formatted without one, in a message or in `<DateTime>`; the `GT` class takes the same `timeZone`. A message without placeholders is one string tree, so its hash changes once.

### Patch Changes

- Updated dependencies [7ef8d91]
- Updated dependencies [7ef8d91]
- Updated dependencies [3c013b5]
  - generaltranslation@10.0.0-samsara.4
  - gt-i18n@2.0.0-samsara.4

## 2.0.0-samsara.3

### Patch Changes

- Updated dependencies [cf23e00]
  - generaltranslation@10.0.0-samsara.3
  - gt-i18n@2.0.0-samsara.3

## 2.0.0-samsara.2

### Patch Changes

- generaltranslation@10.0.0-samsara.2
- gt-i18n@2.0.0-samsara.2

## 2.0.0-samsara.1

### Major Changes

- b32ce03: Next.js and gt-node read credentials only from `GT_PROJECT_ID` and `GT_API_KEY`. In development, `GT_API_KEY` is also the hot-reload key.
  - gt-next no longer reads `NEXT_PUBLIC_GT_PROJECT_ID` or `NEXT_PUBLIC_GT_DEV_API_KEY`. Rename them to `GT_PROJECT_ID` and `GT_API_KEY`, or rerun `npx gt init`.
  - gt-node no longer reads `GT_DEV_API_KEY`. Rename it to `GT_API_KEY`. Passing `devApiKey` to `initializeGT()` still works.
  - `gt init` saves `GT_PROJECT_ID` and `GT_API_KEY` for every framework without a client env prefix, and no longer accepts a `NEXT_PUBLIC_GT_DEV_API_KEY` or `NEXT_PUBLIC_GT_PROJECT_ID` as existing Next.js credentials. Frameworks with a client env prefix, such as Vite, still use `<PREFIX>GT_DEV_API_KEY` for now.

### Minor Changes

- c5275b4: Add experimental opt-in `/unstable` entries for tagged-template message trees from `gt-i18n/unstable`. Each entry exports the `plural`, `selectordinal`, `select`, `number`, `date`, `part`, and `derive` helpers, `n` for the plural count, and the `GT`, `GTOptions`, `Placeholder`, and `Fragment` types. The `t` tag is only for client-rendered (SPA) apps, so only `gt-react/unstable` and `@generaltranslation/react-core/unstable` export it; server-rendered apps use `useGT()` in components and `getGT()` on the server. Root entries are unchanged. `/unstable` entries may change in any minor release and are not covered by semver.
  - `@generaltranslation/react-core/unstable`: `useGT()` returns a GT bound to the render locale. It reads translations like the legacy `useGT()`: the provider's translations, then the translation cache, and in dev hot reload it sends misses for runtime translation and re-renders when they arrive. `t` works only in client-rendered (SPA) apps, where module-level calls work too; in a server-rendered app every call throws in development and renders the source with an error in production. Messages render untranslated when i18n is disabled or the requested locale needs no translation.
  - `gt-react/unstable` and `gt-react-native/unstable`: the react-core client surface, without `t` in React Native. `gt-react/unstable` resolves to an RSC variant under `react-server`, where `useGT()` waits for the request locale's translations and `t` is not exported.
  - `gt-next/unstable` resolves under the same conditions as `gt-next` and exports `useGT()` instead of `t`. `gt-next/unstable/server` exports an async `getGT()` for the request locale.
  - `gt-tanstack-start/unstable` adds an async `getGT()` bound to the request on the server and to the browser locale in the browser. It exports no `t`, since TanStack Start renders on the server.
  - `gt-node/unstable`: an async `getGT()` for the current `withGT()` locale.

- 5ccf4ef: Add deferred messages to the `/unstable` entries. Each entry exports `msg`, `mFallback` and the `M` and `Msg` types from `gt-i18n/unstable`, plus an `m` beside each `GT`: `useMessages()` wherever `useGT()` is exported (react-core, gt-react, gt-react-native, gt-next and gt-tanstack-start, with the gt-react and gt-next RSC variants waiting for the request locale's translations), and an async `getMessages()` wherever `getGT()` is (`gt-next/unstable/server`, `gt-node/unstable` and `gt-tanstack-start/unstable`). ``m(msg`...`)`` renders the message in the bound locale like `useGT()` and `getGT()` do.
- e6ef0c0: Add an experimental tagged `tx` to `/unstable` entries for runtime translation: `` await tx`Hello, ${{ name }}!` `` or `` await tx({ context: 'button' })`Save` ``. It builds and hashes the message tree like `getGT()`, sends a missing translation for runtime translation and waits for it, then renders through the same path, so validation, fallbacks, and warnings match. It renders the source when i18n is disabled or the locale needs no translation. Like other runtime lookups, a failed request renders the source in production and throws in development. `gt-next/unstable/server` exports `tx` for the request locale, and `gt-node/unstable` exports `tx` for the current `withGT()` locale. Framework packages build it with `createTx()` from `gt-i18n/unstable/internal`, which also exports a `tx` bound to the condition store. Both entries also export `dyn()` for text known only at runtime, such as a database value: `` await tx`${dyn(greeting)}, ${{ name }}!` `` translates the greeting with the sentence in one request, while `name` stays a variable. `dyn()` also works inside `part` branches of `tx` messages; `gt`, `t`, and `msg` reject it at the type level because they render from the catalog. The plain `tx(string)` on root entries is unchanged.

### Patch Changes

- Updated dependencies [22b6915]
- Updated dependencies [f3ed76d]
- Updated dependencies [4b6ea22]
- Updated dependencies [5ccf4ef]
- Updated dependencies [cc73381]
- Updated dependencies [726168a]
- Updated dependencies [040ea63]
- Updated dependencies [e6ef0c0]
  - generaltranslation@10.0.0-samsara.1
  - gt-i18n@2.0.0-samsara.1

## 2.0.0-samsara.0

### Major Changes

- bb107a8: Remove `typesVersions`. Subpath types such as `gt-next/server` now resolve only through `exports`, which needs `moduleResolution` `bundler` (TypeScript 5.0+) or `node16`/`nodenext` (TypeScript 4.7+). `moduleResolution` `node` (node10) is no longer supported, including its implicit use with `module: commonjs` in TypeScript 5.9 and earlier and in create-next-app projects from Next.js 13.4.10 and earlier.

### Patch Changes

- Updated dependencies [da7af80]
- Updated dependencies [bb107a8]
- Updated dependencies [85eab51]
- Updated dependencies [002f579]
  - generaltranslation@10.0.0-samsara.0
  - gt-i18n@2.0.0-samsara.0

## 1.0.48

### Patch Changes

- [#3142](https://github.com/generaltranslation/gt/pull/3142) [`1629092`](https://github.com/generaltranslation/gt/commit/16290925bb73460be5c05cfb5a7ba79d9b6eb60f) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Republish packages whose previous versions failed to publish

- Updated dependencies []:
  - generaltranslation@9.5.15
  - gt-i18n@1.0.47

## 1.0.47

### Patch Changes

- Updated dependencies [[`a812817`](https://github.com/generaltranslation/gt/commit/a81281746b2624c95c685a40bfc0ec0297f2b0b7), [`b7547d9`](https://github.com/generaltranslation/gt/commit/b7547d9b175143c0431fa575022d390827cb46db)]:
  - gt-i18n@1.0.46
  - generaltranslation@9.5.14

## 1.0.46

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.13
  - gt-i18n@1.0.45

## 1.0.45

### Patch Changes

- Updated dependencies [[`25a88c9`](https://github.com/generaltranslation/gt/commit/25a88c9ffd6c8b6c68adc871e8b572ce590c0d9c)]:
  - gt-i18n@1.0.44

## 1.0.44

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.12
  - gt-i18n@1.0.43

## 1.0.43

### Patch Changes

- Updated dependencies [[`b3c3647`](https://github.com/generaltranslation/gt/commit/b3c3647239a6c44c3549e722b7001b83624865f8)]:
  - generaltranslation@9.5.11
  - gt-i18n@1.0.42

## 1.0.42

### Patch Changes

- Updated dependencies [[`e1c64a3`](https://github.com/generaltranslation/gt/commit/e1c64a3c27c7a05ffeb81eb2d04ace795d0c3ab5)]:
  - generaltranslation@9.5.10
  - gt-i18n@1.0.41

## 1.0.41

### Patch Changes

- Updated dependencies [[`c460193`](https://github.com/generaltranslation/gt/commit/c46019337dda8440a7174d783ad94a0f9b15f79a)]:
  - generaltranslation@9.5.9
  - gt-i18n@1.0.40

## 1.0.40

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.8
  - gt-i18n@1.0.39

## 1.0.40-samsara.0

### Patch Changes

- generaltranslation@9.5.8-samsara.0
- gt-i18n@1.0.39-samsara.0

## 1.0.39

### Patch Changes

- Updated dependencies [[`c220f39`](https://github.com/generaltranslation/gt/commit/c220f39182a61be3d8139bfe18c5bced0f2956dc)]:
  - generaltranslation@9.5.7
  - gt-i18n@1.0.38

## 1.0.38

### Patch Changes

- Updated dependencies [[`fe9f4b8`](https://github.com/generaltranslation/gt/commit/fe9f4b898548b94d7809be18f5e0dd9e80987428)]:
  - generaltranslation@9.5.6
  - gt-i18n@1.0.37

## 1.0.37

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.5
  - gt-i18n@1.0.36

## 1.0.36

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.4
  - gt-i18n@1.0.35

## 1.0.35

### Patch Changes

- Updated dependencies [[`24db902`](https://github.com/generaltranslation/gt/commit/24db9022171bb47160545d94691ba528d93a08f3)]:
  - generaltranslation@9.5.3
  - gt-i18n@1.0.34

## 1.0.34

### Patch Changes

- Updated dependencies [[`458398d`](https://github.com/generaltranslation/gt/commit/458398de6b89cb7124a838581cc5660aac25574b)]:
  - generaltranslation@9.5.2
  - gt-i18n@1.0.33

## 1.0.33

### Patch Changes

- Updated dependencies [[`5d75eb4`](https://github.com/generaltranslation/gt/commit/5d75eb475a9e36a61845f0368566a9d40466251c)]:
  - generaltranslation@9.5.1
  - gt-i18n@1.0.32

## 1.0.32

### Patch Changes

- Updated dependencies [[`87fa5b1`](https://github.com/generaltranslation/gt/commit/87fa5b17cc2dcd265bc96ab77259e4bc4a6c987f), [`78e3a57`](https://github.com/generaltranslation/gt/commit/78e3a57c19caffe8fbce2e9bc74e573071d662e8), [`0e87e42`](https://github.com/generaltranslation/gt/commit/0e87e42ac5d93a1c9ee1f5993d074d4c9a4ae387), [`370c31f`](https://github.com/generaltranslation/gt/commit/370c31f975cd1d2bfa9609ea1827c2900f812665), [`c734b08`](https://github.com/generaltranslation/gt/commit/c734b084f0a50d1b2787c86ec790403f88803650), [`322e927`](https://github.com/generaltranslation/gt/commit/322e9279b7efb17faf220e626a5a3696efc5d863), [`052d499`](https://github.com/generaltranslation/gt/commit/052d499556f3dcf7c6801d2ba91399783608e70b), [`d5649a4`](https://github.com/generaltranslation/gt/commit/d5649a4d9711c3f752a1706348398935bf44e8e1), [`abc7fea`](https://github.com/generaltranslation/gt/commit/abc7feaeb8be41709178d34db550d7af36c809af)]:
  - generaltranslation@9.5.0
  - gt-i18n@1.0.31

## 1.0.31

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.4.3
  - gt-i18n@1.0.30

## 1.0.30

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.4.2
  - gt-i18n@1.0.29

## 1.0.29

### Patch Changes

- Updated dependencies [[`90109bf`](https://github.com/generaltranslation/gt/commit/90109bf9ec4900819023176320629a5069fd7b51)]:
  - generaltranslation@9.4.1
  - gt-i18n@1.0.28

## 1.0.28

### Patch Changes

- Updated dependencies [[`50098c6`](https://github.com/generaltranslation/gt/commit/50098c68e33b13585dde418e227cfca1cef3bf7e), [`5f5843b`](https://github.com/generaltranslation/gt/commit/5f5843b94066d9ee9c0703722105a189d2a4e3d5)]:
  - generaltranslation@9.4.0
  - gt-i18n@1.0.27

## 1.0.27

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.3.1
  - gt-i18n@1.0.26

## 1.0.26

### Patch Changes

- Updated dependencies [[`8e59be2`](https://github.com/generaltranslation/gt/commit/8e59be28c129b4b9509ce8897156de3282b2a295)]:
  - generaltranslation@9.3.0
  - gt-i18n@1.0.25

## 1.0.25

### Patch Changes

- Updated dependencies [[`8725a5c`](https://github.com/generaltranslation/gt/commit/8725a5c9235926cf1653a9306cca44045874c0dc), [`0e5d7e0`](https://github.com/generaltranslation/gt/commit/0e5d7e0efd48f98659a8229f7e48273070981f5b), [`3c33a75`](https://github.com/generaltranslation/gt/commit/3c33a75c738c2f433cfdf4e19d75b189c0100f38), [`4496e16`](https://github.com/generaltranslation/gt/commit/4496e161d7885f329bdfd7f4d04a7a58ed12d9d1), [`6ac4ba3`](https://github.com/generaltranslation/gt/commit/6ac4ba33a0230fb8aecae7c7677cfd38c361bd9c)]:
  - generaltranslation@9.2.0
  - gt-i18n@1.0.24

## 1.0.24

### Patch Changes

- Updated dependencies [[`de66e5f`](https://github.com/generaltranslation/gt/commit/de66e5f41e05f22d51661faacae78b4fb3d86035)]:
  - generaltranslation@9.1.13
  - gt-i18n@1.0.23

## 1.0.23

### Patch Changes

- Updated dependencies [[`44aabc7`](https://github.com/generaltranslation/gt/commit/44aabc734d99fab4fcab7faedc84d20b5772bde3)]:
  - generaltranslation@9.1.12
  - gt-i18n@1.0.22

## 1.0.22

### Patch Changes

- Updated dependencies [[`091c964`](https://github.com/generaltranslation/gt/commit/091c964b45eba191d6e35bc1cdb93cc3683a3f71), [`b8a9679`](https://github.com/generaltranslation/gt/commit/b8a96797860f2bb7b12f3c307d47c9b1fead2096)]:
  - generaltranslation@9.1.11
  - gt-i18n@1.0.21

## 1.0.21

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.1.10
  - gt-i18n@1.0.20

## 1.0.20

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.1.9
  - gt-i18n@1.0.19

## 1.0.19

### Patch Changes

- Updated dependencies [[`34845f9`](https://github.com/generaltranslation/gt/commit/34845f92d64fd9c94a712e4710e8958022066b7b)]:
  - generaltranslation@9.1.8
  - gt-i18n@1.0.18

## 1.0.18

### Patch Changes

- Updated dependencies [[`f2204b9`](https://github.com/generaltranslation/gt/commit/f2204b990278865c54d14d337392930ea1ec31bf), [`b05b470`](https://github.com/generaltranslation/gt/commit/b05b4703fbbfd34a3cbee335c786e2e606346167), [`8d376e2`](https://github.com/generaltranslation/gt/commit/8d376e23c80828dfd8756e2f0fbf0f7725e0f178)]:
  - generaltranslation@9.1.7
  - gt-i18n@1.0.17

## 1.0.14-iris.0

### Patch Changes

- 5d8b78a: Migrate the package license from FSL-1.1-ALv2 to MIT.
- Updated dependencies [f2204b9]
- Updated dependencies [b05b470]
- Updated dependencies [5d8b78a]
  - generaltranslation@9.1.3-iris.0
  - gt-i18n@1.0.13-iris.0

## 1.0.13-iris.0

### Patch Changes

- Updated dependencies [8d376e2]
  - gt-i18n@1.0.12-iris.0

## 1.0.17

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.1.6
  - gt-i18n@1.0.16

## 1.0.16

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.1.5
  - gt-i18n@1.0.15

## 1.0.15

### Patch Changes

- Updated dependencies [[`6607925`](https://github.com/generaltranslation/gt/commit/660792523b15d2e43e9752ea599e5229c1b45bc7)]:
  - generaltranslation@9.1.4
  - gt-i18n@1.0.14

## 1.0.14

### Patch Changes

- [#2074](https://github.com/generaltranslation/gt/pull/2074) [`240a65e`](https://github.com/generaltranslation/gt/commit/240a65e9305a74cdfd4df07537fb4cfae8a2eac8) Thanks [@eoinest](https://github.com/eoinest)! - Migrate the package license from FSL-1.1-ALv2 to MIT.

- Updated dependencies [[`240a65e`](https://github.com/generaltranslation/gt/commit/240a65e9305a74cdfd4df07537fb4cfae8a2eac8)]:
  - generaltranslation@9.1.3
  - gt-i18n@1.0.13

## 1.0.13

### Patch Changes

- Updated dependencies [[`b00b93e`](https://github.com/generaltranslation/gt/commit/b00b93eb3b830b8528ef3dbd5f503ff76d1b338a)]:
  - generaltranslation@9.1.2
  - gt-i18n@1.0.12

## 1.0.12

### Patch Changes

- Updated dependencies [[`9b3eb92`](https://github.com/generaltranslation/gt/commit/9b3eb92fb1a916b5f47d15f51a9f39f6c62840a9)]:
  - generaltranslation@9.1.1
  - gt-i18n@1.0.11

## 1.0.11

### Patch Changes

- Updated dependencies [[`bd961d1`](https://github.com/generaltranslation/gt/commit/bd961d1474547f7c6d470583c1b1190dce0112ca)]:
  - generaltranslation@9.1.0
  - gt-i18n@1.0.10

## 1.0.10

### Patch Changes

- Updated dependencies [[`29cd6b8`](https://github.com/generaltranslation/gt/commit/29cd6b89f3587d3253cfadde6bec925d8697324b)]:
  - generaltranslation@9.0.5
  - gt-i18n@1.0.9

## 1.0.9

### Patch Changes

- Updated dependencies [[`bbf4eb0`](https://github.com/generaltranslation/gt/commit/bbf4eb0cf77160baa615776619acd7afe35697ba), [`f53bb5e`](https://github.com/generaltranslation/gt/commit/f53bb5ea4b4989a2a4ad3aebf464011f01e029ad)]:
  - generaltranslation@9.0.4
  - gt-i18n@1.0.8

## 1.0.8

### Patch Changes

- [#1923](https://github.com/generaltranslation/gt/pull/1923) [`1ae3e65`](https://github.com/generaltranslation/gt/commit/1ae3e657f6e72f6fffa9bd5118c4c6aab2439846) Thanks [@JoshKappler](https://github.com/JoshKappler)! - `initializeGT()` now reads `GT_PROJECT_ID`, `GT_API_KEY`, and `GT_DEV_API_KEY` from the environment as a fallback when they are not passed explicitly, matching the gt-node quickstart which sets these in `.env`. Explicit params still take precedence.

## 1.0.7

### Patch Changes

- [#1916](https://github.com/generaltranslation/gt/pull/1916) [`c658e7e`](https://github.com/generaltranslation/gt/commit/c658e7e1f6929965e3752a6828e3658dd8c527a8) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Unify `gt.config.json` types so complete config objects can be spread into compiler plugins and runtime initializers while file settings remain optional.

- Updated dependencies [[`c658e7e`](https://github.com/generaltranslation/gt/commit/c658e7e1f6929965e3752a6828e3658dd8c527a8)]:
  - generaltranslation@9.0.3
  - gt-i18n@1.0.7

## 1.0.6

### Patch Changes

- Updated dependencies [[`5d93858`](https://github.com/generaltranslation/gt/commit/5d9385872eb041af0991fc273d5eddd7a032e584), [`8836fbd`](https://github.com/generaltranslation/gt/commit/8836fbda088b5192b2eaa8e2109a724256458bc2), [`5721267`](https://github.com/generaltranslation/gt/commit/57212672a595c8c8578366636767bcbfe8ab6e57), [`8b9b440`](https://github.com/generaltranslation/gt/commit/8b9b4404b703b552b9aa327dc0ae85fce584c97c)]:
  - generaltranslation@9.0.2
  - gt-i18n@1.0.6

## 1.0.5

### Patch Changes

- Updated dependencies [[`3ad93f8`](https://github.com/generaltranslation/gt/commit/3ad93f89da099ef345b707bf37db425662d87e2a)]:
  - generaltranslation@9.0.1
  - gt-i18n@1.0.5

## 1.0.4

### Patch Changes

- Updated dependencies [[`b742df9`](https://github.com/generaltranslation/gt/commit/b742df9f0684c6ea12da140c4fd73eebb42f897a), [`a148737`](https://github.com/generaltranslation/gt/commit/a1487377728b662dfd749ecfbd449a1e8d47db49)]:
  - gt-i18n@1.0.4

## 1.0.3

### Patch Changes

- Updated dependencies [[`6345dc5`](https://github.com/generaltranslation/gt/commit/6345dc5e3fe0a1e3ead9a3c30a0adaa4037d50a8)]:
  - gt-i18n@1.0.3

## 1.0.2

### Patch Changes

- [#1846](https://github.com/generaltranslation/gt/pull/1846) [`7fb4a74`](https://github.com/generaltranslation/gt/commit/7fb4a74c52065694a40deafcf4596acc09e17f58) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Add `parseLocale(request)` to resolve server-rendered React locales from the configured cookie, the `Accept-Language` header, or the default locale.

  Share cookie and `Accept-Language` parsing across the framework packages.

- Updated dependencies [[`006e071`](https://github.com/generaltranslation/gt/commit/006e071bf87ffe80f2d18958ddfa8f18cc2d85d2), [`7fb4a74`](https://github.com/generaltranslation/gt/commit/7fb4a74c52065694a40deafcf4596acc09e17f58), [`1f33d5f`](https://github.com/generaltranslation/gt/commit/1f33d5f76ffc879d2d21aa2508e07e1d3b66c4e3)]:
  - gt-i18n@1.0.2

## 1.0.1

### Patch Changes

- Updated dependencies []:
  - gt-i18n@1.0.1

## 1.0.0

### Major Changes

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`e12fb17`](https://github.com/generaltranslation/gt/commit/e12fb17d41cfa5fa231e64fe70423434739ea985) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Prepare Odysseus major releases for core runtime packages.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`8a2f7ee`](https://github.com/generaltranslation/gt/commit/8a2f7ee79f4b890fb1aaf47f42bb844334899793) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Simplify translation option types. Replace deprecated inline and dictionary option aliases with `GTTranslationOptions`, use interpolation variables for dictionary `t()` options, and trim higher-level type exports to avoid exposing internal translation option fields.

### Patch Changes

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`d48604e`](https://github.com/generaltranslation/gt/commit/d48604e2171aa84c76873cacb6eb8d43c2f17546) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Trigger an odysseus prerelease patch for all publishable packages.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`693288d`](https://github.com/generaltranslation/gt/commit/693288d632c42b923920a2fdd9ae2babc1bc28f5) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Remove internal source barrel exports and update imports to reference defining files directly.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`195f009`](https://github.com/generaltranslation/gt/commit/195f00910c2a675a6f9da327e19e3d3c5e44e26b) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: make singleton not-initialized errors consistent and descriptive, and stop error paths from masking the original failure when I18nConfig is also uninitialized

- Updated dependencies [[`463a8db`](https://github.com/generaltranslation/gt/commit/463a8dbb03bde35f2f229dfdabfe117197d4527b), [`8870496`](https://github.com/generaltranslation/gt/commit/88704963eb74e81401994681ce7cdae3ba91b6c0), [`b72c30b`](https://github.com/generaltranslation/gt/commit/b72c30bc603562310a51b656fb003f1486315a8a), [`72e9e16`](https://github.com/generaltranslation/gt/commit/72e9e1643797be8e4ae1453897fd0b023fce2674), [`42a440f`](https://github.com/generaltranslation/gt/commit/42a440ff3420bdbdb35ed24f9a5af1c9040eaf66), [`fd22c68`](https://github.com/generaltranslation/gt/commit/fd22c68978af50ce519dc06c7b887d3fa67181ae), [`bea8233`](https://github.com/generaltranslation/gt/commit/bea8233d8b055980483cb2e226157f6adcbd8c2b), [`8870496`](https://github.com/generaltranslation/gt/commit/88704963eb74e81401994681ce7cdae3ba91b6c0), [`04b5064`](https://github.com/generaltranslation/gt/commit/04b50645675abb9e927a82056b249b50f0907fcc), [`5adeede`](https://github.com/generaltranslation/gt/commit/5adeede157922d547a33a078d0f527f572c9a8b4), [`328795b`](https://github.com/generaltranslation/gt/commit/328795bf730296658a57b7132bbd1e0bbff2fd62), [`1f53e42`](https://github.com/generaltranslation/gt/commit/1f53e420e9a6475f85cf27e1cd0c9c89f4beeb36), [`b3bb391`](https://github.com/generaltranslation/gt/commit/b3bb391d33041680e2d62b6a7c9b05662946544f), [`d48604e`](https://github.com/generaltranslation/gt/commit/d48604e2171aa84c76873cacb6eb8d43c2f17546), [`e12fb17`](https://github.com/generaltranslation/gt/commit/e12fb17d41cfa5fa231e64fe70423434739ea985), [`5752fe8`](https://github.com/generaltranslation/gt/commit/5752fe81bf5b5deaae878638e0de99959bf719be), [`3d95277`](https://github.com/generaltranslation/gt/commit/3d95277a057b28fffc73b3fa616210bdcb447e85), [`97dc7f4`](https://github.com/generaltranslation/gt/commit/97dc7f4818476a319a54b1519e994a62d5a9a3a5), [`c1e0a0f`](https://github.com/generaltranslation/gt/commit/c1e0a0f837da440eeed84af10b553dee24bfc936), [`693288d`](https://github.com/generaltranslation/gt/commit/693288d632c42b923920a2fdd9ae2babc1bc28f5), [`8a2f7ee`](https://github.com/generaltranslation/gt/commit/8a2f7ee79f4b890fb1aaf47f42bb844334899793), [`c5364f9`](https://github.com/generaltranslation/gt/commit/c5364f977ffb4b387ad39206e6ed626bbeec56f3), [`2e85ebd`](https://github.com/generaltranslation/gt/commit/2e85ebd1528a4f99a8e36e1d8d6714a639040596), [`d5cf2d3`](https://github.com/generaltranslation/gt/commit/d5cf2d34f412ad49e8b2818fe788b870a5964d65), [`4986567`](https://github.com/generaltranslation/gt/commit/498656728741898a56ae348a536107bd92f95c04), [`795edc8`](https://github.com/generaltranslation/gt/commit/795edc8a2b3e91fc9801d726f4b5cd6fbbc98fb0), [`d863bcf`](https://github.com/generaltranslation/gt/commit/d863bcf05770c336c98b2b2fae8534c90f00df51), [`11ecf87`](https://github.com/generaltranslation/gt/commit/11ecf876a1221b9dbce9fc0c0f0804101558c8a7), [`03bae6d`](https://github.com/generaltranslation/gt/commit/03bae6d3b4791107781cb800c1ae7ac4f675705c), [`5d42608`](https://github.com/generaltranslation/gt/commit/5d426089f04f37dd7369620e9db3e6512f06eee8), [`9804aa4`](https://github.com/generaltranslation/gt/commit/9804aa460c07ec36d2e667d79a839720a1e011e8), [`2ca78ec`](https://github.com/generaltranslation/gt/commit/2ca78ec4805639c10c7b200c8dee660b55eddf15), [`195f009`](https://github.com/generaltranslation/gt/commit/195f00910c2a675a6f9da327e19e3d3c5e44e26b)]:
  - gt-i18n@1.0.0
  - generaltranslation@9.0.0

## 1.0.0-odysseus.9

### Patch Changes

- Updated dependencies [463a8db]
- Updated dependencies [b72c30b]
- Updated dependencies [bea8233]
- Updated dependencies [1f53e42]
- Updated dependencies [d5cf2d3]
  - gt-i18n@1.0.0-odysseus.9
  - generaltranslation@9.0.0-odysseus.6

## 1.0.0-odysseus.8

### Patch Changes

- 195f009: fix: make singleton not-initialized errors consistent and descriptive, and stop error paths from masking the original failure when I18nConfig is also uninitialized
- Updated dependencies [72e9e16]
- Updated dependencies [42a440f]
- Updated dependencies [5adeede]
- Updated dependencies [c5364f9]
- Updated dependencies [2e85ebd]
- Updated dependencies [195f009]
  - generaltranslation@9.0.0-odysseus.5
  - gt-i18n@1.0.0-odysseus.8

## 1.0.0-odysseus.7

### Patch Changes

- Updated dependencies [ab61565]
- Updated dependencies [0cd7813]
  - gt-i18n@1.0.0-odysseus.7

## 1.0.0-odysseus.6

### Patch Changes

- Updated dependencies [a2b9677]
- Updated dependencies [41371e0]
  - gt-i18n@1.0.0-odysseus.6

## 1.0.0-odysseus.5

### Patch Changes

- Updated dependencies [432fa49]
- Updated dependencies [432fa49]
- Updated dependencies [933916e]
- Updated dependencies [4a5f8e8]
- Updated dependencies [083d306]
  - gt-i18n@1.0.0-odysseus.5

## 1.0.0-odysseus.4

### Patch Changes

- Updated dependencies [26faa87]
- Updated dependencies [270b821]
- Updated dependencies [bffaa67]
- Updated dependencies [d602065]
  - generaltranslation@9.0.0-odysseus.4
  - gt-i18n@1.0.0-odysseus.4

## 1.0.0-odysseus.3

### Patch Changes

- Updated dependencies [b1eef00]
- Updated dependencies [b765174]
  - generaltranslation@9.0.0-odysseus.3
  - gt-i18n@1.0.0-odysseus.3

## 1.0.0-odysseus.2

### Major Changes

- [#1690](https://github.com/generaltranslation/gt/pull/1690) [`b3c3b9a`](https://github.com/generaltranslation/gt/commit/b3c3b9af39f1b2abec2c2b6bf2c2a40fe76db5ce) Thanks [@bgub](https://github.com/bgub)! - Simplify translation option types. Replace deprecated inline and dictionary option aliases with `GTTranslationOptions`, use interpolation variables for dictionary `t()` options, and trim higher-level type exports to avoid exposing internal translation option fields.

### Patch Changes

- Updated dependencies [[`4b97bc3`](https://github.com/generaltranslation/gt/commit/4b97bc360b2869bbb6e5f214589ef84f6d58a660), [`020c6bd`](https://github.com/generaltranslation/gt/commit/020c6bdd8c604bc07d80d75e8ea2ace1e70d7447), [`41c938c`](https://github.com/generaltranslation/gt/commit/41c938c0d00f4b76faa7a2805ad0015891e0740e), [`b3c3b9a`](https://github.com/generaltranslation/gt/commit/b3c3b9af39f1b2abec2c2b6bf2c2a40fe76db5ce)]:
  - generaltranslation@9.0.0-odysseus.2
  - gt-i18n@1.0.0-odysseus.2

## 1.0.0-odysseus.1

### Patch Changes

- [#1677](https://github.com/generaltranslation/gt/pull/1677) [`87d6320`](https://github.com/generaltranslation/gt/commit/87d6320d271a1bf455f4e283dc1bb23893c7ba64) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Remove internal source barrel exports and update imports to reference defining files directly.

- Updated dependencies [[`87d6320`](https://github.com/generaltranslation/gt/commit/87d6320d271a1bf455f4e283dc1bb23893c7ba64)]:
  - generaltranslation@9.0.0-odysseus.1
  - gt-i18n@1.0.0-odysseus.1

## 1.0.0-odysseus.0

### Major Changes

- [#1627](https://github.com/generaltranslation/gt/pull/1627) [`bd0d788`](https://github.com/generaltranslation/gt/commit/bd0d7883601a183a31b47b36ea4ea2dca69c62d0) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Prepare Odysseus major releases for core runtime packages.

### Patch Changes

- [#1508](https://github.com/generaltranslation/gt/pull/1508) [`cc1499d`](https://github.com/generaltranslation/gt/commit/cc1499d12789ffd7ee3c6ca20d2eec734a1c9575) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Trigger an odysseus prerelease patch for all publishable packages.

- Updated dependencies [[`cc1499d`](https://github.com/generaltranslation/gt/commit/cc1499d12789ffd7ee3c6ca20d2eec734a1c9575), [`bd0d788`](https://github.com/generaltranslation/gt/commit/bd0d7883601a183a31b47b36ea4ea2dca69c62d0)]:
  - generaltranslation@9.0.0-odysseus.0
  - gt-i18n@1.0.0-odysseus.0

## 0.7.8

### Patch Changes

- Updated dependencies []:
  - gt-i18n@0.9.8

## 0.7.7

### Patch Changes

- Updated dependencies [[`9709a2f`](https://github.com/generaltranslation/gt/commit/9709a2f2b97b9d8239298e39bb31e57692bbffd8)]:
  - generaltranslation@8.2.18
  - gt-i18n@0.9.7

## 0.7.6

### Patch Changes

- Updated dependencies [[`3197028`](https://github.com/generaltranslation/gt/commit/319702855a7b129f95217d41be9f2402680a2f01)]:
  - generaltranslation@8.2.17
  - gt-i18n@0.9.6

## 0.7.5

### Patch Changes

- Updated dependencies [[`e041312`](https://github.com/generaltranslation/gt/commit/e04131263dd61e469db977bcc196dc1283e773d0)]:
  - generaltranslation@8.2.16
  - gt-i18n@0.9.5

## 0.7.4

### Patch Changes

- Updated dependencies []:
  - gt-i18n@0.9.4

## 0.7.9

### Patch Changes

- Updated dependencies [[`6945a98`](https://github.com/generaltranslation/gt/commit/6945a9871ea260dd999dcb2246c48b21134721f6)]:
  - generaltranslation@8.2.19
  - gt-i18n@0.9.9

## 0.7.8

### Patch Changes

- Updated dependencies []:
  - gt-i18n@0.9.8

## 0.7.7

### Patch Changes

- Updated dependencies [[`9709a2f`](https://github.com/generaltranslation/gt/commit/9709a2f2b97b9d8239298e39bb31e57692bbffd8)]:
  - generaltranslation@8.2.18
  - gt-i18n@0.9.7

## 0.7.6

### Patch Changes

- Updated dependencies [[`3197028`](https://github.com/generaltranslation/gt/commit/319702855a7b129f95217d41be9f2402680a2f01)]:
  - generaltranslation@8.2.17
  - gt-i18n@0.9.6

## 0.7.5

### Patch Changes

- Updated dependencies [[`e041312`](https://github.com/generaltranslation/gt/commit/e04131263dd61e469db977bcc196dc1283e773d0)]:
  - generaltranslation@8.2.16
  - gt-i18n@0.9.5

## 0.7.4

### Patch Changes

- Updated dependencies []:
  - gt-i18n@0.9.4

## 0.7.3

### Patch Changes

- Updated dependencies [[`bb3624e`](https://github.com/generaltranslation/gt/commit/bb3624e58546c334c04370a1f5a262238bd040fa), [`a877a2a`](https://github.com/generaltranslation/gt/commit/a877a2a5bd5ca47b199c6caf53a6d60d96e3a300)]:
  - generaltranslation@8.2.15
  - gt-i18n@0.9.3

## 0.7.2

### Patch Changes

- Updated dependencies [[`73f3ac1`](https://github.com/generaltranslation/gt/commit/73f3ac1308df11c1e6230c13c1999bfc5f6afc99), [`425d3e4`](https://github.com/generaltranslation/gt/commit/425d3e4e6c61afd108c65c27f7693ba2470b33c6), [`8650ae9`](https://github.com/generaltranslation/gt/commit/8650ae9ced69755bf3eebc1bafdf7743ba0c5136)]:
  - generaltranslation@8.2.14
  - gt-i18n@0.9.2

## 0.7.1

### Patch Changes

- Updated dependencies [[`4d77edf`](https://github.com/generaltranslation/gt/commit/4d77edf7cb2bca5c20911c20c58f702803c9acc9), [`feffb35`](https://github.com/generaltranslation/gt/commit/feffb35f75b3deee12e29878792461b8d32fad3e), [`e88fd39`](https://github.com/generaltranslation/gt/commit/e88fd399683868d5af1fe2b0ba2974fe5b17d7a7), [`86263b3`](https://github.com/generaltranslation/gt/commit/86263b3aa8f2d283200515d609d69f570b97a84f), [`95f852a`](https://github.com/generaltranslation/gt/commit/95f852ae086ac79d2c446f4d3072d8fd18688796)]:
  - gt-i18n@0.9.1
  - generaltranslation@8.2.13

## 0.7.0

### Minor Changes

- [#1359](https://github.com/generaltranslation/gt/pull/1359) [`528bb4a`](https://github.com/generaltranslation/gt/commit/528bb4a34b3eeab6f676137ab0f09e85dff213b0) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Enable dictionary-backed getTranslations with t and t.obj, and expose it from gt-node.

### Patch Changes

- Updated dependencies [[`663af94`](https://github.com/generaltranslation/gt/commit/663af94207bc244de30046d96130e913f48c9add), [`a88c86d`](https://github.com/generaltranslation/gt/commit/a88c86df7842299063f1a2f6f7404e021c905016), [`0f252ff`](https://github.com/generaltranslation/gt/commit/0f252fff408c701811cba61565beaf15bf9cdd95), [`ee3a6ee`](https://github.com/generaltranslation/gt/commit/ee3a6eea113fbc5c2f5f0e8771d878a305f7bc7f), [`375d75f`](https://github.com/generaltranslation/gt/commit/375d75f7a6525d83e19a5cf015a375a0f50537d2), [`528bb4a`](https://github.com/generaltranslation/gt/commit/528bb4a34b3eeab6f676137ab0f09e85dff213b0), [`9eae4d9`](https://github.com/generaltranslation/gt/commit/9eae4d93476688b621c739683c8bac64cbf50bf0), [`e123485`](https://github.com/generaltranslation/gt/commit/e12348563700ed886f64b2e00d7964355fb4558a), [`40e26b9`](https://github.com/generaltranslation/gt/commit/40e26b914295101d1be00f738fc33eb4ba9c495a)]:
  - gt-i18n@0.9.0
  - generaltranslation@8.2.12

## 0.6.14

### Patch Changes

- Updated dependencies [[`cb2e106`](https://github.com/generaltranslation/gt/commit/cb2e1066f975dce8e90b166c51f763a3778c3861), [`b907d87`](https://github.com/generaltranslation/gt/commit/b907d8799670e9e22355b5664da4c9f6f323b8f4), [`bf0386b`](https://github.com/generaltranslation/gt/commit/bf0386b38b8a9342619eb2f8b4e5f043dcba4d8f)]:
  - gt-i18n@0.8.14

## 0.6.13

### Patch Changes

- Updated dependencies [[`c7f8dbe`](https://github.com/generaltranslation/gt/commit/c7f8dbe7841b772358e4e0391fd7782e223cbec8), [`3af2461`](https://github.com/generaltranslation/gt/commit/3af2461b5456a87883431561712615fdb4f8c89e), [`6f56c52`](https://github.com/generaltranslation/gt/commit/6f56c52d2d6687b614b3eee7226f886c8eac9a96), [`a5b18eb`](https://github.com/generaltranslation/gt/commit/a5b18eb39f6f74e77df78b58f11f065cc7dbdbda), [`4976fc6`](https://github.com/generaltranslation/gt/commit/4976fc682c84fa95b7deace431b2235ca1fccf24)]:
  - gt-i18n@0.8.13

## 0.6.12

### Patch Changes

- Updated dependencies [[`fecaf93`](https://github.com/generaltranslation/gt/commit/fecaf93d1dcae65598b3f81b8eeabaeb35be13c6)]:
  - generaltranslation@8.2.11
  - gt-i18n@0.8.12

## 0.6.11

### Patch Changes

- [#1296](https://github.com/generaltranslation/gt/pull/1296) [`b8045ad`](https://github.com/generaltranslation/gt/commit/b8045ad0a6bf58ab39a0a1f632ed7250b670e401) Thanks [@bgub](https://github.com/bgub)! - Require explicit locales for I18nManager translation/cache operations, move current-locale lookup into higher-level helpers, and keep runtime condition storage in wrapper runtimes.

- Updated dependencies [[`b8045ad`](https://github.com/generaltranslation/gt/commit/b8045ad0a6bf58ab39a0a1f632ed7250b670e401)]:
  - gt-i18n@0.8.11

## 0.6.10

### Patch Changes

- Updated dependencies [[`a5a109c`](https://github.com/generaltranslation/gt/commit/a5a109ceab5790af1dd621578cae7b597cfd26f2)]:
  - gt-i18n@0.8.10

## 0.6.9

### Patch Changes

- Updated dependencies [[`20276d0`](https://github.com/generaltranslation/gt/commit/20276d03cc1494e79d93d9dc131eee2815a4fae6)]:
  - generaltranslation@8.2.10
  - gt-i18n@0.8.9

## 0.6.8

### Patch Changes

- Updated dependencies [[`ce0933a`](https://github.com/generaltranslation/gt/commit/ce0933ab102d34a0c38634f7c2b0d634c9a620a8)]:
  - generaltranslation@8.2.9
  - gt-i18n@0.8.8

## 0.6.7

### Patch Changes

- Updated dependencies [[`b12d57d`](https://github.com/generaltranslation/gt/commit/b12d57dab1d5cb1f602c5ac24a702b48cda7f11e)]:
  - generaltranslation@8.2.8
  - gt-i18n@0.8.7

## 0.6.6

### Patch Changes

- Updated dependencies [[`5af18c1`](https://github.com/generaltranslation/gt/commit/5af18c13c2c2ad341ec67c2b4f6f6ef29320123b)]:
  - gt-i18n@0.8.6

## 0.6.5

### Patch Changes

- [#1251](https://github.com/generaltranslation/gt/pull/1251) [`fc3c699`](https://github.com/generaltranslation/gt/commit/fc3c699d2c952710cc975e26629ac309063dcbc7) Thanks [@bgub](https://github.com/bgub)! - Declare `sideEffects` in each package's `package.json` to enable tree-shaking in consumer bundlers (webpack, esbuild, Rollup). Packages with no module-scope side effects are marked `"sideEffects": false`. Packages with intentional side-effect entry points (`gt-react/browser`, `gt-react/macros`, `gt-next` server entries, `gt-react-native` TurboModule spec) list those files explicitly so they are preserved.

- [#1249](https://github.com/generaltranslation/gt/pull/1249) [`50d7628`](https://github.com/generaltranslation/gt/commit/50d7628e23b056e91abf8fa05f6577b74cb91569) Thanks [@bgub](https://github.com/bgub)! - chore: migrate build from Rollup to tsdown

- Updated dependencies [[`47ad56b`](https://github.com/generaltranslation/gt/commit/47ad56bb23a70382ba98a900d968e9a48beee2b8), [`e3a8008`](https://github.com/generaltranslation/gt/commit/e3a8008ed0a3ab82d053f549265f9de7829e94c5), [`fc3c699`](https://github.com/generaltranslation/gt/commit/fc3c699d2c952710cc975e26629ac309063dcbc7), [`50d7628`](https://github.com/generaltranslation/gt/commit/50d7628e23b056e91abf8fa05f6577b74cb91569)]:
  - gt-i18n@0.8.5
  - generaltranslation@8.2.7

## 0.6.4

### Patch Changes

- Updated dependencies [[`8b75420`](https://github.com/generaltranslation/gt/commit/8b7542091233fb2c87284a365cc9ab8ce70371d3)]:
  - generaltranslation@8.2.6
  - gt-i18n@0.8.4

## 0.6.3

### Patch Changes

- [#1225](https://github.com/generaltranslation/gt/pull/1225) [`f769750`](https://github.com/generaltranslation/gt/commit/f769750d813293c5978ad975f7cc338f836e0aa6) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: utility function for extracting a request locale

## 0.6.2

### Patch Changes

- Updated dependencies [[`02ef6fc`](https://github.com/generaltranslation/gt/commit/02ef6fcbd979247b9157e768e5a07b3285aaa6ec)]:
  - generaltranslation@8.2.5
  - gt-i18n@0.8.3

## 0.6.1

### Patch Changes

- Updated dependencies [[`151f516`](https://github.com/generaltranslation/gt/commit/151f51686e52e70176f659a5d297a074a17fe20f)]:
  - generaltranslation@8.2.4
  - gt-i18n@0.8.2

## 0.6.0

### Minor Changes

- [#1207](https://github.com/generaltranslation/gt/pull/1207) [`792f96d`](https://github.com/generaltranslation/gt/commit/792f96d92386985f424bd40f678564b2371b8b47) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: runtime translation

### Patch Changes

- Updated dependencies [[`792f96d`](https://github.com/generaltranslation/gt/commit/792f96d92386985f424bd40f678564b2371b8b47)]:
  - generaltranslation@8.2.3
  - gt-i18n@0.8.1

## 0.5.0

### Minor Changes

- [#1173](https://github.com/generaltranslation/gt/pull/1173) [`6b0b56b`](https://github.com/generaltranslation/gt/commit/6b0b56b2253e389913fe67eb19f0ba6ebf2c7a53) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - add context derivation

### Patch Changes

- Updated dependencies [[`6b0b56b`](https://github.com/generaltranslation/gt/commit/6b0b56b2253e389913fe67eb19f0ba6ebf2c7a53)]:
  - gt-i18n@0.8.0

## 0.4.10

### Patch Changes

- [#1158](https://github.com/generaltranslation/gt/pull/1158) [`5b85ccd`](https://github.com/generaltranslation/gt/commit/5b85ccd80b93b91eae9c873b258a13b6a57443c8) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - add auto injection for jsx translation

- Updated dependencies [[`5b85ccd`](https://github.com/generaltranslation/gt/commit/5b85ccd80b93b91eae9c873b258a13b6a57443c8)]:
  - generaltranslation@8.2.2
  - gt-i18n@0.7.10

## 0.4.9

### Patch Changes

- [#1161](https://github.com/generaltranslation/gt/pull/1161) [`eca3d8d`](https://github.com/generaltranslation/gt/commit/eca3d8d8298969258bb4ab576b698c48cfbc318f) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Update logo blocks in READMEs

- Updated dependencies [[`eca3d8d`](https://github.com/generaltranslation/gt/commit/eca3d8d8298969258bb4ab576b698c48cfbc318f)]:
  - gt-i18n@0.7.9
  - generaltranslation@8.2.1

## 0.4.8

### Patch Changes

- Updated dependencies [[`9d2349c`](https://github.com/generaltranslation/gt/commit/9d2349cfc41862d9e3d8364659b678055b9fa290), [`df6bea8`](https://github.com/generaltranslation/gt/commit/df6bea819a4274018d6d99c7d3e00e7c5372ccbc)]:
  - generaltranslation@8.2.0
  - gt-i18n@0.7.8

## 0.4.7

### Patch Changes

- Updated dependencies [[`10a0f2e`](https://github.com/generaltranslation/gt/commit/10a0f2ef28003c2767129ba8ba88a61f8d6c3f04)]:
  - gt-i18n@0.7.7

## 0.4.6

### Patch Changes

- Updated dependencies [[`d7d9b99`](https://github.com/generaltranslation/gt/commit/d7d9b9952f3a96dde2b89f206d47c491d503727f)]:
  - generaltranslation@8.1.23
  - gt-i18n@0.7.6

## 0.4.5

### Patch Changes

- Updated dependencies [[`16521f8`](https://github.com/generaltranslation/gt/commit/16521f83be814ca75be7956b00fc644e60f72e8e)]:
  - generaltranslation@8.1.22
  - gt-i18n@0.7.5

## 0.4.4

### Patch Changes

- Updated dependencies [[`d688831`](https://github.com/generaltranslation/gt/commit/d688831d124f9719357100a93e5a7c37729e751e), [`46e089c`](https://github.com/generaltranslation/gt/commit/46e089c63725acc2c478a4c1965bebd6f2d2cc0e)]:
  - generaltranslation@8.1.21
  - gt-i18n@0.7.4

## 0.4.3

### Patch Changes

- Updated dependencies []:
  - gt-i18n@0.7.3

## 0.4.2

### Patch Changes

- Updated dependencies [[`c3f8a78`](https://github.com/generaltranslation/gt/commit/c3f8a782f692fd69998a44b8116a3adfab6ea7c8)]:
  - generaltranslation@8.1.20
  - gt-i18n@0.7.2

## 0.4.1

### Patch Changes

- [#1129](https://github.com/generaltranslation/gt/pull/1129) [`aabe764`](https://github.com/generaltranslation/gt/commit/aabe76422bfbba80ed3453667f82f01b1a195281) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: derivation support for the t macro

- Updated dependencies [[`aabe764`](https://github.com/generaltranslation/gt/commit/aabe76422bfbba80ed3453667f82f01b1a195281)]:
  - generaltranslation@8.1.19
  - gt-i18n@0.7.1

## 0.4.0

### Minor Changes

- [#1121](https://github.com/generaltranslation/gt/pull/1121) [`b6a58de`](https://github.com/generaltranslation/gt/commit/b6a58de76998b28ce3247aa1a7005fffaeb210a5) Thanks [@pie575](https://github.com/pie575)! - Added a versionId hook for users to better access what Version their GT translations are on

### Patch Changes

- Updated dependencies [[`b6a58de`](https://github.com/generaltranslation/gt/commit/b6a58de76998b28ce3247aa1a7005fffaeb210a5), [`6d516a7`](https://github.com/generaltranslation/gt/commit/6d516a784f1192f7758689fcf4557e8a19de740a)]:
  - gt-i18n@0.7.0
  - generaltranslation@8.1.18

## 0.3.5

### Patch Changes

- Updated dependencies [[`de6a2d1`](https://github.com/generaltranslation/gt/commit/de6a2d1caa150383c70844b3ee6b9b2e66f77769)]:
  - gt-i18n@0.6.2

## 0.3.4

### Patch Changes

- [#1062](https://github.com/generaltranslation/gt/pull/1062) [`2274e23`](https://github.com/generaltranslation/gt/commit/2274e23d448c8a96d661d30e5c7fc737814c1fb0) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - refactor: rename static to derive, and deprecate static

- Updated dependencies [[`2274e23`](https://github.com/generaltranslation/gt/commit/2274e23d448c8a96d661d30e5c7fc737814c1fb0)]:
  - generaltranslation@8.1.17
  - gt-i18n@0.6.1

## 0.3.3

### Patch Changes

- Updated dependencies [[`7e2bbc5`](https://github.com/generaltranslation/gt/commit/7e2bbc575d9d2bcc358bfa11c880a7bf4aac8636)]:
  - gt-i18n@0.6.0

## 0.3.2

### Patch Changes

- Updated dependencies [[`e364093`](https://github.com/generaltranslation/gt/commit/e3640931cf0ca2df08dcadbae30b1668e14a3ed8)]:
  - generaltranslation@8.1.16
  - gt-i18n@0.5.2

## 0.3.1

### Patch Changes

- Updated dependencies [[`1793010`](https://github.com/generaltranslation/gt/commit/1793010ea33ceceba307832195433ff3b7f1143e)]:
  - generaltranslation@8.1.15
  - gt-i18n@0.5.1

## 0.3.0

### Minor Changes

- [#1090](https://github.com/generaltranslation/gt/pull/1090) [`7846d06`](https://github.com/generaltranslation/gt/commit/7846d0672ba357081793706fdf55313b4f5428e0) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add locale utilities

### Patch Changes

- Updated dependencies [[`7846d06`](https://github.com/generaltranslation/gt/commit/7846d0672ba357081793706fdf55313b4f5428e0)]:
  - gt-i18n@0.5.0

## 0.2.8

### Patch Changes

- Updated dependencies [[`dad7824`](https://github.com/generaltranslation/gt/commit/dad78246d164b201d4fc14c89213cc04f21c8b76)]:
  - generaltranslation@8.1.14
  - gt-i18n@0.4.2

## 0.2.7

### Patch Changes

- Updated dependencies [[`21b3304`](https://github.com/generaltranslation/gt/commit/21b33040774f9638fdf7edcfcf7170246a36fbec)]:
  - generaltranslation@8.1.13
  - gt-i18n@0.4.1

## 0.2.6

### Patch Changes

- Updated dependencies [[`065cfaf`](https://github.com/generaltranslation/gt/commit/065cfaf4e6ac220755a9667b58731520d64fef85), [`d36d4b8`](https://github.com/generaltranslation/gt/commit/d36d4b8459626c552c143fbdfa6d01f647a66533)]:
  - gt-i18n@0.4.0

## 0.2.5

### Patch Changes

- Updated dependencies [[`47918b7`](https://github.com/generaltranslation/gt/commit/47918b7a4c38967fe2148d972f0a3c740e0bc25d)]:
  - generaltranslation@8.1.12
  - gt-i18n@0.3.12

## 0.2.4

### Patch Changes

- Updated dependencies [[`7cd02ba`](https://github.com/generaltranslation/gt/commit/7cd02ba200c8645de01527a88f7cf32346e67d12)]:
  - generaltranslation@8.1.11
  - gt-i18n@0.3.11

## 0.2.3

### Patch Changes

- Updated dependencies []:
  - gt-i18n@0.3.10

## 0.2.2

### Patch Changes

- Updated dependencies []:
  - gt-i18n@0.3.9

## 0.2.1

### Patch Changes

- Updated dependencies [[`9e99e94`](https://github.com/generaltranslation/gt/commit/9e99e945cbf9e31990930e3428468f64d7240da5), [`c66bbe1`](https://github.com/generaltranslation/gt/commit/c66bbe125f3fbba7a97604d3c2ca6b7d7a065f31)]:
  - generaltranslation@8.1.10
  - gt-i18n@0.3.8

## 0.2.0

### Minor Changes

- [#1008](https://github.com/generaltranslation/gt/pull/1008) [`7c0a319`](https://github.com/generaltranslation/gt/commit/7c0a31917215bd77528f9e8f01c29a113f8f25c6) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - refactor: gt-node translation interface

### Patch Changes

- Updated dependencies [[`7c0a319`](https://github.com/generaltranslation/gt/commit/7c0a31917215bd77528f9e8f01c29a113f8f25c6)]:
  - gt-i18n@0.3.7

## 0.1.0

### Minor Changes

- [#991](https://github.com/generaltranslation/gt/pull/991) [`8b65862`](https://github.com/generaltranslation/gt/commit/8b65862c33ecb62fa0d9b80ec3fba55dbfe04719) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: support for node environments

### Patch Changes

- Updated dependencies [[`4a66903`](https://github.com/generaltranslation/gt/commit/4a669031f74a0b20783709752ab7fc0ab40869df), [`8b65862`](https://github.com/generaltranslation/gt/commit/8b65862c33ecb62fa0d9b80ec3fba55dbfe04719)]:
  - generaltranslation@8.1.9
  - gt-i18n@0.3.6

## 0.0.2

### Patch Changes

- Updated dependencies [[`fca3a25`](https://github.com/generaltranslation/gt/commit/fca3a2583eb7f21bc3ef13516351d479f7bef882)]:
  - generaltranslation@8.1.8
  - gt-i18n@0.3.5

## 0.0.1

### Patch Changes

- [#979](https://github.com/generaltranslation/gt/pull/979) [`3e50918`](https://github.com/generaltranslation/gt/commit/3e509184eb52f5886ebac9cd17e62503277986fd) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - chore: setup package boilerplate
