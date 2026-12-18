# gt-tanstack-start

## 12.0.0

### Major Changes

- [#3367](https://github.com/generaltranslation/gt/pull/3367) [`03bb8f9`](https://github.com/generaltranslation/gt/commit/03bb8f99256924a66c282204e2d391fd51341a79) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Rename the compiler option in your framework configuration. The compiler stays off by default. Keep the settings inside the object unchanged.

  - Next.js: in `withGTConfig()`, replace `experimentalCompilerOptions` with `compilerOptions`.
  - TanStack Start: in `gtTanstackStart()`, replace `experimentalCompilerOptions` with `compilerOptions`.

- [#2890](https://github.com/generaltranslation/gt/pull/2890) [`3bedb87`](https://github.com/generaltranslation/gt/commit/3bedb8730bfe6607c80b10d26f5aba1c65295ccc) Thanks [@eoinest](https://github.com/eoinest)! - Translations no longer expire in the browser or in a React Native app. `initializeGTSPA()`, gt-react's browser `initializeGT()` (which gt-tanstack-start uses in the browser) and gt-react-native's `initializeGT()` now ignore `cacheExpiryTime`, as gt-next's client already does, so `cacheExpiryTime` in `gt.config.json` or the `gtTanstackStart()` options applies on the server only. Servers expire and reload translations exactly as before.

  If you set `cacheExpiryTime` so that an open browser tab or a running React Native app loaded new translations, it no longer has that effect there: reload the page, or restart the app, to load them.

  This fixes apps set up with `initializeGTSPA()` rendering the untranslated source once a locale was older than the 60 second default. In gt-tanstack-start, dictionaries from `gt-tanstack-start/compat` follow the translations and no longer expire in the browser.

- [#3030](https://github.com/generaltranslation/gt/pull/3030) [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `CustomMapping` is read-only, and `LocaleConfig.customMapping` is a `CustomMapping`, so the frozen mapping a `GTIntl` keeps type-checks where a `CustomMapping` is expected.

  **Breaking:** code that writes to a value typed `CustomMapping` no longer compiles. That includes what `useCustomMapping()` returns. Build the mapping first, or copy one to change it:

  ```diff
  - const mapping: CustomMapping = {};
  - mapping.portal_fr = { code: 'fr' };
  + const mapping: CustomMapping = { portal_fr: { code: 'fr' } };

  - const mapping = useCustomMapping();
  - mapping.fr = 'French';
  + const mapping = { ...useCustomMapping(), fr: 'French' };
  ```

- [#2674](https://github.com/generaltranslation/gt/pull/2674) [`016ace7`](https://github.com/generaltranslation/gt/commit/016ace732fbb4cabea73d29525fb7033890be719) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove the `devApiKey` option. One `apiKey` now covers both uses: in development it enables hot reload translation, and in production it lets server code translate at runtime. Pass your key as `apiKey` wherever you passed `devApiKey`, for example `initializeGT({ apiKey })` in gt-node.

  gt-react ignores an `apiKey` that reaches production browser code and logs a warning, because anyone can read a key from a browser bundle. Translate at runtime on your server instead.

- [#2555](https://github.com/generaltranslation/gt/pull/2555) [`bb107a8`](https://github.com/generaltranslation/gt/commit/bb107a80392a877076b96baed72cb14184b39a54) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove `typesVersions`. Subpath types such as `gt-next/server` now resolve only through `exports`, which needs `moduleResolution` `bundler` (TypeScript 5.0+) or `node16`/`nodenext` (TypeScript 4.7+). `moduleResolution` `node` (node10) is no longer supported, including its implicit use with `module: commonjs` in TypeScript 5.9 and earlier and in create-next-app projects from Next.js 13.4.10 and earlier.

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

- [#2590](https://github.com/generaltranslation/gt/pull/2590) [`cf7029c`](https://github.com/generaltranslation/gt/commit/cf7029cd9159768261517eea9d5a708640d383b8) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Move the dictionary (key-based) API to `/compat` subpaths. `useTranslations()`, `getTranslations()`, `initializeGTDictionary()` and the `Dictionary*` types now come from `gt-react/compat`, `gt-react-native/compat`, `gt-next/compat` (its export conditions mirror `gt-next`), `gt-next/compat/server` (server-only `getTranslations()`, like `gt-next/server`) and `gt-tanstack-start/compat`. The old exports are removed without stubs, the root `GTProvider` no longer accepts `dictionaries`, `onMissingDictionaryEntry` or `onMissingDictionaryObj`, and `initializeGT()`/`initializeGTSPA()` no longer accept `dictionary` or `loadDictionary`.

  Each `/compat` entry exports its own `GTProvider`, which takes everything the root `GTProvider` takes plus those dictionary props, so moving the provider changes only its import. In gt-react that holds for a provider that is given `translations`: the `/compat` one does not load them itself. `useTranslations()` reads dictionaries only from it and, under the root `GTProvider`, throws an error that names the `/compat` entry. `initializeGTDictionary()` takes `cacheExpiryTime` like `initializeGT()` and no longer inherits it. In gt-next, the App Router `GTProvider` from `gt-next/compat` also loads the request locale's dictionaries and streams them to client components, as `GTProvider` did; in the Pages Router, `withGTServerSideProps()` and `withGTStaticProps()` from `gt-next/compat` add `dictionaries` to page props for it. In gt-tanstack-start, `setupRouterGTIntegration({ router })` from `gt-tanstack-start/compat` also loads the request locale's dictionary before render and hydrates the browser from that snapshot. Dictionary dev hot reload keeps working.

  Apps that only use the native APIs no longer ship any dictionary code. gt-next requires the `gt-next/internal/_dictionary` and `_load-dictionary` aliases only from `gt-next/compat` modules, and the gt-tanstack-start Vite plugin serves the dictionary from its own `internal/_compat-config` virtual module, so your dictionary file is bundled only when you import a `/compat` entry. The webpack rule that parses gt-next's ESM dist as `javascript/auto` now detects the dist through `internal/_load-translations.mjs`. The `dictionary` and `loadDictionaryPath` options of `withGTConfig()`, `gt.config.json` and the Vite plugin are unchanged. gt-next no longer treats a `[defaultLocale].json` or `[languageCode].json` file (for example `en.json`) as the dictionary; name the file `dictionary.json` or set the `dictionary` option.

  `@generaltranslation/react-core` keeps the dictionary internals behind `@generaltranslation/react-core/compat`: `InternalGTProvider` no longer accepts `dictionaries` or `onMissingDictionary*`, `internalInitializeGTSRA()` no longer accepts `dictionary` or `loadDictionary`, and the unused legacy `Dictionary` types are removed. The gt-next `GTProvider` type no longer declares the unused `id` prop.

  Migration:

  | Before                                                                                                              | After                                                                                                                                                                                                                                                                                                                                                                                                                      |
  | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `import { useTranslations } from 'gt-react'`                                                                        | `import { useTranslations } from 'gt-react/compat'`                                                                                                                                                                                                                                                                                                                                                                        |
  | `import { GTProvider } from 'gt-react'` with `dictionaries`, `onMissingDictionaryEntry` or `onMissingDictionaryObj` | `import { GTProvider } from 'gt-react/compat'`, which takes the same props when it is given `translations`                                                                                                                                                                                                                                                                                                                 |
  | `initializeGT({ …, dictionary, loadDictionary })`, `initializeGTSPA({ …, dictionary, loadDictionary })` (gt-react)  | `initializeGT({ … })` / `initializeGTSPA({ … })`, then `initializeGTDictionary({ dictionary, loadDictionary, cacheExpiryTime })` from `gt-react/compat`. Pass the `cacheExpiryTime` the dictionaries used before: the one you pass to `initializeGT()`, or `null` where `initializeGT()` defaulted it to `null` (gt-react's browser `initializeGT()`); without it, loaded dictionaries expire after the default 60 seconds |
  | `import { useTranslations } from 'gt-react-native'`                                                                 | `import { useTranslations } from 'gt-react-native/compat'`                                                                                                                                                                                                                                                                                                                                                                 |
  | `<GTProvider dictionaries={…}>`, `initializeGT({ …, dictionary, loadDictionary })` (gt-react-native)                | `GTProvider` and `initializeGTDictionary({ dictionary, loadDictionary, cacheExpiryTime })` from `gt-react-native/compat`, with the `cacheExpiryTime` you pass to `initializeGT()`                                                                                                                                                                                                                                          |
  | `import { useTranslations } from 'gt-next'`                                                                         | `import { useTranslations } from 'gt-next/compat'`                                                                                                                                                                                                                                                                                                                                                                         |
  | `import { getTranslations } from 'gt-next/server'`                                                                  | `import { getTranslations } from 'gt-next/compat/server'`                                                                                                                                                                                                                                                                                                                                                                  |
  | gt-next `GTProvider` streamed dictionaries to client components                                                     | import `GTProvider` from `gt-next/compat`. In the Pages Router, also import `withGTServerSideProps` / `withGTStaticProps` from `gt-next/compat`, which add `dictionaries` to page props                                                                                                                                                                                                                                    |
  | `import { useTranslations, getTranslations } from 'gt-tanstack-start'`                                              | `import { useTranslations, getTranslations } from 'gt-tanstack-start/compat'`, and import `setupRouterGTIntegration` from `gt-tanstack-start/compat` instead of `gt-tanstack-start`                                                                                                                                                                                                                                        |

- [#2505](https://github.com/generaltranslation/gt/pull/2505) [`13dae8a`](https://github.com/generaltranslation/gt/commit/13dae8a080865f0f5527bc9a0dd7ba5245733184) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove the remaining backward compatibility:

  - `<T>` no longer reads `$context`, `$id`, `$maxChars`, `$requiresReview`, `$format`, or `$_hash`; use `context`, `id`, `maxChars`, `requiresReview`.
  - `<LocaleSelector>` drops `customNames`; use `customMapping={{ [locale]: { name } }}`.
  - gt-next: `parseLocale()` no longer detects the locale from request headers, cookies, or `Accept-Language` when Next.js provides none; it uses Next.js `defaultLocale` (or the GT default) and warns, like `withGTStaticProps`. Configure Next.js `i18n`.
  - gt-next and gt-tanstack-start: `compilerOptions.compileTimeHash: false` no longer switches the compiler off; use `compilerOptions.type: 'none'`.
  - gt-next: runtime translation requests no longer send `projectId`, `timeout`, `publish`, `fast`, or `sourceLocale` in request `metadata`.
  - gt-react-native: locale detection drops the fallbacks for unsupported runtimes (Android < 24 and Internet Explorer's `navigator.userLanguage`).

- [#2828](https://github.com/generaltranslation/gt/pull/2828) [`ac272be`](https://github.com/generaltranslation/gt/commit/ac272bea8f66d55e848482a02527b8ca083f143d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `t()` is only available in client-rendered (SPA) apps, so only SPA code can import it:

  - `gt-react` exports `t` only from its browser entry. Its server (Node, `worker`, `workerd`) and `react-server` entries no longer export it, so server-rendered code that imports `t` from `gt-react` fails when the app is built. TypeScript still sees `t`, since every condition except `react-server` shares one declaration file.
  - `gt-tanstack-start` no longer exports `t`.
  - `gt-react/macros`, which set a global `t`, is removed. Import `t` from `gt-react` in the files that use it: the compiler and `gt translate` read only an imported `t`, so a message written with a global `t` is not extracted.

  In a server-rendered app, client-side code included, replace `import { t } from 'gt-react'` or `import { t } from 'gt-tanstack-start'` with `useGT()` in components, `getGT()` in loaders and server functions, or `msg()` with `m()` from `useMessages()` or `getMessages()`.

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

- [#2871](https://github.com/generaltranslation/gt/pull/2871) [`99a2528`](https://github.com/generaltranslation/gt/commit/99a252831f2d315a60845c2093a9066dc6e6ff72) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Tidy the `<T>` props and the message type exports:

  - `<T>` no longer declares or reads the internal props `_locale`, `_enableI18n`, and `_renderPreparedT`; it always renders in the locale from context. The RSC `T` and `Tx` from `@generaltranslation/react-core/components-rsc` still take `_locale` and `_renderPreparedT`, and gt-next passes them there.
  - `gt-i18n` and the framework entries export the type of a `` part`...` `` value as `Part` instead of `Fragment`, which collided with React's `Fragment`.

- [#2674](https://github.com/generaltranslation/gt/pull/2674) [`016ace7`](https://github.com/generaltranslation/gt/commit/016ace732fbb4cabea73d29525fb7033890be719) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gtTanstackStart()` includes the `gtReact()` Vite plugin from `gt-react/vite`, so it passes `GT_PROJECT_ID` and `GT_API_KEY` from the environment or `.env` files to client code: the project ID in every build, and the API key only during `vite dev`. `vite build` output never contains the key. Rename `VITE_GT_PROJECT_ID` and `VITE_GT_DEV_API_KEY` to `GT_PROJECT_ID` and `GT_API_KEY`; the `VITE_` names are no longer read.

  Server code reads both from `process.env`. TanStack Start loads `.env` into `process.env` only while Vite runs (`vite dev`, `vite build`, `vite preview`), so set them in your production server's environment.

- [#2420](https://github.com/generaltranslation/gt/pull/2420) [`002f579`](https://github.com/generaltranslation/gt/commit/002f579af9bdd0585d27a7aaa43eb0a72d253843) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - TanStack Start setup now takes two lines: add `gtTanstackStart()` from `gt-tanstack-start/plugin/vite` to your Vite plugins, and call `setupRouterGTIntegration({ router })` in `getRouter()`. The plugin reads `gt.config.json` and generates the translation loader from `files.gt.output`. Like gt-next, it can also run the GT compiler: set `compilerOptions: { type: 'babel' }`. The compiler now installs with gt-tanstack-start, as with gt-next, and loads only when enabled. The router integration loads translations during SSR, hydrates them on the client, and renders `GTProvider` for you, so apps no longer need a `loadTranslations` file, a root-route loader, or `<GTProvider>`.

  Settings that `gt.config.json` cannot hold are `gtTanstackStart()` options: cookie names, `cacheExpiryTime`, `batchConfig` and `runtimeTranslation`, plus `dictionary`, `loadDictionaryPath` and `loadTranslationsPath` files. Without these options, the plugin finds `dictionary` and `loadDictionary` files in the app root or `src/`, as gt-next does.

  The previous manual setup is removed. Switch to the Vite plugin and the router integration:

  - `initializeGT()` is removed. Pass its settings to `gtTanstackStart()` instead.
  - `gtMiddleware` is removed. Delete it from `requestMiddleware`.
  - The `gt-tanstack-start/server` entrypoint is removed. Import `getLocale`, `getGT` and the other translation functions from `gt-tanstack-start`, which provides them on the server and in the browser.
  - The `GTProvider` and `getTranslationsSnapshot` exports are removed, and so is the root-route loader that used them. The router integration renders the provider.
  - `parseLocale()` is removed. Use `getLocale()`.
  - The `InitializeGTParams` type is removed.

  When `localeRouting` is enabled, `setupRouterGTIntegration` also installs a router URL rewrite: routes and links stay locale-free, non-default locales are prefixed in the URL, and the default locale stays unprefixed. If your app already handles locale prefixes with `{-$locale}` route segments or its own rewrite, pass `localeRewrite: false` to keep your setup.

### Minor Changes

- Export `GTSegment` and `GTSegmentProps` from `gt-tanstack-start` so a subtree can supply its own translations for a locale. Export the existing `GTSegmentProps` type from `gt-next`, where the segment reads the locale automatically.

- [#3302](https://github.com/generaltranslation/gt/pull/3302) [`be8f9b0`](https://github.com/generaltranslation/gt/commit/be8f9b053c2c41248d59ce0057d6549c0345c104) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - React production clients read translation snapshots instead of creating a runtime translation cache and store. The browser loads a locale on demand, shares pending loads and picks up translations that arrive in chunks. Servers, React Native and dictionary integrations still use the cache. No new app configuration is required.

  The ICU, format, core and i18n packages preserve module boundaries in their ESM builds so bundlers can leave out the parser and runtime translation code that an app does not use.

  For callers of `InternalGTProvider`, replace `translations={{}} i18nStore={sourceOnlyI18nStore}` with `translations={null}` and remove the `sourceOnlyI18nStore` import from `@generaltranslation/react-core/pure`. On the public `GTProvider`, omit `translations` and pass a `fallback` as before.

  For callers of `gt-i18n/internal`:

  - Replace `await config.getTranslationRuntime()` with `new GTRuntime(getTranslationRuntimeParams(config))`. Import `GTRuntime` from `generaltranslation/runtime` and `getTranslationRuntimeParams` from `gt-i18n/internal`.
  - Replace `config.isDevHotReloadEnabled()` with `isDevHotReloadEnabled(config)` and `cache.getVersionId()` with `config.getVersionId()`.
  - Pass `lookupTranslation` to `createGT` and `createMessages`. Use `lookupCachedTranslation` for the previous cache behavior.

- [#2547](https://github.com/generaltranslation/gt/pull/2547) [`c5275b4`](https://github.com/generaltranslation/gt/commit/c5275b4cd6961f7e6237f0ba95e4fe46c37117bd) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add tagged-template message trees from `gt-i18n` to the framework entries. Each main entry exports the `plural`, `ordinal`, `select`, `num`, `date`, `part`, and `derive` helpers, `n` for the plural count, and the `GT`, `GTOptions`, `Placeholder`, and `Part` types. The `t` tag is only for client-rendered (SPA) apps, so only `gt-react`'s browser entry and `@generaltranslation/react-core/pure` export it; server-rendered apps use `useGT()` in components and `getGT()` on the server.

  - `@generaltranslation/react-core`: `useGT()` from `/hooks` returns a GT bound to the render locale. It reads the provider's translations, then the translation cache, and in dev hot reload it sends misses for runtime translation and re-renders when they arrive. `t` from `/pure` works only in client-rendered (SPA) apps, where module-level calls work too; in a server-rendered app every call throws in development and renders the source with an error in production. Messages render untranslated when i18n is disabled or the requested locale needs no translation.
  - `gt-react` and `gt-react-native`: the react-core client surface, without `t` in React Native. Under `react-server`, `gt-react` resolves to an RSC variant, where `useGT()` waits for the request locale's translations and `t` is not exported.
  - `gt-next` exports `useGT()` instead of `t`. `gt-next/server` exports an async `getGT()` for the request locale.
  - `gt-tanstack-start` exports an async `getGT()` bound to the request on the server and to the browser locale in the browser. It exports no `t`, since TanStack Start renders on the server.
  - `gt-node`: an async `getGT()` for the current `withGT()` locale.

- [#2631](https://github.com/generaltranslation/gt/pull/2631) [`5ccf4ef`](https://github.com/generaltranslation/gt/commit/5ccf4ef589432942728b68bd1884021931eeb723) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add deferred messages to the framework entries. Each main entry exports `msg`, `mSource` and the `M` and `Msg` types from `gt-i18n`, plus an `m` beside each `GT`: `useMessages()` wherever `useGT()` is exported (react-core, gt-react, gt-react-native, gt-next and gt-tanstack-start, with the gt-react and gt-next RSC variants waiting for the request locale's translations), and an async `getMessages()` wherever `getGT()` is (`gt-next/server`, `gt-node` and `gt-tanstack-start`). ``m(msg`...`)`` renders the message in the bound locale like `useGT()` and `getGT()` do.

- [#2679](https://github.com/generaltranslation/gt/pull/2679) [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `num()`, `date()` and the new `time()` split their options. Message options (`style`, `unit`, date and time fields) are part of the message and must be one literal. `date()` and `time()` name their style `style`, as `num()` does: `date({ due }, { style: 'medium' })` and `time({ start }, { style: 'short' })`, not Intl's `dateStyle` and `timeStyle`. Formatting context, such as `currency` or `timeZone`, may be any value and never changes the message's hash, so `currency: order.currency` is translated once; a `Msg` carries it in `formats`, which is `{}` when there is none. A `timeZone` in `gt.config.json`, `initializeGT()` or `withGTConfig()` sets the default time zone of every date and time formatted without one, in a message or in `<DateTime>`; the `GT` class takes the same `timeZone`. A message without placeholders is one string tree, so its hash changes once.

- [#3062](https://github.com/generaltranslation/gt/pull/3062) [`1c1fd0a`](https://github.com/generaltranslation/gt/commit/1c1fd0a5979a88184d3c096eb2f1b64a94b7f6a9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `isMsg` is exported from `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next`, `gt-tanstack-start` and `gt-node`, and from the `/testing` entries of `gt-react` and `gt-react-native`. It is the check `m()` uses to accept a `Msg`, so a `Msg` that arrives as JSON, from storage or across a schema can be validated before rendering: `isMsg(JSON.parse(body))`. It checks structure only, not that the value came from `msg()` or that `m()` can render its values with its formats. It checks the name and type of each formatting option, not its value: `{ hourCycle: 'h13' }` passes, and Intl rejects it with a `RangeError` when `m()` renders the message. The `Msg` type says the same: each option in `formats` is typed as a string, number or boolean, not as one of the values Intl allows. `msg('Save')` returns a string, which is not a `Msg`; to accept anything `msg()` returns, check `typeof value === 'string' || isMsg(value)`. `isMsg` and `m()` now also reject a message whose `values` or `formats` is an array, whose `maxChars` is `null`, or whose `formats` holds an entry that is not a formatting context: an option of the wrong type, like `{ currency: 123 }`, or an option that belongs to the message, like `style`.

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

- [#2563](https://github.com/generaltranslation/gt/pull/2563) [`63b6748`](https://github.com/generaltranslation/gt/commit/63b6748a6031e2189db539af6600fae2443f98f9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Each package ships `config-schema.json`, the JSON Schema of a `gt.config.json` for a project that uses it: the gt CLI's keys and the package's own, and no others. Point `$schema` at it, as `gt init` does: `"$schema": "./node_modules/gt-next/config-schema.json"`.

- [#2927](https://github.com/generaltranslation/gt/pull/2927) [`7d841de`](https://github.com/generaltranslation/gt/commit/7d841de0fa7887c536ebcabad1142316aa35a0e7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `<N />` is the count of the `<Plural>` it is in, formatted as a number, as `#` is in ICU.

  ```tsx
  <Plural n={count} one='One file'>
    <N /> files
  </Plural>
  ```

  Use it instead of `<Num>{count}</Num>` for the count. A translation can then show the count in any branch: English `one` only covers 1, so "One file" has none, but Russian uses `one` for 21 and 31 too and renders "21 файл". `<N />` takes no props. With no `<Plural>` to give it a count, it is an error in development and renders nothing in production.

  It is stored as a variable of the new type `#`, which the runtime fills from the plural's `n` wherever a translation puts it.

### Patch Changes

- [#2815](https://github.com/generaltranslation/gt/pull/2815) [`346b23e`](https://github.com/generaltranslation/gt/commit/346b23eedf321946521c98a9e8e4c0eab50a0b27) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The web SDKs share credential resolution, request negotiation, browser cookies and Vite integration through `@generaltranslation/web`. `gtReact()` still exposes `GT_PROJECT_ID` to client code, and `GT_API_KEY` only while the dev server runs, and production browser code still drops an API key with a warning. Vite preview no longer receives development credentials.

  Each Vite dev server supplies its own `.env` credentials to the code it transforms without writing them to `process.env`. Server code that Vite leaves external needs explicit credentials or shell environment variables.

  Vite SSR builds using the framework plugin retain the build's `GT_PROJECT_ID` without embedding `GT_API_KEY`.

  For internal integrations, replace `gt-i18n/internal/request` with `@generaltranslation/web/server`. Move browser cookie reads and writes from `gt-i18n/internal/cookies` to `@generaltranslation/web/client`, and cookie names and `getCookieValue` to `@generaltranslation/web/cookies`. Application imports from the framework SDKs are unchanged.

- [#2708](https://github.com/generaltranslation/gt/pull/2708) [`96f428a`](https://github.com/generaltranslation/gt/commit/96f428a194a915560cef68d1d25169e061e87372) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove duplicate and unused type exports.

  - `import type { UseTranslationsFunction } from 'gt-react/compat'` (also `gt-react-native/compat` and `gt-tanstack-start/compat`): use `TFunctionType` from the same entry. From `gt-next/compat`, use `TFunctionType` from `gt-next/compat/server`; from `@generaltranslation/react-core/compat`, use `TFunctionType` from `gt-i18n/internal/compat`.
  - `@generaltranslation/react-core/pure` no longer exports the `OnMissingTranslation` and `VariableProps` types.
  - `@generaltranslation/react-core/components-rsc` no longer exports the `RenderDefaultChildrenArgs`, `RenderPreparedTParams` and `RenderTranslatedChildrenArgs` types.
  - `I18nCacheConfig` from `gt-i18n/internal` no longer has `projectId`, `apiKey` and `runtimeUrl`; `I18nCache` never read them.

- [#2590](https://github.com/generaltranslation/gt/pull/2590) [`cf7029c`](https://github.com/generaltranslation/gt/commit/cf7029cd9159768261517eea9d5a708640d383b8) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Move the dictionary (compat) internals to their own internal subpaths, `gt-i18n/internal/compat` and `@generaltranslation/react-core/compat`, so CommonJS builds of the native entries no longer load the dictionary runtime. `gt-i18n/internal` and `@generaltranslation/react-core/{pure,hooks,components}` no longer export it. No public API change.

- [#3080](https://github.com/generaltranslation/gt/pull/3080) [`02b39df`](https://github.com/generaltranslation/gt/commit/02b39dfa1cb1c2129f420bd0eb5c4e4733bbe4ad) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The bundler plugin now runs before the other transforms of a build, so it reads each file as it was written. This fixes builds that use React Compiler, where a valid `<T>` failed with `The <T> component cannot contain any dynamic content. Wrap the "t1" variable in a <Var> component`: React Compiler had moved the children of the `<T>` into variables before the plugin read them.

  - In Vite and Rollup the plugin's transform is first wherever the plugin is listed in `plugins`. In webpack and rspack it is a pre-loader. An esbuild build already gave it source files.
  - A file now reaches the plugin as TypeScript and JSX, and leaves it as TypeScript and JSX with a `_hash` on each `<T>`. The hashes do not change.
  - When another plugin does run React Compiler first, as an earlier plugin of a Rollup build can, the build no longer fails. In such a file each `<T>` is hashed in the browser and not checked, and text that `enableAutoJsxInjection` would wrap is left untranslated. The plugin says so once, and a build with `experimentalSplitTranslations.minifyHashes` names the file among those whose messages it cannot tell.
  - A tag whose declaration asserts a type, as in `const t = useGT() as GT`, still gets its templates hashed, here and in the Babel plugin `precomputeMessages`.
  - `gt-tanstack-start` keeps that order for the compiler plugin it adds with `compilerOptions: { type: 'babel' }`.

- [#3195](https://github.com/generaltranslation/gt/pull/3195) [`2e3cb1c`](https://github.com/generaltranslation/gt/commit/2e3cb1c61fb9c697fbf7b7a5dbfc27182666c9f2) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A condition store's `setLocale()`, and `updateLocale()` on the browser store, are now typed to take a locale the config has matched. Passing a raw string to the store that `createOrUpdateBrowserConditionStore()` returns is a type error; call `setLocale()` from `gt-react`, which matches it. Inside gt-next and gt-tanstack-start, the locale registered for a request and the locale a link is prefixed with are typed the same way. Everything an app passes in or reads back (`setLocale()`, `getLocale()`, `getDefaultLocale()`, the hooks) is still a plain `string`.

- [#3242](https://github.com/generaltranslation/gt/pull/3242) [`4e78cca`](https://github.com/generaltranslation/gt/commit/4e78ccaafcbe82866eff24857f08730618cf6e32) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Declare the type packages that the published declarations import. The React packages list `@types/react` as an optional peer dependency, from the oldest version their declarations and client components type-check with: 18.2.8 for `gt-react`, `gt-next`, `gt-tanstack-start` and `@generaltranslation/react-core`, 18.2.6 for `gt-rrweb`, and 19.0.0 for `gt-react-native` and `gt-payload`. In a pnpm workspace with `hoist=false` where only the app, not the workspace root, depends on `@types/react`, TypeScript could not find React's types from inside these packages, and with `skipLibCheck` on, component props silently became `any`. `GTProvider` from `gt-react/testing` and `gt-react-native/testing` returns `ReactElement`, where its inferred type needed `@types/react` 19.1. `gt-react-native` lists `@types/babel__core` as a dependency, for the types of `gt-react-native/plugin`. `gt-remark` lists `unified` and `@types/mdast` as dependencies, like other remark plugins. `gt-react` no longer lists `react-dom` as a peer dependency, because it does not import it. No public API changes.

- [#3161](https://github.com/generaltranslation/gt/pull/3161) [`3bd3ffd`](https://github.com/generaltranslation/gt/commit/3bd3ffdb229703193d3ef749a271b4bb53c0db1b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The READMEs of `gt-react` and `gt-react-native` say how to test a change of locale, which the testing entries do not render, and `gt-react-native`'s names its testing entry. `gt-tanstack-start`'s says that it has no exported `t` or `m`, and that browser code outside components calls `getGT()` or `getMessages()`.

- [#3256](https://github.com/generaltranslation/gt/pull/3256) [`568b308`](https://github.com/generaltranslation/gt/commit/568b3082c06eabf60565a865bbaf1a43c86f493e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Move `parseAcceptLanguage` from `gt-i18n/internal` to `@generaltranslation/web/server` and update internal callers. `gt-next/middleware` no longer loads `gt-i18n/internal`, `generaltranslation/runtime` or `@generaltranslation/api`, which makes it about 40% smaller.

- [#3039](https://github.com/generaltranslation/gt/pull/3039) [`8335dab`](https://github.com/generaltranslation/gt/commit/8335dabbd1809e0be625bd17ab46224dc52e69c3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The API client for runtime translation is loaded by the first runtime translation request instead of with the app. A production browser never holds an API key, so it never sends one, and its app did not need the client, about 18 kB minified. A bundler that splits code, such as Vite, webpack or Turbopack, now writes the client to a chunk of its own, which an app on gt-react, gt-next or gt-tanstack-start no longer loads up front. Metro keeps it in the one bundle and runs it on first use. A server loads it on the first request that translates at runtime.

  A request without a project ID or an API key rejects before loading the runtime client.

- [#2731](https://github.com/generaltranslation/gt/pull/2731) [`ada6894`](https://github.com/generaltranslation/gt/commit/ada6894744c2c8b32bb2866bc2cf80aaca035626) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Rename three names to match `GLOSSARY.md`. No behavior changes.

  - The `Message` type in `gt-i18n/types`, a string message with its metadata as passed to `getGT()` and `useGT()`, was renamed `RegisteredMessage` and then removed, since those functions take no messages now (see the tagged-template API changeset). `Message` is left to mean a message tree and its formats.
  - `hashMessage` in `gt-i18n/internal` is now `hashContent`: it hashes content in any data format, JSX included.
  - `LocaleConfig.formatMessageTree()` takes the data for its variables as `values`, not `variables`, as `formatMessageTree` does everywhere else. This also applies to `LocaleConfig` in `generaltranslation` and `I18nConfig` in `gt-i18n`.

- [#3170](https://github.com/generaltranslation/gt/pull/3170) [`4353e1b`](https://github.com/generaltranslation/gt/commit/4353e1bad3268f50b750a6226f595cf44106da31) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** there is one kind of condition store. The "readonly" and "writable" names said nothing any more: both contracts had `getLocale()` and `setLocale()`, and every accessor read the same slot.

  - `gt-i18n/internal`: `ReadonlyConditionStoreInterface` and `WritableConditionStoreInterface` are one `ConditionStoreInterface`. `WritableConditionStore` is `ConditionStore`, and `ReadonlyConditionStore`, whose `setLocale()` did nothing, is removed: the testing entries, its one user, keep a store of their own.
  - `@generaltranslation/react-core/pure`: `getReadonlyConditionStore()` and `setReadonlyConditionStore()` are `getConditionStore()` and `setConditionStore()`, with `isConditionStoreInitialized()`.

  To migrate, rename the imports. Nothing behaves differently.

- [#2976](https://github.com/generaltranslation/gt/pull/2976) [`85454c2`](https://github.com/generaltranslation/gt/commit/85454c2fdd6cf64da718bbd0a340df729410dc23) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `<Plural>` and `<Ordinal>` in gt-react and gt-svelte select by the code of a `customMapping` alias. An alias that `Intl` cannot read, like `portal_fr` for `fr`, threw a `RangeError`, and one it can read, like `pirate`, selected by the rules of the host's locale.

  `GTIntl` gains `getPluralRules()`, the plural rules of its target locale, and the `GTIntl` of `generaltranslation` gains `getPluralForm(n, forms)`, which picks a branch by them. Both read a locale alias as its code, like the formatters.

- [#2561](https://github.com/generaltranslation/gt/pull/2561) [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove runtime checks that TypeScript already guarantees and duplicated locale resolution. gt-react's browser condition store now resolves the locale once on initialization and server updates, and gt-vue's `initializeGTSPA()` builds its locale matcher once instead of on every lookup. Translation hashes do not change.

  Two observable changes:

  - `generaltranslation`: runtime translation results from the General Translation API are no longer shape-checked on the client; their type comes from the generated API client. A successful result whose `translation` did not match its `dataFormat` used to become `{ success: false, error: 'Invalid translation returned', code: 500 }`; it is now returned as the service sent it. Failed requests, missing entries (`'No translation returned'`) and network errors behave as before.
  - `gt-tanstack-start`: request locales are now resolved against the configuration that `initializeGT()` already loaded, instead of a copy rebuilt on every request. That configuration always includes `defaultLocale` among the supported locales, so with `defaultLocale: 'en'`, `locales: ['fr']` and `Accept-Language: en, fr`, the request locale is now `en` (previously `fr`), matching path-based locale detection.

- [#2701](https://github.com/generaltranslation/gt/pull/2701) [`e29f6f9`](https://github.com/generaltranslation/gt/commit/e29f6f991145fb02691ecdd98514844f131e212c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Resolve option defaults once, where the options are accepted, and pass required values to the code below. No behaviour change for apps.

  - `@generaltranslation/api` exports `DEFAULT_TIMEOUT_MS`, the default request timeout.
  - `gt-i18n/internal`: `I18nConfig`'s `resolveSupportedLocale(candidates)` no longer takes a config override and uses the configuration GT was initialized with. `determineSupportedLocale(candidates)` is removed; use `determineLocale(candidates)`, which matches the same way. `LocaleResolverConfig` is no longer exported.
  - `gt-i18n/internal/compat`: `new DictionaryManager()` takes a config with `dictionary`, `loadDictionary` and `cacheExpiryTime` all set. `initializeDictionaryManager()` still accepts the optional params and fills in the defaults.

- [#3328](https://github.com/generaltranslation/gt/pull/3328) [`3d868dd`](https://github.com/generaltranslation/gt/commit/3d868dd6ad350c672339a031cc23024024d525af) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Next.js App Router and TanStack Start now render the translations they supply directly, so bundlers can drop the self-loading provider. The public `GTProvider` still loads translations when none are supplied.

- [#3332](https://github.com/generaltranslation/gt/pull/3332) [`20222d5`](https://github.com/generaltranslation/gt/commit/20222d5ca9e6f5a196fa17a1cdd9cb1e5264d808) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Clarify parameter, option and component prop descriptions and defaults in IntelliSense and the v12 SDK reference. Runtime behavior is unchanged.

- [#3326](https://github.com/generaltranslation/gt/pull/3326) [`93a3f81`](https://github.com/generaltranslation/gt/commit/93a3f81c4aff5337fc848d4dbd7cfc05e4e922ce) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Let browser bundlers drop unused translation functions when importing `msg`, `getLocale`, `getGT` or `getMessages`.

- [#2420](https://github.com/generaltranslation/gt/pull/2420) [`002f579`](https://github.com/generaltranslation/gt/commit/002f579af9bdd0585d27a7aaa43eb0a72d253843) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Match the TanStack Router basepath case-insensitively when reading a locale from the URL, as TanStack Router does, so `/APP/fr/about` keeps its `fr` locale.

- [#2570](https://github.com/generaltranslation/gt/pull/2570) [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Re-export components, hooks, and functions from the package that defines them (`@generaltranslation/react-core`, `gt-i18n`, `generaltranslation`) instead of through `gt-react`. No public API change.

- [#2530](https://github.com/generaltranslation/gt/pull/2530) [`b828874`](https://github.com/generaltranslation/gt/commit/b8288742e87dfc926e5aa73d3b2ba5f45529b221) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Apps without `localeRouting` no longer ship gt-tanstack-start's locale routing code to the browser. The Vite plugin resolves it only when `gt.config.json` enables `localeRouting`.

- [#2419](https://github.com/generaltranslation/gt/pull/2419) [`85eab51`](https://github.com/generaltranslation/gt/commit/85eab51866b70b107690dff7b50af9a2d887dee5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Server APIs such as `getLocale()` and `getGT()` resolve the locale once per request from TanStack Start's own request context. gt-tanstack-start also exports the components the GT compiler injects, so the compiler's automatic JSX injection works with imports from `gt-tanstack-start`.

- [#3186](https://github.com/generaltranslation/gt/pull/3186) [`02b8fa2`](https://github.com/generaltranslation/gt/commit/02b8fa29605da48fceb788ffd6e1ed900c66d7bc) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - With `localeRouting`, a supported locale in the URL is used as is: choosing the locale from the path no longer reads the locale cookie and the `Accept-Language` header or browser languages to match it again. The server still writes the locale cookie. Links generated on the server use the request's locale without matching it again for every link.

- [#3348](https://github.com/generaltranslation/gt/pull/3348) [`9f80f30`](https://github.com/generaltranslation/gt/commit/9f80f30b85fc6bd6c66b36ac552b8e513f66ccd0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Fix missing GT configuration in Vite dev servers that prebundle server dependencies, including TanStack Start apps using the Cloudflare Vite plugin.

- [#2895](https://github.com/generaltranslation/gt/pull/2895) [`291e3ae`](https://github.com/generaltranslation/gt/commit/291e3ae21099c547e62beaba500e871ca2e65f8a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Translations keep loading after Vite restarts its dev server. The server set GT up once per process, so after a restart it kept calling the translation loader, and the dictionary loader, of the closed module runner: locales that had not been loaded yet rendered untranslated with `Vite module runner has been closed`. The server now sets GT up again after a restart.

- [#2573](https://github.com/generaltranslation/gt/pull/2573) [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Import types and helpers from their single owning entry now that the types-only subpaths are removed. No public API change.
- Updated dependencies [[`40fea81`](https://github.com/generaltranslation/gt/commit/40fea81112aaf0290c6cb5132be123ceeb144f9b), [`346b23e`](https://github.com/generaltranslation/gt/commit/346b23eedf321946521c98a9e8e4c0eab50a0b27), [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07), [`568b308`](https://github.com/generaltranslation/gt/commit/568b3082c06eabf60565a865bbaf1a43c86f493e), [`8525f79`](https://github.com/generaltranslation/gt/commit/8525f79a1cced1f57ab7a1e6e383d56a9f1f96df), [`0a1d1aa`](https://github.com/generaltranslation/gt/commit/0a1d1aa169049e6e5a5f08a7fd9ce6476df239b4), [`8de189a`](https://github.com/generaltranslation/gt/commit/8de189a8b4f4cc54af63fb412ef26b39deb389d7), [`96f428a`](https://github.com/generaltranslation/gt/commit/96f428a194a915560cef68d1d25169e061e87372), [`96f428a`](https://github.com/generaltranslation/gt/commit/96f428a194a915560cef68d1d25169e061e87372), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`c2f4c18`](https://github.com/generaltranslation/gt/commit/c2f4c18e71b1dbe6225b7a5db28befb359341da6), [`22b6915`](https://github.com/generaltranslation/gt/commit/22b6915da8334ed93e0c53d5ebc5b11906de33df), [`be8f9b0`](https://github.com/generaltranslation/gt/commit/be8f9b053c2c41248d59ce0057d6549c0345c104), [`3bedb87`](https://github.com/generaltranslation/gt/commit/3bedb8730bfe6607c80b10d26f5aba1c65295ccc), [`cf7029c`](https://github.com/generaltranslation/gt/commit/cf7029cd9159768261517eea9d5a708640d383b8), [`ad3aa42`](https://github.com/generaltranslation/gt/commit/ad3aa42a6578232867a8f330236cd745817800b7), [`a782150`](https://github.com/generaltranslation/gt/commit/a7821509691f6d828e6624512c88c510f7e52a0d), [`cfc18b7`](https://github.com/generaltranslation/gt/commit/cfc18b7a75901e621d609f93426ddb5eb55d5545), [`70e3b41`](https://github.com/generaltranslation/gt/commit/70e3b41835b6718c166c9332f96e170310f45122), [`8065d02`](https://github.com/generaltranslation/gt/commit/8065d02c6d2beb75a501ccea688be0d210f2f8ba), [`030bfd3`](https://github.com/generaltranslation/gt/commit/030bfd36f64c93bd4e081fdd7989d14e2e5fab18), [`42e739c`](https://github.com/generaltranslation/gt/commit/42e739c4f996e4790a8bd427e6cd6f13d2a889df), [`9da4e35`](https://github.com/generaltranslation/gt/commit/9da4e352c0fab66c179362b76b7a8ca0089e8b26), [`ea429a2`](https://github.com/generaltranslation/gt/commit/ea429a2735d3bc7364db9254b8efc4bd1f2cf1c5), [`cf7029c`](https://github.com/generaltranslation/gt/commit/cf7029cd9159768261517eea9d5a708640d383b8), [`a28e658`](https://github.com/generaltranslation/gt/commit/a28e658badda299e0092d88aadca1ab3ad93712a), [`a240288`](https://github.com/generaltranslation/gt/commit/a2402887bc71349e27d15f8b4177c7aa4c93d358), [`aeae782`](https://github.com/generaltranslation/gt/commit/aeae782afb175166af57520ee5719c12b6386d70), [`fcc6f14`](https://github.com/generaltranslation/gt/commit/fcc6f14a7ea72c7825c01d0aa553ec1e68d8bb54), [`d6bd05d`](https://github.com/generaltranslation/gt/commit/d6bd05d59af001e1be71ebbe626c2b60c6040a96), [`9bb72bc`](https://github.com/generaltranslation/gt/commit/9bb72bcf0b4daae6b1b166b3cea71e5b9b56a95c), [`13dae8a`](https://github.com/generaltranslation/gt/commit/13dae8a080865f0f5527bc9a0dd7ba5245733184), [`09ee09f`](https://github.com/generaltranslation/gt/commit/09ee09f14f409fd61fd48a1c1e51f4b1b8a738b5), [`02b39df`](https://github.com/generaltranslation/gt/commit/02b39dfa1cb1c2129f420bd0eb5c4e4733bbe4ad), [`8954422`](https://github.com/generaltranslation/gt/commit/8954422d08e79e40fa71856c2d8b6f75375c85c6), [`d08af73`](https://github.com/generaltranslation/gt/commit/d08af7322d453625afeed5b0442efca25d93ffba), [`85eab51`](https://github.com/generaltranslation/gt/commit/85eab51866b70b107690dff7b50af9a2d887dee5), [`ac272be`](https://github.com/generaltranslation/gt/commit/ac272bea8f66d55e848482a02527b8ca083f143d), [`d289fc7`](https://github.com/generaltranslation/gt/commit/d289fc70bcb71caaf3e6f0ea9a83a4c043daf4b2), [`f3ed76d`](https://github.com/generaltranslation/gt/commit/f3ed76d6ea74c1f17f00d18076d8987de9801270), [`63b6748`](https://github.com/generaltranslation/gt/commit/63b6748a6031e2189db539af6600fae2443f98f9), [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07), [`abe044d`](https://github.com/generaltranslation/gt/commit/abe044d36cad1a72c638ffb588b0a9cec7d5ddaf), [`fe4db82`](https://github.com/generaltranslation/gt/commit/fe4db8263a53990c0645a54034a789a945443812), [`2e3cb1c`](https://github.com/generaltranslation/gt/commit/2e3cb1c61fb9c697fbf7b7a5dbfc27182666c9f2), [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`2c3f4f6`](https://github.com/generaltranslation/gt/commit/2c3f4f63d93b5427ee39c007f12add558597ffd5), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`63b6748`](https://github.com/generaltranslation/gt/commit/63b6748a6031e2189db539af6600fae2443f98f9), [`ea429a2`](https://github.com/generaltranslation/gt/commit/ea429a2735d3bc7364db9254b8efc4bd1f2cf1c5), [`8f82244`](https://github.com/generaltranslation/gt/commit/8f822443ec1e91fa3fddde0e9ddca92178a13ecf), [`da7213c`](https://github.com/generaltranslation/gt/commit/da7213ce0275762885384baff6074a77c1cb8d5d), [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b), [`4b6ea22`](https://github.com/generaltranslation/gt/commit/4b6ea2280aa54d1b9008c71eed664ab1bcead635), [`da7af80`](https://github.com/generaltranslation/gt/commit/da7af805d46b3f7085b1dd3c3f1fd1783db4df3c), [`fa6bee9`](https://github.com/generaltranslation/gt/commit/fa6bee9f4b5015e4f6d354b8edfb84d6f4ec1006), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`fcf06f1`](https://github.com/generaltranslation/gt/commit/fcf06f1fa1ca79e5e28b464fa1824dee124b701d), [`e43db74`](https://github.com/generaltranslation/gt/commit/e43db745b64eb982709ac7a72ca8199e53a9211f), [`3a8cb11`](https://github.com/generaltranslation/gt/commit/3a8cb11ae99ae5d1e4deed499e5c556aecf7461b), [`2c3f4f6`](https://github.com/generaltranslation/gt/commit/2c3f4f63d93b5427ee39c007f12add558597ffd5), [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf), [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67), [`4e78cca`](https://github.com/generaltranslation/gt/commit/4e78ccaafcbe82866eff24857f08730618cf6e32), [`3bd3ffd`](https://github.com/generaltranslation/gt/commit/3bd3ffdb229703193d3ef749a271b4bb53c0db1b), [`6482d96`](https://github.com/generaltranslation/gt/commit/6482d96c2911ccc3764ea3139eca278b34a5fe7a), [`016ace7`](https://github.com/generaltranslation/gt/commit/016ace732fbb4cabea73d29525fb7033890be719), [`bb107a8`](https://github.com/generaltranslation/gt/commit/bb107a80392a877076b96baed72cb14184b39a54), [`0f455d5`](https://github.com/generaltranslation/gt/commit/0f455d5a7e5e2e4c74be14cc7a6f4361c068f218), [`bb107a8`](https://github.com/generaltranslation/gt/commit/bb107a80392a877076b96baed72cb14184b39a54), [`90042b1`](https://github.com/generaltranslation/gt/commit/90042b1fd35a046fe144d31f4f526682a51a3470), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`3832c15`](https://github.com/generaltranslation/gt/commit/3832c1538258281f066cc35a1851f897525d80a5), [`da7213c`](https://github.com/generaltranslation/gt/commit/da7213ce0275762885384baff6074a77c1cb8d5d), [`cdee423`](https://github.com/generaltranslation/gt/commit/cdee4235e61fa8e4ca35ab8ee002a634a2a30b9e), [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f), [`6440bd1`](https://github.com/generaltranslation/gt/commit/6440bd10bada166a09960c515615009b4705bc21), [`c5275b4`](https://github.com/generaltranslation/gt/commit/c5275b4cd6961f7e6237f0ba95e4fe46c37117bd), [`5ccf4ef`](https://github.com/generaltranslation/gt/commit/5ccf4ef589432942728b68bd1884021931eeb723), [`cdee423`](https://github.com/generaltranslation/gt/commit/cdee4235e61fa8e4ca35ab8ee002a634a2a30b9e), [`5e95a50`](https://github.com/generaltranslation/gt/commit/5e95a5053824c896b3de50160a55dfb45237412b), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`5ccf4ef`](https://github.com/generaltranslation/gt/commit/5ccf4ef589432942728b68bd1884021931eeb723), [`cc73381`](https://github.com/generaltranslation/gt/commit/cc73381cc669133956a183e776a14d4beaaa3920), [`afb09a5`](https://github.com/generaltranslation/gt/commit/afb09a5c9e66f83b108d6d230214b2cd192203d7), [`f88a4dc`](https://github.com/generaltranslation/gt/commit/f88a4dcaa0e97ab9f0da9ad7f87e8c66026d5bce), [`8936615`](https://github.com/generaltranslation/gt/commit/893661524bc1143295b4e3b9f0dc71ead77a8a31), [`cf7029c`](https://github.com/generaltranslation/gt/commit/cf7029cd9159768261517eea9d5a708640d383b8), [`d0e7543`](https://github.com/generaltranslation/gt/commit/d0e7543267e575f7e7e55e832c39ffe0350441aa), [`85eab51`](https://github.com/generaltranslation/gt/commit/85eab51866b70b107690dff7b50af9a2d887dee5), [`fd203cc`](https://github.com/generaltranslation/gt/commit/fd203cc20588a090d997fd6ccca43b36a4dfc99c), [`1c1fd0a`](https://github.com/generaltranslation/gt/commit/1c1fd0a5979a88184d3c096eb2f1b64a94b7f6a9), [`a8c5d19`](https://github.com/generaltranslation/gt/commit/a8c5d197830afb5715f5502af44e5b947575404c), [`cdee423`](https://github.com/generaltranslation/gt/commit/cdee4235e61fa8e4ca35ab8ee002a634a2a30b9e), [`c5273e3`](https://github.com/generaltranslation/gt/commit/c5273e3ee4de5ea9162201d7e53620929c82de83), [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b), [`568b308`](https://github.com/generaltranslation/gt/commit/568b3082c06eabf60565a865bbaf1a43c86f493e), [`22a0875`](https://github.com/generaltranslation/gt/commit/22a0875cb42410697b7f252c86a2762a793e70dc), [`8335dab`](https://github.com/generaltranslation/gt/commit/8335dabbd1809e0be625bd17ab46224dc52e69c3), [`63b6748`](https://github.com/generaltranslation/gt/commit/63b6748a6031e2189db539af6600fae2443f98f9), [`8936615`](https://github.com/generaltranslation/gt/commit/893661524bc1143295b4e3b9f0dc71ead77a8a31), [`da7213c`](https://github.com/generaltranslation/gt/commit/da7213ce0275762885384baff6074a77c1cb8d5d), [`8936615`](https://github.com/generaltranslation/gt/commit/893661524bc1143295b4e3b9f0dc71ead77a8a31), [`99eb3e9`](https://github.com/generaltranslation/gt/commit/99eb3e9561772d1b05b0461c6c902475ed345eb4), [`fcc6f14`](https://github.com/generaltranslation/gt/commit/fcc6f14a7ea72c7825c01d0aa553ec1e68d8bb54), [`13dae8a`](https://github.com/generaltranslation/gt/commit/13dae8a080865f0f5527bc9a0dd7ba5245733184), [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f), [`7bcbcc0`](https://github.com/generaltranslation/gt/commit/7bcbcc0503f103582fc2a07898a126d8ca46a3bb), [`d170ec4`](https://github.com/generaltranslation/gt/commit/d170ec4403a962ef5b4b816e3393a7c5a17b4dfc), [`02b8fa2`](https://github.com/generaltranslation/gt/commit/02b8fa29605da48fceb788ffd6e1ed900c66d7bc), [`1c369b6`](https://github.com/generaltranslation/gt/commit/1c369b61be4c4f3e634a0b40f94e51d6b0cd6f05), [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf), [`550e8ca`](https://github.com/generaltranslation/gt/commit/550e8caf7e83ee81103a229f8f2992193866b7bd), [`550e8ca`](https://github.com/generaltranslation/gt/commit/550e8caf7e83ee81103a229f8f2992193866b7bd), [`3bedb87`](https://github.com/generaltranslation/gt/commit/3bedb8730bfe6607c80b10d26f5aba1c65295ccc), [`25de010`](https://github.com/generaltranslation/gt/commit/25de010f11444b51953d21d56ded5031b59344aa), [`3c013b5`](https://github.com/generaltranslation/gt/commit/3c013b5bb8f572a4014df12bd78dba243b24099b), [`12b611f`](https://github.com/generaltranslation/gt/commit/12b611f4467ffd13c4749a038c5ae967f5b534c1), [`726168a`](https://github.com/generaltranslation/gt/commit/726168a36d149b60dccb3c84d59cda64c8413460), [`67eeb1d`](https://github.com/generaltranslation/gt/commit/67eeb1d720d272e5b138d1c45f815ce24f8e1f45), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279), [`5cb51b4`](https://github.com/generaltranslation/gt/commit/5cb51b453238dae971e85b5437ab63902fffddf6), [`911fad6`](https://github.com/generaltranslation/gt/commit/911fad631e1010bec3808c408cad9d054a1df9cd), [`c0f8d3d`](https://github.com/generaltranslation/gt/commit/c0f8d3db3f41915ab1cf677537fe2776f9cbaf84), [`b078069`](https://github.com/generaltranslation/gt/commit/b0780694a444ac3c8a08b91ad7753758c3e79e05), [`63b6748`](https://github.com/generaltranslation/gt/commit/63b6748a6031e2189db539af6600fae2443f98f9), [`e1753e2`](https://github.com/generaltranslation/gt/commit/e1753e238cf2fe498796d94f33df6ef9359a5040), [`f612925`](https://github.com/generaltranslation/gt/commit/f612925b2a2684603e8be19f920e4781a769ec68), [`a191c9a`](https://github.com/generaltranslation/gt/commit/a191c9a9793f4f402b23bc3be4920af8c734f6d1), [`ada6894`](https://github.com/generaltranslation/gt/commit/ada6894744c2c8b32bb2866bc2cf80aaca035626), [`886232a`](https://github.com/generaltranslation/gt/commit/886232a680c8d384ff4c293743080e3c31c996aa), [`7d49a34`](https://github.com/generaltranslation/gt/commit/7d49a344ba71f5a3e58db4b1e2bc93342a0f850d), [`63b6748`](https://github.com/generaltranslation/gt/commit/63b6748a6031e2189db539af6600fae2443f98f9), [`fe4122c`](https://github.com/generaltranslation/gt/commit/fe4122c428c7e279ba5efd3e27b1cc0d521693ca), [`b6ff9c3`](https://github.com/generaltranslation/gt/commit/b6ff9c341902333f14652b3964e7af42e3b21d93), [`b05e6d7`](https://github.com/generaltranslation/gt/commit/b05e6d7133ad445d1a484fe8fe7557d67cdb7d49), [`4353e1b`](https://github.com/generaltranslation/gt/commit/4353e1bad3268f50b750a6226f595cf44106da31), [`067e175`](https://github.com/generaltranslation/gt/commit/067e1750f247bd5e80905b2767c68dca96db6c7f), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279), [`cfc18b7`](https://github.com/generaltranslation/gt/commit/cfc18b7a75901e621d609f93426ddb5eb55d5545), [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67), [`7d841de`](https://github.com/generaltranslation/gt/commit/7d841de0fa7887c536ebcabad1142316aa35a0e7), [`85454c2`](https://github.com/generaltranslation/gt/commit/85454c2fdd6cf64da718bbd0a340df729410dc23), [`c8e2b0b`](https://github.com/generaltranslation/gt/commit/c8e2b0baecfcbd450eaa4930af9c1f41c4173d52), [`acb0627`](https://github.com/generaltranslation/gt/commit/acb062706f35378e184a1b142615a356e7f1c5d5), [`02b8fa2`](https://github.com/generaltranslation/gt/commit/02b8fa29605da48fceb788ffd6e1ed900c66d7bc), [`2b28468`](https://github.com/generaltranslation/gt/commit/2b28468f3a72c1011ee5312fa4843e66b2fa5142), [`3c2ba91`](https://github.com/generaltranslation/gt/commit/3c2ba916b566ae88fef640551dc2e034cad9ae5d), [`550e8ca`](https://github.com/generaltranslation/gt/commit/550e8caf7e83ee81103a229f8f2992193866b7bd), [`8065d02`](https://github.com/generaltranslation/gt/commit/8065d02c6d2beb75a501ccea688be0d210f2f8ba), [`030bfd3`](https://github.com/generaltranslation/gt/commit/030bfd36f64c93bd4e081fdd7989d14e2e5fab18), [`42e739c`](https://github.com/generaltranslation/gt/commit/42e739c4f996e4790a8bd427e6cd6f13d2a889df), [`9da4e35`](https://github.com/generaltranslation/gt/commit/9da4e352c0fab66c179362b76b7a8ca0089e8b26), [`0f56da8`](https://github.com/generaltranslation/gt/commit/0f56da8ce40caf08de1fda870a250f665da0045f), [`cf7029c`](https://github.com/generaltranslation/gt/commit/cf7029cd9159768261517eea9d5a708640d383b8), [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b), [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf), [`ea429a2`](https://github.com/generaltranslation/gt/commit/ea429a2735d3bc7364db9254b8efc4bd1f2cf1c5), [`67eeb1d`](https://github.com/generaltranslation/gt/commit/67eeb1d720d272e5b138d1c45f815ce24f8e1f45), [`b658ee8`](https://github.com/generaltranslation/gt/commit/b658ee8429fa54b0b16253b7eccd45d76af0e992), [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf), [`550e8ca`](https://github.com/generaltranslation/gt/commit/550e8caf7e83ee81103a229f8f2992193866b7bd), [`ac272be`](https://github.com/generaltranslation/gt/commit/ac272bea8f66d55e848482a02527b8ca083f143d), [`b07ee20`](https://github.com/generaltranslation/gt/commit/b07ee2078b46cfdcbcd81a15ebe511653c59c4b1), [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b), [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f), [`1a582e0`](https://github.com/generaltranslation/gt/commit/1a582e0507f5ced8248c3dab36133ca2442e8acf), [`8d97d58`](https://github.com/generaltranslation/gt/commit/8d97d58cf226f345e7163cb275ef61b3f297b406), [`a8cafdf`](https://github.com/generaltranslation/gt/commit/a8cafdf44d53fb67eb071b044196977f74657146), [`7fdcbe4`](https://github.com/generaltranslation/gt/commit/7fdcbe4010225ed43460638df330ad4281340570), [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf), [`13dae8a`](https://github.com/generaltranslation/gt/commit/13dae8a080865f0f5527bc9a0dd7ba5245733184), [`b658ee8`](https://github.com/generaltranslation/gt/commit/b658ee8429fa54b0b16253b7eccd45d76af0e992), [`069e81c`](https://github.com/generaltranslation/gt/commit/069e81c42cd1322d67e852ccbdd9dd43c1c3ede4), [`d666481`](https://github.com/generaltranslation/gt/commit/d666481034f5b2a359293bf03ff5a82e62fda904), [`ac272be`](https://github.com/generaltranslation/gt/commit/ac272bea8f66d55e848482a02527b8ca083f143d), [`8110541`](https://github.com/generaltranslation/gt/commit/8110541655c7d81d290bc520c93917ea07337ab9), [`c7ed91b`](https://github.com/generaltranslation/gt/commit/c7ed91b79d07b5b50cf266377ecb556dc01db812), [`016ace7`](https://github.com/generaltranslation/gt/commit/016ace732fbb4cabea73d29525fb7033890be719), [`464490d`](https://github.com/generaltranslation/gt/commit/464490d52bf7d7e0160e750928efded964656dde), [`5854cdd`](https://github.com/generaltranslation/gt/commit/5854cdd5cbf22c919d6b6486cd44e2ed6c158130), [`5854cdd`](https://github.com/generaltranslation/gt/commit/5854cdd5cbf22c919d6b6486cd44e2ed6c158130), [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f), [`1028161`](https://github.com/generaltranslation/gt/commit/10281611f27d6a4a99a6368ae9d3592d43a7e8ca), [`e70da5f`](https://github.com/generaltranslation/gt/commit/e70da5fc7443ab89cf3d2f10151b090725af31bc), [`9c0ad37`](https://github.com/generaltranslation/gt/commit/9c0ad378c2d91a285b89aa975ef7328357430964), [`1a5e9ae`](https://github.com/generaltranslation/gt/commit/1a5e9ae91f560ed2507cdbcf12a7c639fda4568f), [`e29f6f9`](https://github.com/generaltranslation/gt/commit/e29f6f991145fb02691ecdd98514844f131e212c), [`dd0aed0`](https://github.com/generaltranslation/gt/commit/dd0aed0b41fd0258931e7e900911579e429ef3da), [`3d868dd`](https://github.com/generaltranslation/gt/commit/3d868dd6ad350c672339a031cc23024024d525af), [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07), [`20222d5`](https://github.com/generaltranslation/gt/commit/20222d5ca9e6f5a196fa17a1cdd9cb1e5264d808), [`1a8e58d`](https://github.com/generaltranslation/gt/commit/1a8e58d5dbbe130294ef9f3facfe06748fd0b68e), [`8e0bda7`](https://github.com/generaltranslation/gt/commit/8e0bda7d6ef2c3851c859fec6a8f0f1e28c752d4), [`2b1a54b`](https://github.com/generaltranslation/gt/commit/2b1a54b1c39f92d040ba75e3844b62b6fd0f49de), [`002f579`](https://github.com/generaltranslation/gt/commit/002f579af9bdd0585d27a7aaa43eb0a72d253843), [`d933cfb`](https://github.com/generaltranslation/gt/commit/d933cfb58cdd949f6cee0ac7f47317b627610209), [`a8cafdf`](https://github.com/generaltranslation/gt/commit/a8cafdf44d53fb67eb071b044196977f74657146), [`1754055`](https://github.com/generaltranslation/gt/commit/17540550bcc88a0c8fd563085ca35350da8728c0), [`cf23e00`](https://github.com/generaltranslation/gt/commit/cf23e0084160dbe3a98f0f7dc91b0224b8a5dc08), [`040ea63`](https://github.com/generaltranslation/gt/commit/040ea63fbf42e33e5a51611af8aa32b2bc4f025c), [`040ea63`](https://github.com/generaltranslation/gt/commit/040ea63fbf42e33e5a51611af8aa32b2bc4f025c), [`99a2528`](https://github.com/generaltranslation/gt/commit/99a252831f2d315a60845c2093a9066dc6e6ff72), [`5a90ce8`](https://github.com/generaltranslation/gt/commit/5a90ce844dc0bb5fa970d8b99d50c0ac0f3f533a), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279), [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf), [`28a2e47`](https://github.com/generaltranslation/gt/commit/28a2e4762f6636f93f75cd88c5fd07e37dcc3e05), [`07209de`](https://github.com/generaltranslation/gt/commit/07209de9a5e9811c03c0df28e4905b5c03542445), [`e6ef0c0`](https://github.com/generaltranslation/gt/commit/e6ef0c0bd8b8d1203981866ac4fa715d0f3433c4)]:
  - @generaltranslation/compiler@12.0.0
  - @generaltranslation/web@12.0.0
  - gt-i18n@12.0.0
  - gt-react@12.0.0
  - @generaltranslation/react-core@12.0.0
  - generaltranslation@12.0.0

## 12.0.0-samsara.23

### Patch Changes

- generaltranslation@12.0.0-samsara.23
  - @generaltranslation/compiler@12.0.0-samsara.23
  - gt-i18n@12.0.0-samsara.23
  - gt-react@12.0.0-samsara.23
  - @generaltranslation/react-core@12.0.0-samsara.23

## 12.0.0-samsara.22

### Patch Changes

- 20222d5: Clarify parameter, option and component prop descriptions and defaults in IntelliSense and the v12 SDK reference. Runtime behavior is unchanged.
- 9f80f30: Fix missing GT configuration in Vite dev servers that prebundle server dependencies, including TanStack Start apps using the Cloudflare Vite plugin.
- Updated dependencies [20222d5]
  - @generaltranslation/react-core@12.0.0-samsara.22
  - generaltranslation@12.0.0-samsara.22
  - gt-i18n@12.0.0-samsara.22
  - gt-react@12.0.0-samsara.22
  - @generaltranslation/compiler@12.0.0-samsara.22

## 12.0.0-samsara.21

### Patch Changes

- 3d868dd: Next.js App Router and TanStack Start now render the translations they supply directly, so bundlers can drop the self-loading provider. The public `GTProvider` still loads translations when none are supplied.
- 93a3f81: Let browser bundlers drop unused translation functions when importing `msg`, `getLocale`, `getGT` or `getMessages`.
- Updated dependencies [e1753e2]
- Updated dependencies [3d868dd]
  - @generaltranslation/react-core@12.0.0-samsara.21
  - gt-react@12.0.0-samsara.21
  - @generaltranslation/compiler@12.0.0-samsara.21
  - generaltranslation@12.0.0-samsara.21
  - gt-i18n@12.0.0-samsara.21

## 12.0.0-samsara.20

### Patch Changes

- Updated dependencies [dd0aed0]
  - @generaltranslation/compiler@12.0.0-samsara.20
  - generaltranslation@12.0.0-samsara.20
  - gt-i18n@12.0.0-samsara.20
  - gt-react@12.0.0-samsara.20
  - @generaltranslation/react-core@12.0.0-samsara.20

## 12.0.0-samsara.19

### Minor Changes

- be8f9b0: React production clients read translation snapshots instead of creating a runtime translation cache and store. The browser loads a locale on demand, shares pending loads and picks up translations that arrive in chunks. Servers, React Native and dictionary integrations still use the cache. No new app configuration is required.

  The ICU, format, core and i18n packages preserve module boundaries in their ESM builds so bundlers can leave out the parser and runtime translation code that an app does not use.

  For callers of `InternalGTProvider`, replace `translations={{}} i18nStore={sourceOnlyI18nStore}` with `translations={null}` and remove the `sourceOnlyI18nStore` import from `@generaltranslation/react-core/pure`. On the public `GTProvider`, omit `translations` and pass a `fallback` as before.

  For callers of `gt-i18n/internal`:

  - Replace `await config.getTranslationRuntime()` with `new GTRuntime(getTranslationRuntimeParams(config))`. Import `GTRuntime` from `generaltranslation/runtime` and `getTranslationRuntimeParams` from `gt-i18n/internal`.
  - Replace `config.isDevHotReloadEnabled()` with `isDevHotReloadEnabled(config)` and `cache.getVersionId()` with `config.getVersionId()`.
  - Pass `lookupTranslation` to `createGT` and `createMessages`. Use `lookupCachedTranslation` for the previous cache behavior.

### Patch Changes

- Updated dependencies [be8f9b0]
- Updated dependencies [09ee09f]
- Updated dependencies [d08af73]
- Updated dependencies [3c2ba91]
- Updated dependencies [d666481]
- Updated dependencies [2b1a54b]
  - gt-react@12.0.0-samsara.19
  - @generaltranslation/react-core@12.0.0-samsara.19
  - gt-i18n@12.0.0-samsara.19
  - generaltranslation@12.0.0-samsara.19
  - @generaltranslation/compiler@12.0.0-samsara.19

## 12.0.0-samsara.18

### Patch Changes

- Updated dependencies [8525f79]
  - generaltranslation@12.0.0-samsara.18
  - @generaltranslation/compiler@12.0.0-samsara.18
  - gt-i18n@12.0.0-samsara.18
  - gt-react@12.0.0-samsara.18
  - @generaltranslation/react-core@12.0.0-samsara.18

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

- 2e3cb1c: A condition store's `setLocale()`, and `updateLocale()` on the browser store, are now typed to take a locale the config has matched. Passing a raw string to the store that `createOrUpdateBrowserConditionStore()` returns is a type error; call `setLocale()` from `gt-react`, which matches it. Inside gt-next and gt-tanstack-start, the locale registered for a request and the locale a link is prefixed with are typed the same way. Everything an app passes in or reads back (`setLocale()`, `getLocale()`, `getDefaultLocale()`, the hooks) is still a plain `string`.
- 4e78cca: Declare the type packages that the published declarations import. The React packages list `@types/react` as an optional peer dependency, from the oldest version their declarations and client components type-check with: 18.2.8 for `gt-react`, `gt-next`, `gt-tanstack-start` and `@generaltranslation/react-core`, 18.2.6 for `gt-rrweb`, and 19.0.0 for `gt-react-native` and `gt-payload`. In a pnpm workspace with `hoist=false` where only the app, not the workspace root, depends on `@types/react`, TypeScript could not find React's types from inside these packages, and with `skipLibCheck` on, component props silently became `any`. `GTProvider` from `gt-react/testing` and `gt-react-native/testing` returns `ReactElement`, where its inferred type needed `@types/react` 19.1. `gt-react-native` lists `@types/babel__core` as a dependency, for the types of `gt-react-native/plugin`. `gt-remark` lists `unified` and `@types/mdast` as dependencies, like other remark plugins. `gt-react` no longer lists `react-dom` as a peer dependency, because it does not import it. No public API changes.
- 3bd3ffd: The READMEs of `gt-react` and `gt-react-native` say how to test a change of locale, which the testing entries do not render, and `gt-react-native`'s names its testing entry. `gt-tanstack-start`'s says that it has no exported `t` or `m`, and that browser code outside components calls `getGT()` or `getMessages()`.
- 568b308: Move `parseAcceptLanguage` from `gt-i18n/internal` to `gt-i18n/internal/request` and update internal callers. `gt-next/middleware` no longer loads `gt-i18n/internal`, `generaltranslation/runtime` or `@generaltranslation/api`, which makes it about 40% smaller.
- 4353e1b: **Breaking:** there is one kind of condition store. The "readonly" and "writable" names said nothing any more: both contracts had `getLocale()` and `setLocale()`, and every accessor read the same slot.

  - `gt-i18n/internal`: `ReadonlyConditionStoreInterface` and `WritableConditionStoreInterface` are one `ConditionStoreInterface`. `WritableConditionStore` is `ConditionStore`, and `ReadonlyConditionStore`, whose `setLocale()` did nothing, is removed: the testing entries, its one user, keep a store of their own.
  - `@generaltranslation/react-core/pure`: `getReadonlyConditionStore()` and `setReadonlyConditionStore()` are `getConditionStore()` and `setConditionStore()`, with `isConditionStoreInitialized()`.

  To migrate, rename the imports. Nothing behaves differently.

- 02b8fa2: With `localeRouting`, a supported locale in the URL is used as is: choosing the locale from the path no longer reads the locale cookie and the `Accept-Language` header or browser languages to match it again. The server still writes the locale cookie. Links generated on the server use the request's locale without matching it again for every link.
- Updated dependencies [03cd970]
- Updated dependencies [568b308]
- Updated dependencies [0a1d1aa]
- Updated dependencies [8de189a]
- Updated dependencies [c2f4c18]
- Updated dependencies [cfc18b7]
- Updated dependencies [d6bd05d]
- Updated dependencies [03cd970]
- Updated dependencies [fe4db82]
- Updated dependencies [2e3cb1c]
- Updated dependencies [4e78cca]
- Updated dependencies [3bd3ffd]
- Updated dependencies [6482d96]
- Updated dependencies [0f455d5]
- Updated dependencies [afb09a5]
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
- Updated dependencies [02b8fa2]
- Updated dependencies [2b28468]
- Updated dependencies [67eeb1d]
- Updated dependencies [1a582e0]
- Updated dependencies [a8cafdf]
- Updated dependencies [069e81c]
- Updated dependencies [5854cdd]
- Updated dependencies [5854cdd]
- Updated dependencies [1028161]
- Updated dependencies [9c0ad37]
- Updated dependencies [03cd970]
- Updated dependencies [d933cfb]
- Updated dependencies [a8cafdf]
- Updated dependencies [1754055]
  - generaltranslation@12.0.0-samsara.17
  - @generaltranslation/compiler@12.0.0-samsara.17
  - gt-i18n@12.0.0-samsara.17
  - @generaltranslation/react-core@12.0.0-samsara.17
  - gt-react@12.0.0-samsara.17

## 12.0.0-samsara.15

### Patch Changes

- 02b39df: The bundler plugin now runs before the other transforms of a build, so it reads each file as it was written. This fixes builds that use React Compiler, where a valid `<T>` failed with `The <T> component cannot contain any dynamic content. Wrap the "t1" variable in a <Var> component`: React Compiler had moved the children of the `<T>` into variables before the plugin read them.
  - In Vite and Rollup the plugin's transform is first wherever the plugin is listed in `plugins`. In webpack and rspack it is a pre-loader. An esbuild build already gave it source files.
  - A file now reaches the plugin as TypeScript and JSX, and leaves it as TypeScript and JSX with a `_hash` on each `<T>`. The hashes do not change.
  - When another plugin does run React Compiler first, as an earlier plugin of a Rollup build can, the build no longer fails. In such a file each `<T>` is hashed in the browser and not checked, and text that `enableAutoJsxInjection` would wrap is left untranslated. The plugin says so once, and a build with `experimentalSplitTranslations.minifyHashes` names the file among those whose messages it cannot tell.
  - A tag whose declaration asserts a type, as in `const t = useGT() as GT`, still gets its templates hashed, here and in the Babel plugin `precomputeMessages`.
  - `gt-tanstack-start` keeps that order for the compiler plugin it adds with `experimentalCompilerOptions: { type: 'babel' }`.

- Updated dependencies [a28e658]
- Updated dependencies [aeae782]
- Updated dependencies [9bb72bc]
- Updated dependencies [02b39df]
- Updated dependencies [8954422]
- Updated dependencies [abe044d]
- Updated dependencies [d0e7543]
- Updated dependencies [8d97d58]
- Updated dependencies [5a90ce8]
  - @generaltranslation/compiler@2.0.0-samsara.14
  - generaltranslation@10.0.0-samsara.14
  - gt-i18n@2.0.0-samsara.15
  - @generaltranslation/react-core@12.0.0-samsara.15
  - gt-react@12.0.0-samsara.15

## 12.0.0-samsara.14

### Minor Changes

- 1c1fd0a: `isMsg` is exported from `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next`, `gt-tanstack-start` and `gt-node`, and from the `/testing` entries of `gt-react` and `gt-react-native`. It is the check `m()` uses to accept a `Msg`, so a `Msg` that arrives as JSON, from storage or across a schema can be validated before rendering: `isMsg(JSON.parse(body))`. It checks structure only, not that the value came from `msg()` or that `m()` can render its values with its formats. It checks the name and type of each formatting option, not its value: `{ hourCycle: 'h13' }` passes, and Intl rejects it with a `RangeError` when `m()` renders the message. The `Msg` type says the same: each option in `formats` is typed as a string, number or boolean, not as one of the values Intl allows. `msg('Save')` returns a string, which is not a `Msg`; to accept anything `msg()` returns, check `typeof value === 'string' || isMsg(value)`. `isMsg` and `m()` now also reject a message whose `values` or `formats` is an array, whose `maxChars` is `null`, or whose `formats` holds an entry that is not a formatting context: an option of the wrong type, like `{ currency: 123 }`, or an option that belongs to the message, like `style`.

### Patch Changes

- Updated dependencies [ad3aa42]
- Updated dependencies [a782150]
- Updated dependencies [1c1fd0a]
- Updated dependencies [c5273e3]
- Updated dependencies [22a0875]
- Updated dependencies [12b611f]
- Updated dependencies [acb0627]
- Updated dependencies [b07ee20]
- Updated dependencies [8110541]
- Updated dependencies [8e0bda7]
  - @generaltranslation/compiler@2.0.0-samsara.13
  - gt-i18n@2.0.0-samsara.14
  - gt-react@12.0.0-samsara.14
  - @generaltranslation/react-core@12.0.0-samsara.14
  - generaltranslation@10.0.0-samsara.13

## 12.0.0-samsara.13

### Patch Changes

- Updated dependencies [99eb3e9]
- Updated dependencies [d170ec4]
- Updated dependencies [0f56da8]
- Updated dependencies [7fdcbe4]
- Updated dependencies [c7ed91b]
  - gt-i18n@2.0.0-samsara.13
  - @generaltranslation/react-core@12.0.0-samsara.13
  - gt-react@12.0.0-samsara.13
  - @generaltranslation/compiler@2.0.0-samsara.12

## 12.0.0-samsara.12

### Major Changes

- a43f5a2: `CustomMapping` is read-only, and `LocaleConfig.customMapping` is a `CustomMapping`, so the frozen mapping a `GTIntl` keeps type-checks where a `CustomMapping` is expected.

  **Breaking:** code that writes to a value typed `CustomMapping` no longer compiles. That includes what `useCustomMapping()` returns. Build the mapping first, or copy one to change it:

  ```diff
  - const mapping: CustomMapping = {};
  - mapping.portal_fr = { code: 'fr' };
  + const mapping: CustomMapping = { portal_fr: { code: 'fr' } };

  - const mapping = useCustomMapping();
  - mapping.fr = 'French';
  + const mapping = { ...useCustomMapping(), fr: 'French' };
  ```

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

- 8335dab: The API client for runtime translation is loaded by the first runtime translation request instead of with the app. A production browser never holds an API key, so it never sends one, and its app did not need the client, about 18 kB minified. A bundler that splits code, such as Vite, webpack or Turbopack, now writes the client to a chunk of its own, which an app on gt-react, gt-next or gt-tanstack-start no longer loads up front. Metro keeps it in the one bundle and runs it on first use. A server loads it on the first request that translates at runtime.

  `I18nConfig.getTranslationRuntime()` in `gt-i18n/internal` returns a promise: `getI18nConfig().getTranslationRuntime()` → `await getI18nConfig().getTranslationRuntime()`. Without a projectId or an API key it rejects where it used to throw.

- 85454c2: `<Plural>` and `<Ordinal>` in gt-react and gt-svelte select by the code of a `customMapping` alias. An alias that `Intl` cannot read, like `portal_fr` for `fr`, threw a `RangeError`, and one it can read, like `pirate`, selected by the rules of the host's locale.

  `GTIntl` gains `getPluralRules()`, the plural rules of its target locale, and the `GTIntl` of `generaltranslation` gains `getPluralForm(n, forms)`, which picks a branch by them. Both read a locale alias as its code, like the formatters.

- Updated dependencies [70e3b41]
- Updated dependencies [a240288]
- Updated dependencies [d289fc7]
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
- Updated dependencies [b658ee8]
- Updated dependencies [b658ee8]
- Updated dependencies [464490d]
- Updated dependencies [1a8e58d]
- Updated dependencies [5b1c74c]
  - @generaltranslation/compiler@2.0.0-samsara.11
  - generaltranslation@10.0.0-samsara.12
  - @generaltranslation/react-core@12.0.0-samsara.12
  - gt-react@12.0.0-samsara.12
  - gt-i18n@2.0.0-samsara.12

## 12.0.0-samsara.11

### Major Changes

- 3bedb87: Translations no longer expire in the browser or in a React Native app. `initializeGTSPA()`, gt-react's browser `initializeGT()` (which gt-tanstack-start uses in the browser) and gt-react-native's `initializeGT()` now ignore `cacheExpiryTime`, as gt-next's client already does, so `cacheExpiryTime` in `gt.config.json` or the `gtTanstackStart()` options applies on the server only. Servers expire and reload translations exactly as before.

  If you set `cacheExpiryTime` so that an open browser tab or a running React Native app loaded new translations, it no longer has that effect there: reload the page, or restart the app, to load them.

  This fixes apps set up with `initializeGTSPA()` rendering the untranslated source once a locale was older than the 60 second default. In gt-tanstack-start, dictionaries from `gt-tanstack-start/compat` follow the translations and no longer expire in the browser.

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

- Updated dependencies [3bedb87]
- Updated dependencies [8065d02]
- Updated dependencies [030bfd3]
- Updated dependencies [42e739c]
- Updated dependencies [9da4e35]
- Updated dependencies [fcc6f14]
- Updated dependencies [fcc6f14]
- Updated dependencies [3bedb87]
- Updated dependencies [7d841de]
- Updated dependencies [c8e2b0b]
- Updated dependencies [8065d02]
- Updated dependencies [030bfd3]
- Updated dependencies [42e739c]
- Updated dependencies [9da4e35]
- Updated dependencies [e70da5f]
  - gt-react@12.0.0-samsara.11
  - @generaltranslation/compiler@2.0.0-samsara.10
  - gt-i18n@2.0.0-samsara.11
  - @generaltranslation/react-core@12.0.0-samsara.11
  - generaltranslation@10.0.0-samsara.11

## 12.0.0-samsara.10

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

- ac272be: `t()` is only available in client-rendered (SPA) apps, so only SPA code can import it:
  - `gt-react` exports `t` only from its browser entry. Its server (Node, `worker`, `workerd`) and `react-server` entries no longer export it, so server-rendered code that imports `t` from `gt-react` fails when the app is built. TypeScript still sees `t`, since every condition except `react-server` shares one declaration file.
  - `gt-tanstack-start` no longer exports `t`.
  - `gt-react/macros`, which set a global `t`, is removed. Import `t` from `gt-react` in the files that use it. An app that wants the global can define it in its entry module:

    ```ts
    import { t as translate } from 'gt-react';

    declare global {
      var t: typeof translate;
    }
    globalThis.t = translate;
    ```

    The compiler and `gt translate` still recognize a global `` t`…` ``.

  In a server-rendered app, client-side code included, replace `import { t } from 'gt-react'` or `import { t } from 'gt-tanstack-start'` with `useGT()` in components, `getGT()` in loaders and server functions, or `msg()` with `m()` from `useMessages()` or `getMessages()`.

- 99a2528: Tidy the `<T>` props and the `/unstable` type exports:
  - `<T>` no longer declares or reads the internal props `_locale`, `_enableI18n`, and `_renderPreparedT`; it always renders in the locale from context. The RSC `T` and `Tx` from `@generaltranslation/react-core/components-rsc` still take them, and gt-next passes them there.
  - `gt-i18n/unstable` and the framework `/unstable` entries export the type of a `` part`...` `` value as `Part` instead of `Fragment`, which collided with React's `Fragment`.

### Patch Changes

- 291e3ae: Translations keep loading after Vite restarts its dev server. The server set GT up once per process, so after a restart it kept calling the translation loader, and the dictionary loader, of the closed module runner: locales that had not been loaded yet rendered untranslated with `Vite module runner has been closed`. The server now sets GT up again after a restart.
- Updated dependencies [ac272be]
- Updated dependencies [2c3f4f6]
- Updated dependencies [2c3f4f6]
- Updated dependencies [cdee423]
- Updated dependencies [cdee423]
- Updated dependencies [5e95a50]
- Updated dependencies [cdee423]
- Updated dependencies [550e8ca]
- Updated dependencies [550e8ca]
- Updated dependencies [5cb51b4]
- Updated dependencies [911fad6]
- Updated dependencies [c0f8d3d]
- Updated dependencies [b078069]
- Updated dependencies [7d49a34]
- Updated dependencies [550e8ca]
- Updated dependencies [550e8ca]
- Updated dependencies [ac272be]
- Updated dependencies [ac272be]
- Updated dependencies [99a2528]
- Updated dependencies [28a2e47]
  - @generaltranslation/compiler@2.0.0-samsara.9
  - generaltranslation@10.0.0-samsara.10
  - @generaltranslation/react-core@12.0.0-samsara.10
  - gt-i18n@2.0.0-samsara.10
  - gt-react@12.0.0-samsara.10

## 12.0.0-samsara.9

### Major Changes

- 016ace7: Remove the `devApiKey` option. One `apiKey` now covers both uses: in development it enables hot reload translation, and in production it lets server code translate at runtime. Pass your key as `apiKey` wherever you passed `devApiKey`, for example `initializeGT({ apiKey })` in gt-node.

  gt-react ignores an `apiKey` that reaches production browser code and logs a warning, because anyone can read a key from a browser bundle. Translate at runtime on your server instead.

- cf7029c: Move the dictionary (key-based) API to `/compat` subpaths. `useTranslations()`, `getTranslations()`, `initializeGTDictionary()` and the `Dictionary*` types now come from `gt-react/compat`, `gt-react-native/compat`, `gt-next/compat` (its export conditions mirror `gt-next`), `gt-next/compat/server` (server-only `getTranslations()`, like `gt-next/server`) and `gt-tanstack-start/compat`. The old exports are removed without stubs, the root `GTProvider` no longer accepts `dictionaries`, `onMissingDictionaryEntry` or `onMissingDictionaryObj`, and `initializeGT()`/`initializeGTSPA()` no longer accept `dictionary` or `loadDictionary`.

  Each `/compat` entry exports its own `GTProvider`, which takes everything the root `GTProvider` takes plus those dictionary props, so moving the provider changes only its import. `useTranslations()` reads dictionaries only from it and, under the root `GTProvider`, throws an error that names the `/compat` entry. `initializeGTDictionary()` takes `cacheExpiryTime` like `initializeGT()` and no longer inherits it. In gt-next, the App Router `GTProvider` from `gt-next/compat` also loads the request locale's dictionaries and streams them to client components, as `GTProvider` did; in the Pages Router, `withGTServerSideProps()` and `withGTStaticProps()` from `gt-next/compat` add `dictionaries` to page props for it. In gt-tanstack-start, `setupRouterGTIntegration({ router })` from `gt-tanstack-start/compat` also loads the request locale's dictionary before render and hydrates the browser from that snapshot. Dictionary dev hot reload keeps working.

  Apps that only use the native APIs no longer ship any dictionary code. gt-next requires the `gt-next/internal/_dictionary` and `_load-dictionary` aliases only from `gt-next/compat` modules, and the gt-tanstack-start Vite plugin serves the dictionary from its own `internal/_compat-config` virtual module, so your dictionary file is bundled only when you import a `/compat` entry. The webpack rule that parses gt-next's ESM dist as `javascript/auto` now detects the dist through `internal/_load-translations.mjs`. The `dictionary` and `loadDictionaryPath` options of `withGTConfig()`, `gt.config.json` and the Vite plugin are unchanged. gt-next no longer treats a `[defaultLocale].json` or `[languageCode].json` file (for example `en.json`) as the dictionary; name the file `dictionary.json` or set the `dictionary` option.

  `@generaltranslation/react-core` keeps the dictionary internals behind `@generaltranslation/react-core/compat`: `InternalGTProvider` no longer accepts `dictionaries` or `onMissingDictionary*`, `internalInitializeGTSRA()` no longer accepts `dictionary` or `loadDictionary`, and the unused legacy `Dictionary` types are removed. The gt-next `GTProvider` type no longer declares the unused `id` prop.

  Migration:

  | Before                                                                                                              | After                                                                                                                                                                                                                                                                                                                                                                                                                      |
  | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `import { useTranslations } from 'gt-react'`                                                                        | `import { useTranslations } from 'gt-react/compat'`                                                                                                                                                                                                                                                                                                                                                                        |
  | `import { GTProvider } from 'gt-react'` with `dictionaries`, `onMissingDictionaryEntry` or `onMissingDictionaryObj` | `import { GTProvider } from 'gt-react/compat'`, which takes the same props                                                                                                                                                                                                                                                                                                                                                 |
  | `initializeGT({ …, dictionary, loadDictionary })`, `initializeGTSPA({ …, dictionary, loadDictionary })` (gt-react)  | `initializeGT({ … })` / `initializeGTSPA({ … })`, then `initializeGTDictionary({ dictionary, loadDictionary, cacheExpiryTime })` from `gt-react/compat`. Pass the `cacheExpiryTime` the dictionaries used before: the one you pass to `initializeGT()`, or `null` where `initializeGT()` defaulted it to `null` (gt-react's browser `initializeGT()`); without it, loaded dictionaries expire after the default 60 seconds |
  | `import { useTranslations } from 'gt-react-native'`                                                                 | `import { useTranslations } from 'gt-react-native/compat'`                                                                                                                                                                                                                                                                                                                                                                 |
  | `<GTProvider dictionaries={…}>`, `initializeGT({ …, dictionary, loadDictionary })` (gt-react-native)                | `GTProvider` and `initializeGTDictionary({ dictionary, loadDictionary, cacheExpiryTime })` from `gt-react-native/compat`, with the `cacheExpiryTime` you pass to `initializeGT()`                                                                                                                                                                                                                                          |
  | `import { useTranslations } from 'gt-next'`                                                                         | `import { useTranslations } from 'gt-next/compat'`                                                                                                                                                                                                                                                                                                                                                                         |
  | `import { getTranslations } from 'gt-next/server'`                                                                  | `import { getTranslations } from 'gt-next/compat/server'`                                                                                                                                                                                                                                                                                                                                                                  |
  | gt-next `GTProvider` streamed dictionaries to client components                                                     | import `GTProvider` from `gt-next/compat`. In the Pages Router, also import `withGTServerSideProps` / `withGTStaticProps` from `gt-next/compat`, which add `dictionaries` to page props                                                                                                                                                                                                                                    |
  | `import { useTranslations, getTranslations } from 'gt-tanstack-start'`                                              | `import { useTranslations, getTranslations } from 'gt-tanstack-start/compat'`, and import `setupRouterGTIntegration` from `gt-tanstack-start/compat` instead of `gt-tanstack-start`                                                                                                                                                                                                                                        |

- 13dae8a: Remove the remaining backward compatibility:
  - `<T>` no longer reads `$context`, `$id`, `$maxChars`, `$requiresReview`, `$format`, or `$_hash`; use `context`, `id`, `maxChars`, `requiresReview`.
  - `<LocaleSelector>` drops `customNames`; use `customMapping={{ [locale]: { name } }}`.
  - gt-next: `parseLocale()` no longer detects the locale from request headers, cookies, or `Accept-Language` when Next.js provides none; it uses Next.js `defaultLocale` (or the GT default) and warns, like `withGTStaticProps`. Configure Next.js `i18n`.
  - gt-next and gt-tanstack-start: `experimentalCompilerOptions.compileTimeHash: false` no longer switches the compiler off; use `experimentalCompilerOptions.type: 'none'`.
  - gt-next: runtime translation requests no longer send `projectId`, `timeout`, `publish`, `fast`, or `sourceLocale` in request `metadata`.
  - gt-react-native: locale detection drops the fallbacks for unsupported runtimes (Android < 24 and Internet Explorer's `navigator.userLanguage`).

- 016ace7: `gtTanstackStart()` includes the `gtReact()` Vite plugin from `gt-react/vite`, so it passes `GT_PROJECT_ID` and `GT_API_KEY` from the environment or `.env` files to client code: the project ID in every build, and the API key only during `vite dev`. `vite build` output never contains the key. Rename `VITE_GT_PROJECT_ID` and `VITE_GT_DEV_API_KEY` to `GT_PROJECT_ID` and `GT_API_KEY`; the `VITE_` names are no longer read.

  Server code reads both from `process.env`. TanStack Start loads `.env` into `process.env` only while Vite runs (`vite dev`, `vite build`, `vite preview`), so set them in your production server's environment.

### Minor Changes

- 63b6748: Each package ships `config-schema.json`, the JSON Schema of a `gt.config.json` for a project that uses it: the gt CLI's keys and the package's own, and no others. Point `$schema` at it, as `gt init` does: `"$schema": "./node_modules/gt-next/config-schema.json"`.

### Patch Changes

- 96f428a: Remove duplicate and unused type exports.
  - `import type { UseTranslationsFunction } from 'gt-react/compat'` (also `gt-react-native/compat` and `gt-tanstack-start/compat`): use `TFunctionType` from the same entry. From `gt-next/compat`, use `TFunctionType` from `gt-next/compat/server`; from `@generaltranslation/react-core/compat`, use `TFunctionType` from `gt-i18n/internal/compat`.
  - `@generaltranslation/react-core/pure` no longer exports the `OnMissingTranslation` and `VariableProps` types.
  - `@generaltranslation/react-core/components-rsc` no longer exports the `RenderDefaultChildrenArgs`, `RenderPreparedTParams` and `RenderTranslatedChildrenArgs` types.
  - `I18nCacheConfig` from `gt-i18n/internal` no longer has `projectId`, `apiKey` and `runtimeUrl`; `I18nCache` never read them.

- cf7029c: Move the dictionary (compat) internals to their own internal subpaths, `gt-i18n/internal/compat` and `@generaltranslation/react-core/compat`, so CommonJS builds of the native entries no longer load the dictionary runtime. `gt-i18n/internal` and `@generaltranslation/react-core/{pure,hooks,components}` no longer export it. No public API change.
- 2d7f9bd: Remove runtime checks that TypeScript already guarantees and duplicated locale resolution. gt-react's browser condition store now resolves the locale once on initialization and server updates, and gt-vue's `initializeGTSPA()` builds its locale matcher once instead of on every lookup. Translation hashes do not change.

  Two observable changes:
  - `generaltranslation`: runtime translation results from the General Translation API are no longer shape-checked on the client; their type comes from the generated API client. A successful result whose `translation` did not match its `dataFormat` used to become `{ success: false, error: 'Invalid translation returned', code: 500 }`; it is now returned as the service sent it. Failed requests, missing entries (`'No translation returned'`) and network errors behave as before.
  - `gt-tanstack-start`: request locales are now resolved against the configuration that `initializeGT()` already loaded, instead of a copy rebuilt on every request. That configuration always includes `defaultLocale` among the supported locales, so with `defaultLocale: 'en'`, `locales: ['fr']` and `Accept-Language: en, fr`, the request locale is now `en` (previously `fr`), matching path-based locale detection.

- e29f6f9: Resolve option defaults once, where the options are accepted, and pass required values to the code below. No behaviour change for apps.
  - `@generaltranslation/api` exports `DEFAULT_TIMEOUT_MS`, the default request timeout.
  - `gt-i18n/internal`: `I18nConfig`'s `resolveSupportedLocale(candidates)` no longer takes a config override and uses the configuration GT was initialized with. `determineSupportedLocale(candidates)` is removed; use `determineLocale(candidates)`, which matches the same way. `LocaleResolverConfig` is no longer exported.
  - `gt-i18n/internal/compat`: `new DictionaryManager()` takes a config with `dictionary`, `loadDictionary` and `cacheExpiryTime` all set. `initializeDictionaryManager()` still accepts the optional params and fills in the defaults.

- 82999f0: Re-export components, hooks, and functions from the package that defines them (`@generaltranslation/react-core`, `gt-i18n`, `generaltranslation`) instead of through `gt-react`. No public API change.
- 943c094: Import types and helpers from their single owning entry now that the types-only subpaths are removed. No public API change.
- Updated dependencies [96f428a]
- Updated dependencies [96f428a]
- Updated dependencies [cf7029c]
- Updated dependencies [ea429a2]
- Updated dependencies [cf7029c]
- Updated dependencies [13dae8a]
- Updated dependencies [63b6748]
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
- Updated dependencies [63b6748]
- Updated dependencies [a191c9a]
- Updated dependencies [63b6748]
- Updated dependencies [cf7029c]
- Updated dependencies [82999f0]
- Updated dependencies [943c094]
- Updated dependencies [ea429a2]
- Updated dependencies [943c094]
- Updated dependencies [82999f0]
- Updated dependencies [2d7f9bd]
- Updated dependencies [943c094]
- Updated dependencies [13dae8a]
- Updated dependencies [016ace7]
- Updated dependencies [2d7f9bd]
- Updated dependencies [1a5e9ae]
- Updated dependencies [e29f6f9]
- Updated dependencies [943c094]
- Updated dependencies [44a3832]
  - generaltranslation@10.0.0-samsara.9
  - gt-i18n@2.0.0-samsara.9
  - @generaltranslation/react-core@12.0.0-samsara.9
  - gt-react@12.0.0-samsara.9
  - @generaltranslation/compiler@2.0.0-samsara.8

## 12.0.0-samsara.8

### Patch Changes

- @generaltranslation/compiler@1.4.0-samsara.7
- generaltranslation@10.0.0-samsara.8
- gt-i18n@2.0.0-samsara.8
- gt-react@12.0.0-samsara.8
- @generaltranslation/react-core@12.0.0-samsara.8

## 12.0.0-samsara.7

### Patch Changes

- Updated dependencies [27c26cd]
  - gt-i18n@2.0.0-samsara.7
  - gt-react@12.0.0-samsara.7
  - @generaltranslation/react-core@12.0.0-samsara.7
  - @generaltranslation/compiler@1.4.0-samsara.6
  - generaltranslation@10.0.0-samsara.7

## 12.0.0-samsara.6

### Patch Changes

- ada6894: Rename three names to match `GLOSSARY.md`. No behavior changes.
  - The `Message` type in `gt-i18n/types`, a string message with its metadata as passed to `getGT()` and `useGT()`, is now `RegisteredMessage`. `Message` is left to mean a message tree and its formats.
  - `hashMessage` in `gt-i18n/internal` is now `hashContent`: it hashes content in any data format, JSX included.
  - `LocaleConfig.formatMessageTree()` takes the data for its variables as `values`, not `variables`, as `formatMessageTree` does everywhere else. This also applies to `LocaleConfig` in `generaltranslation` and `I18nConfig` in `gt-i18n`.

- Updated dependencies [6440bd1]
- Updated dependencies [f88a4dc]
- Updated dependencies [ada6894]
- Updated dependencies [067e175]
  - generaltranslation@10.0.0-samsara.6
  - gt-i18n@2.0.0-samsara.6
  - @generaltranslation/react-core@12.0.0-samsara.6
  - @generaltranslation/compiler@1.4.0-samsara.5
  - gt-react@12.0.0-samsara.6

## 12.0.0-samsara.5

### Patch Changes

- Updated dependencies [886232a]
  - generaltranslation@10.0.0-samsara.5
  - @generaltranslation/compiler@1.4.0-samsara.4
  - gt-i18n@2.0.0-samsara.5
  - gt-react@12.0.0-samsara.5
  - @generaltranslation/react-core@12.0.0-samsara.5

## 12.0.0-samsara.4

### Minor Changes

- 7ef8d91: In the `/unstable` entries, `number()`, `date()` and the new `time()` split their options. Message options (`style`, `unit`, date and time fields) are part of the message and must be one literal. `date()` and `time()` name their style `style`, as `number()` does: `date({ due }, { style: 'medium' })` and `time({ start }, { style: 'short' })`, not Intl's `dateStyle` and `timeStyle`. Formatting context, such as `currency` or `timeZone`, may be any value and never changes the message's hash, so `currency: order.currency` is translated once; a `Msg` carries it in `formats`, which is `{}` when there is none. A `timeZone` in `gt.config.json`, `initializeGT()` or `withGTConfig()` sets the default time zone of every date and time formatted without one, in a message or in `<DateTime>`; the `GT` class takes the same `timeZone`. A message without placeholders is one string tree, so its hash changes once.

### Patch Changes

- Updated dependencies [7ef8d91]
- Updated dependencies [7ef8d91]
- Updated dependencies [7ef8d91]
- Updated dependencies [3c013b5]
  - @generaltranslation/compiler@1.4.0-samsara.3
  - generaltranslation@10.0.0-samsara.4
  - gt-i18n@2.0.0-samsara.4
  - @generaltranslation/react-core@12.0.0-samsara.4
  - gt-react@12.0.0-samsara.4

## 12.0.0-samsara.3

### Patch Changes

- Updated dependencies [cf23e00]
  - generaltranslation@10.0.0-samsara.3
  - @generaltranslation/compiler@1.4.0-samsara.2
  - gt-i18n@2.0.0-samsara.3
  - gt-react@12.0.0-samsara.3
  - @generaltranslation/react-core@12.0.0-samsara.3

## 12.0.0-samsara.2

### Patch Changes

- @generaltranslation/compiler@1.4.0-samsara.1
- generaltranslation@10.0.0-samsara.2
- gt-i18n@2.0.0-samsara.2
- gt-react@12.0.0-samsara.2
- @generaltranslation/react-core@12.0.0-samsara.2

## 12.0.0-samsara.1

### Minor Changes

- c5275b4: Add experimental opt-in `/unstable` entries for tagged-template message trees from `gt-i18n/unstable`. Each entry exports the `plural`, `selectordinal`, `select`, `number`, `date`, `part`, and `derive` helpers, `n` for the plural count, and the `GT`, `GTOptions`, `Placeholder`, and `Fragment` types. The `t` tag is only for client-rendered (SPA) apps, so only `gt-react/unstable` and `@generaltranslation/react-core/unstable` export it; server-rendered apps use `useGT()` in components and `getGT()` on the server. Root entries are unchanged. `/unstable` entries may change in any minor release and are not covered by semver.
  - `@generaltranslation/react-core/unstable`: `useGT()` returns a GT bound to the render locale. It reads translations like the legacy `useGT()`: the provider's translations, then the translation cache, and in dev hot reload it sends misses for runtime translation and re-renders when they arrive. `t` works only in client-rendered (SPA) apps, where module-level calls work too; in a server-rendered app every call throws in development and renders the source with an error in production. Messages render untranslated when i18n is disabled or the requested locale needs no translation.
  - `gt-react/unstable` and `gt-react-native/unstable`: the react-core client surface, without `t` in React Native. `gt-react/unstable` resolves to an RSC variant under `react-server`, where `useGT()` waits for the request locale's translations and `t` is not exported.
  - `gt-next/unstable` resolves under the same conditions as `gt-next` and exports `useGT()` instead of `t`. `gt-next/unstable/server` exports an async `getGT()` for the request locale.
  - `gt-tanstack-start/unstable` adds an async `getGT()` bound to the request on the server and to the browser locale in the browser. It exports no `t`, since TanStack Start renders on the server.
  - `gt-node/unstable`: an async `getGT()` for the current `withGT()` locale.

- 5ccf4ef: Add deferred messages to the `/unstable` entries. Each entry exports `msg`, `mFallback` and the `M` and `Msg` types from `gt-i18n/unstable`, plus an `m` beside each `GT`: `useMessages()` wherever `useGT()` is exported (react-core, gt-react, gt-react-native, gt-next and gt-tanstack-start, with the gt-react and gt-next RSC variants waiting for the request locale's translations), and an async `getMessages()` wherever `getGT()` is (`gt-next/unstable/server`, `gt-node/unstable` and `gt-tanstack-start/unstable`). ``m(msg`...`)`` renders the message in the bound locale like `useGT()` and `getGT()` do.

### Patch Changes

- Updated dependencies [22b6915]
- Updated dependencies [f3ed76d]
- Updated dependencies [4b6ea22]
- Updated dependencies [c5275b4]
- Updated dependencies [5ccf4ef]
- Updated dependencies [5ccf4ef]
- Updated dependencies [cc73381]
- Updated dependencies [726168a]
- Updated dependencies [040ea63]
- Updated dependencies [040ea63]
- Updated dependencies [07209de]
- Updated dependencies [e6ef0c0]
  - generaltranslation@10.0.0-samsara.1
  - @generaltranslation/compiler@1.4.0-samsara.0
  - @generaltranslation/react-core@12.0.0-samsara.1
  - gt-react@12.0.0-samsara.1
  - gt-i18n@2.0.0-samsara.1

## 12.0.0-samsara.0

### Major Changes

- bb107a8: Remove `typesVersions`. Subpath types such as `gt-next/server` now resolve only through `exports`, which needs `moduleResolution` `bundler` (TypeScript 5.0+) or `node16`/`nodenext` (TypeScript 4.7+). `moduleResolution` `node` (node10) is no longer supported, including its implicit use with `module: commonjs` in TypeScript 5.9 and earlier and in create-next-app projects from Next.js 13.4.10 and earlier.
- 002f579: TanStack Start setup now takes two lines: add `gtTanstackStart()` from `gt-tanstack-start/plugin/vite` to your Vite plugins, and call `setupRouterGTIntegration({ router })` in `getRouter()`. The plugin reads `gt.config.json` and generates the translation loader from `files.gt.output`. Like gt-next, it can also run the experimental GT compiler: set `experimentalCompilerOptions: { type: 'babel' }`. The compiler now installs with gt-tanstack-start, as with gt-next, and loads only when enabled. The router integration loads translations during SSR, hydrates them on the client, and renders `GTProvider` for you, so apps no longer need a `loadTranslations` file, a root-route loader, or `<GTProvider>`.

  Settings that `gt.config.json` cannot hold are `gtTanstackStart()` options: cookie names, `cacheExpiryTime`, `batchConfig` and `runtimeTranslation`, plus `dictionary`, `loadDictionaryPath` and `loadTranslationsPath` files. Without these options, the plugin finds `dictionary` and `loadDictionary` files in the app root or `src/`, as gt-next does.

  The previous manual setup is removed. Switch to the Vite plugin and the router integration:
  - `initializeGT()` is removed. Pass its settings to `gtTanstackStart()` instead.
  - `gtMiddleware` is removed. Delete it from `requestMiddleware`.
  - The `gt-tanstack-start/server` entrypoint is removed. Import `getLocale`, `getGT` and the other translation functions from `gt-tanstack-start`, which provides them on the server and in the browser.
  - The `GTProvider` and `getTranslationsSnapshot` exports are removed, and so is the root-route loader that used them. The router integration renders the provider.
  - `parseLocale()` is removed. Use `getLocale()`.
  - The `InitializeGTParams` type is removed.

  When `localeRouting` is enabled, `setupRouterGTIntegration` also installs a router URL rewrite: routes and links stay locale-free, non-default locales are prefixed in the URL, and the default locale stays unprefixed. If your app already handles locale prefixes with `{-$locale}` route segments or its own rewrite, pass `localeRewrite: false` to keep your setup.

### Patch Changes

- 002f579: Match the TanStack Router basepath case-insensitively when reading a locale from the URL, as TanStack Router does, so `/APP/fr/about` keeps its `fr` locale.
- b828874: Apps without `localeRouting` no longer ship gt-tanstack-start's locale routing code to the browser. The Vite plugin resolves it only when `gt.config.json` enables `localeRouting`.
- 85eab51: Server APIs such as `getLocale()` and `getGT()` resolve the locale once per request from TanStack Start's own request context. gt-tanstack-start also exports the components the GT compiler injects, so the compiler's automatic JSX injection works with imports from `gt-tanstack-start`.
- Updated dependencies [85eab51]
- Updated dependencies [da7af80]
- Updated dependencies [bb107a8]
- Updated dependencies [bb107a8]
- Updated dependencies [85eab51]
- Updated dependencies [002f579]
  - @generaltranslation/compiler@1.3.66-samsara.0
  - generaltranslation@10.0.0-samsara.0
  - gt-i18n@2.0.0-samsara.0
  - gt-react@12.0.0-samsara.0
  - @generaltranslation/react-core@12.0.0-samsara.0

## 11.4.26

### Patch Changes

- Updated dependencies [[`1629092`](https://github.com/generaltranslation/gt/commit/16290925bb73460be5c05cfb5a7ba79d9b6eb60f)]:
  - gt-react@11.4.26
  - generaltranslation@9.5.15
  - gt-i18n@1.0.47
  - @generaltranslation/react-core@11.4.26

## 11.4.25

### Patch Changes

- Updated dependencies [[`a812817`](https://github.com/generaltranslation/gt/commit/a81281746b2624c95c685a40bfc0ec0297f2b0b7), [`b7547d9`](https://github.com/generaltranslation/gt/commit/b7547d9b175143c0431fa575022d390827cb46db)]:
  - gt-i18n@1.0.46
  - generaltranslation@9.5.14
  - @generaltranslation/react-core@11.4.25
  - gt-react@11.4.25

## 11.4.24

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.13
  - gt-i18n@1.0.45
  - @generaltranslation/react-core@11.4.24
  - gt-react@11.4.24

## 11.4.23

### Patch Changes

- Updated dependencies [[`25a88c9`](https://github.com/generaltranslation/gt/commit/25a88c9ffd6c8b6c68adc871e8b572ce590c0d9c)]:
  - gt-i18n@1.0.44
  - gt-react@11.4.23
  - @generaltranslation/react-core@11.4.23

## 11.4.22

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.12
  - gt-i18n@1.0.43
  - @generaltranslation/react-core@11.4.22
  - gt-react@11.4.22

## 11.4.21

### Patch Changes

- Updated dependencies []:
  - @generaltranslation/react-core@11.4.21
  - gt-react@11.4.21

## 11.4.20

### Patch Changes

- Updated dependencies [[`b3c3647`](https://github.com/generaltranslation/gt/commit/b3c3647239a6c44c3549e722b7001b83624865f8)]:
  - generaltranslation@9.5.11
  - gt-i18n@1.0.42
  - gt-react@11.4.20
  - @generaltranslation/react-core@11.4.20

## 11.4.19

### Patch Changes

- Updated dependencies [[`e1c64a3`](https://github.com/generaltranslation/gt/commit/e1c64a3c27c7a05ffeb81eb2d04ace795d0c3ab5)]:
  - generaltranslation@9.5.10
  - gt-i18n@1.0.41
  - gt-react@11.4.19
  - @generaltranslation/react-core@11.4.19

## 11.4.18

### Patch Changes

- Updated dependencies [[`c460193`](https://github.com/generaltranslation/gt/commit/c46019337dda8440a7174d783ad94a0f9b15f79a)]:
  - generaltranslation@9.5.9
  - gt-i18n@1.0.40
  - gt-react@11.4.18
  - @generaltranslation/react-core@11.4.18

## 11.4.17

### Patch Changes

- Updated dependencies [[`a9c1e61`](https://github.com/generaltranslation/gt/commit/a9c1e61c523951637ef0e480e0f6200fd2426643)]:
  - @generaltranslation/react-core@11.4.17
  - gt-react@11.4.17

## 11.4.16

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.8
  - gt-i18n@1.0.39
  - gt-react@11.4.16
  - @generaltranslation/react-core@11.4.16

## 11.4.15

### Patch Changes

- Updated dependencies []:
  - @generaltranslation/react-core@11.4.15
  - gt-react@11.4.15

## 11.4.15-samsara.0

### Patch Changes

- generaltranslation@9.5.8-samsara.0
- gt-i18n@1.0.39-samsara.0
- gt-react@11.4.15-samsara.0
- @generaltranslation/react-core@11.4.15-samsara.0

## 11.4.14

### Patch Changes

- Updated dependencies []:
  - @generaltranslation/react-core@11.4.14
  - gt-react@11.4.14

## 11.4.13

### Patch Changes

- Updated dependencies []:
  - @generaltranslation/react-core@11.4.13
  - gt-react@11.4.13

## 11.4.12

### Patch Changes

- Updated dependencies [[`c220f39`](https://github.com/generaltranslation/gt/commit/c220f39182a61be3d8139bfe18c5bced0f2956dc)]:
  - generaltranslation@9.5.7
  - @generaltranslation/react-core@11.4.12
  - gt-i18n@1.0.38
  - gt-react@11.4.12

## 11.4.11

### Patch Changes

- Updated dependencies [[`fe9f4b8`](https://github.com/generaltranslation/gt/commit/fe9f4b898548b94d7809be18f5e0dd9e80987428)]:
  - generaltranslation@9.5.6
  - gt-i18n@1.0.37
  - gt-react@11.4.11
  - @generaltranslation/react-core@11.4.11

## 11.4.10

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.5
  - gt-i18n@1.0.36
  - gt-react@11.4.10
  - @generaltranslation/react-core@11.4.10

## 11.4.9

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.4
  - gt-i18n@1.0.35
  - gt-react@11.4.9
  - @generaltranslation/react-core@11.4.9

## 11.4.8

### Patch Changes

- Updated dependencies []:
  - @generaltranslation/react-core@11.4.8
  - gt-react@11.4.8

## 11.4.7

### Patch Changes

- Updated dependencies [[`24db902`](https://github.com/generaltranslation/gt/commit/24db9022171bb47160545d94691ba528d93a08f3)]:
  - generaltranslation@9.5.3
  - gt-i18n@1.0.34
  - gt-react@11.4.7
  - @generaltranslation/react-core@11.4.7

## 11.4.6

### Patch Changes

- Updated dependencies [[`458398d`](https://github.com/generaltranslation/gt/commit/458398de6b89cb7124a838581cc5660aac25574b)]:
  - generaltranslation@9.5.2
  - gt-i18n@1.0.33
  - gt-react@11.4.6
  - @generaltranslation/react-core@11.4.6

## 11.4.5

### Patch Changes

- Updated dependencies []:
  - @generaltranslation/react-core@11.4.5
  - gt-react@11.4.5

## 11.4.4

### Patch Changes

- [#2330](https://github.com/generaltranslation/gt/pull/2330) [`9ee7dc3`](https://github.com/generaltranslation/gt/commit/9ee7dc3ae792cd81ce7edb5c6e43c963f7055261) Thanks [@eoinest](https://github.com/eoinest)! - Use server-provided locale and condition props as the only rendered state in server-rendered apps. Condition setters write cookies for middleware and request a reload; provider-free SPA apps keep their cookie-backed behavior.

- Updated dependencies [[`5d75eb4`](https://github.com/generaltranslation/gt/commit/5d75eb475a9e36a61845f0368566a9d40466251c), [`9ee7dc3`](https://github.com/generaltranslation/gt/commit/9ee7dc3ae792cd81ce7edb5c6e43c963f7055261)]:
  - generaltranslation@9.5.1
  - @generaltranslation/react-core@11.4.4
  - gt-react@11.4.4
  - gt-i18n@1.0.32

## 11.4.3

### Patch Changes

- Updated dependencies [[`87fa5b1`](https://github.com/generaltranslation/gt/commit/87fa5b17cc2dcd265bc96ab77259e4bc4a6c987f), [`78e3a57`](https://github.com/generaltranslation/gt/commit/78e3a57c19caffe8fbce2e9bc74e573071d662e8), [`0e87e42`](https://github.com/generaltranslation/gt/commit/0e87e42ac5d93a1c9ee1f5993d074d4c9a4ae387), [`370c31f`](https://github.com/generaltranslation/gt/commit/370c31f975cd1d2bfa9609ea1827c2900f812665), [`c734b08`](https://github.com/generaltranslation/gt/commit/c734b084f0a50d1b2787c86ec790403f88803650), [`322e927`](https://github.com/generaltranslation/gt/commit/322e9279b7efb17faf220e626a5a3696efc5d863), [`052d499`](https://github.com/generaltranslation/gt/commit/052d499556f3dcf7c6801d2ba91399783608e70b), [`d5649a4`](https://github.com/generaltranslation/gt/commit/d5649a4d9711c3f752a1706348398935bf44e8e1), [`abc7fea`](https://github.com/generaltranslation/gt/commit/abc7feaeb8be41709178d34db550d7af36c809af)]:
  - generaltranslation@9.5.0
  - gt-i18n@1.0.31
  - gt-react@11.4.3
  - @generaltranslation/react-core@11.4.3

## 11.4.2

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.4.3
  - gt-i18n@1.0.30
  - gt-react@11.4.2
  - @generaltranslation/react-core@11.4.2

## 11.4.1

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.4.2
  - gt-i18n@1.0.29
  - gt-react@11.4.1
  - @generaltranslation/react-core@11.4.1

## 11.4.0

### Patch Changes

- Updated dependencies []:
  - @generaltranslation/react-core@11.4.0
  - gt-react@11.4.0

## 11.3.0

### Patch Changes

- Updated dependencies [[`90109bf`](https://github.com/generaltranslation/gt/commit/90109bf9ec4900819023176320629a5069fd7b51)]:
  - generaltranslation@9.4.1
  - gt-i18n@1.0.28
  - gt-react@11.3.0
  - @generaltranslation/react-core@11.3.0

## 11.2.1

### Patch Changes

- Updated dependencies [[`50098c6`](https://github.com/generaltranslation/gt/commit/50098c68e33b13585dde418e227cfca1cef3bf7e), [`5f5843b`](https://github.com/generaltranslation/gt/commit/5f5843b94066d9ee9c0703722105a189d2a4e3d5)]:
  - generaltranslation@9.4.0
  - gt-i18n@1.0.27
  - gt-react@11.2.1
  - @generaltranslation/react-core@11.2.1

## 11.2.0

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.3.1
  - gt-i18n@1.0.26
  - gt-react@11.2.0
  - @generaltranslation/react-core@11.2.0

## 11.1.24

### Patch Changes

- Updated dependencies [[`8e59be2`](https://github.com/generaltranslation/gt/commit/8e59be28c129b4b9509ce8897156de3282b2a295)]:
  - generaltranslation@9.3.0
  - gt-i18n@1.0.25
  - gt-react@11.1.24
  - @generaltranslation/react-core@11.1.24

## 11.1.23

### Patch Changes

- Updated dependencies [[`8725a5c`](https://github.com/generaltranslation/gt/commit/8725a5c9235926cf1653a9306cca44045874c0dc), [`0e5d7e0`](https://github.com/generaltranslation/gt/commit/0e5d7e0efd48f98659a8229f7e48273070981f5b), [`3c33a75`](https://github.com/generaltranslation/gt/commit/3c33a75c738c2f433cfdf4e19d75b189c0100f38), [`4496e16`](https://github.com/generaltranslation/gt/commit/4496e161d7885f329bdfd7f4d04a7a58ed12d9d1), [`6ac4ba3`](https://github.com/generaltranslation/gt/commit/6ac4ba33a0230fb8aecae7c7677cfd38c361bd9c)]:
  - generaltranslation@9.2.0
  - gt-i18n@1.0.24
  - gt-react@11.1.23
  - @generaltranslation/react-core@11.1.23

## 11.1.22

### Patch Changes

- Updated dependencies [[`de66e5f`](https://github.com/generaltranslation/gt/commit/de66e5f41e05f22d51661faacae78b4fb3d86035)]:
  - generaltranslation@9.1.13
  - gt-i18n@1.0.23
  - gt-react@11.1.22
  - @generaltranslation/react-core@11.1.22

## 11.1.21

### Patch Changes

- Updated dependencies [[`44aabc7`](https://github.com/generaltranslation/gt/commit/44aabc734d99fab4fcab7faedc84d20b5772bde3)]:
  - generaltranslation@9.1.12
  - gt-i18n@1.0.22
  - gt-react@11.1.21
  - @generaltranslation/react-core@11.1.21

## 11.1.20

### Patch Changes

- Updated dependencies [[`091c964`](https://github.com/generaltranslation/gt/commit/091c964b45eba191d6e35bc1cdb93cc3683a3f71), [`b8a9679`](https://github.com/generaltranslation/gt/commit/b8a96797860f2bb7b12f3c307d47c9b1fead2096)]:
  - generaltranslation@9.1.11
  - gt-i18n@1.0.21
  - gt-react@11.1.20
  - @generaltranslation/react-core@11.1.20

## 11.1.19

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.1.10
  - gt-i18n@1.0.20
  - gt-react@11.1.19
  - @generaltranslation/react-core@11.1.19

## 11.1.18

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.1.9
  - gt-i18n@1.0.19
  - gt-react@11.1.18
  - @generaltranslation/react-core@11.1.18

## 11.1.17

### Patch Changes

- Updated dependencies [[`34845f9`](https://github.com/generaltranslation/gt/commit/34845f92d64fd9c94a712e4710e8958022066b7b)]:
  - generaltranslation@9.1.8
  - gt-i18n@1.0.18
  - gt-react@11.1.17
  - @generaltranslation/react-core@11.1.17

## 11.1.16

### Patch Changes

- Updated dependencies []:
  - @generaltranslation/react-core@11.1.16
  - gt-react@11.1.16

## 11.1.15

### Patch Changes

- Updated dependencies []:
  - @generaltranslation/react-core@11.1.15
  - gt-react@11.1.15

## 11.1.14

### Patch Changes

- Updated dependencies [[`f2204b9`](https://github.com/generaltranslation/gt/commit/f2204b990278865c54d14d337392930ea1ec31bf), [`b05b470`](https://github.com/generaltranslation/gt/commit/b05b4703fbbfd34a3cbee335c786e2e606346167), [`8d376e2`](https://github.com/generaltranslation/gt/commit/8d376e23c80828dfd8756e2f0fbf0f7725e0f178)]:
  - generaltranslation@9.1.7
  - gt-i18n@1.0.17
  - @generaltranslation/react-core@11.1.14
  - gt-react@11.1.14

## 11.1.7-iris.0

### Patch Changes

- 5d8b78a: Migrate the package license from FSL-1.1-ALv2 to MIT.
- Updated dependencies [f2204b9]
- Updated dependencies [b05b470]
- Updated dependencies [5d8b78a]
  - generaltranslation@9.1.3-iris.0
  - @generaltranslation/react-core@11.1.7-iris.0
  - gt-i18n@1.0.13-iris.0
  - gt-react@11.1.7-iris.0

## 11.1.6-iris.0

### Patch Changes

- Updated dependencies [8d376e2]
  - gt-i18n@1.0.12-iris.0
  - gt-react@11.1.6-iris.0
  - @generaltranslation/react-core@11.1.6-iris.0

## 11.1.13

### Patch Changes

- Updated dependencies [[`4422032`](https://github.com/generaltranslation/gt/commit/4422032bb5d365aabe095ee1ff103fd5bfdee578), [`4422032`](https://github.com/generaltranslation/gt/commit/4422032bb5d365aabe095ee1ff103fd5bfdee578)]:
  - @generaltranslation/react-core@11.1.13
  - gt-react@11.1.13

## 11.1.12

### Patch Changes

- Updated dependencies []:
  - @generaltranslation/react-core@11.1.12
  - gt-react@11.1.12

## 11.1.11

### Patch Changes

- Updated dependencies [[`53b2100`](https://github.com/generaltranslation/gt/commit/53b2100abe824b81d3c2d0a3acaf7201c77da87c)]:
  - @generaltranslation/react-core@11.1.11
  - gt-react@11.1.11
  - generaltranslation@9.1.6
  - gt-i18n@1.0.16

## 11.1.10

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.1.5
  - gt-i18n@1.0.15
  - @generaltranslation/react-core@11.1.10
  - gt-react@11.1.10

## 11.1.9

### Patch Changes

- Updated dependencies []:
  - @generaltranslation/react-core@11.1.9
  - gt-react@11.1.9

## 11.1.8

### Patch Changes

- Updated dependencies [[`6607925`](https://github.com/generaltranslation/gt/commit/660792523b15d2e43e9752ea599e5229c1b45bc7)]:
  - generaltranslation@9.1.4
  - @generaltranslation/react-core@11.1.8
  - gt-i18n@1.0.14
  - gt-react@11.1.8

## 11.1.7

### Patch Changes

- [#2074](https://github.com/generaltranslation/gt/pull/2074) [`240a65e`](https://github.com/generaltranslation/gt/commit/240a65e9305a74cdfd4df07537fb4cfae8a2eac8) Thanks [@eoinest](https://github.com/eoinest)! - Migrate the package license from FSL-1.1-ALv2 to MIT.

- Updated dependencies [[`240a65e`](https://github.com/generaltranslation/gt/commit/240a65e9305a74cdfd4df07537fb4cfae8a2eac8)]:
  - @generaltranslation/react-core@11.1.7
  - generaltranslation@9.1.3
  - gt-i18n@1.0.13
  - gt-react@11.1.7

## 11.1.6

### Patch Changes

- Updated dependencies [[`b00b93e`](https://github.com/generaltranslation/gt/commit/b00b93eb3b830b8528ef3dbd5f503ff76d1b338a)]:
  - generaltranslation@9.1.2
  - gt-i18n@1.0.12
  - @generaltranslation/react-core@11.1.6
  - gt-react@11.1.6

## 11.1.5

### Patch Changes

- [#2010](https://github.com/generaltranslation/gt/pull/2010) [`8436d54`](https://github.com/generaltranslation/gt/commit/8436d5446e47d9a7947b6b29256dc9294316e176) Thanks [@eoinest](https://github.com/eoinest)! - Export `gtMiddleware` from the browser condition so TanStack Start client builds can evaluate application setup files that register it.

- Updated dependencies [[`9b3eb92`](https://github.com/generaltranslation/gt/commit/9b3eb92fb1a916b5f47d15f51a9f39f6c62840a9)]:
  - generaltranslation@9.1.1
  - @generaltranslation/react-core@11.1.5
  - gt-i18n@1.0.11
  - gt-react@11.1.5

## 11.1.4

### Patch Changes

- Updated dependencies [[`bd961d1`](https://github.com/generaltranslation/gt/commit/bd961d1474547f7c6d470583c1b1190dce0112ca)]:
  - generaltranslation@9.1.0
  - gt-i18n@1.0.10
  - gt-react@11.1.4
  - @generaltranslation/react-core@11.1.4

## 11.1.3

### Patch Changes

- Updated dependencies []:
  - @generaltranslation/react-core@11.1.3
  - gt-react@11.1.3

## 11.1.2

### Patch Changes

- [#1998](https://github.com/generaltranslation/gt/pull/1998) [`06fbf97`](https://github.com/generaltranslation/gt/commit/06fbf97731178d9892ab0e02b81acb62df8e38c5) Thanks [@pompa](https://github.com/pompa)! - Resolve the server build on worker runtimes. The `.` export listed `browser` ahead of `import`, and Node's exports algorithm lets the target's own key order decide which condition wins, so worker runtimes — whose condition sets include `browser`, such as Cloudflare's `["workerd", "worker", "module", "browser"]` — loaded the browser build during SSR. `gt-tanstack-start` crashed with `ReferenceError: document is not defined` when `initializeGT()` read `document.cookie`; `gt-react` silently handed back `BrowserGTProvider` and `initializeGTSRAClient`, so SSR ran on the isolate-global `BrowserConditionStore` shared across concurrent requests instead of the request-scoped store.

  Both packages now list `workerd` and `worker` ahead of `browser` and resolve them to the server build. In `gt-react` they sit after `react-server`, so RSC runtimes on workerd keep the RSC build. Browsers still match `browser` and Node SSR still falls through to `import`, so no existing consumer changes.

- Updated dependencies [[`06fbf97`](https://github.com/generaltranslation/gt/commit/06fbf97731178d9892ab0e02b81acb62df8e38c5)]:
  - gt-react@11.1.2
  - @generaltranslation/react-core@11.1.2

## 11.1.1

### Patch Changes

- Updated dependencies [[`132f34f`](https://github.com/generaltranslation/gt/commit/132f34f6512b0fd91b0bc33ef89df0896e41b1fc), [`29cd6b8`](https://github.com/generaltranslation/gt/commit/29cd6b89f3587d3253cfadde6bec925d8697324b)]:
  - gt-react@11.1.1
  - generaltranslation@9.0.5
  - gt-i18n@1.0.9
  - @generaltranslation/react-core@11.1.1

## 11.1.0

### Minor Changes

- [#1974](https://github.com/generaltranslation/gt/pull/1974) [`bbf4eb0`](https://github.com/generaltranslation/gt/commit/bbf4eb0cf77160baa615776619acd7afe35697ba) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Add opt-in locale routing for TanStack Start. Setting `localeRouting` in `gt.config.json` makes `gtMiddleware` prioritize locale path prefixes and updates client locale changes to keep the pathname in sync while leaving the default locale unprefixed.

### Patch Changes

- Updated dependencies [[`bbf4eb0`](https://github.com/generaltranslation/gt/commit/bbf4eb0cf77160baa615776619acd7afe35697ba), [`f53bb5e`](https://github.com/generaltranslation/gt/commit/f53bb5ea4b4989a2a4ad3aebf464011f01e029ad)]:
  - generaltranslation@9.0.4
  - gt-i18n@1.0.8
  - gt-react@11.1.0
  - @generaltranslation/react-core@11.1.0

## 11.0.13

### Patch Changes

- [#1971](https://github.com/generaltranslation/gt/pull/1971) [`f1eb7c4`](https://github.com/generaltranslation/gt/commit/f1eb7c42bebf0eb75e477c700a61ac060924bb30) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Initialize TanStack Start browser condition state from the locale cookie, expose translation helpers from the isomorphic package entry point, and deprecate `parseLocale()` in favor of `getLocale()`. Export the browser condition-store factory from `gt-react` for framework integrations.

- Updated dependencies [[`f1eb7c4`](https://github.com/generaltranslation/gt/commit/f1eb7c42bebf0eb75e477c700a61ac060924bb30)]:
  - gt-react@11.0.13
  - @generaltranslation/react-core@11.0.13

## 11.0.12

### Patch Changes

- [#1941](https://github.com/generaltranslation/gt/pull/1941) [`7fef71d`](https://github.com/generaltranslation/gt/commit/7fef71de88a770bd5e14ec9f62cdac91671b3d2f) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Add request-scoped server middleware and server-only translation helpers for TanStack Start.

- Updated dependencies []:
  - @generaltranslation/react-core@11.0.12
  - gt-react@11.0.12

## 11.0.11

### Patch Changes

- Updated dependencies []:
  - @generaltranslation/react-core@11.0.11
  - gt-react@11.0.11

## 11.0.10

### Patch Changes

- [#1916](https://github.com/generaltranslation/gt/pull/1916) [`c658e7e`](https://github.com/generaltranslation/gt/commit/c658e7e1f6929965e3752a6828e3658dd8c527a8) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Unify `gt.config.json` types so complete config objects can be spread into compiler plugins and runtime initializers while file settings remain optional.

- Updated dependencies [[`c658e7e`](https://github.com/generaltranslation/gt/commit/c658e7e1f6929965e3752a6828e3658dd8c527a8)]:
  - generaltranslation@9.0.3
  - gt-i18n@1.0.7
  - @generaltranslation/react-core@11.0.10
  - gt-react@11.0.10

## 11.0.9

### Patch Changes

- Updated dependencies [[`5d93858`](https://github.com/generaltranslation/gt/commit/5d9385872eb041af0991fc273d5eddd7a032e584), [`81d0efe`](https://github.com/generaltranslation/gt/commit/81d0efea4540e11ec0fca784ebbc61db3cf28288), [`ffa855f`](https://github.com/generaltranslation/gt/commit/ffa855fa929d1c668e75d0c27a99dc704fcb2561), [`8836fbd`](https://github.com/generaltranslation/gt/commit/8836fbda088b5192b2eaa8e2109a724256458bc2), [`5721267`](https://github.com/generaltranslation/gt/commit/57212672a595c8c8578366636767bcbfe8ab6e57), [`b320e17`](https://github.com/generaltranslation/gt/commit/b320e176d581bfade57f0d122f7b95e8e3229cbf), [`8b9b440`](https://github.com/generaltranslation/gt/commit/8b9b4404b703b552b9aa327dc0ae85fce584c97c)]:
  - generaltranslation@9.0.2
  - gt-react@11.0.9
  - @generaltranslation/react-core@11.0.9
  - gt-i18n@1.0.6

## 11.0.8

### Patch Changes

- Updated dependencies [[`3ad93f8`](https://github.com/generaltranslation/gt/commit/3ad93f89da099ef345b707bf37db425662d87e2a)]:
  - generaltranslation@9.0.1
  - gt-i18n@1.0.5
  - gt-react@11.0.8
  - @generaltranslation/react-core@11.0.8

## 11.0.7

### Patch Changes

- Updated dependencies [[`b742df9`](https://github.com/generaltranslation/gt/commit/b742df9f0684c6ea12da140c4fd73eebb42f897a), [`a148737`](https://github.com/generaltranslation/gt/commit/a1487377728b662dfd749ecfbd449a1e8d47db49)]:
  - gt-i18n@1.0.4
  - gt-react@11.0.7
  - @generaltranslation/react-core@11.0.7

## 11.0.6

### Patch Changes

- Updated dependencies [[`6345dc5`](https://github.com/generaltranslation/gt/commit/6345dc5e3fe0a1e3ead9a3c30a0adaa4037d50a8)]:
  - gt-i18n@1.0.3
  - gt-react@11.0.6
  - @generaltranslation/react-core@11.0.6

## 11.0.5

### Patch Changes

- Updated dependencies []:
  - @generaltranslation/react-core@11.0.5
  - gt-react@11.0.5

## 11.0.4

### Patch Changes

- Updated dependencies [[`006e071`](https://github.com/generaltranslation/gt/commit/006e071bf87ffe80f2d18958ddfa8f18cc2d85d2), [`7fb4a74`](https://github.com/generaltranslation/gt/commit/7fb4a74c52065694a40deafcf4596acc09e17f58), [`d23766c`](https://github.com/generaltranslation/gt/commit/d23766c78a2c1be278d85e896d2521453734a6eb), [`1f33d5f`](https://github.com/generaltranslation/gt/commit/1f33d5f76ffc879d2d21aa2508e07e1d3b66c4e3)]:
  - gt-i18n@1.0.2
  - gt-react@11.0.4
  - @generaltranslation/react-core@11.0.4

## 11.0.3

### Patch Changes

- Updated dependencies []:
  - @generaltranslation/react-core@11.0.3
  - gt-react@11.0.3

## 11.0.2

### Patch Changes

- Updated dependencies []:
  - @generaltranslation/react-core@11.0.2
  - gt-react@11.0.2

## 11.0.1

### Patch Changes

- Updated dependencies []:
  - gt-i18n@1.0.1
  - gt-react@11.0.1
  - @generaltranslation/react-core@11.0.1

## 11.0.0

### Major Changes

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`e12fb17`](https://github.com/generaltranslation/gt/commit/e12fb17d41cfa5fa231e64fe70423434739ea985) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Prepare Odysseus major releases for core runtime packages.

### Patch Changes

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`7a9dbe3`](https://github.com/generaltranslation/gt/commit/7a9dbe3c188787a39ee1de78f54c92dff470b502) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Clean up stale package metadata and align TanStack Start package entry points.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`b3bb391`](https://github.com/generaltranslation/gt/commit/b3bb391d33041680e2d62b6a7c9b05662946544f) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Store cookie names in I18nConfig so custom cookie names work before the condition store is initialized.
  - `gt-i18n`: Removed the unused React locale cookie name from the shared GT config type.
  - `@generaltranslation/react-core`: `ReactI18nConfig` now accepts `localeCookieName`, `regionCookieName`, and `enableI18nCookieName`, exposes getters that fall back to the default names, and exports the default storage names from the `pure` entrypoint.
  - `gt-next`: Imports default cookie names from the React Core `pure` entrypoint instead of the removed React Core cookie constants subpath.
  - `gt-react`: The browser condition store now resolves cookie names from `I18nConfig` instead of hardcoding the defaults, so custom cookie names passed to `initializeGT()` are honored for both reads and writes.
  - `gt-react-native`: Native condition storage now resolves its store keys from `I18nConfig`, matching `gt-react` behavior.
  - `gt-tanstack-start`: `parseLocale()` reads and writes the locale cookie using the configured cookie name instead of the default.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`d48604e`](https://github.com/generaltranslation/gt/commit/d48604e2171aa84c76873cacb6eb8d43c2f17546) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Trigger an odysseus prerelease patch for all publishable packages.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`2c46baf`](https://github.com/generaltranslation/gt/commit/2c46baf137400613495e3fe2865865b5506edece) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Persist TanStack Start locale resolution through the browser locale cookie.
  Allow React i18n config checks to work across bundled react-core entrypoints.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`efbd970`](https://github.com/generaltranslation/gt/commit/efbd9704d43912e3febb888e7acb3670fc9e70fc) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Consolidate TanStack Start package entrypoint exports.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`9804aa4`](https://github.com/generaltranslation/gt/commit/9804aa460c07ec36d2e667d79a839720a1e011e8) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Remove three orphaned, never-imported files:
  - `gt-tanstack-start`: `condition-store/WritableConditionStore.ts` (an orphaned local copy; the package uses gt-i18n's writable condition store).
  - `gt-react-native`: `utils/utils.ts` (`readAuthFromEnv`, no consumers).
  - `gt-i18n`: `i18n-cache/translations-manager/utils/types/translations-manager.ts` (unreferenced `TranslationsManagerConfig` type).

- Updated dependencies [[`463a8db`](https://github.com/generaltranslation/gt/commit/463a8dbb03bde35f2f229dfdabfe117197d4527b), [`37e0080`](https://github.com/generaltranslation/gt/commit/37e0080b2c072840cf6c0f1c66a8f0f3a54e17e5), [`5bfd0a7`](https://github.com/generaltranslation/gt/commit/5bfd0a73e286bf76ae26f9178171aeca1c53ecc5), [`8870496`](https://github.com/generaltranslation/gt/commit/88704963eb74e81401994681ce7cdae3ba91b6c0), [`7a9dbe3`](https://github.com/generaltranslation/gt/commit/7a9dbe3c188787a39ee1de78f54c92dff470b502), [`1212135`](https://github.com/generaltranslation/gt/commit/1212135e4e09ed754756cac2805bc3a139408dc1), [`04f419d`](https://github.com/generaltranslation/gt/commit/04f419d65e69db3eb4adb8ee6299c0ddee153135), [`bd52e5e`](https://github.com/generaltranslation/gt/commit/bd52e5ef3fb38a63d9bac8a4af08ff93402c0749), [`b72c30b`](https://github.com/generaltranslation/gt/commit/b72c30bc603562310a51b656fb003f1486315a8a), [`72e9e16`](https://github.com/generaltranslation/gt/commit/72e9e1643797be8e4ae1453897fd0b023fce2674), [`42a440f`](https://github.com/generaltranslation/gt/commit/42a440ff3420bdbdb35ed24f9a5af1c9040eaf66), [`fd22c68`](https://github.com/generaltranslation/gt/commit/fd22c68978af50ce519dc06c7b887d3fa67181ae), [`bea8233`](https://github.com/generaltranslation/gt/commit/bea8233d8b055980483cb2e226157f6adcbd8c2b), [`8870496`](https://github.com/generaltranslation/gt/commit/88704963eb74e81401994681ce7cdae3ba91b6c0), [`5736d58`](https://github.com/generaltranslation/gt/commit/5736d585b8285ef56cc6f412799308969ac786c0), [`8d2e84e`](https://github.com/generaltranslation/gt/commit/8d2e84e5083bb740815004bec90eaa341be7aff5), [`04b5064`](https://github.com/generaltranslation/gt/commit/04b50645675abb9e927a82056b249b50f0907fcc), [`4335432`](https://github.com/generaltranslation/gt/commit/43354326beb16e13784b0c82faad447768bb8404), [`04c285c`](https://github.com/generaltranslation/gt/commit/04c285c7b44f5404918cd4c80336dddf412472e9), [`947fe0c`](https://github.com/generaltranslation/gt/commit/947fe0c97a2821a0980cd3e779252ea0078e80f8), [`5adeede`](https://github.com/generaltranslation/gt/commit/5adeede157922d547a33a078d0f527f572c9a8b4), [`e026c42`](https://github.com/generaltranslation/gt/commit/e026c42bc137e9865b548daee7238e6a458a5662), [`328795b`](https://github.com/generaltranslation/gt/commit/328795bf730296658a57b7132bbd1e0bbff2fd62), [`1f53e42`](https://github.com/generaltranslation/gt/commit/1f53e420e9a6475f85cf27e1cd0c9c89f4beeb36), [`b3bb391`](https://github.com/generaltranslation/gt/commit/b3bb391d33041680e2d62b6a7c9b05662946544f), [`d48604e`](https://github.com/generaltranslation/gt/commit/d48604e2171aa84c76873cacb6eb8d43c2f17546), [`e12fb17`](https://github.com/generaltranslation/gt/commit/e12fb17d41cfa5fa231e64fe70423434739ea985), [`44bc998`](https://github.com/generaltranslation/gt/commit/44bc998abf813ea4a96ade6c2632e1143034bd45), [`5752fe8`](https://github.com/generaltranslation/gt/commit/5752fe81bf5b5deaae878638e0de99959bf719be), [`7744c55`](https://github.com/generaltranslation/gt/commit/7744c557d37c85ce3626681410cc0cd622374ecf), [`b7d44dc`](https://github.com/generaltranslation/gt/commit/b7d44dc2d79ac3332a0ed55da0ba130b6896f756), [`9561761`](https://github.com/generaltranslation/gt/commit/9561761c3ab72a5e39327415b3274eccc63f4ffe), [`72c6a85`](https://github.com/generaltranslation/gt/commit/72c6a85cc3ca025ebdeb006dbdd865e935ec77ae), [`3d95277`](https://github.com/generaltranslation/gt/commit/3d95277a057b28fffc73b3fa616210bdcb447e85), [`97dc7f4`](https://github.com/generaltranslation/gt/commit/97dc7f4818476a319a54b1519e994a62d5a9a3a5), [`c1e0a0f`](https://github.com/generaltranslation/gt/commit/c1e0a0f837da440eeed84af10b553dee24bfc936), [`85a0c19`](https://github.com/generaltranslation/gt/commit/85a0c1998a6500233affd8c1987551170584c782), [`693288d`](https://github.com/generaltranslation/gt/commit/693288d632c42b923920a2fdd9ae2babc1bc28f5), [`463a8db`](https://github.com/generaltranslation/gt/commit/463a8dbb03bde35f2f229dfdabfe117197d4527b), [`e343775`](https://github.com/generaltranslation/gt/commit/e343775d8a41ce3eea03dd319b90497a9744cc4f), [`40db0c5`](https://github.com/generaltranslation/gt/commit/40db0c54a58e82d693d8a16d19fe5071baabecdc), [`8a2f7ee`](https://github.com/generaltranslation/gt/commit/8a2f7ee79f4b890fb1aaf47f42bb844334899793), [`c5364f9`](https://github.com/generaltranslation/gt/commit/c5364f977ffb4b387ad39206e6ed626bbeec56f3), [`2e85ebd`](https://github.com/generaltranslation/gt/commit/2e85ebd1528a4f99a8e36e1d8d6714a639040596), [`2c46baf`](https://github.com/generaltranslation/gt/commit/2c46baf137400613495e3fe2865865b5506edece), [`d5cf2d3`](https://github.com/generaltranslation/gt/commit/d5cf2d34f412ad49e8b2818fe788b870a5964d65), [`9e78cf0`](https://github.com/generaltranslation/gt/commit/9e78cf07db58bfe6063bcd0b217553176c9681bd), [`4986567`](https://github.com/generaltranslation/gt/commit/498656728741898a56ae348a536107bd92f95c04), [`795edc8`](https://github.com/generaltranslation/gt/commit/795edc8a2b3e91fc9801d726f4b5cd6fbbc98fb0), [`d863bcf`](https://github.com/generaltranslation/gt/commit/d863bcf05770c336c98b2b2fae8534c90f00df51), [`11ecf87`](https://github.com/generaltranslation/gt/commit/11ecf876a1221b9dbce9fc0c0f0804101558c8a7), [`03bae6d`](https://github.com/generaltranslation/gt/commit/03bae6d3b4791107781cb800c1ae7ac4f675705c), [`5d42608`](https://github.com/generaltranslation/gt/commit/5d426089f04f37dd7369620e9db3e6512f06eee8), [`9804aa4`](https://github.com/generaltranslation/gt/commit/9804aa460c07ec36d2e667d79a839720a1e011e8), [`338e5e8`](https://github.com/generaltranslation/gt/commit/338e5e8a42354c7d288d9be960ebd1d58adfd402), [`8834c51`](https://github.com/generaltranslation/gt/commit/8834c518ac84259706f2b603fd024ad13a9072ee), [`2ca78ec`](https://github.com/generaltranslation/gt/commit/2ca78ec4805639c10c7b200c8dee660b55eddf15), [`195f009`](https://github.com/generaltranslation/gt/commit/195f00910c2a675a6f9da327e19e3d3c5e44e26b)]:
  - gt-i18n@1.0.0
  - @generaltranslation/react-core@11.0.0
  - gt-react@11.0.0
  - generaltranslation@9.0.0

## 11.0.0-odysseus.16

### Patch Changes

- Updated dependencies [463a8db]
- Updated dependencies [b72c30b]
- Updated dependencies [bea8233]
- Updated dependencies [5736d58]
- Updated dependencies [1f53e42]
- Updated dependencies [7744c55]
- Updated dependencies [463a8db]
- Updated dependencies [e343775]
- Updated dependencies [40db0c5]
- Updated dependencies [d5cf2d3]
  - gt-i18n@1.0.0-odysseus.9
  - @generaltranslation/react-core@11.0.0-odysseus.16
  - gt-react@11.0.0-odysseus.16
  - generaltranslation@9.0.0-odysseus.6

## 11.0.0-odysseus.15

### Patch Changes

- Updated dependencies [04f419d]
- Updated dependencies [72e9e16]
- Updated dependencies [42a440f]
- Updated dependencies [8d2e84e]
- Updated dependencies [5adeede]
- Updated dependencies [c5364f9]
- Updated dependencies [2e85ebd]
- Updated dependencies [195f009]
  - @generaltranslation/react-core@11.0.0-odysseus.15
  - generaltranslation@9.0.0-odysseus.5
  - gt-i18n@1.0.0-odysseus.8
  - gt-react@11.0.0-odysseus.15

## 11.0.0-odysseus.14

### Patch Changes

- 0cd7813: Store cookie names in I18nConfig so custom cookie names work before the condition store is initialized.
  - `gt-i18n`: Removed the unused React locale cookie name from the shared GT config type.
  - `@generaltranslation/react-core`: `ReactI18nConfig` now accepts `localeCookieName`, `regionCookieName`, and `enableI18nCookieName`, exposes getters that fall back to the default names, and exports the default storage names from the `pure` entrypoint.
  - `gt-next`: Imports default cookie names from the React Core `pure` entrypoint instead of the removed React Core cookie constants subpath.
  - `gt-react`: The browser condition store now resolves cookie names from `I18nConfig` instead of hardcoding the defaults, so custom cookie names passed to `initializeGT()` are honored for both reads and writes.
  - `gt-react-native`: Native condition storage now resolves its store keys from `I18nConfig`, matching `gt-react` behavior.
  - `gt-tanstack-start`: `parseLocale()` reads and writes the locale cookie using the configured cookie name instead of the default.

- Updated dependencies [ab61565]
- Updated dependencies [0cd7813]
  - gt-i18n@1.0.0-odysseus.7
  - @generaltranslation/react-core@11.0.0-odysseus.14
  - gt-react@11.0.0-odysseus.14

## 11.0.0-odysseus.13

### Patch Changes

- Updated dependencies [a2b9677]
- Updated dependencies [41371e0]
  - gt-i18n@1.0.0-odysseus.6
  - gt-react@11.0.0-odysseus.13
  - @generaltranslation/react-core@11.0.0-odysseus.13

## 11.0.0-odysseus.12

### Patch Changes

- cde28be: Consolidate TanStack Start package entrypoint exports.
- Updated dependencies [7be23bc]
  - @generaltranslation/react-core@11.0.0-odysseus.12
  - gt-react@11.0.0-odysseus.12

## 11.0.0-odysseus.11

### Patch Changes

- @generaltranslation/react-core@11.0.0-odysseus.11
- gt-react@11.0.0-odysseus.11

## 11.0.0-odysseus.10

### Patch Changes

- 07f74f0: Clean up stale package metadata and align TanStack Start package entry points.
- Updated dependencies [432fa49]
- Updated dependencies [07f74f0]
- Updated dependencies [432fa49]
- Updated dependencies [ee34fea]
- Updated dependencies [bcba6fd]
- Updated dependencies [933916e]
- Updated dependencies [b7b3eaf]
- Updated dependencies [dfb5fc9]
- Updated dependencies [4a5f8e8]
- Updated dependencies [288c9f8]
- Updated dependencies [083d306]
  - gt-i18n@1.0.0-odysseus.5
  - gt-react@11.0.0-odysseus.10
  - @generaltranslation/react-core@11.0.0-odysseus.10

## 11.0.0-odysseus.9

### Patch Changes

- @generaltranslation/react-core@11.0.0-odysseus.9
- gt-react@11.0.0-odysseus.9

## 11.0.0-odysseus.8

### Patch Changes

- Updated dependencies [26faa87]
- Updated dependencies [270b821]
- Updated dependencies [bffaa67]
- Updated dependencies [d602065]
- Updated dependencies [6da26e8]
  - generaltranslation@9.0.0-odysseus.4
  - gt-i18n@1.0.0-odysseus.4
  - @generaltranslation/react-core@11.0.0-odysseus.8
  - gt-react@11.0.0-odysseus.8

## 11.0.0-odysseus.7

### Patch Changes

- b765174: Remove three orphaned, never-imported files:
  - `gt-tanstack-start`: `condition-store/WritableConditionStore.ts` (an orphaned local copy; the package uses gt-i18n's writable condition store).
  - `gt-react-native`: `utils/utils.ts` (`readAuthFromEnv`, no consumers).
  - `gt-i18n`: `i18n-cache/translations-manager/utils/types/translations-manager.ts` (unreferenced `TranslationsManagerConfig` type).

- Updated dependencies [b1eef00]
- Updated dependencies [b765174]
- Updated dependencies [07bfb00]
  - generaltranslation@9.0.0-odysseus.3
  - gt-i18n@1.0.0-odysseus.3
  - @generaltranslation/react-core@11.0.0-odysseus.7
  - gt-react@11.0.0-odysseus.7

## 11.0.0-odysseus.6

### Patch Changes

- Updated dependencies [c1aa794]
- Updated dependencies [e0ace5b]
  - @generaltranslation/react-core@11.0.0-odysseus.6
  - gt-react@11.0.0-odysseus.6

## 11.0.0-odysseus.5

### Patch Changes

- Updated dependencies [[`795147f`](https://github.com/generaltranslation/gt/commit/795147f5b00f948b2b1876a919c0a16cf53c52b6), [`4b97bc3`](https://github.com/generaltranslation/gt/commit/4b97bc360b2869bbb6e5f214589ef84f6d58a660), [`020c6bd`](https://github.com/generaltranslation/gt/commit/020c6bdd8c604bc07d80d75e8ea2ace1e70d7447), [`41c938c`](https://github.com/generaltranslation/gt/commit/41c938c0d00f4b76faa7a2805ad0015891e0740e), [`b3c3b9a`](https://github.com/generaltranslation/gt/commit/b3c3b9af39f1b2abec2c2b6bf2c2a40fe76db5ce)]:
  - gt-react@11.0.0-odysseus.5
  - generaltranslation@9.0.0-odysseus.2
  - @generaltranslation/react-core@11.0.0-odysseus.5
  - gt-i18n@1.0.0-odysseus.2

## 11.0.0-odysseus.4

### Patch Changes

- Updated dependencies [[`87d6320`](https://github.com/generaltranslation/gt/commit/87d6320d271a1bf455f4e283dc1bb23893c7ba64)]:
  - generaltranslation@9.0.0-odysseus.1
  - gt-i18n@1.0.0-odysseus.1
  - gt-react@11.0.0-odysseus.4
  - @generaltranslation/react-core@11.0.0-odysseus.4

## 1.0.0-odysseus.2

### Patch Changes

- [#1657](https://github.com/generaltranslation/gt/pull/1657) [`e29cd01`](https://github.com/generaltranslation/gt/commit/e29cd01c1bfe9ffba64c8fb3794d053a8c1304af) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Persist TanStack Start locale resolution through the browser locale cookie.
  Allow React i18n config checks to work across bundled react-core entrypoints.
- Updated dependencies [[`e29cd01`](https://github.com/generaltranslation/gt/commit/e29cd01c1bfe9ffba64c8fb3794d053a8c1304af)]:
  - @generaltranslation/react-core@2.0.0-odysseus.1
  - gt-react@11.0.0-odysseus.2

## 1.0.0-odysseus.1

### Patch Changes

- Updated dependencies [[`30918cf`](https://github.com/generaltranslation/gt/commit/30918cfa7fdb2072691681027ab8ad79cd8b73a7)]:
  - gt-react@11.0.0-odysseus.1

## 1.0.0-odysseus.0

### Major Changes

- [#1627](https://github.com/generaltranslation/gt/pull/1627) [`bd0d788`](https://github.com/generaltranslation/gt/commit/bd0d7883601a183a31b47b36ea4ea2dca69c62d0) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Prepare Odysseus major releases for core runtime packages.

### Patch Changes

- [#1508](https://github.com/generaltranslation/gt/pull/1508) [`cc1499d`](https://github.com/generaltranslation/gt/commit/cc1499d12789ffd7ee3c6ca20d2eec734a1c9575) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Trigger an odysseus prerelease patch for all publishable packages.

- Updated dependencies [[`33203b1`](https://github.com/generaltranslation/gt/commit/33203b1953727647f61a21136b4c9570efbc8620), [`af441bd`](https://github.com/generaltranslation/gt/commit/af441bdfb3a4cabe28985c59104ab7d60ee83d83), [`cc1499d`](https://github.com/generaltranslation/gt/commit/cc1499d12789ffd7ee3c6ca20d2eec734a1c9575), [`bd0d788`](https://github.com/generaltranslation/gt/commit/bd0d7883601a183a31b47b36ea4ea2dca69c62d0)]:
  - @generaltranslation/react-core@2.0.0-odysseus.0
  - gt-react@11.0.0-odysseus.0
  - generaltranslation@9.0.0-odysseus.0
  - gt-i18n@1.0.0-odysseus.0

## 0.4.28

### Patch Changes

- Updated dependencies []:
  - gt-i18n@0.9.8
  - gt-react@10.20.4
  - @generaltranslation/react-core@1.8.24

## 0.4.27

### Patch Changes

- Updated dependencies [[`9709a2f`](https://github.com/generaltranslation/gt/commit/9709a2f2b97b9d8239298e39bb31e57692bbffd8)]:
  - generaltranslation@8.2.18
  - gt-i18n@0.9.7
  - gt-react@10.20.3
  - @generaltranslation/react-core@1.8.23

## 0.4.26

### Patch Changes

- Updated dependencies [[`3197028`](https://github.com/generaltranslation/gt/commit/319702855a7b129f95217d41be9f2402680a2f01)]:
  - generaltranslation@8.2.17
  - gt-i18n@0.9.6
  - gt-react@10.20.2
  - @generaltranslation/react-core@1.8.22

## 0.4.25

### Patch Changes

- Updated dependencies []:
  - gt-react@10.20.1

## 0.4.24

### Patch Changes

- Updated dependencies []:
  - gt-react@10.20.0

## 0.4.23

### Patch Changes

- Updated dependencies [[`e041312`](https://github.com/generaltranslation/gt/commit/e04131263dd61e469db977bcc196dc1283e773d0)]:
  - generaltranslation@8.2.16
  - gt-i18n@0.9.5
  - gt-react@10.19.19
  - @generaltranslation/react-core@1.8.21

## 0.4.22

### Patch Changes

- Updated dependencies []:
  - gt-i18n@0.9.4
  - gt-react@10.19.18
  - @generaltranslation/react-core@1.8.20

## 0.4.29

### Patch Changes

- Updated dependencies [[`6945a98`](https://github.com/generaltranslation/gt/commit/6945a9871ea260dd999dcb2246c48b21134721f6)]:
  - @generaltranslation/react-core@1.8.25
  - generaltranslation@8.2.19
  - gt-i18n@0.9.9
  - gt-react@10.20.5

## 0.4.28

### Patch Changes

- Updated dependencies []:
  - gt-i18n@0.9.8
  - gt-react@10.20.4
  - @generaltranslation/react-core@1.8.24

## 0.4.27

### Patch Changes

- Updated dependencies [[`9709a2f`](https://github.com/generaltranslation/gt/commit/9709a2f2b97b9d8239298e39bb31e57692bbffd8)]:
  - generaltranslation@8.2.18
  - gt-i18n@0.9.7
  - gt-react@10.20.3
  - @generaltranslation/react-core@1.8.23

## 0.4.26

### Patch Changes

- Updated dependencies [[`3197028`](https://github.com/generaltranslation/gt/commit/319702855a7b129f95217d41be9f2402680a2f01)]:
  - generaltranslation@8.2.17
  - gt-i18n@0.9.6
  - gt-react@10.20.2
  - @generaltranslation/react-core@1.8.22

## 0.4.25

### Patch Changes

- Updated dependencies []:
  - gt-react@10.20.1

## 0.4.24

### Patch Changes

- Updated dependencies []:
  - gt-react@10.20.0

## 0.4.23

### Patch Changes

- Updated dependencies [[`e041312`](https://github.com/generaltranslation/gt/commit/e04131263dd61e469db977bcc196dc1283e773d0)]:
  - generaltranslation@8.2.16
  - gt-i18n@0.9.5
  - gt-react@10.19.19
  - @generaltranslation/react-core@1.8.21

## 0.4.22

### Patch Changes

- Updated dependencies []:
  - gt-i18n@0.9.4
  - gt-react@10.19.18
  - @generaltranslation/react-core@1.8.20

## 0.4.21

### Patch Changes

- Updated dependencies [[`bb3624e`](https://github.com/generaltranslation/gt/commit/bb3624e58546c334c04370a1f5a262238bd040fa), [`a877a2a`](https://github.com/generaltranslation/gt/commit/a877a2a5bd5ca47b199c6caf53a6d60d96e3a300)]:
  - generaltranslation@8.2.15
  - gt-i18n@0.9.3
  - @generaltranslation/react-core@1.8.19
  - gt-react@10.19.17

## 0.4.20

### Patch Changes

- Updated dependencies [[`73f3ac1`](https://github.com/generaltranslation/gt/commit/73f3ac1308df11c1e6230c13c1999bfc5f6afc99), [`425d3e4`](https://github.com/generaltranslation/gt/commit/425d3e4e6c61afd108c65c27f7693ba2470b33c6), [`8650ae9`](https://github.com/generaltranslation/gt/commit/8650ae9ced69755bf3eebc1bafdf7743ba0c5136), [`6e6c69e`](https://github.com/generaltranslation/gt/commit/6e6c69e3ca2f51937407674cf101b69e968952a1)]:
  - generaltranslation@8.2.14
  - gt-i18n@0.9.2
  - @generaltranslation/react-core@1.8.18
  - gt-react@10.19.16

## 0.4.19

### Patch Changes

- Updated dependencies [[`4d77edf`](https://github.com/generaltranslation/gt/commit/4d77edf7cb2bca5c20911c20c58f702803c9acc9), [`feffb35`](https://github.com/generaltranslation/gt/commit/feffb35f75b3deee12e29878792461b8d32fad3e), [`e88fd39`](https://github.com/generaltranslation/gt/commit/e88fd399683868d5af1fe2b0ba2974fe5b17d7a7), [`86263b3`](https://github.com/generaltranslation/gt/commit/86263b3aa8f2d283200515d609d69f570b97a84f), [`95f852a`](https://github.com/generaltranslation/gt/commit/95f852ae086ac79d2c446f4d3072d8fd18688796)]:
  - gt-i18n@0.9.1
  - generaltranslation@8.2.13
  - gt-react@10.19.15
  - @generaltranslation/react-core@1.8.17

## 0.4.18

### Patch Changes

- Updated dependencies [[`663af94`](https://github.com/generaltranslation/gt/commit/663af94207bc244de30046d96130e913f48c9add), [`a88c86d`](https://github.com/generaltranslation/gt/commit/a88c86df7842299063f1a2f6f7404e021c905016), [`0f252ff`](https://github.com/generaltranslation/gt/commit/0f252fff408c701811cba61565beaf15bf9cdd95), [`ee3a6ee`](https://github.com/generaltranslation/gt/commit/ee3a6eea113fbc5c2f5f0e8771d878a305f7bc7f), [`375d75f`](https://github.com/generaltranslation/gt/commit/375d75f7a6525d83e19a5cf015a375a0f50537d2), [`528bb4a`](https://github.com/generaltranslation/gt/commit/528bb4a34b3eeab6f676137ab0f09e85dff213b0), [`9eae4d9`](https://github.com/generaltranslation/gt/commit/9eae4d93476688b621c739683c8bac64cbf50bf0), [`e123485`](https://github.com/generaltranslation/gt/commit/e12348563700ed886f64b2e00d7964355fb4558a), [`40e26b9`](https://github.com/generaltranslation/gt/commit/40e26b914295101d1be00f738fc33eb4ba9c495a)]:
  - gt-i18n@0.9.0
  - @generaltranslation/react-core@1.8.16
  - gt-react@10.19.14
  - generaltranslation@8.2.12

## 0.4.17

### Patch Changes

- Updated dependencies [[`cb2e106`](https://github.com/generaltranslation/gt/commit/cb2e1066f975dce8e90b166c51f763a3778c3861), [`b907d87`](https://github.com/generaltranslation/gt/commit/b907d8799670e9e22355b5664da4c9f6f323b8f4), [`bf0386b`](https://github.com/generaltranslation/gt/commit/bf0386b38b8a9342619eb2f8b4e5f043dcba4d8f)]:
  - gt-i18n@0.8.14
  - gt-react@10.19.13
  - @generaltranslation/react-core@1.8.15

## 0.4.16

### Patch Changes

- Updated dependencies [[`c7f8dbe`](https://github.com/generaltranslation/gt/commit/c7f8dbe7841b772358e4e0391fd7782e223cbec8), [`3af2461`](https://github.com/generaltranslation/gt/commit/3af2461b5456a87883431561712615fdb4f8c89e), [`6f56c52`](https://github.com/generaltranslation/gt/commit/6f56c52d2d6687b614b3eee7226f886c8eac9a96), [`a5b18eb`](https://github.com/generaltranslation/gt/commit/a5b18eb39f6f74e77df78b58f11f065cc7dbdbda), [`4976fc6`](https://github.com/generaltranslation/gt/commit/4976fc682c84fa95b7deace431b2235ca1fccf24)]:
  - gt-i18n@0.8.13
  - gt-react@10.19.12
  - @generaltranslation/react-core@1.8.14

## 0.4.15

### Patch Changes

- Updated dependencies [[`fecaf93`](https://github.com/generaltranslation/gt/commit/fecaf93d1dcae65598b3f81b8eeabaeb35be13c6), [`d9f3646`](https://github.com/generaltranslation/gt/commit/d9f3646aee45dc85cb3e28952bbf2c61b2b25050)]:
  - generaltranslation@8.2.11
  - gt-i18n@0.8.12
  - @generaltranslation/react-core@1.8.13
  - gt-react@10.19.11

## 0.4.14

### Patch Changes

- [#1296](https://github.com/generaltranslation/gt/pull/1296) [`b8045ad`](https://github.com/generaltranslation/gt/commit/b8045ad0a6bf58ab39a0a1f632ed7250b670e401) Thanks [@bgub](https://github.com/bgub)! - Require explicit locales for I18nManager translation/cache operations, move current-locale lookup into higher-level helpers, and keep runtime condition storage in wrapper runtimes.

- Updated dependencies [[`b8045ad`](https://github.com/generaltranslation/gt/commit/b8045ad0a6bf58ab39a0a1f632ed7250b670e401)]:
  - gt-i18n@0.8.11
  - gt-react@10.19.10
  - @generaltranslation/react-core@1.8.12

## 0.4.13

### Patch Changes

- [#1301](https://github.com/generaltranslation/gt/pull/1301) [`a5a109c`](https://github.com/generaltranslation/gt/commit/a5a109ceab5790af1dd621578cae7b597cfd26f2) Thanks [@bgub](https://github.com/bgub)! - Fix source-locale interpolation for missing translations and resolve custom locale aliases consistently in browser and TanStack Start locale detection.

- Updated dependencies [[`a5a109c`](https://github.com/generaltranslation/gt/commit/a5a109ceab5790af1dd621578cae7b597cfd26f2)]:
  - gt-i18n@0.8.10
  - gt-react@10.19.9
  - @generaltranslation/react-core@1.8.11

## 0.4.12

### Patch Changes

- Updated dependencies [[`20276d0`](https://github.com/generaltranslation/gt/commit/20276d03cc1494e79d93d9dc131eee2815a4fae6)]:
  - generaltranslation@8.2.10
  - gt-i18n@0.8.9
  - gt-react@10.19.8
  - @generaltranslation/react-core@1.8.10

## 0.4.11

### Patch Changes

- Updated dependencies [[`ce0933a`](https://github.com/generaltranslation/gt/commit/ce0933ab102d34a0c38634f7c2b0d634c9a620a8)]:
  - generaltranslation@8.2.9
  - gt-i18n@0.8.8
  - gt-react@10.19.7
  - @generaltranslation/react-core@1.8.9

## 0.4.10

### Patch Changes

- Updated dependencies [[`b12d57d`](https://github.com/generaltranslation/gt/commit/b12d57dab1d5cb1f602c5ac24a702b48cda7f11e)]:
  - generaltranslation@8.2.8
  - gt-i18n@0.8.7
  - gt-react@10.19.6
  - @generaltranslation/react-core@1.8.8

## 0.4.9

### Patch Changes

- Updated dependencies [[`5af18c1`](https://github.com/generaltranslation/gt/commit/5af18c13c2c2ad341ec67c2b4f6f6ef29320123b)]:
  - gt-i18n@0.8.6
  - gt-react@10.19.5
  - @generaltranslation/react-core@1.8.7

## 0.4.8

### Patch Changes

- [#1251](https://github.com/generaltranslation/gt/pull/1251) [`fc3c699`](https://github.com/generaltranslation/gt/commit/fc3c699d2c952710cc975e26629ac309063dcbc7) Thanks [@bgub](https://github.com/bgub)! - Declare `sideEffects` in each package's `package.json` to enable tree-shaking in consumer bundlers (webpack, esbuild, Rollup). Packages with no module-scope side effects are marked `"sideEffects": false`. Packages with intentional side-effect entry points (`gt-react/browser`, `gt-react/macros`, `gt-next` server entries, `gt-react-native` TurboModule spec) list those files explicitly so they are preserved.

- Updated dependencies [[`47ad56b`](https://github.com/generaltranslation/gt/commit/47ad56bb23a70382ba98a900d968e9a48beee2b8), [`e3a8008`](https://github.com/generaltranslation/gt/commit/e3a8008ed0a3ab82d053f549265f9de7829e94c5), [`fc3c699`](https://github.com/generaltranslation/gt/commit/fc3c699d2c952710cc975e26629ac309063dcbc7), [`50d7628`](https://github.com/generaltranslation/gt/commit/50d7628e23b056e91abf8fa05f6577b74cb91569)]:
  - gt-i18n@0.8.5
  - generaltranslation@8.2.7
  - gt-react@10.19.4
  - @generaltranslation/react-core@1.8.6

## 0.4.7

### Patch Changes

- Updated dependencies [[`8b75420`](https://github.com/generaltranslation/gt/commit/8b7542091233fb2c87284a365cc9ab8ce70371d3)]:
  - generaltranslation@8.2.6
  - gt-i18n@0.8.4
  - gt-react@10.19.3
  - @generaltranslation/react-core@1.8.5

## 0.4.6

### Patch Changes

- Updated dependencies []:
  - gt-react@10.19.2

## 0.4.5

### Patch Changes

- Updated dependencies []:
  - gt-react@10.19.1

## 0.4.4

### Patch Changes

- Updated dependencies [[`02ef6fc`](https://github.com/generaltranslation/gt/commit/02ef6fcbd979247b9157e768e5a07b3285aaa6ec)]:
  - gt-react@10.19.0
  - generaltranslation@8.2.5
  - gt-i18n@0.8.3
  - @generaltranslation/react-core@1.8.4

## 0.4.3

### Patch Changes

- Updated dependencies [[`151f516`](https://github.com/generaltranslation/gt/commit/151f51686e52e70176f659a5d297a074a17fe20f)]:
  - generaltranslation@8.2.4
  - gt-i18n@0.8.2
  - gt-react@10.18.3
  - @generaltranslation/react-core@1.8.3

## 0.4.2

### Patch Changes

- [#1207](https://github.com/generaltranslation/gt/pull/1207) [`792f96d`](https://github.com/generaltranslation/gt/commit/792f96d92386985f424bd40f678564b2371b8b47) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: runtime translation

- Updated dependencies [[`792f96d`](https://github.com/generaltranslation/gt/commit/792f96d92386985f424bd40f678564b2371b8b47)]:
  - gt-react@10.18.2
  - generaltranslation@8.2.3
  - gt-i18n@0.8.1
  - @generaltranslation/react-core@1.8.2

## 0.4.1

### Patch Changes

- Updated dependencies [[`0a1aef8`](https://github.com/generaltranslation/gt/commit/0a1aef8da966c4c02557dc834f1bc7c6822e55be)]:
  - @generaltranslation/react-core@1.8.1
  - gt-react@10.18.1

## 0.4.0

### Minor Changes

- [#1173](https://github.com/generaltranslation/gt/pull/1173) [`6b0b56b`](https://github.com/generaltranslation/gt/commit/6b0b56b2253e389913fe67eb19f0ba6ebf2c7a53) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - add context derivation

### Patch Changes

- Updated dependencies [[`6b0b56b`](https://github.com/generaltranslation/gt/commit/6b0b56b2253e389913fe67eb19f0ba6ebf2c7a53)]:
  - gt-i18n@0.8.0
  - gt-react@10.18.0
  - @generaltranslation/react-core@1.8.0

## 0.3.2

### Patch Changes

- [#1158](https://github.com/generaltranslation/gt/pull/1158) [`5b85ccd`](https://github.com/generaltranslation/gt/commit/5b85ccd80b93b91eae9c873b258a13b6a57443c8) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - add auto injection for jsx translation

- Updated dependencies [[`5b85ccd`](https://github.com/generaltranslation/gt/commit/5b85ccd80b93b91eae9c873b258a13b6a57443c8)]:
  - gt-react@10.17.0
  - @generaltranslation/react-core@1.7.2
  - generaltranslation@8.2.2
  - gt-i18n@0.7.10

## 0.3.1

### Patch Changes

- [#1161](https://github.com/generaltranslation/gt/pull/1161) [`eca3d8d`](https://github.com/generaltranslation/gt/commit/eca3d8d8298969258bb4ab576b698c48cfbc318f) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Update logo blocks in READMEs

- Updated dependencies [[`eca3d8d`](https://github.com/generaltranslation/gt/commit/eca3d8d8298969258bb4ab576b698c48cfbc318f)]:
  - gt-react@10.16.1
  - gt-i18n@0.7.9
  - generaltranslation@8.2.1
  - @generaltranslation/react-core@1.7.1

## 0.3.0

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

- Updated dependencies [[`9d2349c`](https://github.com/generaltranslation/gt/commit/9d2349cfc41862d9e3d8364659b678055b9fa290), [`df6bea8`](https://github.com/generaltranslation/gt/commit/df6bea819a4274018d6d99c7d3e00e7c5372ccbc)]:
  - generaltranslation@8.2.0
  - @generaltranslation/react-core@1.7.0
  - gt-react@10.16.0
  - gt-i18n@0.7.8

## 0.2.7

### Patch Changes

- Updated dependencies [[`10a0f2e`](https://github.com/generaltranslation/gt/commit/10a0f2ef28003c2767129ba8ba88a61f8d6c3f04)]:
  - gt-i18n@0.7.7
  - gt-react@10.15.6
  - @generaltranslation/react-core@1.6.7

## 0.2.6

### Patch Changes

- Updated dependencies [[`d7d9b99`](https://github.com/generaltranslation/gt/commit/d7d9b9952f3a96dde2b89f206d47c491d503727f)]:
  - @generaltranslation/react-core@1.6.6
  - generaltranslation@8.1.23
  - gt-i18n@0.7.6
  - gt-react@10.15.5

## 0.2.5

### Patch Changes

- Updated dependencies [[`16521f8`](https://github.com/generaltranslation/gt/commit/16521f83be814ca75be7956b00fc644e60f72e8e)]:
  - generaltranslation@8.1.22
  - gt-i18n@0.7.5
  - gt-react@10.15.4
  - @generaltranslation/react-core@1.6.5

## 0.2.4

### Patch Changes

- Updated dependencies [[`d688831`](https://github.com/generaltranslation/gt/commit/d688831d124f9719357100a93e5a7c37729e751e), [`46e089c`](https://github.com/generaltranslation/gt/commit/46e089c63725acc2c478a4c1965bebd6f2d2cc0e)]:
  - generaltranslation@8.1.21
  - gt-i18n@0.7.4
  - gt-react@10.15.3
  - @generaltranslation/react-core@1.6.4

## 0.2.3

### Patch Changes

- Updated dependencies []:
  - gt-i18n@0.7.3
  - gt-react@10.15.2
  - @generaltranslation/react-core@1.6.3

## 0.2.2

### Patch Changes

- [#1125](https://github.com/generaltranslation/gt/pull/1125) [`c3f8a78`](https://github.com/generaltranslation/gt/commit/c3f8a782f692fd69998a44b8116a3adfab6ea7c8) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Fix logo URLs in README files (updated to `/brand/gt-logo-*.svg`)

- Updated dependencies [[`c3f8a78`](https://github.com/generaltranslation/gt/commit/c3f8a782f692fd69998a44b8116a3adfab6ea7c8)]:
  - generaltranslation@8.1.20
  - gt-i18n@0.7.2
  - @generaltranslation/react-core@1.6.2
  - gt-react@10.15.1

## 0.2.1

### Patch Changes

- [#1129](https://github.com/generaltranslation/gt/pull/1129) [`aabe764`](https://github.com/generaltranslation/gt/commit/aabe76422bfbba80ed3453667f82f01b1a195281) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: derivation support for the t macro

- Updated dependencies [[`aabe764`](https://github.com/generaltranslation/gt/commit/aabe76422bfbba80ed3453667f82f01b1a195281)]:
  - gt-react@10.15.0
  - @generaltranslation/react-core@1.6.1
  - generaltranslation@8.1.19
  - gt-i18n@0.7.1

## 0.2.0

### Minor Changes

- [#1121](https://github.com/generaltranslation/gt/pull/1121) [`b6a58de`](https://github.com/generaltranslation/gt/commit/b6a58de76998b28ce3247aa1a7005fffaeb210a5) Thanks [@pie575](https://github.com/pie575)! - Added a versionId hook for users to better access what Version their GT translations are on

### Patch Changes

- Updated dependencies [[`b6a58de`](https://github.com/generaltranslation/gt/commit/b6a58de76998b28ce3247aa1a7005fffaeb210a5), [`6d516a7`](https://github.com/generaltranslation/gt/commit/6d516a784f1192f7758689fcf4557e8a19de740a)]:
  - @generaltranslation/react-core@1.6.0
  - gt-react@10.14.0
  - gt-i18n@0.7.0
  - generaltranslation@8.1.18

## 0.1.17

### Patch Changes

- Updated dependencies [[`de6a2d1`](https://github.com/generaltranslation/gt/commit/de6a2d1caa150383c70844b3ee6b9b2e66f77769)]:
  - gt-react@10.13.0
  - gt-i18n@0.6.2
  - @generaltranslation/react-core@1.5.10

## 0.1.16

### Patch Changes

- Updated dependencies [[`2274e23`](https://github.com/generaltranslation/gt/commit/2274e23d448c8a96d661d30e5c7fc737814c1fb0)]:
  - @generaltranslation/react-core@1.5.9
  - gt-react@10.12.1
  - generaltranslation@8.1.17
  - gt-i18n@0.6.1

## 0.1.15

### Patch Changes

- [#1113](https://github.com/generaltranslation/gt/pull/1113) [`7e2bbc5`](https://github.com/generaltranslation/gt/commit/7e2bbc575d9d2bcc358bfa11c880a7bf4aac8636) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add string translation function t()

- Updated dependencies [[`7e2bbc5`](https://github.com/generaltranslation/gt/commit/7e2bbc575d9d2bcc358bfa11c880a7bf4aac8636)]:
  - gt-react@10.12.0
  - gt-i18n@0.6.0
  - @generaltranslation/react-core@1.5.8

## 0.1.14

### Patch Changes

- Updated dependencies [[`e364093`](https://github.com/generaltranslation/gt/commit/e3640931cf0ca2df08dcadbae30b1668e14a3ed8)]:
  - generaltranslation@8.1.16
  - gt-i18n@0.5.2
  - gt-react@10.11.7
  - @generaltranslation/react-core@1.5.7

## 0.1.13

### Patch Changes

- Updated dependencies [[`1793010`](https://github.com/generaltranslation/gt/commit/1793010ea33ceceba307832195433ff3b7f1143e)]:
  - generaltranslation@8.1.15
  - gt-i18n@0.5.1
  - gt-react@10.11.6
  - @generaltranslation/react-core@1.5.6

## 0.1.12

### Patch Changes

- Updated dependencies [[`7846d06`](https://github.com/generaltranslation/gt/commit/7846d0672ba357081793706fdf55313b4f5428e0)]:
  - gt-i18n@0.5.0
  - @generaltranslation/react-core@1.5.5
  - gt-react@10.11.5

## 0.1.11

### Patch Changes

- Updated dependencies [[`dad7824`](https://github.com/generaltranslation/gt/commit/dad78246d164b201d4fc14c89213cc04f21c8b76), [`19ae4eb`](https://github.com/generaltranslation/gt/commit/19ae4eb0baf7e6f15d19f9fad384621d38d73d57)]:
  - generaltranslation@8.1.14
  - @generaltranslation/react-core@1.5.4
  - gt-i18n@0.4.2
  - gt-react@10.11.4

## 0.1.10

### Patch Changes

- [#1069](https://github.com/generaltranslation/gt/pull/1069) [`ff38c7c`](https://github.com/generaltranslation/gt/commit/ff38c7c72886882ddb8851fc8173e1ba863d0078) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add new gt package

- Updated dependencies [[`ff38c7c`](https://github.com/generaltranslation/gt/commit/ff38c7c72886882ddb8851fc8173e1ba863d0078)]:
  - @generaltranslation/react-core@1.5.3
  - gt-react@10.11.3

## 0.1.9

### Patch Changes

- Updated dependencies [[`94b95ef`](https://github.com/generaltranslation/gt/commit/94b95ef662b81dac51416ecc64f3318339171f0b)]:
  - @generaltranslation/react-core@1.5.2
  - gt-react@10.11.2

## 0.1.8

### Patch Changes

- Updated dependencies [[`21b3304`](https://github.com/generaltranslation/gt/commit/21b33040774f9638fdf7edcfcf7170246a36fbec)]:
  - generaltranslation@8.1.13
  - gt-i18n@0.4.1
  - gt-react@10.11.1
  - @generaltranslation/react-core@1.5.1

## 0.1.7

### Patch Changes

- Updated dependencies [[`065cfaf`](https://github.com/generaltranslation/gt/commit/065cfaf4e6ac220755a9667b58731520d64fef85), [`d36d4b8`](https://github.com/generaltranslation/gt/commit/d36d4b8459626c552c143fbdfa6d01f647a66533)]:
  - gt-i18n@0.4.0
  - gt-react@10.11.0
  - @generaltranslation/react-core@1.5.0

## 0.1.6

### Patch Changes

- Updated dependencies [[`47918b7`](https://github.com/generaltranslation/gt/commit/47918b7a4c38967fe2148d972f0a3c740e0bc25d)]:
  - @generaltranslation/react-core@1.4.12
  - generaltranslation@8.1.12
  - gt-react@10.10.14
  - gt-i18n@0.3.12

## 0.1.5

### Patch Changes

- Updated dependencies [[`eb7855b`](https://github.com/generaltranslation/gt/commit/eb7855b6e35a244395da7d01e3b9b659884c6488)]:
  - gt-react@10.10.13

## 0.1.4

### Patch Changes

- Updated dependencies [[`7cd02ba`](https://github.com/generaltranslation/gt/commit/7cd02ba200c8645de01527a88f7cf32346e67d12)]:
  - generaltranslation@8.1.11
  - gt-i18n@0.3.11
  - gt-react@10.10.12
  - @generaltranslation/react-core@1.4.11

## 0.1.3

### Patch Changes

- Updated dependencies []:
  - gt-i18n@0.3.10
  - gt-react@10.10.11
  - @generaltranslation/react-core@1.4.10

## 0.1.2

### Patch Changes

- Updated dependencies []:
  - gt-i18n@0.3.9
  - gt-react@10.10.10
  - @generaltranslation/react-core@1.4.9

## 0.1.1

### Patch Changes

- [#1025](https://github.com/generaltranslation/gt/pull/1025) [`4aca966`](https://github.com/generaltranslation/gt/commit/4aca96658d38ce3f220984228510c2106afbe5ca) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: release

## 0.1.0

### Minor Changes

- [#1023](https://github.com/generaltranslation/gt/pull/1023) [`c66bbe1`](https://github.com/generaltranslation/gt/commit/c66bbe125f3fbba7a97604d3c2ca6b7d7a065f31) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: tanstack start i18n support

### Patch Changes

- Updated dependencies [[`9e99e94`](https://github.com/generaltranslation/gt/commit/9e99e945cbf9e31990930e3428468f64d7240da5), [`c66bbe1`](https://github.com/generaltranslation/gt/commit/c66bbe125f3fbba7a97604d3c2ca6b7d7a065f31)]:
  - generaltranslation@8.1.10
  - @generaltranslation/react-core@1.4.8
  - gt-react@10.10.9
  - gt-i18n@0.3.8
