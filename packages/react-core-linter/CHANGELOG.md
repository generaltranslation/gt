# @generaltranslation/react-core-linter

## 12.0.0

### Major Changes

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

### Minor Changes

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

- [#3104](https://github.com/generaltranslation/gt/pull/3104) [`4a4929b`](https://github.com/generaltranslation/gt/commit/4a4929bc30047a16e125312c218f772ae999747f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `translation-function-placement` is now on for `gt-react`, `gt-react-native` and `gt-next` as well as `gt-tanstack-start`. With the `recommended` config, code that passed before can now report an error:

  - `getGT()`, `getMessages()` and `getLocale()` imported from `gt-react` or `gt-react-native` are checked like the ones from `gt-tanstack-start`: an error in a component or a hook, which names the hook to use, and at module scope. `getLocale()` from `gt-react-native` is checked only when it visibly has no store key: with one it reads what is saved under the key. The getters of `gt-next`, from `gt-next/server` and `gt-next/compat/server`, are checked at module scope only.
  - In an async component of any other package, which can call no hook, the error names the hook to call in a component that it renders.
  - An event handler is allowed. So is the callback of any hook other than React's own that run it during render or as an effect (`useMemo()`, `useState()`, `useReducer()`, `useEffect()`, `useLayoutEffect()`, `useInsertionEffect()`, `useImperativeHandle()`, `useSyncExternalStore()`): `useCallback()`, `useActionState()` and a hook of your own can keep it for an event. Before, the callback of every hook but `useCallback()` counted as part of the component.
  - The reducer of `useOptimistic()`, the callback of an array method such as `map()` or of `Children.map()`, and a render prop now count as part of the render or the module around them. A render prop is a function that is a child in JSX, or one in an attribute that returns JSX; it is reported wherever its element is made, since it runs when the element is shown.

- [#2569](https://github.com/generaltranslation/gt/pull/2569) [`899526b`](https://github.com/generaltranslation/gt/commit/899526ba9e6b506b3f06240c8c331d6f4a479fe5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add the `static-branch` rule, enabled in the recommended config. It reports a `plural`, `ordinal`, or `select` branch that is not static text or `part`...``: a plain template literal with values renders them as text, so the message never matches a translation, and a branch read from a variable cannot be extracted. Its editor suggestion wraps the template in `part` and adds the import.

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

- [#2590](https://github.com/generaltranslation/gt/pull/2590) [`cf7029c`](https://github.com/generaltranslation/gt/commit/cf7029cd9159768261517eea9d5a708640d383b8) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Rules accept each configured library's `/compat` entry, such as `gt-tanstack-start/compat` and `gt-next/compat/server`, as the same library. `translation-function-placement` now checks `getTranslations()` from `gt-tanstack-start/compat`, and its hint names where to import the hook from, such as `useTranslations() from 'gt-tanstack-start/compat'`.

- [#3235](https://github.com/generaltranslation/gt/pull/3235) [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Support ESLint 10. ESLint 8 and 9 remain supported.

- [#2528](https://github.com/generaltranslation/gt/pull/2528) [`30c5018`](https://github.com/generaltranslation/gt/commit/30c50184dac69a774822356af5418b6eb8d5b706) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add the `translation-function-placement` rule, on in the recommended config. It reports `getGT()`, `getMessages()` and `getLocale()` from `gt-tanstack-start`, and `getTranslations()` from `gt-tanstack-start/compat`, called at module scope, where a server reuses the first request's locale for every later request, or in a component or hook, which should use `useGT()` and the other hooks instead. The other rules now also check imports from `gt-tanstack-start`.

### Patch Changes

- [#3105](https://github.com/generaltranslation/gt/pull/3105) [`6482d96`](https://github.com/generaltranslation/gt/commit/6482d96c2911ccc3764ea3139eca278b34a5fe7a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The READMEs say which function to use where: `<T>`, `useGT()` and `useMessages()` in components; `await getGT()` and `await getMessages()` outside them; `onLocaleChange()` for text that was already produced; `msg()` at module level; `t` and `m` from `gt-react/spa` in an app that reloads the page to change locale; and `mSource()` for source text on purpose. They explain the condition store that `initializeGT()` creates and `<GTProvider>` follows, and how to run the linter in oxlint.

- [#2544](https://github.com/generaltranslation/gt/pull/2544) [`726168a`](https://github.com/generaltranslation/gt/commit/726168a36d149b60dccb3c84d59cda64c8413460) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Move the ICU string parser to `@generaltranslation/icu/parser`. The root entry no longer exports `parse`, `formatMessage`, `printAST`, the syntax-tree types, `TYPE`, or `SKELETON_TYPE`; import them from `@generaltranslation/icu/parser` instead, where `formatMessage` is named `formatIcu`. `formatIcu` parses to a message tree and formats it exactly like `formatMessageTree`, with the same types. This changes how plain values render in ICU strings, including through the string API built on it: they format like a template literal, so `true` is `'true'`, `false` is `'false'`, and bigints and Dates in a plain `{value}` are text (`null` and `undefined` stay empty). Previously intl-messageformat's rules kept `true`, bigints and Dates as parts, which the string API joined with commas, as in `'before ,true, after'`.

  The root entry now ships without the parser and works with message trees, a compact JSON form of a message where text is a string, `#` is `0`, and each placeholder is a tuple such as `['count', 'plural', { one: [0, ' file'], other: [0, ' files'] }]`. It adds `formatMessageTree` for formatting them (plain values, Dates included, format as text, like a template literal, so the result is typed `string` unless a value is rich, such as a React element or a tag formatter's result), and `validateMessageTree` and `isMessageTree` for checking untrusted trees against the `MessageTree` type. The new `@generaltranslation/icu/internal` entry, shared by General Translation packages and not a public API, holds `templateToMessage` for building canonical trees from template parts (template text is always literal, including `#`; a `pound` hole is the plural count) and `findConflictingFormat` for finding a variable with two formats ICU spells the same way, which a translation cannot tell apart. The new `@generaltranslation/icu/convert` entry converts ICU strings to message trees with `icuToMessageTree` and prints trees as ICU with `messageTreeToIcu`; printing writes Intl options as an ICU skeleton such as `::currency/USD` (or the named `percent` style) that `icuToMessageTree` reads back as the same format, so every ICU string it reads prints back, leaves out tree-only options with no ICU spelling (such as `timeZone`), and `icuToMessageTree(icu, { source })` restores those from the tree the string was printed from.

- [#2913](https://github.com/generaltranslation/gt/pull/2913) [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The `static-jsx` fix keeps the braces when it rewrites the value of an attribute: `one={label}` becomes `one={<Var>{label}</Var>}`, not `one=<Var>{label}</Var>`, which `gt` read as an empty branch.

- [#2839](https://github.com/generaltranslation/gt/pull/2839) [`7d49a34`](https://github.com/generaltranslation/gt/commit/7d49a344ba71f5a3e58db4b1e2bc93342a0f850d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The function returned by `useGT()` and `getGT()` is now named `t` throughout GT: `const t = useGT()`. Messages that named it `gt` say `t` instead: the `static-string` lint rule, the CLI's extraction warnings and the setup instructions it writes for AI agents, gt-i18n's tagged-template errors, and the Vue extractor's dynamic-content error. Nothing changes at runtime, and existing code that names it `gt` keeps working.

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

- [#3199](https://github.com/generaltranslation/gt/pull/3199) [`1754055`](https://github.com/generaltranslation/gt/commit/17540550bcc88a0c8fd563085ca35350da8728c0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - From `main` (@generaltranslation/react-core-linter 0.1.16): `static-jsx` no longer reports JSX comments (`{/* ... */}`) or empty braces (`{}`) inside `<T>` as dynamic content ([#3020](https://github.com/generaltranslation/gt/issues/3020)).
- Updated dependencies [[`346b23e`](https://github.com/generaltranslation/gt/commit/346b23eedf321946521c98a9e8e4c0eab50a0b27), [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07), [`568b308`](https://github.com/generaltranslation/gt/commit/568b3082c06eabf60565a865bbaf1a43c86f493e), [`8525f79`](https://github.com/generaltranslation/gt/commit/8525f79a1cced1f57ab7a1e6e383d56a9f1f96df), [`0a1d1aa`](https://github.com/generaltranslation/gt/commit/0a1d1aa169049e6e5a5f08a7fd9ce6476df239b4), [`8de189a`](https://github.com/generaltranslation/gt/commit/8de189a8b4f4cc54af63fb412ef26b39deb389d7), [`96f428a`](https://github.com/generaltranslation/gt/commit/96f428a194a915560cef68d1d25169e061e87372), [`22b6915`](https://github.com/generaltranslation/gt/commit/22b6915da8334ed93e0c53d5ebc5b11906de33df), [`be8f9b0`](https://github.com/generaltranslation/gt/commit/be8f9b053c2c41248d59ce0057d6549c0345c104), [`8954422`](https://github.com/generaltranslation/gt/commit/8954422d08e79e40fa71856c2d8b6f75375c85c6), [`f3ed76d`](https://github.com/generaltranslation/gt/commit/f3ed76d6ea74c1f17f00d18076d8987de9801270), [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`2c3f4f6`](https://github.com/generaltranslation/gt/commit/2c3f4f63d93b5427ee39c007f12add558597ffd5), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`63b6748`](https://github.com/generaltranslation/gt/commit/63b6748a6031e2189db539af6600fae2443f98f9), [`ea429a2`](https://github.com/generaltranslation/gt/commit/ea429a2735d3bc7364db9254b8efc4bd1f2cf1c5), [`8f82244`](https://github.com/generaltranslation/gt/commit/8f822443ec1e91fa3fddde0e9ddca92178a13ecf), [`da7213c`](https://github.com/generaltranslation/gt/commit/da7213ce0275762885384baff6074a77c1cb8d5d), [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b), [`4b6ea22`](https://github.com/generaltranslation/gt/commit/4b6ea2280aa54d1b9008c71eed664ab1bcead635), [`da7af80`](https://github.com/generaltranslation/gt/commit/da7af805d46b3f7085b1dd3c3f1fd1783db4df3c), [`fa6bee9`](https://github.com/generaltranslation/gt/commit/fa6bee9f4b5015e4f6d354b8edfb84d6f4ec1006), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`fcf06f1`](https://github.com/generaltranslation/gt/commit/fcf06f1fa1ca79e5e28b464fa1824dee124b701d), [`e43db74`](https://github.com/generaltranslation/gt/commit/e43db745b64eb982709ac7a72ca8199e53a9211f), [`3a8cb11`](https://github.com/generaltranslation/gt/commit/3a8cb11ae99ae5d1e4deed499e5c556aecf7461b), [`2c3f4f6`](https://github.com/generaltranslation/gt/commit/2c3f4f63d93b5427ee39c007f12add558597ffd5), [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf), [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67), [`bb107a8`](https://github.com/generaltranslation/gt/commit/bb107a80392a877076b96baed72cb14184b39a54), [`90042b1`](https://github.com/generaltranslation/gt/commit/90042b1fd35a046fe144d31f4f526682a51a3470), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`3832c15`](https://github.com/generaltranslation/gt/commit/3832c1538258281f066cc35a1851f897525d80a5), [`da7213c`](https://github.com/generaltranslation/gt/commit/da7213ce0275762885384baff6074a77c1cb8d5d), [`cdee423`](https://github.com/generaltranslation/gt/commit/cdee4235e61fa8e4ca35ab8ee002a634a2a30b9e), [`6440bd1`](https://github.com/generaltranslation/gt/commit/6440bd10bada166a09960c515615009b4705bc21), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`cc73381`](https://github.com/generaltranslation/gt/commit/cc73381cc669133956a183e776a14d4beaaa3920), [`3c013b5`](https://github.com/generaltranslation/gt/commit/3c013b5bb8f572a4014df12bd78dba243b24099b), [`726168a`](https://github.com/generaltranslation/gt/commit/726168a36d149b60dccb3c84d59cda64c8413460), [`67eeb1d`](https://github.com/generaltranslation/gt/commit/67eeb1d720d272e5b138d1c45f815ce24f8e1f45), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279), [`5cb51b4`](https://github.com/generaltranslation/gt/commit/5cb51b453238dae971e85b5437ab63902fffddf6), [`c0f8d3d`](https://github.com/generaltranslation/gt/commit/c0f8d3db3f41915ab1cf677537fe2776f9cbaf84), [`b078069`](https://github.com/generaltranslation/gt/commit/b0780694a444ac3c8a08b91ad7753758c3e79e05), [`a191c9a`](https://github.com/generaltranslation/gt/commit/a191c9a9793f4f402b23bc3be4920af8c734f6d1), [`ada6894`](https://github.com/generaltranslation/gt/commit/ada6894744c2c8b32bb2866bc2cf80aaca035626), [`886232a`](https://github.com/generaltranslation/gt/commit/886232a680c8d384ff4c293743080e3c31c996aa), [`fe4122c`](https://github.com/generaltranslation/gt/commit/fe4122c428c7e279ba5efd3e27b1cc0d521693ca), [`b6ff9c3`](https://github.com/generaltranslation/gt/commit/b6ff9c341902333f14652b3964e7af42e3b21d93), [`b05e6d7`](https://github.com/generaltranslation/gt/commit/b05e6d7133ad445d1a484fe8fe7557d67cdb7d49), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279), [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67), [`7d841de`](https://github.com/generaltranslation/gt/commit/7d841de0fa7887c536ebcabad1142316aa35a0e7), [`85454c2`](https://github.com/generaltranslation/gt/commit/85454c2fdd6cf64da718bbd0a340df729410dc23), [`c8e2b0b`](https://github.com/generaltranslation/gt/commit/c8e2b0baecfcbd450eaa4930af9c1f41c4173d52), [`d666481`](https://github.com/generaltranslation/gt/commit/d666481034f5b2a359293bf03ff5a82e62fda904), [`5854cdd`](https://github.com/generaltranslation/gt/commit/5854cdd5cbf22c919d6b6486cd44e2ed6c158130), [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f), [`9c0ad37`](https://github.com/generaltranslation/gt/commit/9c0ad378c2d91a285b89aa975ef7328357430964), [`1a5e9ae`](https://github.com/generaltranslation/gt/commit/1a5e9ae91f560ed2507cdbcf12a7c639fda4568f), [`e29f6f9`](https://github.com/generaltranslation/gt/commit/e29f6f991145fb02691ecdd98514844f131e212c), [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07), [`20222d5`](https://github.com/generaltranslation/gt/commit/20222d5ca9e6f5a196fa17a1cdd9cb1e5264d808), [`1a8e58d`](https://github.com/generaltranslation/gt/commit/1a8e58d5dbbe130294ef9f3facfe06748fd0b68e), [`002f579`](https://github.com/generaltranslation/gt/commit/002f579af9bdd0585d27a7aaa43eb0a72d253843), [`d933cfb`](https://github.com/generaltranslation/gt/commit/d933cfb58cdd949f6cee0ac7f47317b627610209), [`a8cafdf`](https://github.com/generaltranslation/gt/commit/a8cafdf44d53fb67eb071b044196977f74657146), [`1754055`](https://github.com/generaltranslation/gt/commit/17540550bcc88a0c8fd563085ca35350da8728c0), [`cf23e00`](https://github.com/generaltranslation/gt/commit/cf23e0084160dbe3a98f0f7dc91b0224b8a5dc08), [`040ea63`](https://github.com/generaltranslation/gt/commit/040ea63fbf42e33e5a51611af8aa32b2bc4f025c), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279)]:
  - generaltranslation@12.0.0

## 12.0.0-samsara.23

### Patch Changes

- generaltranslation@12.0.0-samsara.23

## 12.0.0-samsara.22

### Patch Changes

- Updated dependencies [20222d5]
  - generaltranslation@12.0.0-samsara.22

## 12.0.0-samsara.21

### Patch Changes

- generaltranslation@12.0.0-samsara.21

## 12.0.0-samsara.20

### Patch Changes

- generaltranslation@12.0.0-samsara.20

## 12.0.0-samsara.19

### Patch Changes

- Updated dependencies [be8f9b0]
- Updated dependencies [d666481]
  - generaltranslation@12.0.0-samsara.19

## 12.0.0-samsara.18

### Patch Changes

- Updated dependencies [8525f79]
  - generaltranslation@12.0.0-samsara.18

## 12.0.0-samsara.17

### Major Changes

- d933cfb: Every General Translation package now releases under one shared version number, starting at 12.0.0. A package whose number jumps, such as `gt` from 3 to 12, has no extra changes because of the jump.

### Minor Changes

- 4a4929b: `translation-function-placement` is now on for `gt-react`, `gt-react-native` and `gt-next` as well as `gt-tanstack-start`. With the `recommended` config, code that passed before can now report an error:

  - `getGT()`, `getMessages()` and `getLocale()` imported from `gt-react` or `gt-react-native` are checked like the ones from `gt-tanstack-start`: an error in a component or a hook, which names the hook to use, and at module scope. `getLocale()` from `gt-react-native` is checked only when it visibly has no store key: with one it reads what is saved under the key. The getters of `gt-next`, from `gt-next/server` and `gt-next/compat/server`, are checked at module scope only.
  - In an async component of any other package, which can call no hook, the error names the hook to call in a component that it renders.
  - An event handler is allowed. So is the callback of any hook other than React's own that run it during render or as an effect (`useMemo()`, `useState()`, `useReducer()`, `useEffect()`, `useLayoutEffect()`, `useInsertionEffect()`, `useImperativeHandle()`, `useSyncExternalStore()`): `useCallback()`, `useActionState()` and a hook of your own can keep it for an event. Before, the callback of every hook but `useCallback()` counted as part of the component.
  - The reducer of `useOptimistic()`, the callback of an array method such as `map()` or of `Children.map()`, and a render prop now count as part of the render or the module around them. A render prop is a function that is a child in JSX, or one in an attribute that returns JSX; it is reported wherever its element is made, since it runs when the element is shown.

- 03cd970: Support ESLint 10. ESLint 8 and 9 remain supported.

### Patch Changes

- 6482d96: The READMEs say which function to use where: `<T>`, `useGT()` and `useMessages()` in components; `await getGT()` and `await getMessages()` outside them; `onLocaleChange()` for text that was already produced; `msg()` at module level; `t` and `m` from `gt-react/spa` in an app that reloads the page to change locale; and `mSource()` for source text on purpose. They explain the condition store that `initializeGT()` creates and `<GTProvider>` follows, and how to run the linter in oxlint.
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

- 1754055: From `main` (@generaltranslation/react-core-linter 0.1.16): `static-jsx` no longer reports JSX comments (`{/* ... */}`) or empty braces (`{}`) inside `<T>` as dynamic content (#3020).
- Updated dependencies [03cd970]
- Updated dependencies [568b308]
- Updated dependencies [0a1d1aa]
- Updated dependencies [8de189a]
- Updated dependencies [67eeb1d]
- Updated dependencies [b6ff9c3]
- Updated dependencies [5854cdd]
- Updated dependencies [9c0ad37]
- Updated dependencies [03cd970]
- Updated dependencies [d933cfb]
- Updated dependencies [a8cafdf]
- Updated dependencies [1754055]
  - generaltranslation@12.0.0-samsara.17

## 1.0.0-samsara.15

### Patch Changes

- Updated dependencies [8954422]
  - generaltranslation@10.0.0-samsara.14

## 1.0.0-samsara.14

### Patch Changes

- generaltranslation@10.0.0-samsara.13

## 1.0.0-samsara.13

### Major Changes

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

- 5b1c74c: The `static-jsx` fix keeps the braces when it rewrites the value of an attribute: `one={label}` becomes `one={<Var>{label}</Var>}`, not `one=<Var>{label}</Var>`, which `gt` read as an empty branch.
- Updated dependencies [8f82244]
- Updated dependencies [da7213c]
- Updated dependencies [fa6bee9]
- Updated dependencies [fcf06f1]
- Updated dependencies [e43db74]
- Updated dependencies [3a8cb11]
- Updated dependencies [a43f5a2]
- Updated dependencies [90042b1]
- Updated dependencies [da7213c]
- Updated dependencies [5b1c74c]
- Updated dependencies [fe4122c]
- Updated dependencies [b05e6d7]
- Updated dependencies [5b1c74c]
- Updated dependencies [a43f5a2]
- Updated dependencies [85454c2]
- Updated dependencies [1a8e58d]
- Updated dependencies [5b1c74c]
  - generaltranslation@10.0.0-samsara.12

## 0.2.0-samsara.12

### Minor Changes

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

- Updated dependencies [7d841de]
- Updated dependencies [c8e2b0b]
  - generaltranslation@10.0.0-samsara.11

## 0.2.0-samsara.11

### Minor Changes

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

### Patch Changes

- 7d49a34: The function returned by `useGT()` and `getGT()` is now named `t` throughout GT: `const t = useGT()`. Messages that named it `gt` say `t` instead: the `static-string` lint rule, the CLI's extraction warnings and the setup instructions it writes for AI agents, gt-i18n's tagged-template errors, and the Vue extractor's dynamic-content error. Nothing changes at runtime, and existing code that names it `gt` keeps working.
- Updated dependencies [2c3f4f6]
- Updated dependencies [2c3f4f6]
- Updated dependencies [cdee423]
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
  - @generaltranslation/icu@1.0.0-samsara.8

## 0.2.0-samsara.10

### Minor Changes

- cf7029c: Rules accept each configured library's `/compat` entry, such as `gt-tanstack-start/compat` and `gt-next/compat/server`, as the same library. `translation-function-placement` now checks `getTranslations()` from `gt-tanstack-start/compat`, and its hint names where to import the hook from, such as `useTranslations() from 'gt-tanstack-start/compat'`.

### Patch Changes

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
- Updated dependencies [3832c15]
- Updated dependencies [06ccdfd]
- Updated dependencies [a191c9a]
- Updated dependencies [2d7f9bd]
- Updated dependencies [1a5e9ae]
- Updated dependencies [e29f6f9]
  - generaltranslation@10.0.0-samsara.9
  - @generaltranslation/icu@0.2.0-samsara.7

## 0.2.0-samsara.9

### Patch Changes

- Updated dependencies [fe7b0cc]
- Updated dependencies [2a5fe85]
- Updated dependencies [2a5fe85]
  - @generaltranslation/icu@0.2.0-samsara.6
  - generaltranslation@10.0.0-samsara.8

## 0.2.0-samsara.8

### Patch Changes

- Updated dependencies [b1b9d26]
- Updated dependencies [27c26cd]
  - @generaltranslation/icu@0.2.0-samsara.5
  - generaltranslation@10.0.0-samsara.7

## 0.2.0-samsara.7

### Patch Changes

- Updated dependencies [6440bd1]
- Updated dependencies [930e443]
- Updated dependencies [8dde4bb]
- Updated dependencies [84d0104]
- Updated dependencies [ada6894]
  - generaltranslation@10.0.0-samsara.6
  - @generaltranslation/icu@0.2.0-samsara.4

## 0.2.0-samsara.6

### Patch Changes

- Updated dependencies [886232a]
  - generaltranslation@10.0.0-samsara.5

## 0.2.0-samsara.5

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
  - generaltranslation@10.0.0-samsara.4

## 0.2.0-samsara.4

### Patch Changes

- Updated dependencies [cf23e00]
  - generaltranslation@10.0.0-samsara.3

## 0.2.0-samsara.3

### Patch Changes

- Updated dependencies [b2aaf5e]
  - @generaltranslation/icu@0.2.0-samsara.2
  - generaltranslation@10.0.0-samsara.2

## 0.2.0-samsara.2

### Minor Changes

- 899526b: Add the `unstable-static-branch` rule, enabled in the recommended config. It reports a `plural`, `selectordinal`, or `select` branch from an `/unstable` entry that is not static text or `part`...``: a plain template literal with values renders them as text, so the message never matches a translation, and a branch read from a variable cannot be extracted. Its editor suggestion wraps the template in `part` and adds the import.

### Patch Changes

- 726168a: Move the ICU string parser to `@generaltranslation/icu/parser`. The root entry no longer exports `parse`, `formatMessage`, `printAST`, the syntax-tree types, `TYPE`, or `SKELETON_TYPE`; import them from `@generaltranslation/icu/parser` instead. `formatMessage` now parses to a message tree and formats it exactly like `formatMessageTree`, with the same types. This changes how plain values render in ICU strings, including through `formatMessage` in `@generaltranslation/format` and `generaltranslation` and the string API built on them: they format like a template literal, so `true` is `'true'`, `false` is `'false'`, and bigints and Dates in a plain `{value}` are text (`null` and `undefined` stay empty). Previously intl-messageformat's rules kept `true`, bigints and Dates as parts, which the string API joined with commas, as in `'before ,true, after'`.

  The root entry now ships without the parser and works with message trees, a compact JSON form of a message where text is a string, `#` is `0`, and each placeholder is a tuple such as `['count', 'plural', { one: [0, ' file'], other: [0, ' files'] }]`. It adds `formatMessageTree` for formatting them (plain values, Dates included, format as text, like a template literal, so the result is typed `string` unless a value is rich, such as a React element or a tag formatter's result), and `validateMessageTree` and `isMessageTree` for checking untrusted trees against the `MessageTree` type. The new `@generaltranslation/icu/internal` entry, shared by General Translation packages and not a public API, holds `buildMessageTree` for building canonical trees from template parts (template text is always literal, including `#`; a `pound` hole is the plural count) and `findConflictingFormat` for finding a variable with two formats ICU spells the same way, which a translation cannot tell apart. The new `@generaltranslation/icu/convert` entry converts ICU strings to message trees with `icuToMessageTree` and prints trees as ICU with `messageTreeToIcu`; printing writes Intl options as an ICU skeleton such as `::currency/USD` (or the named `percent` style) that `icuToMessageTree` reads back as the same format, so every ICU string it reads prints back, leaves out tree-only options with no ICU spelling (such as `timeZone`), and `icuToMessageTree(icu, { source })` restores those from the tree the string was printed from.

- Updated dependencies [22b6915]
- Updated dependencies [f3ed76d]
- Updated dependencies [4b6ea22]
- Updated dependencies [cc73381]
- Updated dependencies [726168a]
- Updated dependencies [040ea63]
  - generaltranslation@10.0.0-samsara.1
  - @generaltranslation/icu@0.2.0-samsara.1

## 0.2.0-samsara.1

### Minor Changes

- 30c5018: Add the `translation-function-placement` rule, on in the recommended config. It reports `getGT()`, `getMessages()`, `getTranslations()`, `getLocale()` and `getEnableI18n()` from `gt-tanstack-start` called at module scope, where a server reuses the first request's locale for every later request, or in a component or hook, which should use `useGT()` and the other hooks instead. The other rules now also check imports from `gt-tanstack-start`.

## 0.1.16

### Patch Changes

- [#3020](https://github.com/generaltranslation/gt/pull/3020) [`02bebe5`](https://github.com/generaltranslation/gt/commit/02bebe5baee1aa9893782019cf1622c3fa3cc0f5) Thanks [@eoinest](https://github.com/eoinest)! - `static-jsx` no longer reports JSX comments (`{/* ... */}`) or empty braces (`{}`) inside `<T>` as dynamic content.

## 0.1.16-samsara.0

### Patch Changes

- Updated dependencies [0604209]
  - @generaltranslation/icu@0.1.3-samsara.0

## 0.1.15-iris.0

### Patch Changes

- 5d8b78a: Migrate the package license from FSL-1.1-ALv2 to MIT.
- Updated dependencies [5d8b78a]
  - @generaltranslation/icu@0.1.2-iris.0

## 0.1.15

### Patch Changes

- [#2074](https://github.com/generaltranslation/gt/pull/2074) [`240a65e`](https://github.com/generaltranslation/gt/commit/240a65e9305a74cdfd4df07537fb4cfae8a2eac8) Thanks [@eoinest](https://github.com/eoinest)! - Migrate the package license from FSL-1.1-ALv2 to MIT.

- Updated dependencies [[`240a65e`](https://github.com/generaltranslation/gt/commit/240a65e9305a74cdfd4df07537fb4cfae8a2eac8)]:
  - @generaltranslation/icu@0.1.2

## 0.1.14

### Patch Changes

- Updated dependencies [[`e55aaa9`](https://github.com/generaltranslation/gt/commit/e55aaa9cfdf6dfe3ab96d0eea927f255b66cd20d)]:
  - @generaltranslation/icu@0.1.1

## 0.1.13

### Patch Changes

- [#1929](https://github.com/generaltranslation/gt/pull/1929) [`f53bb5e`](https://github.com/generaltranslation/gt/commit/f53bb5ea4b4989a2a4ad3aebf464011f01e029ad) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Replace the FormatJS ICU parser and runtime formatter dependencies with the new dependency-free `@generaltranslation/icu` package.

- Updated dependencies [[`f53bb5e`](https://github.com/generaltranslation/gt/commit/f53bb5ea4b4989a2a4ad3aebf464011f01e029ad)]:
  - @generaltranslation/icu@0.1.0

## 0.1.12

### Patch Changes

- [#1873](https://github.com/generaltranslation/gt/pull/1873) [`2e57a08`](https://github.com/generaltranslation/gt/commit/2e57a08a3f8539400f0aef5b90fff25c0a44dce1) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Retrigger package publication after repairing release workspace dependency resolution.

## 0.1.11

### Patch Changes

- [#1866](https://github.com/generaltranslation/gt/pull/1866) [`53e61ab`](https://github.com/generaltranslation/gt/commit/53e61abbb4522631f252bcd268eae9c079dd9967) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Recover the stable releases skipped after the Odysseus version regression and publish the accumulated package changes under new npm versions.

## 0.1.10

### Patch Changes

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`d48604e`](https://github.com/generaltranslation/gt/commit/d48604e2171aa84c76873cacb6eb8d43c2f17546) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Trigger an odysseus prerelease patch for all publishable packages.

## 0.1.10-odysseus.0

### Patch Changes

- [#1508](https://github.com/generaltranslation/gt/pull/1508) [`cc1499d`](https://github.com/generaltranslation/gt/commit/cc1499d12789ffd7ee3c6ca20d2eec734a1c9575) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Trigger an odysseus prerelease patch for all publishable packages.

## 0.1.10

### Patch Changes

- [#1786](https://github.com/generaltranslation/gt/pull/1786) [`6945a98`](https://github.com/generaltranslation/gt/commit/6945a9871ea260dd999dcb2246c48b21134721f6) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add `requiresReview`

## 0.1.9

### Patch Changes

- [#1226](https://github.com/generaltranslation/gt/pull/1226) [`19a0175`](https://github.com/generaltranslation/gt/commit/19a0175101c9478876fd014c749108709559bae0) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - chore: some quality of life improvements for string linting (auto fix, edge case handling)

## 0.1.8

### Patch Changes

- [#1223](https://github.com/generaltranslation/gt/pull/1223) [`7459ab0`](https://github.com/generaltranslation/gt/commit/7459ab0a1038bac3557865cf2fa640422a2c26ad) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: add branch insertion

## 0.1.7

### Patch Changes

- [#1190](https://github.com/generaltranslation/gt/pull/1190) [`828bd73`](https://github.com/generaltranslation/gt/commit/828bd73235e9f3aea234e53b9ca258b7829b1008) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: auto var wrapping

## 0.1.6

### Patch Changes

- [#1161](https://github.com/generaltranslation/gt/pull/1161) [`eca3d8d`](https://github.com/generaltranslation/gt/commit/eca3d8d8298969258bb4ab576b698c48cfbc318f) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Update logo blocks in READMEs

## 0.1.5

### Patch Changes

- [#1125](https://github.com/generaltranslation/gt/pull/1125) [`c3f8a78`](https://github.com/generaltranslation/gt/commit/c3f8a782f692fd69998a44b8116a3adfab6ea7c8) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Fix logo URLs in README files (updated to `/brand/gt-logo-*.svg`)

## 0.1.4

### Patch Changes

- [#1062](https://github.com/generaltranslation/gt/pull/1062) [`2274e23`](https://github.com/generaltranslation/gt/commit/2274e23d448c8a96d661d30e5c7fc737814c1fb0) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - refactor: rename static to derive, and deprecate static

## 0.1.3

### Patch Changes

- [#1069](https://github.com/generaltranslation/gt/pull/1069) [`ff38c7c`](https://github.com/generaltranslation/gt/commit/ff38c7c72886882ddb8851fc8173e1ba863d0078) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add new gt package

## 0.1.2

### Patch Changes

- [#1068](https://github.com/generaltranslation/gt/pull/1068) [`94b95ef`](https://github.com/generaltranslation/gt/commit/94b95ef662b81dac51416ecc64f3318339171f0b) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: runtime calculation for the injection of 'data-' attribute in jsx

## 0.1.1

### Patch Changes

- [#1051](https://github.com/generaltranslation/gt/pull/1051) [`d36d4b8`](https://github.com/generaltranslation/gt/commit/d36d4b8459626c552c143fbdfa6d01f647a66533) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: string list registration

## 0.1.0

### Minor Changes

- [#923](https://github.com/generaltranslation/gt/pull/923) [`24d8b8a`](https://github.com/generaltranslation/gt/commit/24d8b8af9174e31b5fd4a0755c8ad83194f67947) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: basic Jsx and string validation
