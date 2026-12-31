# gt-rrweb

## 12.3.0

No changes in this release.

## 12.2.1

No changes in this release.

## 12.2.0

No changes in this release.

## 12.1.0

### Patch Changes

- [#3433](https://github.com/generaltranslation/gt/pull/3433) [`a12080c`](https://github.com/generaltranslation/gt/commit/a12080c0d41b3629db8245c95964e15527fc73a7) Thanks [@eoinest](https://github.com/eoinest)! - Update package READMEs with concise descriptions, installation commands, and links to the relevant documentation.

## 12.0.0

`gt-rrweb` now reads v12 translation catalogs and renames the optional callback that matches plain text in a recording to catalog entries.

### Upgrading

- If your app already uses inline translations, run [`gt migrate`](https://generaltranslation.com/docs/cli/v12/migration-v12) **before your first v12 `gt translate` or `gt stage`**, including in CI.
- Rename `hashMessage` to `hashSourceText` in the `harvest` prop on `<GTRecorder>` and in the options for `harvestLocales()` and `harvestHash()`. The callback signature is unchanged. If you only translate `<T>` elements tagged with a message hash, you can omit the callback.
- If you build catalogs by hand, each variable now requires an ID (`i`) and a type (`v`). The name (`k`) is optional. When replacing `<Branch branch={role}>` with `<Select value={role}>`, change `d.t` from `'b'` to `'s'` in the corresponding catalog entries.
- TypeScript now requires `moduleResolution` set to `bundler`, `node16`, or `nodenext` to resolve `gt-rrweb/harvest` and `gt-rrweb/replay`. Legacy `node` (`node10`) resolution no longer works for these imports. `@types/react` is now an optional peer dependency (`>=18.2.6`).

## 12.0.0-samsara.23

No changes in this release.

## 12.0.0-samsara.22

### Patch Changes

- 20222d5: Clarify parameter, option and component prop descriptions and defaults in IntelliSense and the v12 SDK reference. Runtime behavior is unchanged.

## 12.0.0-samsara.21

No changes in this release.

## 12.0.0-samsara.20

No changes in this release.

## 12.0.0-samsara.19

No changes in this release.

## 12.0.0-samsara.18

No changes in this release.

## 12.0.0-samsara.17

### Major Changes

- d933cfb: Every General Translation package now releases under one shared version number, starting at 12.0.0. A package whose number jumps, such as `gt` from 3 to 12, has no extra changes because of the jump.

### Patch Changes

- 4e78cca: Declare the type packages that the published declarations import. The React packages list `@types/react` as an optional peer dependency, from the oldest version their declarations and client components type-check with: 18.2.8 for `gt-react`, `gt-next`, `gt-tanstack-start` and `@generaltranslation/react-core`, 18.2.6 for `gt-rrweb`, and 19.0.0 for `gt-react-native` and `gt-payload`. In a pnpm workspace with `hoist=false` where only the app, not the workspace root, depends on `@types/react`, TypeScript could not find React's types from inside these packages, and with `skipLibCheck` on, component props silently became `any`. `GTProvider` from `gt-react/testing` and `gt-react-native/testing` returns `ReactElement`, where its inferred type needed `@types/react` 19.1. `gt-react-native` lists `@types/babel__core` as a dependency, for the types of `gt-react-native/plugin`. `gt-remark` lists `unified` and `@types/mdast` as dependencies, like other remark plugins. `gt-react` no longer lists `react-dom` as a peer dependency, because it does not import it. No public API changes.

## 1.0.0-samsara.3

### Major Changes

- f7b407b: **Breaking:** the `hashMessage` harvest option of gt-rrweb is now `hashSourceText`, since it hashes recorded source text.

  ```diff
  - <GTRecorder harvest={{ loadTranslations, hashMessage }} />
  + <GTRecorder harvest={{ loadTranslations, hashSourceText }} />
  ```

  When a message is formatted without a value for one of its variables, `@generaltranslation/icu` now throws `No value was provided for the variable "name".` instead of `The ICU message variable "name" was not provided.` Its other errors about a value say `The variable "name" …` where they said `The ICU variable "name" …`: a message tree is formatted with no ICU string involved.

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

## 1.0.0-samsara.2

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

## 1.0.0-samsara.1

### Major Changes

- bb107a8: Remove `typesVersions`. Subpath types such as `gt-next/server` now resolve only through `exports`, which needs `moduleResolution` `bundler` (TypeScript 5.0+) or `node16`/`nodenext` (TypeScript 4.7+). `moduleResolution` `node` (node10) is no longer supported, including its implicit use with `module: commonjs` in TypeScript 5.9 and earlier and in create-next-app projects from Next.js 13.4.10 and earlier.

## 0.2.1-samsara.0

### Patch Changes

- 0604209: Seed the Samsara prerelease channel.

## 0.2.0

### Minor Changes

- [#2154](https://github.com/generaltranslation/gt/pull/2154) [`8855e5e`](https://github.com/generaltranslation/gt/commit/8855e5e9161b7816e7ec266a85aa706b9a21b9b5) Thanks [@logflash](https://github.com/logflash)! - Add the replayer: `createGTReplayer()` (framework-agnostic) + `<GTReplayer>` via the new `gt-rrweb/replay` entry play a recording in any of its traced locales — live in-player locale switching, a synthesized cursor that follows the recorded clicks, scrubbing, light/dark toggle, and full-screen. Options: `initialLocale`, `switchLocalesAllowed`, `debug` (drop a recording JSON to hot-swap). Events-only exports still replay localized via the locale/overlay events the recorder embeds in the stream. `@rrweb/replay` joins `@rrweb/record` as an optional peer.

## 0.1.0

### Minor Changes

- [#2144](https://github.com/generaltranslation/gt/pull/2144) [`4422032`](https://github.com/generaltranslation/gt/commit/4422032bb5d365aabe095ee1ff103fd5bfdee578) Thanks [@eoinest](https://github.com/eoinest)! - Add the recorder: `GTRecorder` + `useRecorder()` capture a product walkthrough once with rrweb, and `gt-rrweb/harvest` reads each locale's own published translations (source-agnostic; honors a custom `loadTranslations`). Replays via any rrweb replayer.

## 0.0.2

### Patch Changes

- [#2106](https://github.com/generaltranslation/gt/pull/2106) [`572357d`](https://github.com/generaltranslation/gt/commit/572357d55f8e1708b7417bf4622248322418bf25) Thanks [@logflash](https://github.com/logflash)! - Set up the `gt-rrweb` package: scaffold for recording a product walkthrough once with rrweb and replaying it per-locale using General Translation's own published translations.
