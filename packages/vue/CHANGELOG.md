# gt-vue

## 12.3.0

### Patch Changes

- [#3466](https://github.com/generaltranslation/gt/pull/3466) [`99ab369`](https://github.com/generaltranslation/gt/commit/99ab36998a9e91529bdf9d72169030e33c8ec61f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Editors now suggest settings for the integration selected by `$schema` in `gt.config.json`. For example, `localeRouting` is available in the Next.js and TanStack Start schemas, and Blood no longer suggests JavaScript runtime options. Editors may flag unsupported top-level settings that previously passed validation. The CLI and SDKs still load existing configurations as before.
- Updated dependencies [[`99ab369`](https://github.com/generaltranslation/gt/commit/99ab36998a9e91529bdf9d72169030e33c8ec61f), [`9b95d82`](https://github.com/generaltranslation/gt/commit/9b95d82c8f7f5b95a582dceb3b1e24f2d203f969)]:
  - generaltranslation@12.3.0
  - gt-i18n@12.3.0
  - @generaltranslation/web@12.3.0
  - @generaltranslation/format@12.3.0

## 12.2.1

### Patch Changes

- Updated dependencies [[`4c42fd5`](https://github.com/generaltranslation/gt/commit/4c42fd50f7677fbff80915ad44b26855545cb593)]:
  - @generaltranslation/web@12.2.1
  - generaltranslation@12.2.1
  - @generaltranslation/format@12.2.1
  - gt-i18n@12.2.1

## 12.2.0

### Patch Changes

- Updated dependencies [[`06aa89b`](https://github.com/generaltranslation/gt/commit/06aa89bdff23de75af08ff68de1b4a76149258c0)]:
  - @generaltranslation/format@12.2.0
  - generaltranslation@12.2.0
  - gt-i18n@12.2.0
  - @generaltranslation/web@12.2.0

## 12.1.0

### Patch Changes

- [#3433](https://github.com/generaltranslation/gt/pull/3433) [`a12080c`](https://github.com/generaltranslation/gt/commit/a12080c0d41b3629db8245c95964e15527fc73a7) Thanks [@eoinest](https://github.com/eoinest)! - Update package READMEs with concise descriptions, installation commands, and links to the relevant documentation.
- Updated dependencies [[`a12080c`](https://github.com/generaltranslation/gt/commit/a12080c0d41b3629db8245c95964e15527fc73a7)]:
  - generaltranslation@12.1.0
  - @generaltranslation/format@12.1.0
  - gt-i18n@12.1.0
  - @generaltranslation/web@12.1.0

## 12.0.0

`gt-vue` now shares configuration and cached translations across apps. Each app keeps its own locale. Tagged templates replace plain string lookups.

### Upgrading

Upgrade `gt-vue` and the `gt` CLI together. **After updating your code, run `gt migrate` before your first v12 `gt translate` or `gt stage`, including in CI.** Once you upload the new version, you can’t migrate existing translations into it.

#### Initialize once, then create a plugin per app

Move `defaultLocale`, `loadTranslations`, `customMapping` and `localeCookieName` from `createGT()` to `initializeGT()` at module scope. Both the initializer and `gt.config.json` require `defaultLocale`. Remove `enableI18n` from the file. Without targets in `locales`, only the source locale is available.

```ts
import { createGT, initializeGT } from 'gt-vue';

initializeGT({ defaultLocale: 'en', locales: ['fr'], loadTranslations });
app.use(createGT({ locale: 'fr' }));
```

To load translations from the GT CDN, pass `projectId` and omit `loadTranslations`. The browser checks the explicit locale, cookie and browser languages in order. A failed `setLocale()` rejects without changing the locale or cookie.

- **SSR** — Initialize on both server and client. For each request, get `locale` from `parseLocale(request)` and `translations` from `await getTranslationsSnapshot(locale)`. Pass `{ locale, translations }` to `createGT()` on the server, then serialize those values for the client’s `createGT()` call during hydration.
- **Browser-only SPAs** — Move `initializeGTSPA`, `InitializeGTSPAOptions` and module-level `t` imports from `gt-vue` to `gt-vue/spa`, which also exports `m`. Await `initializeGTSPA()` before dynamically importing your app. Install the returned plugin with `app.use()`. Skip `initializeGT()`.

#### Convert messages in Vue files and shared modules

With `const t = useGT()`, replace `t('Save')` with `` t`Save` `` and `t('Save', { $context: 'button' })` with `` t({ context: 'button' })`Save` ``. Braces like `{name}` remain literal. For dynamic values, use `` t`Hello, ${{ name }}!` ``. Evaluate translations in templates or `computed()` so they update with the locale.

- `msg('Save')` still works for a single literal. Replace `msg(['Save', 'Cancel'])` with ``[msg`Save`, msg`Cancel`]``.
- Move context from the second argument of `msg()` or `m()` onto `msg`. With `const m = useMessages()`, write ``m(msg({ context: 'button' })`Save`)``. The second argument to `m()` now overrides values.
- Replace `GTFunction`, `GTStringOptions` and `MessagesFunction` with `GT`, `GTOptions` and `M`, respectively.

#### Update Vue templates

Import `Select` in place of `Branch` and change `<Branch :branch="role">` to `<Select :value="role">`. In `<Select>` and `<Plural>`, move `#other` or the `other` attribute into the default slot.

```vue
<T>
  <Plural :n="count">
    <template #_0>No files</template>
    <template #one>One file</template>
    <N /> files
  </Plural>
</T>
```

Exact counts (`#_0`, `#_1`) take precedence over locale categories (`#zero`, `#one`, `#two`). Replace `#singular` and `#dual` with `#one` and `#two`, and `#plural` with the default slot. `<N />` displays the nearest `<Plural>` or `<Ordinal>` count.

Remove the `locales` prop from `<Plural>`, `<Num>`, `<Currency>` and `<DateTime>`. They use the active locale, or the source locale when `<T>` falls back to source text.

- Bind a `number` or `bigint` to `:value` on `<Num>` and `<Currency>`. Convert numeric strings first. `<Currency>` requires `currency`. Use `currency="USD"` for the old default.
- Pass a `Date` or millisecond timestamp to `<DateTime>`. Dates default to medium style and use the configured time zone. Formatters default to Latin digits and the Gregorian calendar.

#### Migrate catalogs

Plain strings become message trees. Both tagged messages and `<T>` blocks with branches or unnamed variables get new hashes. In local JSON files, preserve each variable’s ID (`i`). A static `name` on `<Var>` or a formatter labels the value for translators.

Follow the [v12 migration guide](https://generaltranslation.com/docs/cli/v12/migration-v12) to preview matches, migrate and regenerate catalogs. Review unmatched branches for retranslation. Use `gt migrate --local` only if you manage translations entirely outside the GT platform.

### Highlights

- Add `gtVue()` from `gt-vue/vite` on Vite 6 or later for on-demand development translations.
- Format relative times with `<RelativeTime :value="-3" unit="day" />`.
- Alias `gt-vue` and `gt-vue/spa` to `gt-vue/testing` to render a fixed locale and catalog without installing a plugin.

## 12.0.0-samsara.23

### Patch Changes

- generaltranslation@12.0.0-samsara.23
  - gt-i18n@12.0.0-samsara.23
  - @generaltranslation/format@12.0.0-samsara.23

## 12.0.0-samsara.22

### Patch Changes

- 20222d5: Clarify parameter, option and component prop descriptions and defaults in IntelliSense and the v12 SDK reference. Runtime behavior is unchanged.
- Updated dependencies [20222d5]
  - @generaltranslation/format@12.0.0-samsara.22
  - generaltranslation@12.0.0-samsara.22
  - gt-i18n@12.0.0-samsara.22

## 12.0.0-samsara.21

### Patch Changes

- generaltranslation@12.0.0-samsara.21
  - @generaltranslation/format@12.0.0-samsara.21
  - gt-i18n@12.0.0-samsara.21

## 12.0.0-samsara.20

### Patch Changes

- generaltranslation@12.0.0-samsara.20
  - gt-i18n@12.0.0-samsara.20
  - @generaltranslation/format@12.0.0-samsara.20

## 12.0.0-samsara.19

### Patch Changes

- Updated dependencies [be8f9b0]
- Updated dependencies [d666481]
  - gt-i18n@12.0.0-samsara.19
  - generaltranslation@12.0.0-samsara.19
  - @generaltranslation/format@12.0.0-samsara.19

## 12.0.0-samsara.18

### Patch Changes

- Updated dependencies [8525f79]
  - generaltranslation@12.0.0-samsara.18
  - gt-i18n@12.0.0-samsara.18
  - @generaltranslation/format@12.0.0-samsara.18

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

- 67eeb1d: More fixes found by checking every array and record lookup (`noUncheckedIndexedAccess`):

  - `gt-payload`: a translation whose inline tag has a negative number, such as `data-gt-link--1`, is reported as an unknown link or text style, on an element without text too. It passed validation and produced a node with no type.
  - `gt-sanity`: an array member whose HTML holds no block, such as an empty `<div></div>`, is left out like any other member that cannot be read; it became a block with no children. A translation status the API does not return counts as not found.
  - `gt-vue`: a `<Branch>` or `<Plural>` option named like an `Object.prototype` member, such as `constructor`, no longer reads the inherited value.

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

## 1.0.0-samsara.8

### Patch Changes

- Updated dependencies [8954422]
- Updated dependencies [d0e7543]
  - generaltranslation@10.0.0-samsara.14
  - gt-i18n@2.0.0-samsara.15

## 1.0.0-samsara.7

### Patch Changes

- Updated dependencies [1c1fd0a]
- Updated dependencies [c5273e3]
- Updated dependencies [22a0875]
- Updated dependencies [12b611f]
- Updated dependencies [acb0627]
- Updated dependencies [8e0bda7]
  - gt-i18n@2.0.0-samsara.14
  - generaltranslation@10.0.0-samsara.13
  - @generaltranslation/format@1.0.0-samsara.13

## 1.0.0-samsara.6

### Patch Changes

- Updated dependencies [99eb3e9]
- Updated dependencies [d170ec4]
- Updated dependencies [0f56da8]
  - gt-i18n@2.0.0-samsara.13

## 1.0.0-samsara.5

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

### Patch Changes

- 90042b1: `formatCurrency()` and `GTIntl.formatCurrency()` format in the currency they are given, whatever the options say. `formatCurrency(5, 'EUR', { locales: 'en-US', currency: 'USD' })` returned `$5.00` and `{ style: 'percent' }` returned `500%`; both now return `€5.00`. In gt-react and gt-svelte, `<Currency>` with `options={{ style: 'percent' }}` renders money again.

  **Breaking:** the option types no longer accept `currency` or `style`. An options literal that passes either stops compiling, even `{ style: 'currency' }`. A saved options object that holds them can still compile, and both are ignored when it is formatted, so check those too. Remove `style`, and pass the currency as the second argument:

  ```diff
  - formatCurrency(5, 'EUR', { locales: 'en-US', style: 'currency', currency: 'USD' })
  + formatCurrency(5, 'USD', { locales: 'en-US' })
  ```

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
  - gt-i18n@2.0.0-samsara.12

## 0.2.0-samsara.4

### Patch Changes

- Updated dependencies [622199e]
- Updated dependencies [fcc6f14]
- Updated dependencies [3bedb87]
- Updated dependencies [7d841de]
- Updated dependencies [c8e2b0b]
- Updated dependencies [e70da5f]
  - @generaltranslation/format@1.0.0-samsara.11
  - gt-i18n@2.0.0-samsara.11
  - generaltranslation@10.0.0-samsara.11

## 0.2.0-samsara.3

### Minor Changes

- cdee423: `<Num>`, `<Currency>`, `<DateTime>`, `<RelativeTime>`, `<Plural>` and translated `<T>` content format in the locale they render in, alone. The default locale is no longer tried behind it when `Intl` has no data for that locale, which then formats in the browser's or the host's locale.

  The `locales` prop reaches `Intl` as it is given: the active locale and the default locale are no longer added after it. To keep a fallback, list it: `<Num locales={[locale, defaultLocale]}>`.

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

### Patch Changes

- Updated dependencies [2c3f4f6]
- Updated dependencies [2c3f4f6]
- Updated dependencies [cdee423]
- Updated dependencies [c30676f]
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
  - @generaltranslation/format@1.0.0-samsara.10
  - gt-i18n@2.0.0-samsara.10

## 0.2.0-samsara.2

### Minor Changes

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

- 63b6748: Each package ships `config-schema.json`, the JSON Schema of a `gt.config.json` for a project that uses it: the gt CLI's keys and the package's own, and no others. Point `$schema` at it, as `gt init` does: `"$schema": "./node_modules/gt-next/config-schema.json"`.
- 44a3832: - gt-vue's `<Num>`, `<Currency>` and `<DateTime>` format through `generaltranslation`'s formatters, as gt-react's do. They reuse one `Intl` formatter per locale and options, where they built a new one on every render, and they print what gt-react prints: Latin digits and the Gregorian calendar, so `<Num :value="1234.5"/>` in `ar-EG` is `1,234.5`, not `١٬٢٣٤٫٥`. A `<DateTime>` without a `timeZone` is still in the host's.
  - The region selector builds one `Intl.Collator` to sort its regions, not one per comparison.

### Patch Changes

- ea429a2: Locale options now take their types from `GTConfig` or `LocaleConfig` instead of repeating them: `VueCompilerOptions`, gt-vue's `CreateGTOptions` and `InitializeGTSPAOptions`, gt-sanity's `GTPluginConfig`, gt-payload's `GtPluginOptions` and the gt-react-native plugin's `config` option. The accepted values are unchanged. gt-sanity links to the dashboard URL from `generaltranslation`.
- 2d7f9bd: Remove runtime checks that TypeScript already guarantees and duplicated locale resolution. gt-react's browser condition store now resolves the locale once on initialization and server updates, and gt-vue's `initializeGTSPA()` builds its locale matcher once instead of on every lookup. Translation hashes do not change.

  Two observable changes:
  - `generaltranslation`: runtime translation results from the General Translation API are no longer shape-checked on the client; their type comes from the generated API client. A successful result whose `translation` did not match its `dataFormat` used to become `{ success: false, error: 'Invalid translation returned', code: 500 }`; it is now returned as the service sent it. Failed requests, missing entries (`'No translation returned'`) and network errors behave as before.
  - `gt-tanstack-start`: request locales are now resolved against the configuration that `initializeGT()` already loaded, instead of a copy rebuilt on every request. That configuration always includes `defaultLocale` among the supported locales, so with `defaultLocale: 'en'`, `locales: ['fr']` and `Accept-Language: en, fr`, the request locale is now `en` (previously `fr`), matching path-based locale detection.

- 943c094: `gt-vue` imports `HTML_CONTENT_PROPS` from the `@generaltranslation/format` root and `decodeOptions` from the `gt-i18n` root, because the types-only subpaths are removed. Bundlers still tree-shake both imports, and locale matching still loads lazily. Code that runs in plain Node without a bundler, such as unbundled SSR, now loads the `@generaltranslation/format` and `gt-i18n` root modules when it imports `gt-vue`.
- 82999f0: Import format types and `HTML_CONTENT_PROPS` from `@generaltranslation/format` instead of `generaltranslation`. No public API change.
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
- Updated dependencies [ba09ee2]
- Updated dependencies [82999f0]
- Updated dependencies [96f428a]
- Updated dependencies [3832c15]
- Updated dependencies [2d7f9bd]
- Updated dependencies [943c094]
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
  - @generaltranslation/format@1.0.0-samsara.9

## 0.1.31

### Patch Changes

- Updated dependencies [[`1629092`](https://github.com/generaltranslation/gt/commit/16290925bb73460be5c05cfb5a7ba79d9b6eb60f)]:
  - @generaltranslation/format@0.1.13
  - generaltranslation@9.5.15
  - gt-i18n@1.0.47

## 0.1.30

### Patch Changes

- Updated dependencies [[`a812817`](https://github.com/generaltranslation/gt/commit/a81281746b2624c95c685a40bfc0ec0297f2b0b7), [`b7547d9`](https://github.com/generaltranslation/gt/commit/b7547d9b175143c0431fa575022d390827cb46db)]:
  - @generaltranslation/format@0.1.12
  - gt-i18n@1.0.46
  - generaltranslation@9.5.14

## 0.1.29

### Patch Changes

- Updated dependencies [[`622199e`](https://github.com/generaltranslation/gt/commit/622199edeb5376a4667ef544f44dba1a7096ae0b)]:
  - @generaltranslation/format@0.1.11
  - generaltranslation@9.5.13
  - gt-i18n@1.0.45

## 0.1.28

### Patch Changes

- Updated dependencies [[`25a88c9`](https://github.com/generaltranslation/gt/commit/25a88c9ffd6c8b6c68adc871e8b572ce590c0d9c)]:
  - gt-i18n@1.0.44

## 0.1.28-samsara.1

### Patch Changes

- generaltranslation@10.0.0-samsara.8
- @generaltranslation/format@1.0.0-samsara.8
- gt-i18n@2.0.0-samsara.8

## 0.1.28-samsara.0

### Patch Changes

- Updated dependencies [27c26cd]
- Updated dependencies [27c26cd]
  - gt-i18n@2.0.0-samsara.7
  - @generaltranslation/format@1.0.0-samsara.7
  - generaltranslation@10.0.0-samsara.7

## 0.1.27

### Patch Changes

- Updated dependencies [[`7aae545`](https://github.com/generaltranslation/gt/commit/7aae545bd9e65148b8cbf98a4df3ce750ab1cdbf)]:
  - @generaltranslation/format@0.1.10
  - generaltranslation@9.5.12
  - gt-i18n@1.0.43

## 0.1.27-samsara.3

### Patch Changes

- Updated dependencies [6440bd1]
- Updated dependencies [f88a4dc]
- Updated dependencies [8dde4bb]
- Updated dependencies [ada6894]
  - @generaltranslation/format@1.0.0-samsara.6
  - generaltranslation@10.0.0-samsara.6
  - gt-i18n@2.0.0-samsara.6

## 0.1.27-samsara.2

### Patch Changes

- Updated dependencies [886232a]
  - generaltranslation@10.0.0-samsara.5
  - @generaltranslation/format@1.0.0-samsara.5
  - gt-i18n@2.0.0-samsara.5

## 0.1.27-samsara.1

### Patch Changes

- Updated dependencies [7ef8d91]
- Updated dependencies [7ef8d91]
- Updated dependencies [3c013b5]
  - @generaltranslation/format@1.0.0-samsara.4
  - generaltranslation@10.0.0-samsara.4
  - gt-i18n@2.0.0-samsara.4

## 0.1.27-samsara.0

### Patch Changes

- Updated dependencies [cf23e00]
  - generaltranslation@10.0.0-samsara.3
  - gt-i18n@2.0.0-samsara.3

## 0.1.26

### Patch Changes

- Updated dependencies [[`b3c3647`](https://github.com/generaltranslation/gt/commit/b3c3647239a6c44c3549e722b7001b83624865f8)]:
  - generaltranslation@9.5.11
  - gt-i18n@1.0.42

## 0.1.25

### Patch Changes

- Updated dependencies [[`e1c64a3`](https://github.com/generaltranslation/gt/commit/e1c64a3c27c7a05ffeb81eb2d04ace795d0c3ab5)]:
  - generaltranslation@9.5.10
  - gt-i18n@1.0.41

## 0.1.25-samsara.1

### Patch Changes

- generaltranslation@10.0.0-samsara.2
- @generaltranslation/format@1.0.0-samsara.3
- gt-i18n@2.0.0-samsara.2

## 0.1.25-samsara.0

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
  - @generaltranslation/format@1.0.0-samsara.2
  - gt-i18n@2.0.0-samsara.1

## 0.1.24

### Patch Changes

- Updated dependencies [[`c460193`](https://github.com/generaltranslation/gt/commit/c46019337dda8440a7174d783ad94a0f9b15f79a)]:
  - generaltranslation@9.5.9
  - gt-i18n@1.0.40

## 0.1.24-samsara.0

### Patch Changes

- Updated dependencies [da7af80]
- Updated dependencies [bb107a8]
- Updated dependencies [85eab51]
- Updated dependencies [002f579]
  - generaltranslation@10.0.0-samsara.0
  - @generaltranslation/format@1.0.0-samsara.1
  - gt-i18n@2.0.0-samsara.0

## 0.1.23

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.8
  - gt-i18n@1.0.39

## 0.1.23-samsara.0

### Patch Changes

- generaltranslation@9.5.8-samsara.0
- @generaltranslation/format@0.1.10-samsara.0
- gt-i18n@1.0.39-samsara.0

## 0.1.22

### Patch Changes

- Updated dependencies [[`c220f39`](https://github.com/generaltranslation/gt/commit/c220f39182a61be3d8139bfe18c5bced0f2956dc)]:
  - generaltranslation@9.5.7
  - gt-i18n@1.0.38

## 0.1.21

### Patch Changes

- Updated dependencies [[`fe9f4b8`](https://github.com/generaltranslation/gt/commit/fe9f4b898548b94d7809be18f5e0dd9e80987428)]:
  - generaltranslation@9.5.6
  - gt-i18n@1.0.37

## 0.1.20

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.5
  - gt-i18n@1.0.36

## 0.1.19

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.4
  - gt-i18n@1.0.35

## 0.1.18

### Patch Changes

- Updated dependencies [[`24db902`](https://github.com/generaltranslation/gt/commit/24db9022171bb47160545d94691ba528d93a08f3)]:
  - generaltranslation@9.5.3
  - gt-i18n@1.0.34

## 0.1.17

### Patch Changes

- Updated dependencies [[`458398d`](https://github.com/generaltranslation/gt/commit/458398de6b89cb7124a838581cc5660aac25574b)]:
  - generaltranslation@9.5.2
  - gt-i18n@1.0.33

## 0.1.16

### Patch Changes

- Updated dependencies [[`5d75eb4`](https://github.com/generaltranslation/gt/commit/5d75eb475a9e36a61845f0368566a9d40466251c)]:
  - generaltranslation@9.5.1
  - gt-i18n@1.0.32

## 0.1.15

### Patch Changes

- Updated dependencies [[`87fa5b1`](https://github.com/generaltranslation/gt/commit/87fa5b17cc2dcd265bc96ab77259e4bc4a6c987f), [`78e3a57`](https://github.com/generaltranslation/gt/commit/78e3a57c19caffe8fbce2e9bc74e573071d662e8), [`0e87e42`](https://github.com/generaltranslation/gt/commit/0e87e42ac5d93a1c9ee1f5993d074d4c9a4ae387), [`370c31f`](https://github.com/generaltranslation/gt/commit/370c31f975cd1d2bfa9609ea1827c2900f812665), [`c734b08`](https://github.com/generaltranslation/gt/commit/c734b084f0a50d1b2787c86ec790403f88803650), [`322e927`](https://github.com/generaltranslation/gt/commit/322e9279b7efb17faf220e626a5a3696efc5d863), [`052d499`](https://github.com/generaltranslation/gt/commit/052d499556f3dcf7c6801d2ba91399783608e70b), [`d5649a4`](https://github.com/generaltranslation/gt/commit/d5649a4d9711c3f752a1706348398935bf44e8e1), [`abc7fea`](https://github.com/generaltranslation/gt/commit/abc7feaeb8be41709178d34db550d7af36c809af)]:
  - generaltranslation@9.5.0
  - gt-i18n@1.0.31

## 0.1.14

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.4.3
  - gt-i18n@1.0.30

## 0.1.13

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.4.2
  - gt-i18n@1.0.29

## 0.1.12

### Patch Changes

- Updated dependencies [[`90109bf`](https://github.com/generaltranslation/gt/commit/90109bf9ec4900819023176320629a5069fd7b51)]:
  - @generaltranslation/format@0.1.9
  - generaltranslation@9.4.1
  - gt-i18n@1.0.28

## 0.1.11

### Patch Changes

- Updated dependencies [[`50098c6`](https://github.com/generaltranslation/gt/commit/50098c68e33b13585dde418e227cfca1cef3bf7e), [`5f5843b`](https://github.com/generaltranslation/gt/commit/5f5843b94066d9ee9c0703722105a189d2a4e3d5)]:
  - generaltranslation@9.4.0
  - gt-i18n@1.0.27

## 0.1.10

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.3.1
  - gt-i18n@1.0.26

## 0.1.9

### Patch Changes

- Updated dependencies [[`8e59be2`](https://github.com/generaltranslation/gt/commit/8e59be28c129b4b9509ce8897156de3282b2a295)]:
  - generaltranslation@9.3.0
  - gt-i18n@1.0.25

## 0.1.8

### Patch Changes

- Updated dependencies [[`8725a5c`](https://github.com/generaltranslation/gt/commit/8725a5c9235926cf1653a9306cca44045874c0dc), [`0e5d7e0`](https://github.com/generaltranslation/gt/commit/0e5d7e0efd48f98659a8229f7e48273070981f5b), [`3c33a75`](https://github.com/generaltranslation/gt/commit/3c33a75c738c2f433cfdf4e19d75b189c0100f38), [`4496e16`](https://github.com/generaltranslation/gt/commit/4496e161d7885f329bdfd7f4d04a7a58ed12d9d1), [`6ac4ba3`](https://github.com/generaltranslation/gt/commit/6ac4ba33a0230fb8aecae7c7677cfd38c361bd9c)]:
  - generaltranslation@9.2.0
  - gt-i18n@1.0.24

## 0.1.7

### Patch Changes

- Updated dependencies [[`de66e5f`](https://github.com/generaltranslation/gt/commit/de66e5f41e05f22d51661faacae78b4fb3d86035)]:
  - generaltranslation@9.1.13
  - gt-i18n@1.0.23

## 0.1.6

### Patch Changes

- Updated dependencies [[`44aabc7`](https://github.com/generaltranslation/gt/commit/44aabc734d99fab4fcab7faedc84d20b5772bde3)]:
  - generaltranslation@9.1.12
  - gt-i18n@1.0.22

## 0.1.5

### Patch Changes

- Updated dependencies [[`091c964`](https://github.com/generaltranslation/gt/commit/091c964b45eba191d6e35bc1cdb93cc3683a3f71), [`b8a9679`](https://github.com/generaltranslation/gt/commit/b8a96797860f2bb7b12f3c307d47c9b1fead2096)]:
  - generaltranslation@9.1.11
  - gt-i18n@1.0.21

## 0.1.4

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.1.10
  - gt-i18n@1.0.20

## 0.1.3

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.1.9
  - gt-i18n@1.0.19

## 0.1.2

### Patch Changes

- Updated dependencies [[`34845f9`](https://github.com/generaltranslation/gt/commit/34845f92d64fd9c94a712e4710e8958022066b7b)]:
  - generaltranslation@9.1.8
  - gt-i18n@1.0.18

## 0.1.1

### Patch Changes

- [#2130](https://github.com/generaltranslation/gt/pull/2130) [`b25c1d8`](https://github.com/generaltranslation/gt/commit/b25c1d87def728352d3dc089d954ef48bb3bd40e) Thanks [@eoinest](https://github.com/eoinest)! - Support custom locale mappings in request-scoped `createGT()` plugins.

## 0.1.0

### Minor Changes

- [#2012](https://github.com/generaltranslation/gt/pull/2012) [`8d376e2`](https://github.com/generaltranslation/gt/commit/8d376e23c80828dfd8756e2f0fbf0f7725e0f178) Thanks [@eoinest](https://github.com/eoinest)! - Add a lightweight Vue 3 runtime with catalog-backed string and rich-content
  translation, cookie-backed reactive locale switching, child-only variables,
  and typed value props for number, currency, and date formatting. Browser SPAs
  restore the locale from a configurable cookie, while an explicit server locale
  wins during SSR hydration.

### Patch Changes

- [#2068](https://github.com/generaltranslation/gt/pull/2068) [`f2204b9`](https://github.com/generaltranslation/gt/commit/f2204b990278865c54d14d337392930ea1ec31bf) Thanks [@eoinest](https://github.com/eoinest)! - Translate statically authored custom-component default slots, preserve authored
  Fragments, and align Branch and Plural wire values, rendering fallbacks, and
  locale selection with React. Add React-compatible `context`, `id`, `maxChars`,
  and `requiresReview` metadata to `<T>`, including compiler-facing `$` aliases.

- [#2080](https://github.com/generaltranslation/gt/pull/2080) [`5d8b78a`](https://github.com/generaltranslation/gt/commit/5d8b78a1085d5dadc5bdc7435b3c6addf8981c38) Thanks [@eoinest](https://github.com/eoinest)! - Migrate the package license from FSL-1.1-ALv2 to MIT.

- [#2090](https://github.com/generaltranslation/gt/pull/2090) [`95b48df`](https://github.com/generaltranslation/gt/commit/95b48df677d27f41a336f13e01ae7aa9aa484c73) Thanks [@eoinest](https://github.com/eoinest)! - Add browser SPA initialization and synchronous module-level `t()` translations
  to gt-vue.
- Updated dependencies [[`f2204b9`](https://github.com/generaltranslation/gt/commit/f2204b990278865c54d14d337392930ea1ec31bf), [`b05b470`](https://github.com/generaltranslation/gt/commit/b05b4703fbbfd34a3cbee335c786e2e606346167), [`8d376e2`](https://github.com/generaltranslation/gt/commit/8d376e23c80828dfd8756e2f0fbf0f7725e0f178)]:
  - @generaltranslation/format@0.1.8
  - generaltranslation@9.1.7
  - gt-i18n@1.0.17

## 0.1.0-iris.2

### Patch Changes

- 95b48df: Add browser SPA initialization and synchronous module-level `t()` translations
  to gt-vue.

## 0.1.0-iris.1

### Patch Changes

- f2204b9: Translate statically authored custom-component default slots, preserve authored
  Fragments, and align Branch and Plural wire values, rendering fallbacks, and
  locale selection with React. Add React-compatible `context`, `id`, `maxChars`,
  and `requiresReview` metadata to `<T>`, including compiler-facing `$` aliases.
- 5d8b78a: Migrate the package license from FSL-1.1-ALv2 to MIT.
- Updated dependencies [f2204b9]
- Updated dependencies [b05b470]
- Updated dependencies [5d8b78a]
  - generaltranslation@9.1.3-iris.0
  - gt-i18n@1.0.13-iris.0

## 0.1.0-iris.0

### Minor Changes

- 8d376e2: Add a lightweight Vue 3 runtime with catalog-backed string and rich-content
  translation, cookie-backed reactive locale switching, child-only variables,
  and typed value props for number, currency, and date formatting. Browser SPAs
  restore the locale from a configurable cookie, while an explicit server locale
  wins during SSR hydration.

### Patch Changes

- Updated dependencies [8d376e2]
  - gt-i18n@1.0.12-iris.0
