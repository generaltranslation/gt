# @generaltranslation/format

## 12.0.0

### Major Changes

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

- [#2555](https://github.com/generaltranslation/gt/pull/2555) [`bb107a8`](https://github.com/generaltranslation/gt/commit/bb107a80392a877076b96baed72cb14184b39a54) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove `typesVersions`. Subpath types such as `gt-next/server` now resolve only through `exports`, which needs `moduleResolution` `bundler` (TypeScript 5.0+) or `node16`/`nodenext` (TypeScript 4.7+). `moduleResolution` `node` (node10) is no longer supported, including its implicit use with `module: commonjs` in TypeScript 5.9 and earlier and in create-next-app projects from Next.js 13.4.10 and earlier.

- [#3025](https://github.com/generaltranslation/gt/pull/3025) [`90042b1`](https://github.com/generaltranslation/gt/commit/90042b1fd35a046fe144d31f4f526682a51a3470) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `formatCurrency()` and `GTIntl.formatCurrency()` format in the currency they are given, whatever the options say. `formatCurrency(5, 'EUR', { locales: 'en-US', currency: 'USD' })` returned `$5.00` and `{ style: 'percent' }` returned `500%`; both now return `€5.00`. In gt-react and gt-svelte, `<Currency>` with `options={{ style: 'percent' }}` renders money again.

  **Breaking:** the option types no longer accept `currency` or `style`. An options literal that passes either stops compiling, even `{ style: 'currency' }`. A saved options object that holds them can still compile, and both are ignored when it is formatted, so check those too. Remove `style`, and pass the currency as the second argument:

  ```diff
  - formatCurrency(5, 'EUR', { locales: 'en-US', style: 'currency', currency: 'USD' })
  + formatCurrency(5, 'USD', { locales: 'en-US' })
  ```

- [#2484](https://github.com/generaltranslation/gt/pull/2484) [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The `LocaleConfig` class is now `GTIntl`, and `LocaleConfig` is the plain-data type of its settings (`{ defaultLocale?, locales?, customMapping?, timeZone? }`). `GTIntl` also takes an optional target `locale`, the default for every call. Like the rest of this package, `GTIntl` here takes its settings as given: `defaultLocale` and `timeZone` are required (type `ResolvedLocaleConfig`). `GTIntl` from `generaltranslation` fills them in:

  - `new LocaleConfig({ defaultLocale, locales, customMapping })` → `new GTIntl({ defaultLocale, locales, customMapping }, { locale })`; `LocaleConfigConstructorParams` → `LocaleConfig`.
  - Formatters drop the positional target locale: `config.formatNum(n, 'es', options)` → `intl.formatNum(n, { ...options, locale: 'es' })`, and likewise for `formatCurrency`, `formatDateTime`, `formatList`, `formatListToParts`, `formatRelativeTime`, `formatRelativeTimeFromDate`, and `formatCutoff`.
  - `config.requiresTranslation(target, source)` → `intl.requiresTranslation({ locale: target, sourceLocale: source })`; without a locale it checks the instance `locale`, then `defaultLocale`. It checks against the configured `locales`: omitted `locales` still mean no restriction, but `locales: []` now approves no locale. For another approved list, construct a `GTIntl` with `locales: approved`.
  - `config.determineLocale(candidates, approved)` → `new GTIntl({ locales: approved, customMapping }).determineLocale(candidates)`; `intl.determineLocale(candidates)` matches against the configured `locales`.
  - `getLocaleName`, `getLocaleProperties`, `getLocaleEmoji`, and `getLocaleDirection` take an optional locale (default: the target locale) and `{ locale }`; names are in the target locale, which is `defaultLocale` without an instance or per-call locale.
  - New: `intl.getRegionProperties(region, { locale })` names the region in the target locale and reads names and emojis from the `regionCode` entries of `customMapping`.
  - `GTIntl` copies and freezes its configuration: `locales` and `customMapping` are readonly, and later changes to the objects you passed have no effect. `LocaleConfig.locales` accepts a readonly array.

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

- [#2573](https://github.com/generaltranslation/gt/pull/2573) [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `@generaltranslation/format/types` is removed. Import its types and `HTML_CONTENT_PROPS` from `@generaltranslation/format`.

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

- [#3038](https://github.com/generaltranslation/gt/pull/3038) [`fe4122c`](https://github.com/generaltranslation/gt/commit/fe4122c428c7e279ba5efd3e27b1cc0d521693ca) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `generaltranslation` and `@generaltranslation/format` no longer format ICU strings. `formatMessage` is removed from both, as a function and as a method of `GTIntl`, with the `FormatVariables` type. They format values and message trees; an ICU string is formatted by `formatIcu` from `@generaltranslation/icu/parser`, which an app that calls it adds to its own dependencies.

  `GTIntl.formatMessage()` also kept the ICU string parser, about 21 kB minified, in the bundle of every app built on gt-react, gt-next, gt-react-native or gt-tanstack-start, through the configuration that extends `GTIntl`. A bundle that tree-shakes no longer holds the parser unless the app uses the dictionary API under `/compat` or imports the parser itself.

  - `formatMessage(icu, { locales, variables })` → `formatIcu(icu, locales, variables, { timeZone })` from `@generaltranslation/icu/parser`. It takes every argument: `locales`, the values, which may be `{}`, and the time zone of the ICU string's dates and times, such as `Intl.DateTimeFormat().resolvedOptions().timeZone` for the host's.
  - `intl.formatMessage(icu, { variables })` on a `GTIntl` → `formatIcu(icu, intl.resolveCanonicalLocale(intl.locale || intl.defaultLocale), variables, { timeZone: intl.timeZone })`, which formats in the instance's locale and time zone as the method did.
  - With `dataFormat: 'STRING'`, `formatMessage` returned the text as it was. A string that is not ICU needs no formatting, so do not call it.
  - The `FormatVariables` type has no replacement: `formatIcu` types its own values.

  **If you used a `samsara` prerelease,** this is `formatIcu` and `GTIntl.formatIcu()` from `generaltranslation` and `@generaltranslation/format`, and the `FormatValues` type: the same replacements apply, with `values` where these lines say `variables`.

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

- [#2545](https://github.com/generaltranslation/gt/pull/2545) [`4b6ea22`](https://github.com/generaltranslation/gt/commit/4b6ea2280aa54d1b9008c71eed664ab1bcead635) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Message trees are a data format: `DataFormat` adds `'MESSAGE_TREE'`, and `ContentByFormat` and `ContentFor` in `@generaltranslation/format` and `generaltranslation` map each data format to its content, and `Content` covers every data format, message trees included. `hashSource` in `generaltranslation/id` hashes a message tree passed with `dataFormat: 'MESSAGE_TREE'` like any other source, with its `context`, `maxChars` and `requiresReview`; object key order is ignored, and the format in the hashed data keeps tree keys apart from string and JSX keys. The API contract and runtime translation accept `MESSAGE_TREE`.

- [#2679](https://github.com/generaltranslation/gt/pull/2679) [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - ICU dates and times format as ICU does. The named styles, as in `{d, date, medium}` and `{t, time, short}`, use Intl's `dateStyle` and `timeStyle`, and a date or time without a style is the medium style: `{d, date}` is `May 6, 2020` in `en-US`, not `5/6/2020`. Skeletons read `S` as fractional seconds, `B` as the day period and `O` or `v` as the time zone name, and `::unit/` keeps a compound unit such as `kilometer-per-hour`.

- [#2888](https://github.com/generaltranslation/gt/pull/2888) [`cdee423`](https://github.com/generaltranslation/gt/commit/cdee4235e61fa8e4ca35ab8ee002a634a2a30b9e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `GTIntl` formats in one locale: the `locale` of the call, else of the instance, else the default locale. It no longer puts the default locale and `en` behind it as fallbacks.

  - A locale `Intl` has no data for formats in the host's locale, as `Intl` does on its own, where it used to format in the default locale. To keep that fallback, pass the list: `intl.formatNum(value, { locales: [locale, defaultLocale] })`. A call's `locales` reach `Intl` as they are.
  - A custom alias is still replaced by its code before it reaches `Intl`.

  Formatting a message tree through `GTIntl` is 2.4 times faster for a catalog that is mostly plain text, and 25% faster for one where every message has structure.

- [#2730](https://github.com/generaltranslation/gt/pull/2730) [`6440bd1`](https://github.com/generaltranslation/gt/commit/6440bd10bada166a09960c515615009b4705bc21) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove the `IcuMessage`, `I18nextMessage` and `StringMessage` types from `@generaltranslation/format`, `@generaltranslation/format/types` and `generaltranslation/types`. Each was an alias of `string` and checked nothing; use `string`. `ContentByFormat`, `ContentFor`, `StringContent` and `Content` are unchanged.

- [#2546](https://github.com/generaltranslation/gt/pull/2546) [`cc73381`](https://github.com/generaltranslation/gt/commit/cc73381cc669133956a183e776a14d4beaaa3920) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add tagged-template messages to `gt-i18n`. `t` is a tagged template (`` t`Hello, ${{ name }}!` `` or `` t({ context })`Save` ``) that builds a message tree from the template, hashes it with `hashSource`, and formats loaded tree translations without the ICU string parser. Helpers `plural`, `ordinal`, `select`, `num`, `date`, `part`, `derive`, and `n` are exported from `gt-i18n`; framework packages use `createGT` and `getGT` from `gt-i18n/internal`. Missing tree translations render the source message and, in dev hot reload, are sent for runtime translation like string and JSX messages. Template text is always literal, including ICU syntax such as `#`. A bare value (`` t`Hi ${name}` ``) is an anonymous variable and `${{ name }}` a named one; either renders like a template literal (`true` as `'true'`, `12n` as `'12'`, `null` and `undefined` as nothing), and a `Date` is a type error that points to `date()`; helpers take either form, as in `plural({ count }, ...)` or `plural(count, ...)`. Plural and select branches are strings, or `part` templates when they hold placeholders, and a plain template literal with values in a branch is a type error; `n` is the count of the nearest plural (`` part`${n} items` ``). `derive()` inlines static text chosen in code; its argument must be typed as a string literal or a union of them, so the CLI can read every variant from the type.

  `Content` from `@generaltranslation/format` and `generaltranslation` replaces the `Translation` type, which `gt-i18n/types` no longer exports. Loaded catalogs, translation loaders, and the translations passed to React Core providers, gt-react-native's `LocaleTranslations`, and gt-svelte's `loadTranslations()` and `<GTProvider>` can hold message trees alongside string and JSX entries. Translation lookups and runtime translation take message trees with `$format: 'MESSAGE_TREE'`, like any other format.

- [#2678](https://github.com/generaltranslation/gt/pull/2678) [`3c013b5`](https://github.com/generaltranslation/gt/commit/3c013b5bb8f572a4014df12bd78dba243b24099b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `@generaltranslation/icu` and `@generaltranslation/format` share one cache of Intl formatters, and take what they format with as arguments.

  - `formatMessage` and `formatMessageTree` cache the locale they resolve and the Intl formatters they build, instead of creating them on every call, and return a plain-text message tree as is. Messages that format a number, a plural or a date render about 20 times faster.
  - `@generaltranslation/icu` and `@generaltranslation/format` apply no defaults to their own parameters and read neither the host's time zone nor the clock. The `locales`, a message's `variables`, the `timeZone` of dates and times, and the `baseDate` of `formatRelativeTimeFromDate` are required, as are `LocaleConfig`'s `defaultLocale`, `locales` and `timeZone`.
  - `generaltranslation` is the only package that resolves what a caller leaves out: its formatting functions and `LocaleConfig` keep their optional arguments, and it reads the host's time zone, once for the process. gt-i18n formats through it and no longer fills in a default itself.
  - The cache holds at most 256 instances of each constructor. It had no limit.
  - gt-i18n cuts an ICU message with `$maxChars` using the terminator of its locale, as it does a plain string. It used the English one.

- [#2544](https://github.com/generaltranslation/gt/pull/2544) [`726168a`](https://github.com/generaltranslation/gt/commit/726168a36d149b60dccb3c84d59cda64c8413460) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Move the ICU string parser to `@generaltranslation/icu/parser`. The root entry no longer exports `parse`, `formatMessage`, `printAST`, the syntax-tree types, `TYPE`, or `SKELETON_TYPE`; import them from `@generaltranslation/icu/parser` instead, where `formatMessage` is named `formatIcu`. `formatIcu` parses to a message tree and formats it exactly like `formatMessageTree`, with the same types. This changes how plain values render in ICU strings, including through the string API built on it: they format like a template literal, so `true` is `'true'`, `false` is `'false'`, and bigints and Dates in a plain `{value}` are text (`null` and `undefined` stay empty). Previously intl-messageformat's rules kept `true`, bigints and Dates as parts, which the string API joined with commas, as in `'before ,true, after'`.

  The root entry now ships without the parser and works with message trees, a compact JSON form of a message where text is a string, `#` is `0`, and each placeholder is a tuple such as `['count', 'plural', { one: [0, ' file'], other: [0, ' files'] }]`. It adds `formatMessageTree` for formatting them (plain values, Dates included, format as text, like a template literal, so the result is typed `string` unless a value is rich, such as a React element or a tag formatter's result), and `validateMessageTree` and `isMessageTree` for checking untrusted trees against the `MessageTree` type. The new `@generaltranslation/icu/internal` entry, shared by General Translation packages and not a public API, holds `templateToMessage` for building canonical trees from template parts (template text is always literal, including `#`; a `pound` hole is the plural count) and `findConflictingFormat` for finding a variable with two formats ICU spells the same way, which a translation cannot tell apart. The new `@generaltranslation/icu/convert` entry converts ICU strings to message trees with `icuToMessageTree` and prints trees as ICU with `messageTreeToIcu`; printing writes Intl options as an ICU skeleton such as `::currency/USD` (or the named `percent` style) that `icuToMessageTree` reads back as the same format, so every ICU string it reads prints back, leaves out tree-only options with no ICU spelling (such as `timeZone`), and `icuToMessageTree(icu, { source })` restores those from the tree the string was printed from.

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

- [#2731](https://github.com/generaltranslation/gt/pull/2731) [`ada6894`](https://github.com/generaltranslation/gt/commit/ada6894744c2c8b32bb2866bc2cf80aaca035626) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Rename three names to match `GLOSSARY.md`. No behavior changes.

  - The `Message` type in `gt-i18n/types`, a string message with its metadata as passed to `getGT()` and `useGT()`, was renamed `RegisteredMessage` and then removed, since those functions take no messages now (see the tagged-template API changeset). `Message` is left to mean a message tree and its formats.
  - `hashMessage` in `gt-i18n/internal` is now `hashContent`: it hashes content in any data format, JSX included.
  - `LocaleConfig.formatMessageTree()` takes the data for its variables as `values`, not `variables`, as `formatMessageTree` does everywhere else. This also applies to `LocaleConfig` in `generaltranslation` and `I18nConfig` in `gt-i18n`.

- [#2716](https://github.com/generaltranslation/gt/pull/2716) [`886232a`](https://github.com/generaltranslation/gt/commit/886232a680c8d384ff4c293743080e3c31c996aa) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The data format of a message tree is named `MESSAGE_TREE`. It was `ICU_TREE`, which reads as the ICU parser's syntax tree, the one tree it is not; everything else already calls it a message tree (`MessageTree`, `formatMessageTree`, `messageTreeToIcu`).

  The name is part of what `hashSource` hashes, so every tagged-template message gets a new hash: regenerate the translations of tagged-template messages. A server that still expects `ICU_TREE` rejects the new name, and the other way round.

- [#2976](https://github.com/generaltranslation/gt/pull/2976) [`85454c2`](https://github.com/generaltranslation/gt/commit/85454c2fdd6cf64da718bbd0a340df729410dc23) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `<Plural>` and `<Ordinal>` in gt-react and gt-svelte select by the code of a `customMapping` alias. An alias that `Intl` cannot read, like `portal_fr` for `fr`, threw a `RangeError`, and one it can read, like `pirate`, selected by the rules of the host's locale.

  `GTIntl` gains `getPluralRules()`, the plural rules of its target locale, and the `GTIntl` of `generaltranslation` gains `getPluralForm(n, forms)`, which picks a branch by them. Both read a locale alias as its code, like the formatters.

### Patch Changes

- [#3302](https://github.com/generaltranslation/gt/pull/3302) [`be8f9b0`](https://github.com/generaltranslation/gt/commit/be8f9b053c2c41248d59ce0057d6549c0345c104) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - React production clients read translation snapshots instead of creating a runtime translation cache and store. The browser loads a locale on demand, shares pending loads and picks up translations that arrive in chunks. Servers, React Native and dictionary integrations still use the cache. No new app configuration is required.

  The ICU, format, core and i18n packages preserve module boundaries in their ESM builds so bundlers can leave out the parser and runtime translation code that an app does not use.

  For callers of `InternalGTProvider`, replace `translations={{}} i18nStore={sourceOnlyI18nStore}` with `translations={null}` and remove the `sourceOnlyI18nStore` import from `@generaltranslation/react-core/pure`. On the public `GTProvider`, omit `translations` and pass a `fallback` as before.

  For callers of `gt-i18n/internal`:

  - Replace `await config.getTranslationRuntime()` with `new GTRuntime(getTranslationRuntimeParams(config))`. Import `GTRuntime` from `generaltranslation/runtime` and `getTranslationRuntimeParams` from `gt-i18n/internal`.
  - Replace `config.isDevHotReloadEnabled()` with `isDevHotReloadEnabled(config)` and `cache.getVersionId()` with `config.getVersionId()`.
  - Pass `lookupTranslation` to `createGT` and `createMessages`. Use `lookupCachedTranslation` for the previous cache behavior.

- [#3030](https://github.com/generaltranslation/gt/pull/3030) [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `CutoffFormat`'s `formatToParts` types its result as one to three strings. It leaves out an absent terminator or separator, so no part is `undefined`.

- [#3176](https://github.com/generaltranslation/gt/pull/3176) [`57f0acb`](https://github.com/generaltranslation/gt/commit/57f0acb1b3331dd1b8b0fb44b3665a9bbdb2b5e6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - An invalid display locale, such as `'fr,de'`, now gets the same fallback name whatever locale names were looked up before it.

- [#2570](https://github.com/generaltranslation/gt/pull/2570) [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The root entry exports `getRegionProperties` and its types from their defining modules instead of through internal pass-throughs. No public API change.

- [#2708](https://github.com/generaltranslation/gt/pull/2708) [`96f428a`](https://github.com/generaltranslation/gt/commit/96f428a194a915560cef68d1d25169e061e87372) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `determineLocale` fixes:

  - A requested tag with a variant subtag, such as `de-DE-1996`, now matches like its base tag: Lookup truncates it to `de-DE`. It used to match nothing.
  - With `localeMatcher: 'best fit'`, an earlier requested script wins over a later exact match in another script. `['zh-Hant', 'zh-CN']` against `['zh-CN', 'zh-TW']` now resolves to `zh-TW`; it used to resolve to `zh-CN`.

- [#2977](https://github.com/generaltranslation/gt/pull/2977) [`da7213c`](https://github.com/generaltranslation/gt/commit/da7213ce0275762885384baff6074a77c1cb8d5d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `GTIntl.formatMessageTree()` returns a `string` when every value is plain: a string, number, bigint, boolean, `Date`, `null` or `undefined`. It returned `unknown`, and still does for rich values and tag formatters. `formatMessageTree()` in `generaltranslation/internal` does the same.

- [#3025](https://github.com/generaltranslation/gt/pull/3025) [`90042b1`](https://github.com/generaltranslation/gt/commit/90042b1fd35a046fe144d31f4f526682a51a3470) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `getRegionProperties()` and `GTIntl.getRegionProperties()` keep the computed region name and emoji when a custom mapping entry sets them to `undefined`. With `{ US: { name: undefined } }`, the result's `name` was `undefined` although it is typed `string`; it is now the display name, `United States`. Same for `emoji`.

- [#2826](https://github.com/generaltranslation/gt/pull/2826) [`c30676f`](https://github.com/generaltranslation/gt/commit/c30676f5117c50016bd32ebda7f0d37c35109475) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `GTIntl#requiresTranslation` decides once per configured locale. A `<T>` or variable render asks this once or twice, and each answer canonicalized both locales, at 1.5 to 2.3 µs; an answer for the default locale or one of `locales` now takes a few nanoseconds after the first. A locale that is not configured is still decided on every call, and results are unchanged.

- [#3159](https://github.com/generaltranslation/gt/pull/3159) [`95bec0c`](https://github.com/generaltranslation/gt/commit/95bec0c37201aa0edbb2eb5acfc993c8207ab8b3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `isValidLocale('und')` is false on every runtime. On Node 26 `new Intl.Locale('und').language` is `und`, where Node 24 gives none, so the tag of no language was a valid locale there and an invalid one on Node 24.

- [#2729](https://github.com/generaltranslation/gt/pull/2729) [`8dde4bb`](https://github.com/generaltranslation/gt/commit/8dde4bbebdb0f78cd3ef32c3cdf287963baee79b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Rename `formatMessage` in `@generaltranslation/icu/parser` to `formatIcu`, and its options type `FormatMessageOptions` to `FormatIcuOptions`. It formats an ICU string, and the name now says so, like `icuToMessage` and `messageToIcu`. `@generaltranslation/icu/convert` no longer exports the `IcuMessage` type: `messageToIcu` returns `{ icu, formats }` as before.

- [#3030](https://github.com/generaltranslation/gt/pull/3030) [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The CLDR plural categories are listed once, in `@generaltranslation/icu`; `generaltranslation` derives `PluralType` from that list. `@generaltranslation/format/internal` no longer exports `getCachedPluralRules`; `generaltranslation` reads plural rules from icu's shared Intl cache.

- [#2927](https://github.com/generaltranslation/gt/pull/2927) [`7d841de`](https://github.com/generaltranslation/gt/commit/7d841de0fa7887c536ebcabad1142316aa35a0e7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `<N />` is the count of the `<Plural>` it is in, formatted as a number, as `#` is in ICU.

  ```tsx
  <Plural n={count} one='One file'>
    <N /> files
  </Plural>
  ```

  Use it instead of `<Num>{count}</Num>` for the count. A translation can then show the count in any branch: English `one` only covers 1, so "One file" has none, but Russian uses `one` for 21 and 31 too and renders "21 файл". `<N />` takes no props. With no `<Plural>` to give it a count, it is an error in development and renders nothing in production.

  It is stored as a variable of the new type `#`, which the runtime fills from the plural's `n` wherever a translation puts it.

- [#2561](https://github.com/generaltranslation/gt/pull/2561) [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove runtime checks that TypeScript already guarantees and duplicated locale resolution. gt-react's browser condition store now resolves the locale once on initialization and server updates, and gt-vue's `initializeGTSPA()` builds its locale matcher once instead of on every lookup. Translation hashes do not change.

  Two observable changes:

  - `generaltranslation`: runtime translation results from the General Translation API are no longer shape-checked on the client; their type comes from the generated API client. A successful result whose `translation` did not match its `dataFormat` used to become `{ success: false, error: 'Invalid translation returned', code: 500 }`; it is now returned as the service sent it. Failed requests, missing entries (`'No translation returned'`) and network errors behave as before.
  - `gt-tanstack-start`: request locales are now resolved against the configuration that `initializeGT()` already loaded, instead of a copy rebuilt on every request. That configuration always includes `defaultLocale` among the supported locales, so with `defaultLocale: 'en'`, `locales: ['fr']` and `Accept-Language: en, fr`, the request locale is now `en` (previously `fr`), matching path-based locale detection.

- [#3332](https://github.com/generaltranslation/gt/pull/3332) [`20222d5`](https://github.com/generaltranslation/gt/commit/20222d5ca9e6f5a196fa17a1cdd9cb1e5264d808) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Clarify parameter, option and component prop descriptions and defaults in IntelliSense and the v12 SDK reference. Runtime behavior is unchanged.

- [#2751](https://github.com/generaltranslation/gt/pull/2751) [`27c26cd`](https://github.com/generaltranslation/gt/commit/27c26cd0a5952b69446d5dd6c9cdb5dbc5a81e2b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - From `main` (`@generaltranslation/format` 0.1.10): configured locales are no longer revalidated on every `requiresTranslation` and `determineLocale` call when `customMapping` uses object entries with a `code`, which slowed server renders that look up many messages ([#2718](https://github.com/generaltranslation/gt/issues/2718)).
- Updated dependencies [[`be8f9b0`](https://github.com/generaltranslation/gt/commit/be8f9b053c2c41248d59ce0057d6549c0345c104), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`f7b407b`](https://github.com/generaltranslation/gt/commit/f7b407b5a7a2ee1d1da1d15dbf6326f3e26aad92), [`25de010`](https://github.com/generaltranslation/gt/commit/25de010f11444b51953d21d56ded5031b59344aa), [`930e443`](https://github.com/generaltranslation/gt/commit/930e443a98646b72cbcdb09ce25da9b62a8bf160), [`b1b9d26`](https://github.com/generaltranslation/gt/commit/b1b9d26d806698d73c80b2e049fc6cc5d5266840), [`fe7b0cc`](https://github.com/generaltranslation/gt/commit/fe7b0cc48902fa421252c89c8bcf8152f6310266), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`2a5fe85`](https://github.com/generaltranslation/gt/commit/2a5fe85e9f9ff5593d3e8495f157b83b83794615), [`27c26cd`](https://github.com/generaltranslation/gt/commit/27c26cd0a5952b69446d5dd6c9cdb5dbc5a81e2b), [`b2aaf5e`](https://github.com/generaltranslation/gt/commit/b2aaf5e71b80c5295e4703e8d694a292db208a9c), [`7b5075a`](https://github.com/generaltranslation/gt/commit/7b5075ad2ff0e833774b5930b6dff5977d7c68c1), [`8dde4bb`](https://github.com/generaltranslation/gt/commit/8dde4bbebdb0f78cd3ef32c3cdf287963baee79b), [`3c013b5`](https://github.com/generaltranslation/gt/commit/3c013b5bb8f572a4014df12bd78dba243b24099b), [`06ccdfd`](https://github.com/generaltranslation/gt/commit/06ccdfdf09c8116cfd59ea30a50f255b0c799c60), [`2eec421`](https://github.com/generaltranslation/gt/commit/2eec4214df34bab355cb1812ae1ca866982281a4), [`12b611f`](https://github.com/generaltranslation/gt/commit/12b611f4467ffd13c4749a038c5ae967f5b534c1), [`48db495`](https://github.com/generaltranslation/gt/commit/48db495f25fedfb645e3e06cc98a61d1dc7ffe05), [`c7ae5e3`](https://github.com/generaltranslation/gt/commit/c7ae5e3642265c59a83f759f8b7e644ee231fa69), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`884e499`](https://github.com/generaltranslation/gt/commit/884e499aeabd6c844b92c2299b1d3951cb616980), [`48db495`](https://github.com/generaltranslation/gt/commit/48db495f25fedfb645e3e06cc98a61d1dc7ffe05), [`726168a`](https://github.com/generaltranslation/gt/commit/726168a36d149b60dccb3c84d59cda64c8413460), [`a186111`](https://github.com/generaltranslation/gt/commit/a186111888bbbfae113dce5959cb58667ea592dd), [`984147d`](https://github.com/generaltranslation/gt/commit/984147dae92df972946e24afed690790ae4fe9df), [`63851ee`](https://github.com/generaltranslation/gt/commit/63851eef55282dbd05fca6987a51b122e2bd5995), [`2eadfe1`](https://github.com/generaltranslation/gt/commit/2eadfe1a5093159fb64cf1eaf599c17e2b74208e), [`84d0104`](https://github.com/generaltranslation/gt/commit/84d01049dfc755b2644f61c8e2dfcca88eb20eeb), [`550e8ca`](https://github.com/generaltranslation/gt/commit/550e8caf7e83ee81103a229f8f2992193866b7bd), [`2a5fe85`](https://github.com/generaltranslation/gt/commit/2a5fe85e9f9ff5593d3e8495f157b83b83794615), [`7d841de`](https://github.com/generaltranslation/gt/commit/7d841de0fa7887c536ebcabad1142316aa35a0e7), [`b7fdac5`](https://github.com/generaltranslation/gt/commit/b7fdac5ee8163e42a6d0f8c1cfabca3953345281), [`67eeb1d`](https://github.com/generaltranslation/gt/commit/67eeb1d720d272e5b138d1c45f815ce24f8e1f45), [`5cb51b4`](https://github.com/generaltranslation/gt/commit/5cb51b453238dae971e85b5437ab63902fffddf6), [`b078069`](https://github.com/generaltranslation/gt/commit/b0780694a444ac3c8a08b91ad7753758c3e79e05), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279), [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67), [`464490d`](https://github.com/generaltranslation/gt/commit/464490d52bf7d7e0160e750928efded964656dde), [`0604209`](https://github.com/generaltranslation/gt/commit/0604209bed808215a4f2489bd05af0e1973f69d8), [`20222d5`](https://github.com/generaltranslation/gt/commit/20222d5ca9e6f5a196fa17a1cdd9cb1e5264d808), [`297c199`](https://github.com/generaltranslation/gt/commit/297c1992d1d9af20d9ea1cd63e1c8fa2bdff2855), [`d933cfb`](https://github.com/generaltranslation/gt/commit/d933cfb58cdd949f6cee0ac7f47317b627610209)]:
  - @generaltranslation/icu@12.0.0

## 12.0.0-samsara.23

### Patch Changes

- @generaltranslation/icu@12.0.0-samsara.23

## 12.0.0-samsara.22

### Patch Changes

- 20222d5: Clarify parameter, option and component prop descriptions and defaults in IntelliSense and the v12 SDK reference. Runtime behavior is unchanged.
- Updated dependencies [20222d5]
  - @generaltranslation/icu@12.0.0-samsara.22

## 12.0.0-samsara.21

### Patch Changes

- Updated dependencies [297c199]
  - @generaltranslation/icu@12.0.0-samsara.21

## 12.0.0-samsara.20

### Patch Changes

- @generaltranslation/icu@12.0.0-samsara.20

## 12.0.0-samsara.19

### Patch Changes

- be8f9b0: React production clients read translation snapshots instead of creating a runtime translation cache and store. The browser loads a locale on demand, shares pending loads and picks up translations that arrive in chunks. Servers, React Native and dictionary integrations still use the cache. No new app configuration is required.

  The ICU, format, core and i18n packages preserve module boundaries in their ESM builds so bundlers can leave out the parser and runtime translation code that an app does not use.

  For callers of `InternalGTProvider`, replace `translations={{}} i18nStore={sourceOnlyI18nStore}` with `translations={null}` and remove the `sourceOnlyI18nStore` import from `@generaltranslation/react-core/pure`. On the public `GTProvider`, omit `translations` and pass a `fallback` as before.

  For callers of `gt-i18n/internal`:

  - Replace `await config.getTranslationRuntime()` with `new GTRuntime(getTranslationRuntimeParams(config))`. Import `GTRuntime` from `generaltranslation/runtime` and `getTranslationRuntimeParams` from `gt-i18n/internal`.
  - Replace `config.isDevHotReloadEnabled()` with `isDevHotReloadEnabled(config)` and `cache.getVersionId()` with `config.getVersionId()`.
  - Pass `lookupTranslation` to `createGT` and `createMessages`. Use `lookupCachedTranslation` for the previous cache behavior.

- Updated dependencies [be8f9b0]
  - @generaltranslation/icu@12.0.0-samsara.19

## 12.0.0-samsara.18

### Patch Changes

- @generaltranslation/icu@12.0.0-samsara.18

## 12.0.0-samsara.17

### Major Changes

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

- d933cfb: Every General Translation package now releases under one shared version number, starting at 12.0.0. A package whose number jumps, such as `gt` from 3 to 12, has no extra changes because of the jump.

### Patch Changes

- 57f0acb: An invalid display locale, such as `'fr,de'`, now gets the same fallback name whatever locale names were looked up before it.
- 95bec0c: `isValidLocale('und')` is false on every runtime. On Node 26 `new Intl.Locale('und').language` is `und`, where Node 24 gives none, so the tag of no language was a valid locale there and an invalid one on Node 24.
- Updated dependencies [67eeb1d]
- Updated dependencies [d933cfb]
  - @generaltranslation/icu@12.0.0-samsara.17

## 1.0.0-samsara.13

### Patch Changes

- Updated dependencies [12b611f]
  - @generaltranslation/icu@1.0.0-samsara.11

## 1.0.0-samsara.12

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

- 90042b1: `formatCurrency()` and `GTIntl.formatCurrency()` format in the currency they are given, whatever the options say. `formatCurrency(5, 'EUR', { locales: 'en-US', currency: 'USD' })` returned `$5.00` and `{ style: 'percent' }` returned `500%`; both now return `€5.00`. In gt-react and gt-svelte, `<Currency>` with `options={{ style: 'percent' }}` renders money again.

  **Breaking:** the option types no longer accept `currency` or `style`. An options literal that passes either stops compiling, even `{ style: 'currency' }`. A saved options object that holds them can still compile, and both are ignored when it is formatted, so check those too. Remove `style`, and pass the currency as the second argument:

  ```diff
  - formatCurrency(5, 'EUR', { locales: 'en-US', style: 'currency', currency: 'USD' })
  + formatCurrency(5, 'USD', { locales: 'en-US' })
  ```

- fe4122c: **Breaking:** `generaltranslation` and `@generaltranslation/format` no longer format ICU strings. `formatMessage` is removed from both, as a function and as a method of `GTIntl`, with the `FormatVariables` type. They format values and message trees; an ICU string is formatted by `formatIcu` from `@generaltranslation/icu/parser`, which an app that calls it adds to its own dependencies.

  `GTIntl.formatMessage()` also kept the ICU string parser, about 21 kB minified, in the bundle of every app built on gt-react, gt-next, gt-react-native or gt-tanstack-start, through the configuration that extends `GTIntl`. A bundle that tree-shakes no longer holds the parser unless the app uses the dictionary API under `/compat` or imports the parser itself.
  - `formatMessage(icu, { locales, variables })` → `formatIcu(icu, locales, variables, { timeZone })` from `@generaltranslation/icu/parser`. It takes every argument: `locales`, the values, which may be `{}`, and the time zone of the ICU string's dates and times, such as `Intl.DateTimeFormat().resolvedOptions().timeZone` for the host's.
  - `intl.formatMessage(icu, { variables })` on a `GTIntl` → `formatIcu(icu, intl.resolveCanonicalLocale(intl.locale || intl.defaultLocale), variables, { timeZone: intl.timeZone })`, which formats in the instance's locale and time zone as the method did.
  - With `dataFormat: 'STRING'`, `formatMessage` returned the text as it was. A string that is not ICU needs no formatting, so do not call it.
  - The `FormatVariables` type has no replacement: `formatIcu` types its own values.

  **If you used a `samsara` prerelease,** this is `formatIcu` and `GTIntl.formatIcu()` from `generaltranslation` and `@generaltranslation/format`, and the `FormatValues` type: the same replacements apply, with `values` where these lines say `variables`.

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

- 85454c2: `<Plural>` and `<Ordinal>` in gt-react and gt-svelte select by the code of a `customMapping` alias. An alias that `Intl` cannot read, like `portal_fr` for `fr`, threw a `RangeError`, and one it can read, like `pirate`, selected by the rules of the host's locale.

  `GTIntl` gains `getPluralRules()`, the plural rules of its target locale, and the `GTIntl` of `generaltranslation` gains `getPluralForm(n, forms)`, which picks a branch by them. Both read a locale alias as its code, like the formatters.

### Patch Changes

- a43f5a2: `CutoffFormat`'s `formatToParts` types its result as one to three strings. It leaves out an absent terminator or separator, so no part is `undefined`.
- da7213c: `GTIntl.formatMessageTree()` returns a `string` when every value is plain: a string, number, bigint, boolean, `Date`, `null` or `undefined`. It returned `unknown`, and still does for rich values and tag formatters. `formatMessageTree()` in `generaltranslation/internal` does the same.
- 90042b1: `getRegionProperties()` and `GTIntl.getRegionProperties()` keep the computed region name and emoji when a custom mapping entry sets them to `undefined`. With `{ US: { name: undefined } }`, the result's `name` was `undefined` although it is typed `string`; it is now the display name, `United States`. Same for `emoji`.
- a43f5a2: The CLDR plural categories are listed once, in `@generaltranslation/icu`; `generaltranslation` derives `PluralType` from that list. `@generaltranslation/format/internal` no longer exports `getCachedPluralRules`; `generaltranslation` reads plural rules from icu's shared Intl cache.
- Updated dependencies [f7b407b]
- Updated dependencies [25de010]
- Updated dependencies [5b1c74c]
- Updated dependencies [a43f5a2]
- Updated dependencies [464490d]
  - @generaltranslation/icu@1.0.0-samsara.10

## 1.0.0-samsara.11

### Patch Changes

- 622199e: Fix `formatListToParts` choosing a different connector than `formatList` for string and number items. A Spanish list now reads "Fernando e Isabel" and "7 u 8" instead of "Fernando y Isabel" and "7 o 8", and a Hebrew list attaches "ו" to a Hebrew word without a hyphen.
- 7d841de: `<N />` is the count of the `<Plural>` it is in, formatted as a number, as `#` is in ICU.

  ```tsx
  <Plural n={count} one='One file'>
    <N /> files
  </Plural>
  ```

  Use it instead of `<Num>{count}</Num>` for the count. A translation can then show the count in any branch: English `one` only covers 1, so "One file" has none, but Russian uses `one` for 21 and 31 too and renders "21 файл". `<N />` takes no props. With no `<Plural>` to give it a count, it is an error in development and renders nothing in production.

  It is stored as a variable of the new type `#`, which the runtime fills from the plural's `n` wherever a translation puts it.

- Updated dependencies [7d841de]
  - @generaltranslation/icu@1.0.0-samsara.9

## 1.0.0-samsara.10

### Major Changes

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

- cdee423: `GTIntl` formats in one locale: the `locale` of the call, else of the instance, else the default locale. It no longer puts the default locale and `en` behind it as fallbacks.
  - A locale `Intl` has no data for formats in the host's locale, as `Intl` does on its own, where it used to format in the default locale. To keep that fallback, pass the list: `intl.formatNum(value, { locales: [locale, defaultLocale] })`. A call's `locales` reach `Intl` as they are.
  - A custom alias is still replaced by its code before it reaches `Intl`.

  Formatting a message tree through `GTIntl` is 2.4 times faster for a catalog that is mostly plain text, and 25% faster for one where every message has structure.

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

### Patch Changes

- c30676f: `GTIntl#requiresTranslation` decides once per configured locale. A `<T>` or variable render asks this once or twice, and each answer canonicalized both locales, at 1.5 to 2.3 µs; an answer for the default locale or one of `locales` now takes a few nanoseconds after the first. A locale that is not configured is still decided on every call, and results are unchanged.
- Updated dependencies [7b5075a]
- Updated dependencies [2eec421]
- Updated dependencies [48db495]
- Updated dependencies [48db495]
- Updated dependencies [984147d]
- Updated dependencies [63851ee]
- Updated dependencies [550e8ca]
- Updated dependencies [5cb51b4]
- Updated dependencies [b078069]
  - @generaltranslation/icu@1.0.0-samsara.8

## 1.0.0-samsara.9

### Major Changes

- ba09ee2: The `LocaleConfig` class is now `GTIntl`, and `LocaleConfig` is the plain-data type of its settings (`{ defaultLocale?, locales?, customMapping?, timeZone? }`). `GTIntl` also takes an optional target `locale`, the default for every call. Like the rest of this package, `GTIntl` here takes its settings as given: `defaultLocale` and `timeZone` are required (type `ResolvedLocaleConfig`). `GTIntl` from `generaltranslation` fills them in:
  - `new LocaleConfig({ defaultLocale, locales, customMapping })` → `new GTIntl({ defaultLocale, locales, customMapping }, { locale })`; `LocaleConfigConstructorParams` → `LocaleConfig`.
  - Formatters drop the positional target locale: `config.formatNum(n, 'es', options)` → `intl.formatNum(n, { ...options, locale: 'es' })`, and likewise for `formatCurrency`, `formatDateTime`, `formatList`, `formatListToParts`, `formatRelativeTime`, `formatRelativeTimeFromDate`, `formatMessage`, and `formatCutoff`.
  - `config.requiresTranslation(target, source)` → `intl.requiresTranslation({ locale: target, sourceLocale: source })`; without a locale it checks the instance `locale`, then `defaultLocale`. It checks against the configured `locales`: omitted `locales` still mean no restriction, but `locales: []` now approves no locale. For another approved list, construct a `GTIntl` with `locales: approved`.
  - `config.determineLocale(candidates, approved)` → `new GTIntl({ locales: approved, customMapping }).determineLocale(candidates)`; `intl.determineLocale(candidates)` matches against the configured `locales`.
  - `getLocaleName`, `getLocaleProperties`, `getLocaleEmoji`, and `getLocaleDirection` take an optional locale (default: the target locale) and `{ locale }`; names are in the target locale, which is `defaultLocale` without an instance or per-call locale.
  - New: `intl.getRegionProperties(region, { locale })` names the region in the target locale and reads names and emojis from the `regionCode` entries of `customMapping`.
  - `GTIntl` copies and freezes its configuration: `locales` and `customMapping` are readonly, and later changes to the objects you passed have no effect. `LocaleConfig.locales` accepts a readonly array.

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

- 943c094: `@generaltranslation/format/types` is removed. Import its types and `HTML_CONTENT_PROPS` from `@generaltranslation/format`.

### Patch Changes

- 82999f0: The root entry exports `getRegionProperties` and its types from their defining modules instead of through internal pass-throughs. No public API change.
- 96f428a: `determineLocale` fixes:
  - A requested tag with a variant subtag, such as `de-DE-1996`, now matches like its base tag: Lookup truncates it to `de-DE`. It used to match nothing.
  - With `localeMatcher: 'best fit'`, an earlier requested script wins over a later exact match in another script. `['zh-Hant', 'zh-CN']` against `['zh-CN', 'zh-TW']` now resolves to `zh-TW`; it used to resolve to `zh-CN`.

- 2d7f9bd: Remove runtime checks that TypeScript already guarantees and duplicated locale resolution. gt-react's browser condition store now resolves the locale once on initialization and server updates, and gt-vue's `initializeGTSPA()` builds its locale matcher once instead of on every lookup. Translation hashes do not change.

  Two observable changes:
  - `generaltranslation`: runtime translation results from the General Translation API are no longer shape-checked on the client; their type comes from the generated API client. A successful result whose `translation` did not match its `dataFormat` used to become `{ success: false, error: 'Invalid translation returned', code: 500 }`; it is now returned as the service sent it. Failed requests, missing entries (`'No translation returned'`) and network errors behave as before.
  - `gt-tanstack-start`: request locales are now resolved against the configuration that `initializeGT()` already loaded, instead of a copy rebuilt on every request. That configuration always includes `defaultLocale` among the supported locales, so with `defaultLocale: 'en'`, `locales: ['fr']` and `Accept-Language: en, fr`, the request locale is now `en` (previously `fr`), matching path-based locale detection.

- Updated dependencies [06ccdfd]
  - @generaltranslation/icu@0.2.0-samsara.7

## 1.0.0-samsara.8

### Patch Changes

- Updated dependencies [fe7b0cc]
- Updated dependencies [2a5fe85]
- Updated dependencies [2a5fe85]
  - @generaltranslation/icu@0.2.0-samsara.6

## 1.0.0-samsara.7

### Patch Changes

- 27c26cd: From `main` (`@generaltranslation/format` 0.1.10): configured locales are no longer revalidated on every `requiresTranslation` and `determineLocale` call when `customMapping` uses object entries with a `code`, which slowed server renders that look up many messages (#2718).
- Updated dependencies [b1b9d26]
- Updated dependencies [27c26cd]
  - @generaltranslation/icu@0.2.0-samsara.5

## 1.0.0-samsara.6

### Minor Changes

- 6440bd1: Remove the `IcuMessage`, `I18nextMessage` and `StringMessage` types from `@generaltranslation/format`, `@generaltranslation/format/types` and `generaltranslation/types`. Each was an alias of `string` and checked nothing; use `string`. `ContentByFormat`, `ContentFor`, `StringContent` and `Content` are unchanged.
- ada6894: Rename three names to match `GLOSSARY.md`. No behavior changes.
  - The `Message` type in `gt-i18n/types`, a string message with its metadata as passed to `getGT()` and `useGT()`, is now `RegisteredMessage`. `Message` is left to mean a message tree and its formats.
  - `hashMessage` in `gt-i18n/internal` is now `hashContent`: it hashes content in any data format, JSX included.
  - `LocaleConfig.formatMessageTree()` takes the data for its variables as `values`, not `variables`, as `formatMessageTree` does everywhere else. This also applies to `LocaleConfig` in `generaltranslation` and `I18nConfig` in `gt-i18n`.

### Patch Changes

- 8dde4bb: Rename `formatMessage` in `@generaltranslation/icu/parser` to `formatIcu`, and its options type `FormatMessageOptions` to `FormatIcuOptions`. It formats an ICU string, and the name now says so, like `icuToMessage` and `messageToIcu`. `@generaltranslation/icu/convert` no longer exports the `IcuMessage` type: `messageToIcu` returns `{ icu, formats }` as before. Nothing else changes: `formatMessage` in `@generaltranslation/format` and `generaltranslation` keeps its name and behavior.
- Updated dependencies [930e443]
- Updated dependencies [8dde4bb]
- Updated dependencies [84d0104]
  - @generaltranslation/icu@0.2.0-samsara.4

## 1.0.0-samsara.5

### Minor Changes

- 886232a: The data format of a message tree is named `MESSAGE_TREE`. It was `ICU_TREE`, which reads as the ICU parser's syntax tree, the one tree it is not; everything else already calls it a message tree (`MessageTree`, `formatMessageTree`, `messageTreeToIcu`).

  The name is part of what `hashSource` hashes, so every tagged-template message gets a new hash: regenerate the translations of `/unstable` messages. A server that still expects `ICU_TREE` rejects the new name, and the other way round.

## 1.0.0-samsara.4

### Minor Changes

- 7ef8d91: ICU dates and times format as ICU does. The named styles, as in `{d, date, medium}` and `{t, time, short}`, use Intl's `dateStyle` and `timeStyle`, and a date or time without a style is the medium style: `{d, date}` is `May 6, 2020` in `en-US`, not `5/6/2020`. Skeletons read `S` as fractional seconds, `B` as the day period and `O` or `v` as the time zone name, and `::unit/` keeps a compound unit such as `kilometer-per-hour`.
- 3c013b5: `@generaltranslation/icu` and `@generaltranslation/format` share one cache of Intl formatters, and take what they format with as arguments.
  - `formatMessage` and `formatMessageTree` cache the locale they resolve and the Intl formatters they build, instead of creating them on every call, and return a plain-text message tree as is. Messages that format a number, a plural or a date render about 20 times faster.
  - `@generaltranslation/icu` and `@generaltranslation/format` apply no defaults to their own parameters and read neither the host's time zone nor the clock. The `locales`, a message's `variables`, the `timeZone` of dates and times, and the `baseDate` of `formatRelativeTimeFromDate` are required, as are `LocaleConfig`'s `defaultLocale`, `locales` and `timeZone`.
  - `generaltranslation` is the only package that resolves what a caller leaves out: its formatting functions and `LocaleConfig` keep their optional arguments, and it reads the host's time zone, once for the process. gt-i18n formats through it and no longer fills in a default itself.
  - The cache holds at most 256 instances of each constructor. It had no limit.
  - gt-i18n cuts an ICU message with `$maxChars` using the terminator of its locale, as it does a plain string. It used the English one.

### Patch Changes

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

## 1.0.0-samsara.3

### Patch Changes

- Updated dependencies [b2aaf5e]
  - @generaltranslation/icu@0.2.0-samsara.2

## 1.0.0-samsara.2

### Minor Changes

- 4b6ea22: Message trees are a data format: `DataFormat` adds `'ICU_TREE'`, and `ContentByFormat` and `ContentFor` in `@generaltranslation/format/types` map each data format to its content, and `Content` covers every data format, message trees included. `hashSource` in `generaltranslation/id` hashes a message tree passed with `dataFormat: 'ICU_TREE'` like any other source, with its `context`, `maxChars` and `requiresReview`; object key order is ignored, and the format in the hashed data keeps tree keys apart from string and JSX keys. The API contract and runtime translation accept `ICU_TREE`.
- cc73381: Add experimental `gt-i18n/unstable` and `gt-i18n/unstable/internal` entries. Their API may change in any minor release and is not covered by semver. `t` is a tagged template (`` t`Hello, ${{ name }}!` `` or `` t({ context })`Save` ``) that builds a message tree from the template, hashes it with `hashSource`, and formats loaded tree translations without the ICU string parser. Helpers `plural`, `selectordinal`, `select`, `number`, `date`, `part`, `derive`, and `n` are exported from `gt-i18n/unstable`; framework packages use `createGT` and `getGT` from `gt-i18n/unstable/internal`. Missing tree translations render the source message and, in dev hot reload, are sent for runtime translation like string and JSX messages. Template text is always literal, including ICU syntax such as `#`. A bare value (`` t`Hi ${name}` ``) is an anonymous variable and `${{ name }}` a named one; either renders like a template literal (`true` as `'true'`, `12n` as `'12'`, `null` and `undefined` as nothing), and a `Date` is a type error that points to `date()`; helpers take either form, as in `plural({ count }, ...)` or `plural(count, ...)`. Plural and select branches are strings, or `part` templates when they hold placeholders, and a plain template literal with values in a branch is a type error; `n` is the count of the nearest plural (`` part`${n} items` ``). `derive()` inlines static text chosen in code; its argument must be typed as a string literal or a union of them, so the CLI can read every variant from the type.

  `Content` from `@generaltranslation/format/types` and `generaltranslation/types` replaces the `Translation` type, which `gt-i18n/types` no longer exports. Loaded catalogs, translation loaders, and the translations passed to React Core providers, gt-react-native's `LocaleTranslations`, and gt-svelte's `loadTranslations()` and `<GTProvider>` can hold message trees alongside string and JSX entries. Translation lookups and runtime translation take message trees with `$format: 'ICU_TREE'`, like any other format.

- 726168a: Move the ICU string parser to `@generaltranslation/icu/parser`. The root entry no longer exports `parse`, `formatMessage`, `printAST`, the syntax-tree types, `TYPE`, or `SKELETON_TYPE`; import them from `@generaltranslation/icu/parser` instead. `formatMessage` now parses to a message tree and formats it exactly like `formatMessageTree`, with the same types. This changes how plain values render in ICU strings, including through `formatMessage` in `@generaltranslation/format` and `generaltranslation` and the string API built on them: they format like a template literal, so `true` is `'true'`, `false` is `'false'`, and bigints and Dates in a plain `{value}` are text (`null` and `undefined` stay empty). Previously intl-messageformat's rules kept `true`, bigints and Dates as parts, which the string API joined with commas, as in `'before ,true, after'`.

  The root entry now ships without the parser and works with message trees, a compact JSON form of a message where text is a string, `#` is `0`, and each placeholder is a tuple such as `['count', 'plural', { one: [0, ' file'], other: [0, ' files'] }]`. It adds `formatMessageTree` for formatting them (plain values, Dates included, format as text, like a template literal, so the result is typed `string` unless a value is rich, such as a React element or a tag formatter's result), and `validateMessageTree` and `isMessageTree` for checking untrusted trees against the `MessageTree` type. The new `@generaltranslation/icu/internal` entry, shared by General Translation packages and not a public API, holds `buildMessageTree` for building canonical trees from template parts (template text is always literal, including `#`; a `pound` hole is the plural count) and `findConflictingFormat` for finding a variable with two formats ICU spells the same way, which a translation cannot tell apart. The new `@generaltranslation/icu/convert` entry converts ICU strings to message trees with `icuToMessageTree` and prints trees as ICU with `messageTreeToIcu`; printing writes Intl options as an ICU skeleton such as `::currency/USD` (or the named `percent` style) that `icuToMessageTree` reads back as the same format, so every ICU string it reads prints back, leaves out tree-only options with no ICU spelling (such as `timeZone`), and `icuToMessageTree(icu, { source })` restores those from the tree the string was printed from.

### Patch Changes

- Updated dependencies [726168a]
  - @generaltranslation/icu@0.2.0-samsara.1

## 1.0.0-samsara.1

### Major Changes

- bb107a8: Remove `typesVersions`. Subpath types such as `gt-next/server` now resolve only through `exports`, which needs `moduleResolution` `bundler` (TypeScript 5.0+) or `node16`/`nodenext` (TypeScript 4.7+). `moduleResolution` `node` (node10) is no longer supported, including its implicit use with `module: commonjs` in TypeScript 5.9 and earlier and in create-next-app projects from Next.js 13.4.10 and earlier.

## 0.1.13

### Patch Changes

- [#3142](https://github.com/generaltranslation/gt/pull/3142) [`1629092`](https://github.com/generaltranslation/gt/commit/16290925bb73460be5c05cfb5a7ba79d9b6eb60f) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Republish packages whose previous versions failed to publish

## 0.1.12

### Patch Changes

- [#3124](https://github.com/generaltranslation/gt/pull/3124) [`a812817`](https://github.com/generaltranslation/gt/commit/a81281746b2624c95c685a40bfc0ec0297f2b0b7) Thanks [@eoinest](https://github.com/eoinest)! - Cap the shared Intl instance cache and the number of Accept-Language entries read per request, so request-supplied locale strings can no longer grow server memory without bound.

## 0.1.11

### Patch Changes

- [#2907](https://github.com/generaltranslation/gt/pull/2907) [`622199e`](https://github.com/generaltranslation/gt/commit/622199edeb5376a4667ef544f44dba1a7096ae0b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Fix `formatListToParts` choosing a different connector than `formatList` for string and number items. A Spanish list now reads "Fernando e Isabel" and "7 u 8" instead of "Fernando y Isabel" and "7 o 8", and a Hebrew list attaches "ו" to a Hebrew word without a hyphen.

## 0.1.10

### Patch Changes

- [#2718](https://github.com/generaltranslation/gt/pull/2718) [`7aae545`](https://github.com/generaltranslation/gt/commit/7aae545bd9e65148b8cbf98a4df3ce750ab1cdbf) Thanks [@eoinest](https://github.com/eoinest)! - fix(format): stop revalidating configured locales on every `requiresTranslation` and `determineLocale` call when `customMapping` uses object entries with a `code`, which slowed server renders that look up many messages

## 0.1.10-samsara.0

### Patch Changes

- Updated dependencies [0604209]
  - @generaltranslation/icu@0.1.3-samsara.0

## 0.1.9

### Patch Changes

- [#2288](https://github.com/generaltranslation/gt/pull/2288) [`90109bf`](https://github.com/generaltranslation/gt/commit/90109bf9ec4900819023176320629a5069fd7b51) Thanks [@eoinest](https://github.com/eoinest)! - Preserve configured locale identities across negotiation, routing, hooks, cookies, translation loaders, and caches, including when GT services are enabled. For example, configuring `en-gb` keeps that spelling in application-facing values while GT service requests and formatting use `en-GB`.

  Locale negotiation accepts equivalent spellings and returns a configured identity, preserving exact matches between distinct aliases for the same language. This also applies to request-header negotiation: an `Accept-Language` preference of `fr` can resolve to a configured `brand-french` alias. Preserve support for legacy tags such as `sh` and `cnr`, and retain existing custom mappings when validating partial `setConfig()` updates.

  Translation loaders and local filenames must use the configured identity: a loader for configured `en-gb` receives `en-gb`, not `en-GB`. Configure canonical spelling instead if the application requires it. Custom mapping `code` values must use canonical spelling, for example `'en-gb': { code: 'en-GB' }`. Canonicalize locales at GT service boundaries, including nested source-file locales in translation uploads and requests through the shared CLI/Sanity adapter. Require canonical locale codes or explicit custom mappings for CLI commands that use GT translation services. For example, using `en-us` with the API requires `customMapping: { "en-us": { "code": "en-US" } }`; otherwise the command exits with guidance before running the translation workflow. Local-only commands and dry runs retain their existing validation. Restore configured identities in service metadata; without a corresponding requested identity, use the first matching configured locale.

  Align server/browser locale values and expose the configured locale list through `useLocales()`. In Next.js, preserve configured identities in localized paths, route overrides, and locale availability. Resolve unsupported locale preferences before deciding whether to prefix the default locale, and cache locale resolution during middleware initialization.

  For Next.js App Router, read locale and region from server-provided conditions. Setters write request cookies and retain pending values for the refresh callback; hooks keep reading the current server conditions until a new snapshot arrives, including when a locale switch is rejected. Use `router.refresh()` on Next.js 16.1 and newer and a document reload on older versions to avoid stale layout/provider snapshots after middleware redirects. Detect this capability at build time, retain the existing document reload when returning to the default locale, and leave other React integrations' cookie-backed behavior unchanged. This adds no request-time cookie reads and does not change App Router's existing `enableI18n` behavior.

## 0.1.8

### Patch Changes

- [#2068](https://github.com/generaltranslation/gt/pull/2068) [`f2204b9`](https://github.com/generaltranslation/gt/commit/f2204b990278865c54d14d337392930ea1ec31bf) Thanks [@eoinest](https://github.com/eoinest)! - Represent React's persisted boolean and null rich-content values in the shared
  JSX wire types used by framework runtimes and translation catalogs.

## 0.1.5-iris.0

### Patch Changes

- f2204b9: Represent React's persisted boolean and null rich-content values in the shared
  JSX wire types used by framework runtimes and translation catalogs.
- 5d8b78a: Migrate the package license from FSL-1.1-ALv2 to MIT.
- Updated dependencies [5d8b78a]
  - @generaltranslation/icu@0.1.2-iris.0

## 0.1.7

### Patch Changes

- [#2109](https://github.com/generaltranslation/gt/pull/2109) [`bb08d8c`](https://github.com/generaltranslation/gt/commit/bb08d8cc5df87c71dd2a31416087821dbae38aa8) Thanks [@eoinest](https://github.com/eoinest)! - Reuse the prepared configured-locale scope when deciding whether a locale requires translation.

## 0.1.6

### Patch Changes

- [#2108](https://github.com/generaltranslation/gt/pull/2108) [`d0ae632`](https://github.com/generaltranslation/gt/commit/d0ae632ac0cd53600f6b893c23754dde06fbe808) Thanks [@eoinest](https://github.com/eoinest)! - Prepare and reuse an indexed configured-locale scope when determining the best supported locale.

## 0.1.5

### Patch Changes

- [#2074](https://github.com/generaltranslation/gt/pull/2074) [`240a65e`](https://github.com/generaltranslation/gt/commit/240a65e9305a74cdfd4df07537fb4cfae8a2eac8) Thanks [@eoinest](https://github.com/eoinest)! - Migrate the package license from FSL-1.1-ALv2 to MIT.

- Updated dependencies [[`240a65e`](https://github.com/generaltranslation/gt/commit/240a65e9305a74cdfd4df07537fb4cfae8a2eac8)]:
  - @generaltranslation/icu@0.1.2

## 0.1.4

### Patch Changes

- Updated dependencies [[`e55aaa9`](https://github.com/generaltranslation/gt/commit/e55aaa9cfdf6dfe3ab96d0eea927f255b66cd20d)]:
  - @generaltranslation/icu@0.1.1

## 0.1.3

### Patch Changes

- [#1929](https://github.com/generaltranslation/gt/pull/1929) [`f53bb5e`](https://github.com/generaltranslation/gt/commit/f53bb5ea4b4989a2a4ad3aebf464011f01e029ad) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Replace the FormatJS ICU parser and runtime formatter dependencies with the new dependency-free `@generaltranslation/icu` package.

- Updated dependencies [[`f53bb5e`](https://github.com/generaltranslation/gt/commit/f53bb5ea4b4989a2a4ad3aebf464011f01e029ad)]:
  - @generaltranslation/icu@0.1.0

## 0.1.2

### Patch Changes

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`d48604e`](https://github.com/generaltranslation/gt/commit/d48604e2171aa84c76873cacb6eb8d43c2f17546) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Trigger an odysseus prerelease patch for all publishable packages.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`88f3a2e`](https://github.com/generaltranslation/gt/commit/88f3a2e0f304fdd19891afac0b41954edc9497c6) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Trigger an Odysseus patch release for format utilities.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`5752fe8`](https://github.com/generaltranslation/gt/commit/5752fe81bf5b5deaae878638e0de99959bf719be) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Organize package entrypoint exports and replace re-export-only imports with direct export declarations.

## 0.1.2-odysseus.1

### Patch Changes

- [#1678](https://github.com/generaltranslation/gt/pull/1678) [`4b97bc3`](https://github.com/generaltranslation/gt/commit/4b97bc360b2869bbb6e5f214589ef84f6d58a660) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Organize package entrypoint exports and replace re-export-only imports with direct export declarations.

## 0.1.2-odysseus.0

### Patch Changes

- [#1508](https://github.com/generaltranslation/gt/pull/1508) [`cc1499d`](https://github.com/generaltranslation/gt/commit/cc1499d12789ffd7ee3c6ca20d2eec734a1c9575) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Trigger an odysseus prerelease patch for all publishable packages.

- [#1628](https://github.com/generaltranslation/gt/pull/1628) [`620621a`](https://github.com/generaltranslation/gt/commit/620621aceeafedbb958884cacc5495736191b065) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Trigger an Odysseus patch release for format utilities.

## 0.1.1

### Patch Changes

- [#1416](https://github.com/generaltranslation/gt/pull/1416) [`bb3624e`](https://github.com/generaltranslation/gt/commit/bb3624e58546c334c04370a1f5a262238bd040fa) Thanks [@bgub](https://github.com/bgub)! - Honor custom locale region display-name overrides and simplify shared locale formatting helpers.

## 0.1.0

### Minor Changes

- [#1397](https://github.com/generaltranslation/gt/pull/1397) [`73f3ac1`](https://github.com/generaltranslation/gt/commit/73f3ac1308df11c1e6230c13c1999bfc5f6afc99) Thanks [@bgub](https://github.com/bgub)! - Extract locale and formatting primitives into the new `@generaltranslation/format` package and update `generaltranslation/core` to re-export the shared helpers.

## 0.0.1

### Minor Changes

- Initial locale and formatting primitives package.
