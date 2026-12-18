# @generaltranslation/compiler

## 12.0.0

### Major Changes

- [#3137](https://github.com/generaltranslation/gt/pull/3137) [`c2f4c18`](https://github.com/generaltranslation/gt/commit/c2f4c18e71b1dbe6225b7a5db28befb359341da6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** the `gt` CLI and the compiler's `experimentalSplitTranslations` no longer assume that source text is written in English.

  - A command that reads locales exits with `No default locale was found` when neither `gt.config.json` nor `--default-locale` names one. `gt` used to carry on with `en`.
  - `gt init` and `gt configure` have no default locale to recommend: `--defaults` no longer fills in `en`, and the prompt starts empty. Without a terminal, pass `--default-locale`.
  - Commands that can run before a project is set up, which are the setup job status, API key creation and the Locadex setup, need no default locale.
  - `experimentalSplitTranslations` reports a `gt.config.json` without `defaultLocale` as it reports a missing `files.gt.output`.

  To migrate, add `"defaultLocale"` to `gt.config.json`.

- [#3067](https://github.com/generaltranslation/gt/pull/3067) [`ad3aa42`](https://github.com/generaltranslation/gt/commit/ad3aa42a6578232867a8f330236cd745817800b7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `lowerTaggedTemplates`, a Babel plugin exported from `@generaltranslation/compiler/babel`, so React Compiler compiles components and hooks that use GT tagged templates with values. React Compiler skips any function containing one, such as `` t`Hello, ${{ name }}!` ``, `` msg`…${…}` `` or `` part`…${…}` ``. The plugin rewrites each into a call that passes the same frozen strings array on every render, as the template does, so messages render and hash as before and the CLI extracts the same messages. List it in `plugins`, which Babel runs before presets such as `babel-preset-expo`:

  ```js
  plugins: [require('@generaltranslation/compiler/babel').lowerTaggedTemplates],
  ```

  The package now declares `exports`, so only `@generaltranslation/compiler` and `@generaltranslation/compiler/babel` can be imported, not files under `dist/`:

  - `require('@generaltranslation/compiler/dist/index.js')` → `require('@generaltranslation/compiler')`

- [#3024](https://github.com/generaltranslation/gt/pull/3024) [`a240288`](https://github.com/generaltranslation/gt/commit/a2402887bc71349e27d15f8b4177c7aa4c93d358) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The compiler reads `_tagIds` given as a top-level option, as it reads `defaultLocale`, `locales`, `projectId`, `_versionId` and `files`. It dropped `_tagIds`, so a build given `_tagIds: true` and `experimentalSplitTranslations.minifyHashes: true` as options was not rejected.

  **Breaking:** the options type lists only those six `gt.config.json` keys, the ones the compiler reads from its options. It accepted every key and ignored the rest, so `vite({ defaultLocale: 'en', timeZone: 'UTC' })` type-checked and the `timeZone` did nothing. Remove the keys it ignored:

  ```diff
  - vite({ defaultLocale: 'en', timeZone: 'UTC' })
  + vite({ defaultLocale: 'en' })
  ```

  These options still merge over `gt.config.json`. `gtConfig` takes a whole config and replaces the file, so move there only when the options hold the complete config.

- [#2505](https://github.com/generaltranslation/gt/pull/2505) [`13dae8a`](https://github.com/generaltranslation/gt/commit/13dae8a080865f0f5527bc9a0dd7ba5245733184) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove the remaining backward compatibility:

  - The `legacyGtReactImportSource` option and `files.gt.parsingFlags.legacyGtReactImportSource` are removed; injected imports always come from `gt-react` (or `autoJsxImportSource`).
  - `gt-react/client` and `gt-react/browser` are no longer recognized as GT import sources; import from `gt-react`.
  - `<T>` hashing no longer reads `$context`, `$id`, `$maxChars`, `$requiresReview`, or `$_hash`; use the unprefixed props.

- [#2563](https://github.com/generaltranslation/gt/pull/2563) [`63b6748`](https://github.com/generaltranslation/gt/commit/63b6748a6031e2189db539af6600fae2443f98f9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The compiler validates the `gt.config.json` it reads from the project root with the shared schema. A file with invalid values is now ignored with a warning that lists the invalid keys, as a file that is not valid JSON already was, instead of being used as is. A JSON syntax error no longer quotes the file content, which can hold credentials.

  **Breaking:** `createInvalidGTConfigWarning` is no longer exported; the compiler formats its invalid-config warning itself. To format a similar message, use `createDiagnosticMessage()` from `generaltranslation/diagnostics`.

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

- [#3131](https://github.com/generaltranslation/gt/pull/3131) [`a8cafdf`](https://github.com/generaltranslation/gt/commit/a8cafdf44d53fb67eb071b044196977f74657146) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** the build tools follow `t`, `m` and `initializeGTSPA()` to `gt-react/spa`.

  - `experimentalSplitTranslations` finds the `initializeGTSPA` that starts the app in an import from `gt-react/spa`, and no longer in one from `gt-react`.
  - The compiler precomputes a `t` imported from `gt-react/spa`, and the CLI extracts it.
  - `gt init` writes `import { initializeGTSPA } from 'gt-react/spa'` into a Vite app's entry.

  To migrate, import the three from `gt-react/spa`.

- [#3084](https://github.com/generaltranslation/gt/pull/3084) [`5a90ce8`](https://github.com/generaltranslation/gt/commit/5a90ce844dc0bb5fa970d8b99d50c0ac0f3f533a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** a spread attribute on `<T>` is now an error in `gt generate` and in the bundler plugin: `<T> cannot take a spread attribute because its props are read from the source. Write each prop out on the component.` Every prop `<T>` takes (`id`, `context`, `maxChars`, `requiresReview`) is read from the source to write the catalog and the hash, and a spread shows none of them. Both tools passed over it, so `<T {...{ context: 'menu' }}>Close</T>` was saved and looked up as "Close" with no context, and rendered whatever translation that entry had. `<Plural>`, `<Select>` and `<Ordinal>` already had this rule, and so did `<T>` in Vue and Svelte.

  Migration: write the props out, as in `<T context="menu">Close</T>`. For a context chosen as the app runs, use `derive()`: `<T context={derive(kind === 'menu' ? 'menu' : 'dialog')}>Close</T>`.

### Minor Changes

- [#2679](https://github.com/generaltranslation/gt/pull/2679) [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Extraction and `$_hash` injection for tagged templates support `time()` and accept any expression for a formatting-context option such as `currency` or `timeZone`. Message options (`style`, `unit`, date and time fields) must still be literals. A message without placeholders, including `msg('Save')`, is one string tree, so its hash changes once.

- [#3072](https://github.com/generaltranslation/gt/pull/3072) [`a782150`](https://github.com/generaltranslation/gt/commit/a7821509691f6d828e6624512c88c510f7e52a0d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `precomputeMessages`, a Babel plugin exported from `@generaltranslation/compiler/babel`, which hashes GT tagged templates when the app is built. In a build that Babel compiles and no bundler plugin does, such as Metro for React Native, the app hashed every message the first time it rendered in a locale other than the default. List it before `lowerTaggedTemplates`:

  ```js
  const {
    precomputeMessages,
    lowerTaggedTemplates,
  } = require('@generaltranslation/compiler/babel');

  plugins: [precomputeMessages, lowerTaggedTemplates],
  ```

  `` t`Hello, ${{ name }}!` `` becomes a call that passes the message and its hash, and a `msg` template is given its hash, as the bundler plugin does with `precomputeMessages`. A `t` template becomes a call only where the GT runtime its file resolves reads such calls; with an older runtime it keeps its tagged form, with the hash. Clear Metro's cache (`npx expo start --clear`) after changing the installed GT version. A template that cannot be read as written, and plain text given to `msg`, as `msg('Save')` or `` msg`Save` ``, are still hashed by the app.

- [#3107](https://github.com/generaltranslation/gt/pull/3107) [`cfc18b7`](https://github.com/generaltranslation/gt/commit/cfc18b7a75901e621d609f93426ddb5eb55d5545) Thanks [@eoinest](https://github.com/eoinest)! - `precomputeMessages` in `@generaltranslation/compiler/babel` now also injects build-time `_hash` props on static `<T>` components (including `gt-react-native`), matching the bundler plugin and CLI extractor while leaving dynamic, `<Derive>`, spread, or pre-hashed `<T>` components for runtime.

- [#2937](https://github.com/generaltranslation/gt/pull/2937) [`030bfd3`](https://github.com/generaltranslation/gt/commit/030bfd36f64c93bd4e081fdd7989d14e2e5fab18) Thanks [@eoinest](https://github.com/eoinest)! - Add hash minification to builds with the experimental `experimentalSplitTranslations` option: `minifyHashes: true` in the option, or the `GT_MINIFY_HASHES` environment variable. A message's hash is random, so it does not compress, and it is most of what a message costs a page beyond its text. With hash minification on, the call sites such a build splits by chunk or by module, `<T>` and `t` templates from `gt-react`, pass an id in place of their hash, and the translation files of chunks hold no key at all: each file lists its translations once, with the ids that read each, which makes the JavaScript and those files smaller.

  An id is 8 characters that name the list of its chunk's messages, a `.`, and the place of its message in that list: `kR3_x0Qa.12`. The name is a digest of the hashes of the chunk's messages, in the order of the hashes, so an id still follows from content alone: the same id names the same message in every build, no build needs a table from another, and a page can read the translation files of any build. Every call site of a chunk repeats the name, so it compresses to little, and what is left of an id is a small number. A chunk's ids change only when the set of its own messages does, which changes the chunk anyway. A message that several chunks read has an id in each, and its translation is still in a file once: a file is `[translations, lists]`, where `lists` gives, for the list of each chunk, runs of a place in the list, the place of its translation in the file, and how many follow on from both. `gt-react/chunk-translations` reads such a file into an entry per id, so this needs a `gt-react` that does: compiled code imports that entry by names only such a `gt-react` exports, and the build fails on a missing export with one that does not.

  The hash of a message does not change anywhere else: the translation files at `files.gt.output`, the unsplit file, `msg` and every call site whose hash is computed at runtime keep it, and a message that a `t` template and a `msg` share is found under both. A `t` template whose hash is computed when it runs, because its options or a value are not written at the call, reads by hash as well: the build keeps every compiled message with the same text and structure in the unsplit file under its hash too, whatever its options and the names of its values. It warns of the modules whose call sites it cannot say that of, as with `derive()`; there, a message that a compiled call site also reads renders its source text. The build fails when two different lists of messages would share a name, when an id is already a key of the translation files, and when a chunk reaches the output with a call site that was not given its id. It also fails with `_tagIds`, which writes what a `<T>` passes into the page for tools that read it as the hash. In a build with the split off, `minifyHashes` and `GT_MINIFY_HASHES` are not read. Off by default, and a build without hash minification is unchanged.

- [#2880](https://github.com/generaltranslation/gt/pull/2880) [`42e739c`](https://github.com/generaltranslation/gt/commit/42e739c4f996e4790a8bd427e6cd6f13d2a889df) Thanks [@eoinest](https://github.com/eoinest)! - Add `by: 'module'` (or `GT_SPLIT_TRANSLATIONS_BY=module`) to the experimental `experimentalSplitTranslations` option. Translations are then split by the modules each entry and dynamic import can reach through static imports, not by chunk, so a page no longer downloads the translations of every module that the bundler packed into a chunk it loads. Messages that the same imports need share a file, and files are merged while one request less is worth more than the bytes a page then downloads without needing them: `requestCost` in the option sets what a request is worth in bytes, 8192 by default. No message is in two files. Such a build names each file by the hash of its own content (`naming: 'map'`, and it fails with `'token'`), and each locale's map lists the files every dynamic import needs, so no JavaScript grows with them and a page in the default locale downloads none of it. The build checks that every entry and import holds each message its modules can read, and fails if one would not.

  The split gains the most when a module runs when it is first imported, which is Rolldown's `output.strictExecutionOrder: true`. In a build that runs every module of a chunk as the chunk loads, a page also gets what those modules could read then, and the build prints how many messages that adds.

  `previous` in the option takes the path of the `gt-chunk-translations.json` that the build before wrote: messages then stay in the file they were in where that still fits, so a change to the app renames few translation files. The default split, by chunk, is unchanged.

- [#2869](https://github.com/generaltranslation/gt/pull/2869) [`9da4e35`](https://github.com/generaltranslation/gt/commit/9da4e352c0fab66c179362b76b7a8ca0089e8b26) Thanks [@eoinest](https://github.com/eoinest)! - Add the experimental `experimentalSplitTranslations` option (or the `GT_SPLIT_TRANSLATIONS` environment variable) for production builds of single-page apps on `gt-react` with Vite. The option is an object, and setting it turns the feature on: `experimentalSplitTranslations: {}`. `GT_SPLIT_TRANSLATIONS` (`true` or `false`) turns it on without the option and off with it, and `enabled` in the option overrides the variable. A key set in the option overrides its environment variable. One build then serves every locale without loading a locale's whole catalog: the build reads the translation files at `files.gt.output` and writes the translations of each JavaScript chunk into a JSON file per locale next to the chunk, named after the chunk with the locale and a token that changes whenever that locale's files do, so the files can be cached as immutable and no JavaScript file changes when a translation does. The entry chunk and its static imports share one file per locale, which a script added to `index.html` requests while the page is parsed, together with the files of the chunks the page preloads with `modulepreload` links; each dynamic import requests the files of the chunks it loads while they download and runs them once the files have arrived, so a module that reads a translation as it is evaluated gets it. Which files an import needs is in the entry's file, not in the JavaScript, so an import costs a page no more than without the option. A page in the default locale requests none. `<T>` and `t` templates from `gt-react` are split by chunk. The app's `loadTranslations` is not called in such a build, which takes it out of the options `initializeGTSPA` is called with, so the catalogs it imports are not chunks of the build and no JavaScript file names them: the translations of messages that are not split, such as `msg` and dictionaries, go into one more file per locale, which the page requests with the entry's file and gt-react reads as its catalog, and the build reports how many they are. The build also writes `gt-chunk-translations.json` into its assets directory, which lists the file of each chunk and locale and holds the startup script for apps that write their own HTML. The startup script is inline: under a Content Security Policy that allows no inline script it needs a nonce, which Vite's `html.cspNonce` puts on it, and where the policy blocks it, messages render the source text.

  `naming: 'map'` in the option names each file by the locale and the hash of its own content alone instead (`gt.<locale>.<hash>.json`), with one small map per locale that the page requests first, which says which file is each chunk's and which files each dynamic import needs. A changed translation then renames only the file it is in and the locale's map, a change to JavaScript alone renames only the map, and the files of chunks are requested once the map has arrived. With the default naming a file is named after its chunk, so a change to JavaScript that renames chunks renames their translation files too: `map` is the naming for an app that deploys often.

- [#2855](https://github.com/generaltranslation/gt/pull/2855) [`fcc6f14`](https://github.com/generaltranslation/gt/commit/fcc6f14a7ea72c7825c01d0aa553ec1e68d8bb54) Thanks [@eoinest](https://github.com/eoinest)! - Build the message of each static `t` template at compile time. The template becomes a call that passes its message, with its hash, message tree and literal options, so the call site builds no tree when it renders. The message is written at the call and nothing is declared at module scope, so a call that runs before its module's body has run, as through an import cycle, works as the template did: `` t`Hello, ${{ name }}!` `` compiles to `t({ $_hash, $_tree: ['Hello, ', ['name'], '!'] }, { name })`, and `` t`Save` `` to `t({ $_hash, $_tree: 'Save' })`. This covers `t`, `useGT()` and `getGT()` templates with named or plain values and static `plural`, `ordinal`, `select`, `part`, `n`, `num`, `date` and `time` helpers. `msg` templates, `derive()` and other non-static templates keep the tagged template, as before. Hashes do not change.

  These calls need runtime packages (`gt-react`, `gt-next`, `gt-i18n` and the other GT runtime packages) that read them. A file's templates are precomputed when the compiler finds the GT runtime that file resolves and it reads these calls. Next to an older runtime, and where it finds no runtime, it keeps the tagged templates and says so once per build; the new `precomputeMessages` plugin option sets it either way. A build is precomputed when its chunks hold `$_tree:`.

  A build with `experimentalSplitTranslations` splits the translations of these calls by chunk, or by module with `by: 'module'`, as it splits those of tagged templates.

- [#3080](https://github.com/generaltranslation/gt/pull/3080) [`02b39df`](https://github.com/generaltranslation/gt/commit/02b39dfa1cb1c2129f420bd0eb5c4e4733bbe4ad) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The bundler plugin now runs before the other transforms of a build, so it reads each file as it was written. This fixes builds that use React Compiler, where a valid `<T>` failed with `The <T> component cannot contain any dynamic content. Wrap the "t1" variable in a <Var> component`: React Compiler had moved the children of the `<T>` into variables before the plugin read them.

  - In Vite and Rollup the plugin's transform is first wherever the plugin is listed in `plugins`. In webpack and rspack it is a pre-loader. An esbuild build already gave it source files.
  - A file now reaches the plugin as TypeScript and JSX, and leaves it as TypeScript and JSX with a `_hash` on each `<T>`. The hashes do not change.
  - When another plugin does run React Compiler first, as an earlier plugin of a Rollup build can, the build no longer fails. In such a file each `<T>` is hashed in the browser and not checked, and text that `enableAutoJsxInjection` would wrap is left untranslated. The plugin says so once, and a build with `experimentalSplitTranslations.minifyHashes` names the file among those whose messages it cannot tell.
  - A tag whose declaration asserts a type, as in `const t = useGT() as GT`, still gets its templates hashed, here and in the Babel plugin `precomputeMessages`.
  - `gt-tanstack-start` keeps that order for the compiler plugin it adds with `compilerOptions: { type: 'babel' }`.

- [#2549](https://github.com/generaltranslation/gt/pull/2549) [`f3ed76d`](https://github.com/generaltranslation/gt/commit/f3ed76d6ea74c1f17f00d18076d8987de9801270) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Inject compile-time `$_hash` values into statically analyzable tagged templates (`t`, `useGT()`, `getGT()`), so the runtime skips hashing them. Templates using `derive()` or other non-static values are left for the runtime to hash. The list of entries that export the message helpers lives in `generaltranslation/internal`.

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

- [#2632](https://github.com/generaltranslation/gt/pull/2632) [`07209de`](https://github.com/generaltranslation/gt/commit/07209de9a5e9811c03c0df28e4905b5c03542445) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The CLI extracts deferred `msg` messages as message trees. `` msg`...` `` and `` msg({ context, maxChars, requiresReview })`...` `` are extracted like `t`, including aliases, configured tags, and `derive()` variants. `msg('Save')`, or a template literal without values, uploads the literal text as the tree `'Save'`; any other `msg()` argument is skipped with a warning. Calls to the `m` function from `useMessages()` / `getMessages()` are not extracted. The compiler injects `$_hash` into static `` msg`...` `` templates, as it does for `t`.

### Patch Changes

- [#2816](https://github.com/generaltranslation/gt/pull/2816) [`40fea81`](https://github.com/generaltranslation/gt/commit/40fea81112aaf0290c6cb5132be123ceeb144f9b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Share the compiler's tagged template reader with the Vue and Svelte extractors. It builds the same message trees and hashes for single-file components, including finite `derive()` variants. The compiler also detects precomputed message support in apps using `gt-vue` or `gt-svelte` and their `/spa` entries.

- [#2815](https://github.com/generaltranslation/gt/pull/2815) [`346b23e`](https://github.com/generaltranslation/gt/commit/346b23eedf321946521c98a9e8e4c0eab50a0b27) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The web SDKs share credential resolution, request negotiation, browser cookies and Vite integration through `@generaltranslation/web`. `gtReact()` still exposes `GT_PROJECT_ID` to client code, and `GT_API_KEY` only while the dev server runs, and production browser code still drops an API key with a warning. Vite preview no longer receives development credentials.

  Each Vite dev server supplies its own `.env` credentials to the code it transforms without writing them to `process.env`. Server code that Vite leaves external needs explicit credentials or shell environment variables.

  Vite SSR builds using the framework plugin retain the build's `GT_PROJECT_ID` without embedding `GT_API_KEY`.

  For internal integrations, replace `gt-i18n/internal/request` with `@generaltranslation/web/server`. Move browser cookie reads and writes from `gt-i18n/internal/cookies` to `@generaltranslation/web/client`, and cookie names and `getCookieValue` to `@generaltranslation/web/cookies`. Application imports from the framework SDKs are unchanged.

- [#2953](https://github.com/generaltranslation/gt/pull/2953) [`70e3b41`](https://github.com/generaltranslation/gt/commit/70e3b41835b6718c166c9332f96e170310f45122) Thanks [@eoinest](https://github.com/eoinest)! - A build with the experimental `experimentalSplitTranslations` option keeps its source maps accurate. The build rewrites chunks after the bundler has rendered them (the call that starts the app, each dynamic import, and with `minifyHashes` every call site), and returned no source map for those rewrites: a position in such a chunk mapped to another line of its file, and Rolldown warned of a broken source map once per chunk. Each rewrite now carries its map, in builds with `sourcemap` set to `true`, `'hidden'` or `'inline'`. What the build emits is unchanged.

- [#2904](https://github.com/generaltranslation/gt/pull/2904) [`8065d02`](https://github.com/generaltranslation/gt/commit/8065d02c6d2beb75a501ccea688be0d210f2f8ba) Thanks [@eoinest](https://github.com/eoinest)! - A build with the experimental `experimentalSplitTranslations` option also writes `gt-current.json` into its assets directory, under that one name in every build: what the names of each locale's translation files follow from, and, for the split by chunk, how the build assigned messages to files. A page that stayed open while the app was deployed again reads it when a translation file it asks for is gone, which happens on a host that drops the files of earlier builds. Translation files are assets named by what they hold: deploy them with the chunks they sit next to and keep them as long, and serve `gt-current.json` as `index.html` is served, not cached for good.

- [#2564](https://github.com/generaltranslation/gt/pull/2564) [`ea429a2`](https://github.com/generaltranslation/gt/commit/ea429a2735d3bc7364db9254b8efc4bd1f2cf1c5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The `enableAutoJsxInjection`, `autoderive` and `devHotReload` plugin options take their types from `generaltranslation`'s `GTParsingFlags`, and the compiler uses `resolveAutoderive()` from `generaltranslation/config-schema`. No behavior changes.

- [#2590](https://github.com/generaltranslation/gt/pull/2590) [`cf7029c`](https://github.com/generaltranslation/gt/commit/cf7029cd9159768261517eea9d5a708640d383b8) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Stop tracking `useTranslations()` and `getTranslations()` as translation callbacks. The tracking only ran a validation that never reported anything, so output is unchanged; the dictionary API now lives in `/compat` entries.

- [#3079](https://github.com/generaltranslation/gt/pull/3079) [`a28e658`](https://github.com/generaltranslation/gt/commit/a28e658badda299e0092d88aadca1ab3ad93712a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The bundler plugin no longer fails a build over the compiled JSX of a dependency. It read every `.js` file under `node_modules`, and reported a call whose element type is chosen as it renders, such as `jsx(isServer ? Shell : Suspense, …)`, as invalid GT usage (`React invocation first argument must be a function`), so an app that depends on `@tanstack/react-router` could not be built with the plugin.

  - The plugin now reads the app's own source and leaves `node_modules` alone, as `gt generate` does: it never follows an import into a dependency, so a dependency's text is in no catalog, and `enableAutoJsxInjection` wrapped it for nothing. React Compiler and `@vitejs/plugin-react` leave dependencies alone by default too. A GT component or `t` call inside a dependency is hashed in the browser, as it is without the plugin; with `experimentalSplitTranslations` it reads the unsplit file.
  - A workspace package is always read, also where the bundler leaves it under `node_modules` as a link (`preserveSymlinks`).
  - In the app's own compiled files, a call whose element type is not a name is passed over: a GT component is always used by name.

- [#3078](https://github.com/generaltranslation/gt/pull/3078) [`aeae782`](https://github.com/generaltranslation/gt/commit/aeae782afb175166af57520ee5719c12b6386d70) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Automatic JSX translation (`enableAutoJsxInjection`) now applies to a file that still holds JSX, as every file does in an esbuild build. The plugin works out what to wrap on a lowered copy of the file, as it does for a compiled one, and writes the wrappers onto the file's own JSX: `<div>Hello {name}</div>` becomes `<div><GtInternalTranslateJsx _hash="…">Hello <GtInternalVar>{name}</GtInternalVar></GtInternalTranslateJsx></div>`, with the import of both components. The hashes are the ones the compiled form of the same file gets.

- [#3122](https://github.com/generaltranslation/gt/pull/3122) [`d6bd05d`](https://github.com/generaltranslation/gt/commit/d6bd05d59af001e1be71ebbe626c2b60c6040a96) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The README no longer says to keep the Babel plugin `lowerTaggedTemplates` out of a build that uses the bundler plugin. A build that runs React Compiler through Babel can list `lowerTaggedTemplates` before it, as long as the bundler plugin reads each file before Babel does. In Vite and Rollup it does wherever the two are listed, unless the Babel plugin's `transform` hook also sets `order: 'pre'`, in which case the bundler plugin has to be listed first. In Vite a Babel plugin with an ordinary `transform` hook also needs `enforce: 'pre'`, so that it gets each file before Vite compiles its JSX. React Compiler then compiles the components that hold a `msg` or `part` template or a `t` template the bundler plugin leaves. The README also says that oxc's port of React Compiler needs no rewriting.

- [#3077](https://github.com/generaltranslation/gt/pull/3077) [`9bb72bc`](https://github.com/generaltranslation/gt/commit/9bb72bcf0b4daae6b1b166b3cea71e5b9b56a95c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The bundler plugin now hashes and checks a `<T>` in a file that still holds JSX. Its passes read the calls a JSX transform makes, so a file that reached the plugin before any JSX transform, as every file does in an esbuild build, had its `<T>` hashed in the browser and never checked. The plugin now reads a lowered copy of such a file and writes each `_hash` onto the file's own `<T>`, so the transforms that run after it still get JSX, and a misuse is reported at its line and column in the source. A `.ts` file is read as TypeScript, where `<T>value` is a type assertion. A `<T>` is read as the JavaScript that TypeScript leaves of it, so `<T>{'Hello' as const}</T>` is static text. A file that holds JSX and also calls the JSX runtime itself is read as a compiled file, as before. Automatic JSX translation (`enableAutoJsxInjection`) still applies only to a file a JSX transform has compiled.

- [#3310](https://github.com/generaltranslation/gt/pull/3310) [`09ee09f`](https://github.com/generaltranslation/gt/commit/09ee09f14f409fd61fd48a1c1e51f4b1b8a738b5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Speed up bundler transforms for files with Unicode escapes or text such as `required`. The compiler skips the search for CommonJS components when Babel finds no global `require`.

- [#3088](https://github.com/generaltranslation/gt/pull/3088) [`8954422`](https://github.com/generaltranslation/gt/commit/8954422d08e79e40fa71856c2d8b6f75375c85c6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The bundler plugin reads less of an app that it has nothing to do in.

  - A file that names no GT package is no longer parsed. Every pass starts from an import of one, so such a file had nothing for them. A file whose import names its package through an escape, as in `'gt\x2dreact'`, is still parsed.
  - A file that imports no `<T>`, only helpers such as `useGT` or `msg`, components such as `<Var>`, or types, skips the passes that compile `<T>` and the copy of the file they read.

  What the plugin writes is unchanged. With `enableAutoJsxInjection`, every file is still read in full, since its JSX is translated without an import.

- [#3311](https://github.com/generaltranslation/gt/pull/3311) [`d08af73`](https://github.com/generaltranslation/gt/commit/d08af7322d453625afeed5b0442efca25d93ffba) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The compiler stops looking for JSX at the first element or fragment and no longer walks an already lowered subtree again for each parent. This reduces repeated work in files with deeply nested JSX.

- [#2419](https://github.com/generaltranslation/gt/pull/2419) [`85eab51`](https://github.com/generaltranslation/gt/commit/85eab51866b70b107690dff7b50af9a2d887dee5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The compiler now handles `<T>`, `useGT`, `t`, and other GT imports from `gt-tanstack-start` the same way it handles imports from `gt-react`.

- [#2828](https://github.com/generaltranslation/gt/pull/2828) [`ac272be`](https://github.com/generaltranslation/gt/commit/ac272bea8f66d55e848482a02527b8ca083f143d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The compiler no longer expands `` t`...` `` imported from `gt-tanstack-start`, since `gt-tanstack-start` no longer exports `t`, which is only available in client-rendered (SPA) apps. Other imports from `gt-tanstack-start` are handled as before.

- [#2947](https://github.com/generaltranslation/gt/pull/2947) [`d289fc7`](https://github.com/generaltranslation/gt/commit/d289fc70bcb71caaf3e6f0ea9a83a4c043daf4b2) Thanks [@eoinest](https://github.com/eoinest)! - The compiler's transform returns a source map. It returned none, so the bundler kept the map of the code the compiler received: a stack trace or a debugger showed the right file and line with the wrong column, in every file the compiler changed. On webpack and Rspack the map is traced through the one the earlier loaders passed on, which needs `unplugin` 2.3.11 (the compiler now requires it), and without such a map nothing changes there. In an esbuild build it is traced through the map a file names in its `sourceMappingURL` comment. A Vite or esbuild build without source maps writes no map, so it takes no longer than before.

- [#3235](https://github.com/generaltranslation/gt/pull/3235) [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `experimentalSplitTranslations` again starts downloading a dynamically imported chunk with its translation files on Vite 8.4 and later. Rolldown 1.3, which Vite 8.4 uses, gives each preload marker its own suffix (`__VITE_PRELOAD__<hash>`), which the compiler did not recognise, so gt-react waited for the translations before Vite preloaded the chunk.

- [#3083](https://github.com/generaltranslation/gt/pull/3083) [`abe044d`](https://github.com/generaltranslation/gt/commit/abe044d36cad1a72c638ffb588b0a9cec7d5ddaf) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Automatic JSX translation (`enableAutoJsxInjection`) now moves the `key` of an element it wraps whole onto the wrapper. A `<Plural>`, `<Select>` or `<Derive>` rendered straight from a list, as in `items.map((i) => <Plural key={i.id} n={i.count}>Many</Plural>)`, is wrapped in the component that translates it, so the list held wrappers without keys: React warned about them and lost each item's identity when the list was reordered. An element with a spread attribute keeps its key, since the spread may carry the key React takes.

- [#3211](https://github.com/generaltranslation/gt/pull/3211) [`67eeb1d`](https://github.com/generaltranslation/gt/commit/67eeb1d720d272e5b138d1c45f815ce24f8e1f45) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Fixes found by checking every array and record lookup (`noUncheckedIndexedAccess`):

  - `@generaltranslation/icu`: a message tree over a fractional `maxNodes` reports the branch that exceeded it; its error path held `undefined`.
  - `@generaltranslation/compiler`: a `<T>` helper call with no arguments reports "Missing parameters" where it threw a `TypeError`, and a source map with segments past the end of the code no longer gets `NaN` columns.
  - `generaltranslation`: when the API returns fewer file results than requested, the error says so.
  - `gt`: a `files` pattern with a brace group or an extglob beside `[locale]`, such as `docs/{api,reference}/[locale]/*.md`, keeps each section's own path; it replaced the section name with the locale too, so two sections could write to one file. A `[locale]` in a file name followed by a wildcard, such as `[locale]-*.md`, keeps the rest of the name; it kept only the last part, so `en-start-guide.md` and `en-setup-guide.md` both wrote to `fr-guide.md`. Source and translated path lists of different lengths, and a Mintlify reference with an empty JSON pointer, no longer crash or write under a key named `undefined`. `gt project status` reports a missing job as an error message.
  - `gt-react`: an entry in the `localStorage` translation cache that is not an object with a numeric `exp` counts as expired.

- [#3310](https://github.com/generaltranslation/gt/pull/3310) [`3c2ba91`](https://github.com/generaltranslation/gt/commit/3c2ba916b566ae88fef640551dc2e034cad9ae5d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Resolve JSX tags from their bindings, including direct CommonJS imports and namespace members such as `<GT.T>`, so local components and reassigned names produce the same translation content and hashes in the CLI and compiler.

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

- [#2701](https://github.com/generaltranslation/gt/pull/2701) [`e29f6f9`](https://github.com/generaltranslation/gt/commit/e29f6f991145fb02691ecdd98514844f131e212c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Resolve option defaults once, where the options are accepted, and pass required values to the code below. No behaviour change for apps.

  - `@generaltranslation/api` exports `DEFAULT_TIMEOUT_MS`, the default request timeout.
  - `gt-i18n/internal`: `I18nConfig`'s `resolveSupportedLocale(candidates)` no longer takes a config override and uses the configuration GT was initialized with. `determineSupportedLocale(candidates)` is removed; use `determineLocale(candidates)`, which matches the same way. `LocaleResolverConfig` is no longer exported.
  - `gt-i18n/internal/compat`: `new DictionaryManager()` takes a config with `dictionary`, `loadDictionary` and `cacheExpiryTime` all set. `initializeDictionaryManager()` still accepts the optional params and fills in the defaults.

- [#3323](https://github.com/generaltranslation/gt/pull/3323) [`dd0aed0`](https://github.com/generaltranslation/gt/commit/dd0aed0b41fd0258931e7e900911579e429ef3da) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Speed up builds by writing JSX hashes to the calls the compiler already found during validation, without walking the file again.

- [#3235](https://github.com/generaltranslation/gt/pull/3235) [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Update runtime dependencies within the Node versions each package already supports: `@noble/hashes` 2.4, `open` 11, `openid-client` 6.9, Babel 7.29.16, `web-tree-sitter` 0.27, `magic-string` 1.4.5, the `mdast-util-*` packages, and `parse5` 8.

- [#2420](https://github.com/generaltranslation/gt/pull/2420) [`002f579`](https://github.com/generaltranslation/gt/commit/002f579af9bdd0585d27a7aaa43eb0a72d253843) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Export `GTCompilerOptions` from `generaltranslation`, the compiler options that framework integrations pass to `@generaltranslation/compiler`. The compiler's `PluginConfig`, gt-next's `compilerOptions` and gt-tanstack-start's `compilerOptions` now share it instead of repeating its fields.

- [#2573](https://github.com/generaltranslation/gt/pull/2573) [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Import types and helpers from their single owning entry now that the types-only subpaths are removed. No public API change.
- Updated dependencies [[`346b23e`](https://github.com/generaltranslation/gt/commit/346b23eedf321946521c98a9e8e4c0eab50a0b27), [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07), [`568b308`](https://github.com/generaltranslation/gt/commit/568b3082c06eabf60565a865bbaf1a43c86f493e), [`8525f79`](https://github.com/generaltranslation/gt/commit/8525f79a1cced1f57ab7a1e6e383d56a9f1f96df), [`0a1d1aa`](https://github.com/generaltranslation/gt/commit/0a1d1aa169049e6e5a5f08a7fd9ce6476df239b4), [`8de189a`](https://github.com/generaltranslation/gt/commit/8de189a8b4f4cc54af63fb412ef26b39deb389d7), [`96f428a`](https://github.com/generaltranslation/gt/commit/96f428a194a915560cef68d1d25169e061e87372), [`22b6915`](https://github.com/generaltranslation/gt/commit/22b6915da8334ed93e0c53d5ebc5b11906de33df), [`be8f9b0`](https://github.com/generaltranslation/gt/commit/be8f9b053c2c41248d59ce0057d6549c0345c104), [`8954422`](https://github.com/generaltranslation/gt/commit/8954422d08e79e40fa71856c2d8b6f75375c85c6), [`f3ed76d`](https://github.com/generaltranslation/gt/commit/f3ed76d6ea74c1f17f00d18076d8987de9801270), [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`2c3f4f6`](https://github.com/generaltranslation/gt/commit/2c3f4f63d93b5427ee39c007f12add558597ffd5), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`63b6748`](https://github.com/generaltranslation/gt/commit/63b6748a6031e2189db539af6600fae2443f98f9), [`ea429a2`](https://github.com/generaltranslation/gt/commit/ea429a2735d3bc7364db9254b8efc4bd1f2cf1c5), [`8f82244`](https://github.com/generaltranslation/gt/commit/8f822443ec1e91fa3fddde0e9ddca92178a13ecf), [`da7213c`](https://github.com/generaltranslation/gt/commit/da7213ce0275762885384baff6074a77c1cb8d5d), [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b), [`4b6ea22`](https://github.com/generaltranslation/gt/commit/4b6ea2280aa54d1b9008c71eed664ab1bcead635), [`da7af80`](https://github.com/generaltranslation/gt/commit/da7af805d46b3f7085b1dd3c3f1fd1783db4df3c), [`fa6bee9`](https://github.com/generaltranslation/gt/commit/fa6bee9f4b5015e4f6d354b8edfb84d6f4ec1006), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`fcf06f1`](https://github.com/generaltranslation/gt/commit/fcf06f1fa1ca79e5e28b464fa1824dee124b701d), [`e43db74`](https://github.com/generaltranslation/gt/commit/e43db745b64eb982709ac7a72ca8199e53a9211f), [`3a8cb11`](https://github.com/generaltranslation/gt/commit/3a8cb11ae99ae5d1e4deed499e5c556aecf7461b), [`2c3f4f6`](https://github.com/generaltranslation/gt/commit/2c3f4f63d93b5427ee39c007f12add558597ffd5), [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf), [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67), [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67), [`bb107a8`](https://github.com/generaltranslation/gt/commit/bb107a80392a877076b96baed72cb14184b39a54), [`90042b1`](https://github.com/generaltranslation/gt/commit/90042b1fd35a046fe144d31f4f526682a51a3470), [`57f0acb`](https://github.com/generaltranslation/gt/commit/57f0acb1b3331dd1b8b0fb44b3665a9bbdb2b5e6), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b), [`96f428a`](https://github.com/generaltranslation/gt/commit/96f428a194a915560cef68d1d25169e061e87372), [`3832c15`](https://github.com/generaltranslation/gt/commit/3832c1538258281f066cc35a1851f897525d80a5), [`da7213c`](https://github.com/generaltranslation/gt/commit/da7213ce0275762885384baff6074a77c1cb8d5d), [`cdee423`](https://github.com/generaltranslation/gt/commit/cdee4235e61fa8e4ca35ab8ee002a634a2a30b9e), [`90042b1`](https://github.com/generaltranslation/gt/commit/90042b1fd35a046fe144d31f4f526682a51a3470), [`c30676f`](https://github.com/generaltranslation/gt/commit/c30676f5117c50016bd32ebda7f0d37c35109475), [`6440bd1`](https://github.com/generaltranslation/gt/commit/6440bd10bada166a09960c515615009b4705bc21), [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf), [`95bec0c`](https://github.com/generaltranslation/gt/commit/95bec0c37201aa0edbb2eb5acfc993c8207ab8b3), [`f7b407b`](https://github.com/generaltranslation/gt/commit/f7b407b5a7a2ee1d1da1d15dbf6326f3e26aad92), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`cc73381`](https://github.com/generaltranslation/gt/commit/cc73381cc669133956a183e776a14d4beaaa3920), [`25de010`](https://github.com/generaltranslation/gt/commit/25de010f11444b51953d21d56ded5031b59344aa), [`930e443`](https://github.com/generaltranslation/gt/commit/930e443a98646b72cbcdb09ce25da9b62a8bf160), [`b1b9d26`](https://github.com/generaltranslation/gt/commit/b1b9d26d806698d73c80b2e049fc6cc5d5266840), [`fe7b0cc`](https://github.com/generaltranslation/gt/commit/fe7b0cc48902fa421252c89c8bcf8152f6310266), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`2a5fe85`](https://github.com/generaltranslation/gt/commit/2a5fe85e9f9ff5593d3e8495f157b83b83794615), [`27c26cd`](https://github.com/generaltranslation/gt/commit/27c26cd0a5952b69446d5dd6c9cdb5dbc5a81e2b), [`b2aaf5e`](https://github.com/generaltranslation/gt/commit/b2aaf5e71b80c5295e4703e8d694a292db208a9c), [`7b5075a`](https://github.com/generaltranslation/gt/commit/7b5075ad2ff0e833774b5930b6dff5977d7c68c1), [`8dde4bb`](https://github.com/generaltranslation/gt/commit/8dde4bbebdb0f78cd3ef32c3cdf287963baee79b), [`3c013b5`](https://github.com/generaltranslation/gt/commit/3c013b5bb8f572a4014df12bd78dba243b24099b), [`06ccdfd`](https://github.com/generaltranslation/gt/commit/06ccdfdf09c8116cfd59ea30a50f255b0c799c60), [`2eec421`](https://github.com/generaltranslation/gt/commit/2eec4214df34bab355cb1812ae1ca866982281a4), [`12b611f`](https://github.com/generaltranslation/gt/commit/12b611f4467ffd13c4749a038c5ae967f5b534c1), [`48db495`](https://github.com/generaltranslation/gt/commit/48db495f25fedfb645e3e06cc98a61d1dc7ffe05), [`c7ae5e3`](https://github.com/generaltranslation/gt/commit/c7ae5e3642265c59a83f759f8b7e644ee231fa69), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`884e499`](https://github.com/generaltranslation/gt/commit/884e499aeabd6c844b92c2299b1d3951cb616980), [`48db495`](https://github.com/generaltranslation/gt/commit/48db495f25fedfb645e3e06cc98a61d1dc7ffe05), [`726168a`](https://github.com/generaltranslation/gt/commit/726168a36d149b60dccb3c84d59cda64c8413460), [`a186111`](https://github.com/generaltranslation/gt/commit/a186111888bbbfae113dce5959cb58667ea592dd), [`984147d`](https://github.com/generaltranslation/gt/commit/984147dae92df972946e24afed690790ae4fe9df), [`63851ee`](https://github.com/generaltranslation/gt/commit/63851eef55282dbd05fca6987a51b122e2bd5995), [`2eadfe1`](https://github.com/generaltranslation/gt/commit/2eadfe1a5093159fb64cf1eaf599c17e2b74208e), [`84d0104`](https://github.com/generaltranslation/gt/commit/84d01049dfc755b2644f61c8e2dfcca88eb20eeb), [`550e8ca`](https://github.com/generaltranslation/gt/commit/550e8caf7e83ee81103a229f8f2992193866b7bd), [`2a5fe85`](https://github.com/generaltranslation/gt/commit/2a5fe85e9f9ff5593d3e8495f157b83b83794615), [`7d841de`](https://github.com/generaltranslation/gt/commit/7d841de0fa7887c536ebcabad1142316aa35a0e7), [`b7fdac5`](https://github.com/generaltranslation/gt/commit/b7fdac5ee8163e42a6d0f8c1cfabca3953345281), [`67eeb1d`](https://github.com/generaltranslation/gt/commit/67eeb1d720d272e5b138d1c45f815ce24f8e1f45), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279), [`5cb51b4`](https://github.com/generaltranslation/gt/commit/5cb51b453238dae971e85b5437ab63902fffddf6), [`c0f8d3d`](https://github.com/generaltranslation/gt/commit/c0f8d3db3f41915ab1cf677537fe2776f9cbaf84), [`b078069`](https://github.com/generaltranslation/gt/commit/b0780694a444ac3c8a08b91ad7753758c3e79e05), [`a191c9a`](https://github.com/generaltranslation/gt/commit/a191c9a9793f4f402b23bc3be4920af8c734f6d1), [`ada6894`](https://github.com/generaltranslation/gt/commit/ada6894744c2c8b32bb2866bc2cf80aaca035626), [`886232a`](https://github.com/generaltranslation/gt/commit/886232a680c8d384ff4c293743080e3c31c996aa), [`fe4122c`](https://github.com/generaltranslation/gt/commit/fe4122c428c7e279ba5efd3e27b1cc0d521693ca), [`b6ff9c3`](https://github.com/generaltranslation/gt/commit/b6ff9c341902333f14652b3964e7af42e3b21d93), [`b05e6d7`](https://github.com/generaltranslation/gt/commit/b05e6d7133ad445d1a484fe8fe7557d67cdb7d49), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279), [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67), [`7d841de`](https://github.com/generaltranslation/gt/commit/7d841de0fa7887c536ebcabad1142316aa35a0e7), [`85454c2`](https://github.com/generaltranslation/gt/commit/85454c2fdd6cf64da718bbd0a340df729410dc23), [`c8e2b0b`](https://github.com/generaltranslation/gt/commit/c8e2b0baecfcbd450eaa4930af9c1f41c4173d52), [`d666481`](https://github.com/generaltranslation/gt/commit/d666481034f5b2a359293bf03ff5a82e62fda904), [`464490d`](https://github.com/generaltranslation/gt/commit/464490d52bf7d7e0160e750928efded964656dde), [`5854cdd`](https://github.com/generaltranslation/gt/commit/5854cdd5cbf22c919d6b6486cd44e2ed6c158130), [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f), [`9c0ad37`](https://github.com/generaltranslation/gt/commit/9c0ad378c2d91a285b89aa975ef7328357430964), [`1a5e9ae`](https://github.com/generaltranslation/gt/commit/1a5e9ae91f560ed2507cdbcf12a7c639fda4568f), [`e29f6f9`](https://github.com/generaltranslation/gt/commit/e29f6f991145fb02691ecdd98514844f131e212c), [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07), [`0604209`](https://github.com/generaltranslation/gt/commit/0604209bed808215a4f2489bd05af0e1973f69d8), [`20222d5`](https://github.com/generaltranslation/gt/commit/20222d5ca9e6f5a196fa17a1cdd9cb1e5264d808), [`1a8e58d`](https://github.com/generaltranslation/gt/commit/1a8e58d5dbbe130294ef9f3facfe06748fd0b68e), [`297c199`](https://github.com/generaltranslation/gt/commit/297c1992d1d9af20d9ea1cd63e1c8fa2bdff2855), [`002f579`](https://github.com/generaltranslation/gt/commit/002f579af9bdd0585d27a7aaa43eb0a72d253843), [`d933cfb`](https://github.com/generaltranslation/gt/commit/d933cfb58cdd949f6cee0ac7f47317b627610209), [`a8cafdf`](https://github.com/generaltranslation/gt/commit/a8cafdf44d53fb67eb071b044196977f74657146), [`1754055`](https://github.com/generaltranslation/gt/commit/17540550bcc88a0c8fd563085ca35350da8728c0), [`cf23e00`](https://github.com/generaltranslation/gt/commit/cf23e0084160dbe3a98f0f7dc91b0224b8a5dc08), [`040ea63`](https://github.com/generaltranslation/gt/commit/040ea63fbf42e33e5a51611af8aa32b2bc4f025c), [`27c26cd`](https://github.com/generaltranslation/gt/commit/27c26cd0a5952b69446d5dd6c9cdb5dbc5a81e2b), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279)]:
  - @generaltranslation/web@12.0.0
  - generaltranslation@12.0.0
  - @generaltranslation/format@12.0.0
  - @generaltranslation/icu@12.0.0

## 12.0.0-samsara.23

### Patch Changes

- generaltranslation@12.0.0-samsara.23
  - gt-i18n@12.0.0-samsara.23
  - @generaltranslation/format@12.0.0-samsara.23
  - @generaltranslation/icu@12.0.0-samsara.23

## 12.0.0-samsara.22

### Patch Changes

- Updated dependencies [20222d5]
  - @generaltranslation/format@12.0.0-samsara.22
  - @generaltranslation/icu@12.0.0-samsara.22
  - generaltranslation@12.0.0-samsara.22
  - gt-i18n@12.0.0-samsara.22

## 12.0.0-samsara.21

### Patch Changes

- Updated dependencies [297c199]
  - @generaltranslation/icu@12.0.0-samsara.21
  - generaltranslation@12.0.0-samsara.21
  - @generaltranslation/format@12.0.0-samsara.21
  - gt-i18n@12.0.0-samsara.21

## 12.0.0-samsara.20

### Patch Changes

- dd0aed0: Speed up builds by writing JSX hashes to the calls the compiler already found during validation, without walking the file again.
- generaltranslation@12.0.0-samsara.20
  - gt-i18n@12.0.0-samsara.20
  - @generaltranslation/format@12.0.0-samsara.20
  - @generaltranslation/icu@12.0.0-samsara.20

## 12.0.0-samsara.19

### Patch Changes

- 09ee09f: Speed up bundler transforms for files with Unicode escapes or text such as `required`. The compiler skips the search for CommonJS components when Babel finds no global `require`.
- d08af73: The compiler stops looking for JSX at the first element or fragment and no longer walks an already lowered subtree again for each parent. This reduces repeated work in files with deeply nested JSX.
- 3c2ba91: Resolve JSX tags from their bindings, including direct CommonJS imports and namespace members such as `<GT.T>`, so local components and reassigned names produce the same translation content and hashes in the CLI and compiler.
- Updated dependencies [be8f9b0]
- Updated dependencies [d666481]
  - gt-i18n@12.0.0-samsara.19
  - generaltranslation@12.0.0-samsara.19
  - @generaltranslation/format@12.0.0-samsara.19
  - @generaltranslation/icu@12.0.0-samsara.19

## 12.0.0-samsara.18

### Patch Changes

- Updated dependencies [8525f79]
  - generaltranslation@12.0.0-samsara.18
  - gt-i18n@12.0.0-samsara.18
  - @generaltranslation/format@12.0.0-samsara.18
  - @generaltranslation/icu@12.0.0-samsara.18

## 12.0.0-samsara.17

### Major Changes

- c2f4c18: **Breaking:** the `gt` CLI and the compiler's `experimentalSplitTranslations` no longer assume that source text is written in English.

  - A command that reads locales exits with `No default locale was found` when neither `gt.config.json` nor `--default-locale` names one. `gt` used to carry on with `en`.
  - `gt init` and `gt configure` have no default locale to recommend: `--defaults` no longer fills in `en`, and the prompt starts empty. Without a terminal, pass `--default-locale`.
  - Commands that can run before a project is set up, which are the setup job status, API key creation and the Locadex setup, need no default locale.
  - `experimentalSplitTranslations` reports a `gt.config.json` without `defaultLocale` as it reports a missing `files.gt.output`.

  To migrate, add `"defaultLocale"` to `gt.config.json`.

- d933cfb: Every General Translation package now releases under one shared version number, starting at 12.0.0. A package whose number jumps, such as `gt` from 3 to 12, has no extra changes because of the jump.
- a8cafdf: **Breaking:** the build tools follow `t`, `m` and `initializeGTSPA()` to `gt-react/spa`.

  - `experimentalSplitTranslations` finds the `initializeGTSPA` that starts the app in an import from `gt-react/spa`, and no longer in one from `gt-react`.
  - The compiler precomputes a `t` imported from `gt-react/spa`, and the CLI extracts it.
  - `gt init` writes `import { initializeGTSPA } from 'gt-react/spa'` into a Vite app's entry.

  To migrate, import the three from `gt-react/spa`.

### Minor Changes

- cfc18b7: `precomputeMessages` in `@generaltranslation/compiler/babel` now also injects build-time `_hash` props on static `<T>` components (including `gt-react-native`), matching the bundler plugin and CLI extractor while leaving dynamic, `<Derive>`, spread, or pre-hashed `<T>` components for runtime.

### Patch Changes

- d6bd05d: The README no longer says to keep the Babel plugin `lowerTaggedTemplates` out of a build that uses the bundler plugin. A build that runs React Compiler through Babel can list `lowerTaggedTemplates` before it, as long as the bundler plugin reads each file before Babel does. In Vite and Rollup it does wherever the two are listed, unless the Babel plugin's `transform` hook also sets `order: 'pre'`, in which case the bundler plugin has to be listed first. In Vite a Babel plugin with an ordinary `transform` hook also needs `enforce: 'pre'`, so that it gets each file before Vite compiles its JSX. React Compiler then compiles the components that hold a `msg` or `part` template or a `t` template the bundler plugin leaves. The README also says that oxc's port of React Compiler needs no rewriting.
- 03cd970: `experimentalSplitTranslations` again starts downloading a dynamically imported chunk with its translation files on Vite 8.4 and later. Rolldown 1.3, which Vite 8.4 uses, gives each preload marker its own suffix (`__VITE_PRELOAD__<hash>`), which the compiler did not recognise, so gt-react waited for the translations before Vite preloaded the chunk.
- 67eeb1d: Fixes found by checking every array and record lookup (`noUncheckedIndexedAccess`):

  - `@generaltranslation/icu`: a message tree over a fractional `maxNodes` reports the branch that exceeded it; its error path held `undefined`.
  - `@generaltranslation/compiler`: a `<T>` helper call with no arguments reports "Missing parameters" where it threw a `TypeError`, and a source map with segments past the end of the code no longer gets `NaN` columns.
  - `generaltranslation`: when the API returns fewer file results than requested, the error says so.
  - `gt`: a `files` pattern with a brace group or an extglob beside `[locale]`, such as `docs/{api,reference}/[locale]/*.md`, keeps each section's own path; it replaced the section name with the locale too, so two sections could write to one file. A `[locale]` in a file name followed by a wildcard, such as `[locale]-*.md`, keeps the rest of the name; it kept only the last part, so `en-start-guide.md` and `en-setup-guide.md` both wrote to `fr-guide.md`. Source and translated path lists of different lengths, and a Mintlify reference with an empty JSON pointer, no longer crash or write under a key named `undefined`. `gt project status` reports a missing job as an error message.
  - `gt-react`: an entry in the `localStorage` translation cache that is not an object with a numeric `exp` counts as expired.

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

- 03cd970: Update runtime dependencies within the Node versions each package already supports: `@noble/hashes` 2.4, `open` 11, `openid-client` 6.9, Babel 7.29.16, `web-tree-sitter` 0.27, `magic-string` 1.4.5, the `mdast-util-*` packages, and `parse5` 8.
- Updated dependencies [03cd970]
- Updated dependencies [568b308]
- Updated dependencies [0a1d1aa]
- Updated dependencies [8de189a]
- Updated dependencies [fe4db82]
- Updated dependencies [2e3cb1c]
- Updated dependencies [6482d96]
- Updated dependencies [57f0acb]
- Updated dependencies [95bec0c]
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
  - @generaltranslation/format@12.0.0-samsara.17
  - @generaltranslation/icu@12.0.0-samsara.17

## 2.0.0-samsara.14

### Major Changes

- 5a90ce8: **Breaking:** a spread attribute on `<T>` is now an error in `gt generate` and in the bundler plugin: `<T> cannot take a spread attribute because its props are read from the source. Write each prop out on the component.` Every prop `<T>` takes (`id`, `context`, `maxChars`, `requiresReview`) is read from the source to write the catalog and the hash, and a spread shows none of them. Both tools passed over it, so `<T {...{ context: 'menu' }}>Close</T>` was saved and looked up as "Close" with no context, and rendered whatever translation that entry had. `<Plural>`, `<Select>` and `<Ordinal>` already had this rule, and so did `<T>` in Vue and Svelte.

  Migration: write the props out, as in `<T context="menu">Close</T>`. For a context chosen as the app runs, use `derive()`: `<T context={derive(kind === 'menu' ? 'menu' : 'dialog')}>Close</T>`.

### Minor Changes

- 02b39df: The bundler plugin now runs before the other transforms of a build, so it reads each file as it was written. This fixes builds that use React Compiler, where a valid `<T>` failed with `The <T> component cannot contain any dynamic content. Wrap the "t1" variable in a <Var> component`: React Compiler had moved the children of the `<T>` into variables before the plugin read them.
  - In Vite and Rollup the plugin's transform is first wherever the plugin is listed in `plugins`. In webpack and rspack it is a pre-loader. An esbuild build already gave it source files.
  - A file now reaches the plugin as TypeScript and JSX, and leaves it as TypeScript and JSX with a `_hash` on each `<T>`. The hashes do not change.
  - When another plugin does run React Compiler first, as an earlier plugin of a Rollup build can, the build no longer fails. In such a file each `<T>` is hashed in the browser and not checked, and text that `enableAutoJsxInjection` would wrap is left untranslated. The plugin says so once, and a build with `experimentalSplitTranslations.minifyHashes` names the file among those whose messages it cannot tell.
  - A tag whose declaration asserts a type, as in `const t = useGT() as GT`, still gets its templates hashed, here and in the Babel plugin `precomputeMessages`.
  - `gt-tanstack-start` keeps that order for the compiler plugin it adds with `experimentalCompilerOptions: { type: 'babel' }`.

### Patch Changes

- a28e658: The bundler plugin no longer fails a build over the compiled JSX of a dependency. It read every `.js` file under `node_modules`, and reported a call whose element type is chosen as it renders, such as `jsx(isServer ? Shell : Suspense, …)`, as invalid GT usage (`React invocation first argument must be a function`), so an app that depends on `@tanstack/react-router` could not be built with the plugin.
  - The plugin now reads the app's own source and leaves `node_modules` alone, as `gt generate` does: it never follows an import into a dependency, so a dependency's text is in no catalog, and `enableAutoJsxInjection` wrapped it for nothing. React Compiler and `@vitejs/plugin-react` leave dependencies alone by default too. A GT component or `t` call inside a dependency is hashed in the browser, as it is without the plugin; with `experimentalSplitTranslations` it reads the unsplit file.
  - A workspace package is always read, also where the bundler leaves it under `node_modules` as a link (`preserveSymlinks`).
  - In the app's own compiled files, a call whose element type is not a name is passed over: a GT component is always used by name.

- aeae782: Automatic JSX translation (`enableAutoJsxInjection`) now applies to a file that still holds JSX, as every file does in an esbuild build. The plugin works out what to wrap on a lowered copy of the file, as it does for a compiled one, and writes the wrappers onto the file's own JSX: `<div>Hello {name}</div>` becomes `<div><GtInternalTranslateJsx _hash="…">Hello <GtInternalVar>{name}</GtInternalVar></GtInternalTranslateJsx></div>`, with the import of both components. The hashes are the ones the compiled form of the same file gets.
- 9bb72bc: The bundler plugin now hashes and checks a `<T>` in a file that still holds JSX. Its passes read the calls a JSX transform makes, so a file that reached the plugin before any JSX transform, as every file does in an esbuild build, had its `<T>` hashed in the browser and never checked. The plugin now reads a lowered copy of such a file and writes each `_hash` onto the file's own `<T>`, so the transforms that run after it still get JSX, and a misuse is reported at its line and column in the source. A `.ts` file is read as TypeScript, where `<T>value` is a type assertion. A `<T>` is read as the JavaScript that TypeScript leaves of it, so `<T>{'Hello' as const}</T>` is static text. A file that holds JSX and also calls the JSX runtime itself is read as a compiled file, as before. Automatic JSX translation (`enableAutoJsxInjection`) still applies only to a file a JSX transform has compiled.
- 8954422: The bundler plugin reads less of an app that it has nothing to do in.
  - A file that names no GT package is no longer parsed. Every pass starts from an import of one, so such a file had nothing for them. A file whose import names its package through an escape, as in `'gt\x2dreact'`, is still parsed.
  - A file that imports no `<T>`, only helpers such as `useGT` or `msg`, components such as `<Var>`, or types, skips the passes that compile `<T>` and the copy of the file they read.

  What the plugin writes is unchanged. With `enableAutoJsxInjection`, every file is still read in full, since its JSX is translated without an import.

- abe044d: Automatic JSX translation (`enableAutoJsxInjection`) now moves the `key` of an element it wraps whole onto the wrapper. A `<Plural>`, `<Select>` or `<Derive>` rendered straight from a list, as in `items.map((i) => <Plural key={i.id} n={i.count}>Many</Plural>)`, is wrapped in the component that translates it, so the list held wrappers without keys: React warned about them and lost each item's identity when the list was reordered. An element with a spread attribute keeps its key, since the spread may carry the key React takes.
- Updated dependencies [8954422]
- Updated dependencies [d0e7543]
  - generaltranslation@10.0.0-samsara.14
  - gt-i18n@2.0.0-samsara.15

## 2.0.0-samsara.13

### Major Changes

- ad3aa42: Add `lowerTaggedTemplates`, a Babel plugin exported from `@generaltranslation/compiler/babel`, so React Compiler compiles components and hooks that use GT tagged templates with values. React Compiler skips any function containing one, such as `` t`Hello, ${{ name }}!` ``, `` msg`…${…}` `` or `` part`…${…}` ``. The plugin rewrites each into a call that passes the same frozen strings array on every render, as the template does, so messages render and hash as before and the CLI extracts the same messages. List it in `plugins`, which Babel runs before presets such as `babel-preset-expo`:

  ```js
  plugins: [require('@generaltranslation/compiler/babel').lowerTaggedTemplates],
  ```

  The package now declares `exports`, so only `@generaltranslation/compiler` and `@generaltranslation/compiler/babel` can be imported, not files under `dist/`:
  - `require('@generaltranslation/compiler/dist/index.js')` → `require('@generaltranslation/compiler')`

### Minor Changes

- a782150: Add `precomputeMessages`, a Babel plugin exported from `@generaltranslation/compiler/babel`, which hashes GT tagged templates when the app is built. In a build that Babel compiles and no bundler plugin does, such as Metro for React Native, the app hashed every message the first time it rendered in a locale other than the default. List it before `lowerTaggedTemplates`:

  ```js
  const {
    precomputeMessages,
    lowerTaggedTemplates,
  } = require('@generaltranslation/compiler/babel');

  plugins: [precomputeMessages, lowerTaggedTemplates],
  ```

  `` t`Hello, ${{ name }}!` `` becomes a call that passes the message and its hash, and a `msg` template is given its hash, as the bundler plugin does with `precomputeMessages`. A `t` template becomes a call only where the GT runtime its file resolves reads such calls; with an older runtime it keeps its tagged form, with the hash. Clear Metro's cache (`npx expo start --clear`) after changing the installed GT version. A template that cannot be read as written, and plain text given to `msg`, as `msg('Save')` or `` msg`Save` ``, are still hashed by the app.

### Patch Changes

- Updated dependencies [1c1fd0a]
- Updated dependencies [c5273e3]
- Updated dependencies [22a0875]
- Updated dependencies [12b611f]
- Updated dependencies [acb0627]
- Updated dependencies [8e0bda7]
  - gt-i18n@2.0.0-samsara.14
  - @generaltranslation/icu@1.0.0-samsara.11
  - generaltranslation@10.0.0-samsara.13
  - @generaltranslation/format@1.0.0-samsara.13

## 2.0.0-samsara.12

### Patch Changes

- Updated dependencies [99eb3e9]
- Updated dependencies [d170ec4]
- Updated dependencies [0f56da8]
  - gt-i18n@2.0.0-samsara.13

## 2.0.0-samsara.11

### Major Changes

- a240288: The compiler reads `_tagIds` given as a top-level option, as it reads `defaultLocale`, `locales`, `projectId`, `_versionId` and `files`. It dropped `_tagIds`, so a build given `_tagIds: true` and `experimentalSplitTranslations.minifyHashes: true` as options was not rejected.

  **Breaking:** the options type lists only those six `gt.config.json` keys, the ones the compiler reads from its options. It accepted every key and ignored the rest, so `vite({ defaultLocale: 'en', timeZone: 'UTC' })` type-checked and the `timeZone` did nothing. Remove the keys it ignored:

  ```diff
  - vite({ defaultLocale: 'en', timeZone: 'UTC' })
  + vite({ defaultLocale: 'en' })
  ```

  These options still merge over `gt.config.json`. `gtConfig` takes a whole config and replaces the file, so move there only when the options hold the complete config.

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

- 70e3b41: A build with the experimental `experimentalSplitTranslations` option keeps its source maps accurate. The build rewrites chunks after the bundler has rendered them (the call that starts the app, each dynamic import, and with `minifyHashes` every call site), and returned no source map for those rewrites: a position in such a chunk mapped to another line of its file, and Rolldown warned of a broken source map once per chunk. Each rewrite now carries its map, in builds with `sourcemap` set to `true`, `'hidden'` or `'inline'`. What the build emits is unchanged.
- d289fc7: The compiler's transform returns a source map. It returned none, so the bundler kept the map of the code the compiler received: a stack trace or a debugger showed the right file and line with the wrong column, in every file the compiler changed. On webpack and Rspack the map is traced through the one the earlier loaders passed on, which needs `unplugin` 2.3.11 (the compiler now requires it), and without such a map nothing changes there. In an esbuild build it is traced through the map a file names in its `sourceMappingURL` comment. A Vite or esbuild build without source maps writes no map, so it takes no longer than before.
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
  - @generaltranslation/format@1.0.0-samsara.12
  - @generaltranslation/icu@1.0.0-samsara.10
  - gt-i18n@2.0.0-samsara.12

## 2.0.0-samsara.10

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

- 030bfd3: Add hash minification to builds with the experimental `experimentalSplitTranslations` option: `minifyHashes: true` in the option, or the `GT_MINIFY_HASHES` environment variable. A message's hash is random, so it does not compress, and it is most of what a message costs a page beyond its text. With hash minification on, the call sites such a build splits by chunk or by module, `<T>` and `t` templates from `gt-react`, pass an id in place of their hash, and the translation files of chunks hold no key at all: each file lists its translations once, with the ids that read each, which makes the JavaScript and those files smaller.

  An id is 8 characters that name the list of its chunk's messages, a `.`, and the place of its message in that list: `kR3_x0Qa.12`. The name is a digest of the hashes of the chunk's messages, in the order of the hashes, so an id still follows from content alone: the same id names the same message in every build, no build needs a table from another, and a page can read the translation files of any build. Every call site of a chunk repeats the name, so it compresses to little, and what is left of an id is a small number. A chunk's ids change only when the set of its own messages does, which changes the chunk anyway. A message that several chunks read has an id in each, and its translation is still in a file once: a file is `[translations, lists]`, where `lists` gives, for the list of each chunk, runs of a place in the list, the place of its translation in the file, and how many follow on from both. `gt-react/chunk-translations` reads such a file into an entry per id, so this needs a `gt-react` that does: compiled code imports that entry by names only such a `gt-react` exports, and the build fails on a missing export with one that does not.

  The hash of a message does not change anywhere else: the translation files at `files.gt.output`, the unsplit file, `msg` and every call site whose hash is computed at runtime keep it, and a message that a `t` template and a `msg` share is found under both. A `t` template whose hash is computed when it runs, because its options or a value are not written at the call, reads by hash as well: the build keeps every compiled message with the same text and structure in the unsplit file under its hash too, whatever its options and the names of its values. It warns of the modules whose call sites it cannot say that of, as with `derive()`; there, a message that a compiled call site also reads renders its source text. The build fails when two different lists of messages would share a name, when an id is already a key of the translation files, and when a chunk reaches the output with a call site that was not given its id. It also fails with `_tagIds`, which writes what a `<T>` passes into the page for tools that read it as the hash. In a build with the split off, `minifyHashes` and `GT_MINIFY_HASHES` are not read. Off by default, and a build without hash minification is unchanged.

- 42e739c: Add `by: 'module'` (or `GT_SPLIT_TRANSLATIONS_BY=module`) to the experimental `experimentalSplitTranslations` option. Translations are then split by the modules each entry and dynamic import can reach through static imports, not by chunk, so a page no longer downloads the translations of every module that the bundler packed into a chunk it loads. Messages that the same imports need share a file, and files are merged while one request less is worth more than the bytes a page then downloads without needing them: `requestCost` in the option sets what a request is worth in bytes, 8192 by default. No message is in two files. Such a build names each file by the hash of its own content (`naming: 'map'`, and it fails with `'token'`), and each locale's map lists the files every dynamic import needs, so no JavaScript grows with them and a page in the default locale downloads none of it. The build checks that every entry and import holds each message its modules can read, and fails if one would not.

  The split gains the most when a module runs when it is first imported, which is Rolldown's `output.strictExecutionOrder: true`. In a build that runs every module of a chunk as the chunk loads, a page also gets what those modules could read then, and the build prints how many messages that adds.

  `previous` in the option takes the path of the `gt-chunk-translations.json` that the build before wrote: messages then stay in the file they were in where that still fits, so a change to the app renames few translation files. The default split, by chunk, is unchanged.

- 9da4e35: Add the experimental `experimentalSplitTranslations` option (or the `GT_SPLIT_TRANSLATIONS` environment variable) for production builds of single-page apps on `gt-react` with Vite. The option is an object, and setting it turns the feature on: `experimentalSplitTranslations: {}`. `GT_SPLIT_TRANSLATIONS` (`true` or `false`) turns it on without the option and off with it, and `enabled` in the option overrides the variable. A key set in the option overrides its environment variable. One build then serves every locale without loading a locale's whole catalog: the build reads the translation files at `files.gt.output` and writes the translations of each JavaScript chunk into a JSON file per locale next to the chunk, named after the chunk with the locale and a token that changes whenever that locale's files do, so the files can be cached as immutable and no JavaScript file changes when a translation does. The entry chunk and its static imports share one file per locale, which a script added to `index.html` requests while the page is parsed, together with the files of the chunks the page preloads with `modulepreload` links; each dynamic import requests the files of the chunks it loads while they download and runs them once the files have arrived, so a module that reads a translation as it is evaluated gets it. Which files an import needs is in the entry's file, not in the JavaScript, so an import costs a page no more than without the option. A page in the default locale requests none. `<T>` and `t` templates from `gt-react` are split by chunk. The app's `loadTranslations` is not called in such a build, which takes it out of the options `initializeGTSPA` is called with, so the catalogs it imports are not chunks of the build and no JavaScript file names them: the translations of messages that are not split, such as `msg` and dictionaries, go into one more file per locale, which the page requests with the entry's file and gt-react reads as its catalog, and the build reports how many they are. The build also writes `gt-chunk-translations.json` into its assets directory, which lists the file of each chunk and locale and holds the startup script for apps that write their own HTML. The startup script is inline: under a Content Security Policy that allows no inline script it needs a nonce, which Vite's `html.cspNonce` puts on it, and where the policy blocks it, messages render the source text. Source maps are not kept accurate yet for the chunks the build rewrites after the bundler has rendered them: those that hold a dynamic import or the call that starts the app.

  `naming: 'map'` in the option names each file by the locale and the hash of its own content alone instead (`gt.<locale>.<hash>.json`), with one small map per locale that the page requests first, which says which file is each chunk's and which files each dynamic import needs. A changed translation then renames only the file it is in and the locale's map, a change to JavaScript alone renames only the map, and the files of chunks are requested once the map has arrived. With the default naming a file is named after its chunk, so a change to JavaScript that renames chunks renames their translation files too: `map` is the naming for an app that deploys often.

- fcc6f14: Build the message of each static `t` template at compile time. The template becomes a call that passes its message, with its hash, message tree and literal options, so the call site builds no tree when it renders. The message is written at the call and nothing is declared at module scope, so a call that runs before its module's body has run, as through an import cycle, works as the template did: `` t`Hello, ${{ name }}!` `` compiles to `t({ $_hash, $_tree: ['Hello, ', ['name'], '!'] }, { name })`, and `` t`Save` `` to `t({ $_hash, $_tree: 'Save' })`. This covers `t`, `useGT()` and `getGT()` templates with named or plain values and static `plural`, `selectordinal`, `select`, `part`, `n`, `number`, `date` and `time` helpers. `msg` templates, `derive()` and other non-static templates keep the tagged template, as before. Hashes do not change.

  These calls need runtime packages (`gt-react`, `gt-next`, `gt-i18n` and the other GT runtime packages) that read them. A file's templates are precomputed when the compiler finds the GT runtime that file resolves and it reads these calls. Next to an older runtime, and where it finds no runtime, it keeps the tagged templates and says so once per build; the new `precomputeMessages` plugin option sets it either way. A build is precomputed when its chunks hold `$_tree:`.

  A build with `experimentalSplitTranslations` splits the translations of these calls by chunk, or by module with `by: 'module'`, as it splits those of tagged templates.

- 7d841de: `<N />` is the count of the `<Plural>` it is in, formatted as a number, as `#` is in ICU.

  ```tsx
  <Plural n={count} one='One file'>
    <N /> files
  </Plural>
  ```

  Use it instead of `<Num>{count}</Num>` for the count. A translation can then show the count in any branch: English `one` only covers 1, so "One file" has none, but Russian uses `one` for 21 and 31 too and renders "21 файл". `<N />` takes no props. With no `<Plural>` to give it a count, it is an error in development and renders nothing in production.

  It is stored as a variable of the new type `#`, which the runtime fills from the plural's `n` wherever a translation puts it.

### Patch Changes

- 8065d02: A build with the experimental `experimentalSplitTranslations` option also writes `gt-current.json` into its assets directory, under that one name in every build: what the names of each locale's translation files follow from, and, for the split by chunk, how the build assigned messages to files. A page that stayed open while the app was deployed again reads it when a translation file it asks for is gone, which happens on a host that drops the files of earlier builds. Translation files are assets named by what they hold: deploy them with the chunks they sit next to and keep them as long, and serve `gt-current.json` as `index.html` is served, not cached for good.
- Updated dependencies [622199e]
- Updated dependencies [fcc6f14]
- Updated dependencies [3bedb87]
- Updated dependencies [7d841de]
- Updated dependencies [7d841de]
- Updated dependencies [c8e2b0b]
- Updated dependencies [e70da5f]
  - @generaltranslation/format@1.0.0-samsara.11
  - gt-i18n@2.0.0-samsara.11
  - @generaltranslation/icu@1.0.0-samsara.9
  - generaltranslation@10.0.0-samsara.11

## 2.0.0-samsara.9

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

### Patch Changes

- ac272be: The compiler no longer expands `` t`...` `` imported from `gt-tanstack-start`, since `gt-tanstack-start` no longer exports `t`, which is only available in client-rendered (SPA) apps. Other imports from `gt-tanstack-start` are handled as before.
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

## 2.0.0-samsara.8

### Major Changes

- 13dae8a: Remove the remaining backward compatibility:
  - The `legacyGtReactImportSource` option and `files.gt.parsingFlags.legacyGtReactImportSource` are removed; injected imports always come from `gt-react` (or `autoJsxImportSource`).
  - `gt-react/client` and `gt-react/browser` are no longer recognized as GT import sources; import from `gt-react`.
  - `<T>` hashing no longer reads `$context`, `$id`, `$maxChars`, `$requiresReview`, or `$_hash`; use the unprefixed props.

- 63b6748: The compiler validates the `gt.config.json` it reads from the project root with the shared schema. A file with invalid values is now ignored with a warning that lists the invalid keys, as a file that is not valid JSON already was, instead of being used as is. A JSON syntax error no longer quotes the file content, which can hold credentials.

  **Breaking:** `createInvalidGTConfigWarning` is no longer exported; the compiler formats its invalid-config warning itself. To format a similar message, use `createDiagnosticMessage()` from `generaltranslation/diagnostics`.

### Patch Changes

- ea429a2: The `enableAutoJsxInjection`, `autoderive` and `devHotReload` plugin options take their types from `generaltranslation`'s `GTParsingFlags`, and the compiler uses `resolveAutoderive()` from `generaltranslation/config-schema`. No behavior changes.
- cf7029c: Stop tracking `useTranslations()` and `getTranslations()` as translation callbacks. The tracking only ran a validation that never reported anything, so output is unchanged; the dictionary API now lives in `/compat` entries.
- e29f6f9: Resolve option defaults once, where the options are accepted, and pass required values to the code below. No behaviour change for apps.
  - `@generaltranslation/api` exports `DEFAULT_TIMEOUT_MS`, the default request timeout.
  - `gt-i18n/internal`: `I18nConfig`'s `resolveSupportedLocale(candidates)` no longer takes a config override and uses the configuration GT was initialized with. `determineSupportedLocale(candidates)` is removed; use `determineLocale(candidates)`, which matches the same way. `LocaleResolverConfig` is no longer exported.
  - `gt-i18n/internal/compat`: `new DictionaryManager()` takes a config with `dictionary`, `loadDictionary` and `cacheExpiryTime` all set. `initializeDictionaryManager()` still accepts the optional params and fills in the defaults.

- 943c094: Import types and helpers from their single owning entry now that the types-only subpaths are removed. No public API change.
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

## 1.4.0-samsara.7

### Patch Changes

- Updated dependencies [fe7b0cc]
- Updated dependencies [2a5fe85]
- Updated dependencies [2a5fe85]
  - @generaltranslation/icu@0.2.0-samsara.6
  - generaltranslation@10.0.0-samsara.8
  - @generaltranslation/format@1.0.0-samsara.8

## 1.4.0-samsara.6

### Patch Changes

- Updated dependencies [b1b9d26]
- Updated dependencies [27c26cd]
- Updated dependencies [27c26cd]
  - @generaltranslation/icu@0.2.0-samsara.5
  - @generaltranslation/format@1.0.0-samsara.7
  - generaltranslation@10.0.0-samsara.7

## 1.4.0-samsara.5

### Patch Changes

- Updated dependencies [6440bd1]
- Updated dependencies [930e443]
- Updated dependencies [8dde4bb]
- Updated dependencies [84d0104]
- Updated dependencies [ada6894]
  - @generaltranslation/format@1.0.0-samsara.6
  - generaltranslation@10.0.0-samsara.6
  - @generaltranslation/icu@0.2.0-samsara.4

## 1.4.0-samsara.4

### Minor Changes

- 886232a: The data format of a message tree is named `MESSAGE_TREE`. It was `ICU_TREE`, which reads as the ICU parser's syntax tree, the one tree it is not; everything else already calls it a message tree (`MessageTree`, `formatMessageTree`, `messageTreeToIcu`).

  The name is part of what `hashSource` hashes, so every tagged-template message gets a new hash: regenerate the translations of `/unstable` messages. A server that still expects `ICU_TREE` rejects the new name, and the other way round.

### Patch Changes

- Updated dependencies [886232a]
  - generaltranslation@10.0.0-samsara.5
  - @generaltranslation/format@1.0.0-samsara.5

## 1.4.0-samsara.3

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

## 1.4.0-samsara.2

### Patch Changes

- Updated dependencies [cf23e00]
  - generaltranslation@10.0.0-samsara.3

## 1.4.0-samsara.1

### Patch Changes

- Updated dependencies [b2aaf5e]
  - @generaltranslation/icu@0.2.0-samsara.2
  - generaltranslation@10.0.0-samsara.2
  - @generaltranslation/format@1.0.0-samsara.3

## 1.4.0-samsara.0

### Minor Changes

- f3ed76d: Inject compile-time `$_hash` values into statically analyzable `/unstable` tagged templates (`t`, `useGT()`, `getGT()`), so the runtime skips hashing them. Templates using `derive()` or other non-static values are left for the runtime to hash. The list of unstable import sources now lives in `generaltranslation/internal`.
- 07209de: The CLI extracts deferred `msg` messages imported from an `/unstable` entry as message trees. `` msg`...` `` and `` msg({ context, maxChars, requiresReview })`...` `` are extracted like `t`, including aliases, configured tags, and `derive()` variants. `msg('Save')`, or a template literal without values, uploads the literal text as the tree `['Save']`; any other `msg()` argument is skipped with a warning. Calls to the `m` function from `useMessages()` / `getMessages()` are not extracted. The compiler injects `$_hash` into static `` msg`...` `` templates, as it does for `t`.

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

## 1.3.72

### Patch Changes

- Updated dependencies [[`1629092`](https://github.com/generaltranslation/gt/commit/16290925bb73460be5c05cfb5a7ba79d9b6eb60f)]:
  - @generaltranslation/format@0.1.13
  - generaltranslation@9.5.15

## 1.3.71

### Patch Changes

- Updated dependencies [[`a812817`](https://github.com/generaltranslation/gt/commit/a81281746b2624c95c685a40bfc0ec0297f2b0b7), [`b7547d9`](https://github.com/generaltranslation/gt/commit/b7547d9b175143c0431fa575022d390827cb46db)]:
  - @generaltranslation/format@0.1.12
  - generaltranslation@9.5.14

## 1.3.70

### Patch Changes

- Updated dependencies [[`622199e`](https://github.com/generaltranslation/gt/commit/622199edeb5376a4667ef544f44dba1a7096ae0b)]:
  - @generaltranslation/format@0.1.11
  - generaltranslation@9.5.13

## 1.3.69

### Patch Changes

- Updated dependencies [[`7aae545`](https://github.com/generaltranslation/gt/commit/7aae545bd9e65148b8cbf98a4df3ce750ab1cdbf)]:
  - @generaltranslation/format@0.1.10
  - generaltranslation@9.5.12

## 1.3.68

### Patch Changes

- Updated dependencies [[`b3c3647`](https://github.com/generaltranslation/gt/commit/b3c3647239a6c44c3549e722b7001b83624865f8)]:
  - generaltranslation@9.5.11

## 1.3.67

### Patch Changes

- Updated dependencies [[`e1c64a3`](https://github.com/generaltranslation/gt/commit/e1c64a3c27c7a05ffeb81eb2d04ace795d0c3ab5)]:
  - generaltranslation@9.5.10

## 1.3.66

### Patch Changes

- Updated dependencies [[`c460193`](https://github.com/generaltranslation/gt/commit/c46019337dda8440a7174d783ad94a0f9b15f79a)]:
  - generaltranslation@9.5.9

## 1.3.66-samsara.0

### Patch Changes

- 85eab51: The compiler now handles `<T>`, `useGT`, `t`, and other GT imports from `gt-tanstack-start` the same way it handles imports from `gt-react`.
- 002f579: Export `GTCompilerOptions` from `generaltranslation/types`, the compiler options that framework integrations pass to `@generaltranslation/compiler`. The compiler's `PluginConfig`, gt-next's `experimentalCompilerOptions` and gt-tanstack-start's `experimentalCompilerOptions` now share it instead of repeating its fields.
- Updated dependencies [da7af80]
- Updated dependencies [bb107a8]
- Updated dependencies [002f579]
  - generaltranslation@10.0.0-samsara.0
  - @generaltranslation/format@1.0.0-samsara.1

## 1.3.65

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.8

## 1.3.65-samsara.0

### Patch Changes

- generaltranslation@9.5.8-samsara.0
- @generaltranslation/format@0.1.10-samsara.0

## 1.3.64

### Patch Changes

- Updated dependencies [[`c220f39`](https://github.com/generaltranslation/gt/commit/c220f39182a61be3d8139bfe18c5bced0f2956dc)]:
  - generaltranslation@9.5.7

## 1.3.63

### Patch Changes

- [#2452](https://github.com/generaltranslation/gt/pull/2452) [`aafa001`](https://github.com/generaltranslation/gt/commit/aafa0010d06d13d0c2d4f33a5cd86907037396b8) Thanks [@eoinest](https://github.com/eoinest)! - Number JSX elements after `Branch`/`Plural` children the same way the React runtime does, so extracted and compile-time hashes match the rendered `<T>` content.

## 1.3.62

### Patch Changes

- Updated dependencies [[`fe9f4b8`](https://github.com/generaltranslation/gt/commit/fe9f4b898548b94d7809be18f5e0dd9e80987428)]:
  - generaltranslation@9.5.6

## 1.3.61

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.5

## 1.3.60

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.4

## 1.3.59

### Patch Changes

- Updated dependencies [[`24db902`](https://github.com/generaltranslation/gt/commit/24db9022171bb47160545d94691ba528d93a08f3)]:
  - generaltranslation@9.5.3

## 1.3.58

### Patch Changes

- Updated dependencies [[`458398d`](https://github.com/generaltranslation/gt/commit/458398de6b89cb7124a838581cc5660aac25574b)]:
  - generaltranslation@9.5.2

## 1.3.57

### Patch Changes

- Updated dependencies [[`5d75eb4`](https://github.com/generaltranslation/gt/commit/5d75eb475a9e36a61845f0368566a9d40466251c)]:
  - generaltranslation@9.5.1

## 1.3.56

### Patch Changes

- Updated dependencies [[`87fa5b1`](https://github.com/generaltranslation/gt/commit/87fa5b17cc2dcd265bc96ab77259e4bc4a6c987f), [`78e3a57`](https://github.com/generaltranslation/gt/commit/78e3a57c19caffe8fbce2e9bc74e573071d662e8), [`0e87e42`](https://github.com/generaltranslation/gt/commit/0e87e42ac5d93a1c9ee1f5993d074d4c9a4ae387), [`370c31f`](https://github.com/generaltranslation/gt/commit/370c31f975cd1d2bfa9609ea1827c2900f812665), [`c734b08`](https://github.com/generaltranslation/gt/commit/c734b084f0a50d1b2787c86ec790403f88803650), [`322e927`](https://github.com/generaltranslation/gt/commit/322e9279b7efb17faf220e626a5a3696efc5d863), [`052d499`](https://github.com/generaltranslation/gt/commit/052d499556f3dcf7c6801d2ba91399783608e70b), [`d5649a4`](https://github.com/generaltranslation/gt/commit/d5649a4d9711c3f752a1706348398935bf44e8e1), [`abc7fea`](https://github.com/generaltranslation/gt/commit/abc7feaeb8be41709178d34db550d7af36c809af)]:
  - generaltranslation@9.5.0

## 1.3.55

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.4.3

## 1.3.54

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.4.2

## 1.3.53

### Patch Changes

- Updated dependencies [[`90109bf`](https://github.com/generaltranslation/gt/commit/90109bf9ec4900819023176320629a5069fd7b51)]:
  - @generaltranslation/format@0.1.9
  - generaltranslation@9.4.1

## 1.3.52

### Patch Changes

- Updated dependencies [[`50098c6`](https://github.com/generaltranslation/gt/commit/50098c68e33b13585dde418e227cfca1cef3bf7e), [`5f5843b`](https://github.com/generaltranslation/gt/commit/5f5843b94066d9ee9c0703722105a189d2a4e3d5)]:
  - generaltranslation@9.4.0

## 1.3.51

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.3.1

## 1.3.50

### Patch Changes

- Updated dependencies [[`8e59be2`](https://github.com/generaltranslation/gt/commit/8e59be28c129b4b9509ce8897156de3282b2a295)]:
  - generaltranslation@9.3.0

## 1.3.49

### Patch Changes

- Updated dependencies [[`8725a5c`](https://github.com/generaltranslation/gt/commit/8725a5c9235926cf1653a9306cca44045874c0dc), [`0e5d7e0`](https://github.com/generaltranslation/gt/commit/0e5d7e0efd48f98659a8229f7e48273070981f5b), [`3c33a75`](https://github.com/generaltranslation/gt/commit/3c33a75c738c2f433cfdf4e19d75b189c0100f38), [`4496e16`](https://github.com/generaltranslation/gt/commit/4496e161d7885f329bdfd7f4d04a7a58ed12d9d1), [`6ac4ba3`](https://github.com/generaltranslation/gt/commit/6ac4ba33a0230fb8aecae7c7677cfd38c361bd9c)]:
  - generaltranslation@9.2.0

## 1.3.48

### Patch Changes

- Updated dependencies [[`de66e5f`](https://github.com/generaltranslation/gt/commit/de66e5f41e05f22d51661faacae78b4fb3d86035)]:
  - generaltranslation@9.1.13

## 1.3.47

### Patch Changes

- Updated dependencies [[`44aabc7`](https://github.com/generaltranslation/gt/commit/44aabc734d99fab4fcab7faedc84d20b5772bde3)]:
  - generaltranslation@9.1.12

## 1.3.46

### Patch Changes

- Updated dependencies [[`091c964`](https://github.com/generaltranslation/gt/commit/091c964b45eba191d6e35bc1cdb93cc3683a3f71), [`b8a9679`](https://github.com/generaltranslation/gt/commit/b8a96797860f2bb7b12f3c307d47c9b1fead2096)]:
  - generaltranslation@9.1.11

## 1.3.45

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.1.10

## 1.3.44

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.1.9

## 1.3.43

### Patch Changes

- Updated dependencies [[`34845f9`](https://github.com/generaltranslation/gt/commit/34845f92d64fd9c94a712e4710e8958022066b7b)]:
  - generaltranslation@9.1.8

## 1.3.42

### Patch Changes

- [#2068](https://github.com/generaltranslation/gt/pull/2068) [`f2204b9`](https://github.com/generaltranslation/gt/commit/f2204b990278865c54d14d337392930ea1ec31bf) Thanks [@eoinest](https://github.com/eoinest)! - Represent React's persisted boolean and null rich-content values in the shared
  JSX wire types used by framework runtimes and translation catalogs.
- Updated dependencies [[`f2204b9`](https://github.com/generaltranslation/gt/commit/f2204b990278865c54d14d337392930ea1ec31bf), [`b05b470`](https://github.com/generaltranslation/gt/commit/b05b4703fbbfd34a3cbee335c786e2e606346167)]:
  - @generaltranslation/format@0.1.8
  - generaltranslation@9.1.7

## 1.3.38-iris.0

### Patch Changes

- f2204b9: Represent React's persisted boolean and null rich-content values in the shared
  JSX wire types used by framework runtimes and translation catalogs.
- 5d8b78a: Migrate the package license from FSL-1.1-ALv2 to MIT.
- Updated dependencies [f2204b9]
- Updated dependencies [b05b470]
- Updated dependencies [5d8b78a]
  - @generaltranslation/format@0.1.5-iris.0
  - generaltranslation@9.1.3-iris.0

## 1.3.41

### Patch Changes

- Updated dependencies [[`bb08d8c`](https://github.com/generaltranslation/gt/commit/bb08d8cc5df87c71dd2a31416087821dbae38aa8)]:
  - @generaltranslation/format@0.1.7
  - generaltranslation@9.1.6

## 1.3.40

### Patch Changes

- Updated dependencies [[`d0ae632`](https://github.com/generaltranslation/gt/commit/d0ae632ac0cd53600f6b893c23754dde06fbe808)]:
  - @generaltranslation/format@0.1.6
  - generaltranslation@9.1.5

## 1.3.39

### Patch Changes

- Updated dependencies [[`6607925`](https://github.com/generaltranslation/gt/commit/660792523b15d2e43e9752ea599e5229c1b45bc7)]:
  - generaltranslation@9.1.4

## 1.3.38

### Patch Changes

- [#2074](https://github.com/generaltranslation/gt/pull/2074) [`240a65e`](https://github.com/generaltranslation/gt/commit/240a65e9305a74cdfd4df07537fb4cfae8a2eac8) Thanks [@eoinest](https://github.com/eoinest)! - Migrate the package license from FSL-1.1-ALv2 to MIT.

- Updated dependencies [[`240a65e`](https://github.com/generaltranslation/gt/commit/240a65e9305a74cdfd4df07537fb4cfae8a2eac8)]:
  - @generaltranslation/format@0.1.5
  - generaltranslation@9.1.3

## 1.3.37

### Patch Changes

- Updated dependencies [[`b00b93e`](https://github.com/generaltranslation/gt/commit/b00b93eb3b830b8528ef3dbd5f503ff76d1b338a)]:
  - generaltranslation@9.1.2

## 1.3.36

### Patch Changes

- Updated dependencies [[`9b3eb92`](https://github.com/generaltranslation/gt/commit/9b3eb92fb1a916b5f47d15f51a9f39f6c62840a9)]:
  - generaltranslation@9.1.1

## 1.3.35

### Patch Changes

- Updated dependencies [[`bd961d1`](https://github.com/generaltranslation/gt/commit/bd961d1474547f7c6d470583c1b1190dce0112ca)]:
  - generaltranslation@9.1.0

## 1.3.34

### Patch Changes

- Updated dependencies [[`29cd6b8`](https://github.com/generaltranslation/gt/commit/29cd6b89f3587d3253cfadde6bec925d8697324b)]:
  - generaltranslation@9.0.5
  - @generaltranslation/format@0.1.4

## 1.3.33

### Patch Changes

- [#1950](https://github.com/generaltranslation/gt/pull/1950) [`d801c41`](https://github.com/generaltranslation/gt/commit/d801c41134554726a0436eaf5b7b3f0242a3a91f) Thanks [@JoshKappler](https://github.com/JoshKappler)! - Export an `rspack` plugin adapter alongside the existing `webpack`, `vite`, `rollup`, and `esbuild` adapters. This lets Rspack based toolchains (such as Rsbuild) wire the GT compiler in through `tools.rspack.plugins`. The adapter is the `rspack` output of the shared unplugin instance, so it behaves identically to the other bundler adapters.

- Updated dependencies [[`bbf4eb0`](https://github.com/generaltranslation/gt/commit/bbf4eb0cf77160baa615776619acd7afe35697ba), [`f53bb5e`](https://github.com/generaltranslation/gt/commit/f53bb5ea4b4989a2a4ad3aebf464011f01e029ad)]:
  - generaltranslation@9.0.4
  - @generaltranslation/format@0.1.3

## 1.3.32

### Patch Changes

- [#1918](https://github.com/generaltranslation/gt/pull/1918) [`dce7a7a`](https://github.com/generaltranslation/gt/commit/dce7a7a0b5b82ee0ac7ca3518030ab51026da103) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Allow framework integrations to configure the package used for automatic JSX injection imports.

- [#1916](https://github.com/generaltranslation/gt/pull/1916) [`c658e7e`](https://github.com/generaltranslation/gt/commit/c658e7e1f6929965e3752a6828e3658dd8c527a8) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Unify `gt.config.json` types so complete config objects can be spread into compiler plugins and runtime initializers while file settings remain optional.

- Updated dependencies [[`c658e7e`](https://github.com/generaltranslation/gt/commit/c658e7e1f6929965e3752a6828e3658dd8c527a8)]:
  - generaltranslation@9.0.3

## 1.3.31

### Patch Changes

- [#1887](https://github.com/generaltranslation/gt/pull/1887) [`da32fa0`](https://github.com/generaltranslation/gt/commit/da32fa05bd718fc55ce418e68678c2d2691d5433) Thanks [@bgub](https://github.com/bgub)! - Remove empty callback registration and injection modules while preserving callback validation and `useGT` hash injection behavior.

- Updated dependencies [[`5d93858`](https://github.com/generaltranslation/gt/commit/5d9385872eb041af0991fc273d5eddd7a032e584), [`5721267`](https://github.com/generaltranslation/gt/commit/57212672a595c8c8578366636767bcbfe8ab6e57), [`8b9b440`](https://github.com/generaltranslation/gt/commit/8b9b4404b703b552b9aa327dc0ae85fce584c97c)]:
  - generaltranslation@9.0.2

## 1.3.30

### Patch Changes

- [#1862](https://github.com/generaltranslation/gt/pull/1862) [`7f0fbfe`](https://github.com/generaltranslation/gt/commit/7f0fbfef78f677372d39087252ab8d6c72d78e7e) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Skip compile-time hash injection for `<T>` components containing `<Derive>` children. A single injected hash pinned the runtime lookup to a hash matching none of the per-variant translations, so the rendered translation was stuck on one variant. Also stops injecting an empty `_hash` for `<T $context={derive(...)}>` and autoderive dynamic content.

- [#1863](https://github.com/generaltranslation/gt/pull/1863) [`ed53c71`](https://github.com/generaltranslation/gt/commit/ed53c71bc5c6a8d82feaef1b52f68d20b3794c0b) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Fix `$_hash` injection for `gt()` callbacks with derive content: a derive call no longer shifts the injected hashes of sibling `gt()` calls (counter misalignment), and derive `$context` no longer injects an empty `$_hash` or an empty-hash `useGT()` prefetch entry, both of which broke translation lookups.

- Updated dependencies [[`3ad93f8`](https://github.com/generaltranslation/gt/commit/3ad93f89da099ef345b707bf37db425662d87e2a)]:
  - generaltranslation@9.0.1

## 1.3.29

### Patch Changes

- [#1873](https://github.com/generaltranslation/gt/pull/1873) [`2e57a08`](https://github.com/generaltranslation/gt/commit/2e57a08a3f8539400f0aef5b90fff25c0a44dce1) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Retrigger package publication after repairing release workspace dependency resolution.

## 1.3.28

### Patch Changes

- [#1864](https://github.com/generaltranslation/gt/pull/1864) [`cb8f38e`](https://github.com/generaltranslation/gt/commit/cb8f38ebe5e9c7336bb4820dbef4b6ee5675645d) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Honor the `compileTimeHash` option: setting it to `false` now actually disables hash injection (previously it was ignored and injection always ran). The default flips to `true`, matching the previously observed always-inject behavior, so default behavior is unchanged.

- [#1866](https://github.com/generaltranslation/gt/pull/1866) [`53e61ab`](https://github.com/generaltranslation/gt/commit/53e61abbb4522631f252bcd268eae9c079dd9967) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Recover the stable releases skipped after the Odysseus version regression and publish the accumulated package changes under new npm versions.

## 1.3.26

### Patch Changes

- [#1858](https://github.com/generaltranslation/gt/pull/1858) [`006e071`](https://github.com/generaltranslation/gt/commit/006e071bf87ffe80f2d18958ddfa8f18cc2d85d2) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Accept parsed `gt.config.json` objects in the compiler and React SPA configuration types.

## 1.3.25

### Patch Changes

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`8870496`](https://github.com/generaltranslation/gt/commit/88704963eb74e81401994681ce7cdae3ba91b6c0) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Support dev hot reload lookups for server `getGT` strings.

  `getGT` can now receive compiler-injected message metadata and prefetch missing translations through the runtime cache in development. `gt-next` forwards the server request conditions into this path so App Router server strings can participate in hot reload translation updates.

  Compiler-injected `getGT` and `useGT` preload messages now emit the same sugar metadata keys used by runtime lookup options.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`55c77ea`](https://github.com/generaltranslation/gt/commit/55c77ea871f5c7bc333c046d89a32472e68f0f4b) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Preserve `$format` in compiler-injected `getGT` and `useGT` preload metadata so preloaded runtime lookups use the same hash format as the original translation call.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`d48604e`](https://github.com/generaltranslation/gt/commit/d48604e2171aa84c76873cacb6eb8d43c2f17546) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Trigger an odysseus prerelease patch for all publishable packages.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`693288d`](https://github.com/generaltranslation/gt/commit/693288d632c42b923920a2fdd9ae2babc1bc28f5) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Remove internal source barrel exports and update imports to reference defining files directly.

- Updated dependencies [[`b72c30b`](https://github.com/generaltranslation/gt/commit/b72c30bc603562310a51b656fb003f1486315a8a), [`72e9e16`](https://github.com/generaltranslation/gt/commit/72e9e1643797be8e4ae1453897fd0b023fce2674), [`5adeede`](https://github.com/generaltranslation/gt/commit/5adeede157922d547a33a078d0f527f572c9a8b4), [`d48604e`](https://github.com/generaltranslation/gt/commit/d48604e2171aa84c76873cacb6eb8d43c2f17546), [`88f3a2e`](https://github.com/generaltranslation/gt/commit/88f3a2e0f304fdd19891afac0b41954edc9497c6), [`e12fb17`](https://github.com/generaltranslation/gt/commit/e12fb17d41cfa5fa231e64fe70423434739ea985), [`5752fe8`](https://github.com/generaltranslation/gt/commit/5752fe81bf5b5deaae878638e0de99959bf719be), [`97dc7f4`](https://github.com/generaltranslation/gt/commit/97dc7f4818476a319a54b1519e994a62d5a9a3a5), [`693288d`](https://github.com/generaltranslation/gt/commit/693288d632c42b923920a2fdd9ae2babc1bc28f5), [`2e85ebd`](https://github.com/generaltranslation/gt/commit/2e85ebd1528a4f99a8e36e1d8d6714a639040596), [`d5cf2d3`](https://github.com/generaltranslation/gt/commit/d5cf2d34f412ad49e8b2818fe788b870a5964d65), [`4986567`](https://github.com/generaltranslation/gt/commit/498656728741898a56ae348a536107bd92f95c04), [`795edc8`](https://github.com/generaltranslation/gt/commit/795edc8a2b3e91fc9801d726f4b5cd6fbbc98fb0)]:
  - generaltranslation@9.0.0
  - @generaltranslation/format@0.1.2

## 1.3.25-odysseus.8

### Patch Changes

- Updated dependencies [b72c30b]
- Updated dependencies [d5cf2d3]
  - generaltranslation@9.0.0-odysseus.6

## 1.3.25-odysseus.7

### Patch Changes

- Updated dependencies [72e9e16]
- Updated dependencies [5adeede]
- Updated dependencies [2e85ebd]
  - generaltranslation@9.0.0-odysseus.5

## 1.3.25-odysseus.6

### Patch Changes

- c34cab3: Preserve `$format` in compiler-injected `getGT` and `useGT` preload metadata so preloaded runtime lookups use the same hash format as the original translation call.

## 1.3.25-odysseus.5

### Patch Changes

- 432fa49: Support dev hot reload lookups for server `getGT` strings.

  `getGT` can now receive compiler-injected message metadata and prefetch missing translations through the runtime cache in development. `gt-next` forwards the server request conditions into this path so App Router server strings can participate in hot reload translation updates.

  Compiler-injected `getGT` and `useGT` preload messages now emit the same sugar metadata keys used by runtime lookup options.

## 1.3.25-odysseus.4

### Patch Changes

- Updated dependencies [26faa87]
  - generaltranslation@9.0.0-odysseus.4

## 1.3.25-odysseus.3

### Patch Changes

- Updated dependencies [b1eef00]
  - generaltranslation@9.0.0-odysseus.3

## 1.3.25-odysseus.2

### Patch Changes

- Updated dependencies [[`4b97bc3`](https://github.com/generaltranslation/gt/commit/4b97bc360b2869bbb6e5f214589ef84f6d58a660), [`020c6bd`](https://github.com/generaltranslation/gt/commit/020c6bdd8c604bc07d80d75e8ea2ace1e70d7447)]:
  - @generaltranslation/format@0.1.2-odysseus.1
  - generaltranslation@9.0.0-odysseus.2

## 1.3.25-odysseus.1

### Patch Changes

- [#1677](https://github.com/generaltranslation/gt/pull/1677) [`87d6320`](https://github.com/generaltranslation/gt/commit/87d6320d271a1bf455f4e283dc1bb23893c7ba64) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Remove internal source barrel exports and update imports to reference defining files directly.

- Updated dependencies [[`87d6320`](https://github.com/generaltranslation/gt/commit/87d6320d271a1bf455f4e283dc1bb23893c7ba64)]:
  - generaltranslation@9.0.0-odysseus.1

## 1.3.25-odysseus.0

### Patch Changes

- [#1508](https://github.com/generaltranslation/gt/pull/1508) [`cc1499d`](https://github.com/generaltranslation/gt/commit/cc1499d12789ffd7ee3c6ca20d2eec734a1c9575) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Trigger an odysseus prerelease patch for all publishable packages.

- Updated dependencies [[`cc1499d`](https://github.com/generaltranslation/gt/commit/cc1499d12789ffd7ee3c6ca20d2eec734a1c9575), [`620621a`](https://github.com/generaltranslation/gt/commit/620621aceeafedbb958884cacc5495736191b065), [`bd0d788`](https://github.com/generaltranslation/gt/commit/bd0d7883601a183a31b47b36ea4ea2dca69c62d0)]:
  - @generaltranslation/format@0.1.2-odysseus.0
  - generaltranslation@9.0.0-odysseus.0

## 1.3.26

### Patch Changes

- Updated dependencies [[`9709a2f`](https://github.com/generaltranslation/gt/commit/9709a2f2b97b9d8239298e39bb31e57692bbffd8)]:
  - generaltranslation@8.2.18

## 1.3.25

### Patch Changes

- Updated dependencies [[`3197028`](https://github.com/generaltranslation/gt/commit/319702855a7b129f95217d41be9f2402680a2f01)]:
  - generaltranslation@8.2.17

## 1.3.24

### Patch Changes

- Updated dependencies [[`e041312`](https://github.com/generaltranslation/gt/commit/e04131263dd61e469db977bcc196dc1283e773d0)]:
  - generaltranslation@8.2.16

## 1.3.27

### Patch Changes

- [#1786](https://github.com/generaltranslation/gt/pull/1786) [`6945a98`](https://github.com/generaltranslation/gt/commit/6945a9871ea260dd999dcb2246c48b21134721f6) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add `requiresReview`

- Updated dependencies [[`6945a98`](https://github.com/generaltranslation/gt/commit/6945a9871ea260dd999dcb2246c48b21134721f6)]:
  - generaltranslation@8.2.19

## 1.3.26

### Patch Changes

- Updated dependencies [[`9709a2f`](https://github.com/generaltranslation/gt/commit/9709a2f2b97b9d8239298e39bb31e57692bbffd8)]:
  - generaltranslation@8.2.18

## 1.3.25

### Patch Changes

- Updated dependencies [[`3197028`](https://github.com/generaltranslation/gt/commit/319702855a7b129f95217d41be9f2402680a2f01)]:
  - generaltranslation@8.2.17

## 1.3.24

### Patch Changes

- Updated dependencies [[`e041312`](https://github.com/generaltranslation/gt/commit/e04131263dd61e469db977bcc196dc1283e773d0)]:
  - generaltranslation@8.2.16

## 1.3.23

### Patch Changes

- Updated dependencies [[`bb3624e`](https://github.com/generaltranslation/gt/commit/bb3624e58546c334c04370a1f5a262238bd040fa), [`a877a2a`](https://github.com/generaltranslation/gt/commit/a877a2a5bd5ca47b199c6caf53a6d60d96e3a300)]:
  - @generaltranslation/format@0.1.1
  - generaltranslation@8.2.15

## 1.3.22

### Patch Changes

- [#1408](https://github.com/generaltranslation/gt/pull/1408) [`425d3e4`](https://github.com/generaltranslation/gt/commit/425d3e4e6c61afd108c65c27f7693ba2470b33c6) Thanks [@bgub](https://github.com/bgub)! - Use @generaltranslation/format directly for shared formatting and locale helpers.

- Updated dependencies [[`73f3ac1`](https://github.com/generaltranslation/gt/commit/73f3ac1308df11c1e6230c13c1999bfc5f6afc99), [`425d3e4`](https://github.com/generaltranslation/gt/commit/425d3e4e6c61afd108c65c27f7693ba2470b33c6)]:
  - @generaltranslation/format@0.1.0
  - generaltranslation@8.2.14

## 1.3.21

### Patch Changes

- Updated dependencies [[`e88fd39`](https://github.com/generaltranslation/gt/commit/e88fd399683868d5af1fe2b0ba2974fe5b17d7a7), [`95f852a`](https://github.com/generaltranslation/gt/commit/95f852ae086ac79d2c446f4d3072d8fd18688796)]:
  - generaltranslation@8.2.13

## 1.3.20

### Patch Changes

- [#1342](https://github.com/generaltranslation/gt/pull/1342) [`6a255fb`](https://github.com/generaltranslation/gt/commit/6a255fb7ee440c88f6374fe14e7b0008e051d3a8) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Auto-load gt.config.json for compiler plugins when no gtConfig option is passed.

- Updated dependencies [[`9eae4d9`](https://github.com/generaltranslation/gt/commit/9eae4d93476688b621c739683c8bac64cbf50bf0)]:
  - generaltranslation@8.2.12

## 1.3.19

### Patch Changes

- [#1315](https://github.com/generaltranslation/gt/pull/1315) [`5801996`](https://github.com/generaltranslation/gt/commit/58019961cf4142e5468fbbc523a514e3f90b4123) Thanks [@bgub](https://github.com/bgub)! - Preserve invalid template escape errors in `msg()` and `t()` validation even when string autoderive is enabled.

- [#1331](https://github.com/generaltranslation/gt/pull/1331) [`3dedd4a`](https://github.com/generaltranslation/gt/commit/3dedd4a07b674f7b943f963190232e5c0f01026f) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Thread JSX collection through path-aware helpers for future derivation support.

## 1.3.18

### Patch Changes

- [#1313](https://github.com/generaltranslation/gt/pull/1313) [`b6098f8`](https://github.com/generaltranslation/gt/commit/b6098f87e2355e7d862d201c24b25467fb569015) Thanks [@bgub](https://github.com/bgub)! - Do not treat JavaScript labels as shadowing GT translation imports during string extraction.

- Updated dependencies [[`fecaf93`](https://github.com/generaltranslation/gt/commit/fecaf93d1dcae65598b3f81b8eeabaeb35be13c6)]:
  - generaltranslation@8.2.11

## 1.3.17

### Patch Changes

- [#1272](https://github.com/generaltranslation/gt/pull/1272) [`7ce1813`](https://github.com/generaltranslation/gt/commit/7ce18131c7a1e494fdc5c488e2f53d033b083311) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: add error enforcement for msg(), t() and t``

## 1.3.16

### Patch Changes

- [#1271](https://github.com/generaltranslation/gt/pull/1271) [`7b1fd81`](https://github.com/generaltranslation/gt/commit/7b1fd816f8c8c9f2997bc0b9abe2cabd1dab00e8) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - refactor(compiler): consolidate string extraction logic

- Updated dependencies [[`20276d0`](https://github.com/generaltranslation/gt/commit/20276d03cc1494e79d93d9dc131eee2815a4fae6)]:
  - generaltranslation@8.2.10

## 1.3.15

### Patch Changes

- Updated dependencies [[`ce0933a`](https://github.com/generaltranslation/gt/commit/ce0933ab102d34a0c38634f7c2b0d634c9a620a8)]:
  - generaltranslation@8.2.9

## 1.3.14

### Patch Changes

- Updated dependencies [[`b12d57d`](https://github.com/generaltranslation/gt/commit/b12d57dab1d5cb1f602c5ac24a702b48cda7f11e)]:
  - generaltranslation@8.2.8

## 1.3.13

### Patch Changes

- [`28d0c06`](https://github.com/generaltranslation/gt/commit/28d0c06f3e8366fc2c119b7792620c4764eda2de) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - patch: inject compile-time hashes into standalone t() calls

## 1.3.12

### Patch Changes

- Updated dependencies [[`e3a8008`](https://github.com/generaltranslation/gt/commit/e3a8008ed0a3ab82d053f549265f9de7829e94c5), [`fc3c699`](https://github.com/generaltranslation/gt/commit/fc3c699d2c952710cc975e26629ac309063dcbc7)]:
  - generaltranslation@8.2.7

## 1.3.11

### Patch Changes

- Updated dependencies [[`8b75420`](https://github.com/generaltranslation/gt/commit/8b7542091233fb2c87284a365cc9ab8ce70371d3)]:
  - generaltranslation@8.2.6

## 1.3.10

### Patch Changes

- [#1236](https://github.com/generaltranslation/gt/pull/1236) [`3d6c60e`](https://github.com/generaltranslation/gt/commit/3d6c60e1595bc9409a2d21a153caa5f909154691) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: string extraction for concat with non-strings

## 1.3.9

### Patch Changes

- [#1233](https://github.com/generaltranslation/gt/pull/1233) [`2e1869d`](https://github.com/generaltranslation/gt/commit/2e1869d464714427e018911c61bd06b2cf5bb900) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: more robust string extraction

## 1.3.8

### Patch Changes

- [#1218](https://github.com/generaltranslation/gt/pull/1218) [`02ef6fc`](https://github.com/generaltranslation/gt/commit/02ef6fcbd979247b9157e768e5a07b3285aaa6ec) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat(react/browser): dev hot reload

- Updated dependencies [[`02ef6fc`](https://github.com/generaltranslation/gt/commit/02ef6fcbd979247b9157e768e5a07b3285aaa6ec)]:
  - generaltranslation@8.2.5

## 1.3.7

### Patch Changes

- Updated dependencies [[`151f516`](https://github.com/generaltranslation/gt/commit/151f51686e52e70176f659a5d297a074a17fe20f)]:
  - generaltranslation@8.2.4

## 1.3.6

### Patch Changes

- Updated dependencies [[`792f96d`](https://github.com/generaltranslation/gt/commit/792f96d92386985f424bd40f678564b2371b8b47)]:
  - generaltranslation@8.2.3

## 1.3.5

### Patch Changes

- [#1199](https://github.com/generaltranslation/gt/pull/1199) [`1828cd4`](https://github.com/generaltranslation/gt/commit/1828cd4eafb1f3ea868b437b914c844670d2c50f) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - chore: enable autoderive for jsx

- [#1201](https://github.com/generaltranslation/gt/pull/1201) [`fbb9d26`](https://github.com/generaltranslation/gt/commit/fbb9d268dbee58142e305b9076e44000205d5437) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - chore: customize autoderive

## 1.3.4

### Patch Changes

- [#1195](https://github.com/generaltranslation/gt/pull/1195) [`2090de3`](https://github.com/generaltranslation/gt/commit/2090de3613b9684fd43adc3b83f677bc33c1d9a6) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - refactor: standardize naming convention for "autoderive"

## 1.3.3

### Patch Changes

- [#1188](https://github.com/generaltranslation/gt/pull/1188) [`a76a386`](https://github.com/generaltranslation/gt/commit/a76a38624a2defbfd8d0540ccb74bb264079f61a) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix(compiler): extend autoderive gt msg

## 1.3.2

### Patch Changes

- [#1182](https://github.com/generaltranslation/gt/pull/1182) [`80fe63f`](https://github.com/generaltranslation/gt/commit/80fe63fa349f8ece0871ba455f16dae614327fdd) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: handle member expressions without throwing errors

## 1.3.1

### Patch Changes

- [#1173](https://github.com/generaltranslation/gt/pull/1173) [`6b0b56b`](https://github.com/generaltranslation/gt/commit/6b0b56b2253e389913fe67eb19f0ba6ebf2c7a53) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - add context derivation

## 1.3.0

### Minor Changes

- [#1158](https://github.com/generaltranslation/gt/pull/1158) [`5b85ccd`](https://github.com/generaltranslation/gt/commit/5b85ccd80b93b91eae9c873b258a13b6a57443c8) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - add auto injection for jsx translation

### Patch Changes

- Updated dependencies [[`5b85ccd`](https://github.com/generaltranslation/gt/commit/5b85ccd80b93b91eae9c873b258a13b6a57443c8)]:
  - generaltranslation@8.2.2

## 1.2.1

### Patch Changes

- [#1161](https://github.com/generaltranslation/gt/pull/1161) [`eca3d8d`](https://github.com/generaltranslation/gt/commit/eca3d8d8298969258bb4ab576b698c48cfbc318f) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Update logo blocks in READMEs

- Updated dependencies [[`eca3d8d`](https://github.com/generaltranslation/gt/commit/eca3d8d8298969258bb4ab576b698c48cfbc318f)]:
  - generaltranslation@8.2.1

## 1.2.0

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

## 1.1.36

### Patch Changes

- [#1147](https://github.com/generaltranslation/gt/pull/1147) [`d7d9b99`](https://github.com/generaltranslation/gt/commit/d7d9b9952f3a96dde2b89f206d47c491d503727f) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - chore: add support for multiple format types

- Updated dependencies [[`d7d9b99`](https://github.com/generaltranslation/gt/commit/d7d9b9952f3a96dde2b89f206d47c491d503727f)]:
  - generaltranslation@8.1.23

## 1.1.35

### Patch Changes

- Updated dependencies [[`16521f8`](https://github.com/generaltranslation/gt/commit/16521f83be814ca75be7956b00fc644e60f72e8e)]:
  - generaltranslation@8.1.22

## 1.1.34

### Patch Changes

- [#1141](https://github.com/generaltranslation/gt/pull/1141) [`4820643`](https://github.com/generaltranslation/gt/commit/4820643665d5aecacc34c52707c0c81bf4da18ca) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: auto derive for the t() function

## 1.1.33

### Patch Changes

- Updated dependencies [[`d688831`](https://github.com/generaltranslation/gt/commit/d688831d124f9719357100a93e5a7c37729e751e), [`46e089c`](https://github.com/generaltranslation/gt/commit/46e089c63725acc2c478a4c1965bebd6f2d2cc0e)]:
  - generaltranslation@8.1.21

## 1.1.32

### Patch Changes

- [#1125](https://github.com/generaltranslation/gt/pull/1125) [`c3f8a78`](https://github.com/generaltranslation/gt/commit/c3f8a782f692fd69998a44b8116a3adfab6ea7c8) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Fix logo URLs in README files (updated to `/brand/gt-logo-*.svg`)

- Updated dependencies [[`c3f8a78`](https://github.com/generaltranslation/gt/commit/c3f8a782f692fd69998a44b8116a3adfab6ea7c8)]:
  - generaltranslation@8.1.20

## 1.1.31

### Patch Changes

- [#1129](https://github.com/generaltranslation/gt/pull/1129) [`aabe764`](https://github.com/generaltranslation/gt/commit/aabe76422bfbba80ed3453667f82f01b1a195281) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: derivation support for the t macro

- Updated dependencies [[`aabe764`](https://github.com/generaltranslation/gt/commit/aabe76422bfbba80ed3453667f82f01b1a195281)]:
  - generaltranslation@8.1.19

## 1.1.30

### Patch Changes

- Updated dependencies [[`6d516a7`](https://github.com/generaltranslation/gt/commit/6d516a784f1192f7758689fcf4557e8a19de740a)]:
  - generaltranslation@8.1.18

## 1.1.29

### Patch Changes

- [#1118](https://github.com/generaltranslation/gt/pull/1118) [`de6a2d1`](https://github.com/generaltranslation/gt/commit/de6a2d1caa150383c70844b3ee6b9b2e66f77769) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add t macro

## 1.1.28

### Patch Changes

- [#1062](https://github.com/generaltranslation/gt/pull/1062) [`2274e23`](https://github.com/generaltranslation/gt/commit/2274e23d448c8a96d661d30e5c7fc737814c1fb0) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - refactor: rename static to derive, and deprecate static

- Updated dependencies [[`2274e23`](https://github.com/generaltranslation/gt/commit/2274e23d448c8a96d661d30e5c7fc737814c1fb0)]:
  - generaltranslation@8.1.17

## 1.1.27

### Patch Changes

- Updated dependencies [[`e364093`](https://github.com/generaltranslation/gt/commit/e3640931cf0ca2df08dcadbae30b1668e14a3ed8)]:
  - generaltranslation@8.1.16

## 1.1.26

### Patch Changes

- Updated dependencies [[`1793010`](https://github.com/generaltranslation/gt/commit/1793010ea33ceceba307832195433ff3b7f1143e)]:
  - generaltranslation@8.1.15

## 1.1.25

### Patch Changes

- [#1076](https://github.com/generaltranslation/gt/pull/1076) [`19ae4eb`](https://github.com/generaltranslation/gt/commit/19ae4eb0baf7e6f15d19f9fad384621d38d73d57) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Apply style guide to error messages and warnings: remove "Please", simplify verbose phrasing, fix `in-line` → `inline`.

- Updated dependencies [[`dad7824`](https://github.com/generaltranslation/gt/commit/dad78246d164b201d4fc14c89213cc04f21c8b76)]:
  - generaltranslation@8.1.14

## 1.1.24

### Patch Changes

- [#1069](https://github.com/generaltranslation/gt/pull/1069) [`ff38c7c`](https://github.com/generaltranslation/gt/commit/ff38c7c72886882ddb8851fc8173e1ba863d0078) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add new gt package

## 1.1.23

### Patch Changes

- [#1068](https://github.com/generaltranslation/gt/pull/1068) [`94b95ef`](https://github.com/generaltranslation/gt/commit/94b95ef662b81dac51416ecc64f3318339171f0b) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: runtime calculation for the injection of 'data-' attribute in jsx

## 1.1.22

### Patch Changes

- Updated dependencies [[`21b3304`](https://github.com/generaltranslation/gt/commit/21b33040774f9638fdf7edcfcf7170246a36fbec)]:
  - generaltranslation@8.1.13

## 1.1.21

### Patch Changes

- Updated dependencies [[`47918b7`](https://github.com/generaltranslation/gt/commit/47918b7a4c38967fe2148d972f0a3c740e0bc25d)]:
  - generaltranslation@8.1.12

## 1.1.20

### Patch Changes

- Updated dependencies [[`7cd02ba`](https://github.com/generaltranslation/gt/commit/7cd02ba200c8645de01527a88f7cf32346e67d12)]:
  - generaltranslation@8.1.11

## 1.1.19

### Patch Changes

- Updated dependencies [[`9e99e94`](https://github.com/generaltranslation/gt/commit/9e99e945cbf9e31990930e3428468f64d7240da5)]:
  - generaltranslation@8.1.10

## 1.1.18

### Patch Changes

- Updated dependencies [[`4a66903`](https://github.com/generaltranslation/gt/commit/4a669031f74a0b20783709752ab7fc0ab40869df)]:
  - generaltranslation@8.1.9

## 1.1.17

### Patch Changes

- Updated dependencies [[`fca3a25`](https://github.com/generaltranslation/gt/commit/fca3a2583eb7f21bc3ef13516351d479f7bef882)]:
  - generaltranslation@8.1.8

## 1.1.16

### Patch Changes

- Updated dependencies [[`eb07e8c`](https://github.com/generaltranslation/gt/commit/eb07e8ce1b610551437b40f96c72ac76d0af7b67)]:
  - generaltranslation@8.1.7

## 1.1.15

### Patch Changes

- Updated dependencies [[`feada39`](https://github.com/generaltranslation/gt/commit/feada3918ad78a1584f07245ac158c2d994a38da)]:
  - generaltranslation@8.1.6

## 1.1.14

### Patch Changes

- [#932](https://github.com/generaltranslation/gt/pull/932) [`dcdd751`](https://github.com/generaltranslation/gt/commit/dcdd7516edfe2e51ed633c79bc2045fb14fd938b) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: compiler cli deps when installed at the same time caused an bug in npm with the esbuild version

## 1.1.13

### Patch Changes

- Updated dependencies [[`1e7e52f`](https://github.com/generaltranslation/gt/commit/1e7e52f3a77835887ff187ffeb99d6e3dc2a9e6c)]:
  - generaltranslation@8.1.5

## 1.1.12

### Patch Changes

- [#806](https://github.com/generaltranslation/gt/pull/806) [`d59dd40`](https://github.com/generaltranslation/gt/commit/d59dd40e7b042e2bb4e718f17f3b2e764165151f) Thanks [@archie-mckenzie](https://github.com/archie-mckenzie)! - feat: declareStatic()

- Updated dependencies [[`d59dd40`](https://github.com/generaltranslation/gt/commit/d59dd40e7b042e2bb4e718f17f3b2e764165151f)]:
  - generaltranslation@8.1.4

## 1.1.11

### Patch Changes

- Updated dependencies [[`e113d8d`](https://github.com/generaltranslation/gt/commit/e113d8d8fb5e37f45a4aa77544e8f4666519bfe8)]:
  - generaltranslation@8.1.3

## 1.1.10

### Patch Changes

- Updated dependencies [[`3dc7b64`](https://github.com/generaltranslation/gt/commit/3dc7b6460cd05ddcb656a247602f4f50b06312fd)]:
  - generaltranslation@8.1.2

## 1.1.9

### Patch Changes

- [#859](https://github.com/generaltranslation/gt/pull/859) [`b585745`](https://github.com/generaltranslation/gt/commit/b585745b64e005a977b837cd1f59be6d61c681ab) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - chore: max char compatibility

- Updated dependencies [[`37bac4c`](https://github.com/generaltranslation/gt/commit/37bac4ce11689a2f729efbcb2e052205447a7f71)]:
  - generaltranslation@8.1.1

## 1.1.8

### Patch Changes

- Updated dependencies [[`3e8ceb4`](https://github.com/generaltranslation/gt/commit/3e8ceb4526530d38eae469b05e8bf273d5ca05ac)]:
  - generaltranslation@8.1.0

## 1.1.7

### Patch Changes

- Updated dependencies [[`997a5df`](https://github.com/generaltranslation/gt/commit/997a5df6ac355b49a77e768935f9017af689de21)]:
  - generaltranslation@8.0.6

## 1.1.6

### Patch Changes

- Updated dependencies [[`30a04f9`](https://github.com/generaltranslation/gt/commit/30a04f955c64013daf2a32480fb33b3d4e08d678)]:
  - generaltranslation@8.0.5

## 1.1.5

### Patch Changes

- [#816](https://github.com/generaltranslation/gt/pull/816) [`e42a442`](https://github.com/generaltranslation/gt/commit/e42a44280442e588b82b3fe1aff52f1e53aa8605) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add gt-i18n, a pure js library for translation

- Updated dependencies [[`e42a442`](https://github.com/generaltranslation/gt/commit/e42a44280442e588b82b3fe1aff52f1e53aa8605)]:
  - generaltranslation@8.0.4

## 1.1.4

### Patch Changes

- Updated dependencies [[`afbd29a`](https://github.com/generaltranslation/gt/commit/afbd29a34b051c76fce387269c4eb4a2e00a5831)]:
  - generaltranslation@8.0.3

## 1.1.3

### Patch Changes

- Updated dependencies [[`e7d25b0`](https://github.com/generaltranslation/gt/commit/e7d25b06a3e1d7ca404d64257570b88e7b0d1915)]:
  - generaltranslation@8.0.2

## 1.1.2

### Patch Changes

- [#803](https://github.com/generaltranslation/gt/pull/803) [`b0715ff`](https://github.com/generaltranslation/gt/commit/b0715ffd91c119c4546790f03f1cfcafcae00c3f) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: repository field

## 1.1.1

### Patch Changes

- Updated dependencies [[`f98c504`](https://github.com/generaltranslation/gt/commit/f98c504f1e025024b3e1e5e16a0271e86ed095fa)]:
  - generaltranslation@8.0.1

## 1.1.0

### Minor Changes

- [#788](https://github.com/generaltranslation/gt/pull/788) [`99e4648`](https://github.com/generaltranslation/gt/commit/99e46486ae2046c689e0045372d63c4eb3dc5d48) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - More information: https://https://generaltranslation.com/en-US/blog/gt-next_v6_8_0

  feat: static component

### Patch Changes

- Updated dependencies [[`fee5d4a`](https://github.com/generaltranslation/gt/commit/fee5d4a3d0fd20e0928eebb83201a87289265719)]:
  - generaltranslation@8.0.0

## 1.0.9

### Patch Changes

- Updated dependencies [[`3da05a1`](https://github.com/generaltranslation/gt/commit/3da05a12a37a62ace3c7e321aa2fed5a4af52ad9)]:
  - generaltranslation@7.9.1

## 1.0.8

### Patch Changes

- Updated dependencies [[`93881f1`](https://github.com/generaltranslation/gt/commit/93881f159455a9bbc13d14e7fec9befa60998ba3)]:
  - generaltranslation@7.9.0

## 1.0.7

### Patch Changes

- Updated dependencies [[`7434c15`](https://github.com/generaltranslation/gt/commit/7434c1503c2a62bdb90d4058f903a56331276365)]:
  - generaltranslation@7.8.0

## 1.0.6

### Patch Changes

- Updated dependencies [[`7ba2e84`](https://github.com/generaltranslation/gt/commit/7ba2e8412b608aa3415f4865dc26adbbd3daa236)]:
  - generaltranslation@7.7.3

## 1.0.5

### Patch Changes

- Updated dependencies [[`20ec920`](https://github.com/generaltranslation/gt/commit/20ec920ecf3fb04e464f281400429c68f3c1a701)]:
  - generaltranslation@7.7.2

## 1.0.4

### Patch Changes

- Updated dependencies [[`7114780`](https://github.com/generaltranslation/gt/commit/71147803bf3e4cf21556ffb9b5f77756e283a32a)]:
  - generaltranslation@7.7.1

## 1.0.3

### Patch Changes

- Updated dependencies [[`5208937`](https://github.com/generaltranslation/gt/commit/520893719480b40774ccd749fe73727cf490f46c)]:
  - generaltranslation@7.7.0

## 1.0.2

### Patch Changes

- Updated dependencies [[`ed93e41`](https://github.com/generaltranslation/gt/commit/ed93e419e9547e6f2353d99f896702016f8ba751)]:
  - generaltranslation@7.6.5

## 1.0.1

### Patch Changes

- [#723](https://github.com/generaltranslation/gt/pull/723) [`3cb2e06`](https://github.com/generaltranslation/gt/commit/3cb2e06490820d6a27d2dc3e749044a81c48a07a) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: release

## 1.0.0

### Major Changes

- [#575](https://github.com/generaltranslation/gt/pull/575) [`fa9c8d6`](https://github.com/generaltranslation/gt/commit/fa9c8d695ca8d17d03c79dee524f47f25ea63728) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: babel compiler
