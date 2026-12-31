# @generaltranslation/paraglide-js

## 12.3.0

### Patch Changes

- Updated dependencies [[`99ab369`](https://github.com/generaltranslation/gt/commit/99ab36998a9e91529bdf9d72169030e33c8ec61f), [`9b95d82`](https://github.com/generaltranslation/gt/commit/9b95d82c8f7f5b95a582dceb3b1e24f2d203f969)]:
  - generaltranslation@12.3.0

## 12.2.1

### Patch Changes

- Updated dependencies []:
  - generaltranslation@12.2.1

## 12.2.0

### Patch Changes

- Updated dependencies []:
  - generaltranslation@12.2.0

## 12.1.0

### Patch Changes

- [#3433](https://github.com/generaltranslation/gt/pull/3433) [`a12080c`](https://github.com/generaltranslation/gt/commit/a12080c0d41b3629db8245c95964e15527fc73a7) Thanks [@eoinest](https://github.com/eoinest)! - Update package READMEs with concise descriptions, installation commands, and links to the relevant documentation.
- Updated dependencies [[`a12080c`](https://github.com/generaltranslation/gt/commit/a12080c0d41b3629db8245c95964e15527fc73a7)]:
  - generaltranslation@12.1.0

## 12.0.0

`@generaltranslation/paraglide-js` now preserves source context for shared message files and fixes two crashes during collection.

### Upgrading

The jump from 0.3.2 to 12.0.0 aligns this package with General Translation’s shared version number. No changes are required to your `paraglide-context` commands, `collectContext()` calls from `@generaltranslation/paraglide-js/compiler`, or metadata files.

### Fixes

- If multiple inlang projects share a base-locale message file, scan them together in one run. The collector now writes context from all of them to the same `.metadata.json` file. Previously, the last project overwrote the others’ context.
- Assignments such as `msgs = { ...msgs }` no longer cause a stack overflow during collection.
- Scanning a `.marko` file outside a Marko project no longer crashes with `@marko/compiler` 5.43 or later.

## 12.0.0-samsara.23

### Patch Changes

- generaltranslation@12.0.0-samsara.23

## 12.0.0-samsara.22

### Patch Changes

- 20222d5: Clarify parameter, option and component prop descriptions and defaults in IntelliSense and the v12 SDK reference. Runtime behavior is unchanged.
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

### Patch Changes

- 03cd970: Extracting from a `.marko` file outside a Marko project no longer crashes with `@marko/compiler` 5.43 and later. `oxc-parser` is updated to 0.161.
- 1754055: From `main` (@generaltranslation/paraglide-js 0.3.0): `paraglide-context` and `collectContext()` are faster and lighter on memory, so that large projects finish. A large project is analyzed on every core, metadata files are written in pieces, and only the lines around each usage are held. `PARAGLIDE_CONTEXT_THREADS` sets the number of threads (`0` analyzes in the main thread) and `PARAGLIDE_CONTEXT_MEMORY_MB` the memory a run plans for. With the `cache` option (`paraglide-context --cache`), off by default, a run keeps what it found of each file in the `paraglide-usage-context` section of `gt-lock.json`, or in `node_modules/.cache/paraglide-usage-context.json` without a lock file or past 2 MB, and the next run indexes only the files that changed. Only message usages are tracked: `runtimeTarget`, `serverTarget`, `registryTarget`, `adapterTargets`, `packageTarget`, `generatedFileTarget` and a language's `elements` (`SourceElement`) are removed from `@generaltranslation/paraglide-js/compiler`. Metadata files are unchanged (#2725, #2769, #2693 to #2810).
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

## 0.3.2

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.15

## 0.3.1

### Patch Changes

- Updated dependencies [[`b7547d9`](https://github.com/generaltranslation/gt/commit/b7547d9b175143c0431fa575022d390827cb46db)]:
  - generaltranslation@9.5.14

## 0.3.0

### Minor Changes

- [#2725](https://github.com/generaltranslation/gt/pull/2725) [`a796de5`](https://github.com/generaltranslation/gt/commit/a796de5b497b13ed2ffaac90174b52a142fcaa01) Thanks [@JacksonO123](https://github.com/JacksonO123)! - Track only message usages, the only ones written to metadata files. Removes the runtime, server, registry and adapter targets (`runtimeTarget`, `serverTarget`, `registryTarget`, `adapterTargets`, `packageTarget`, `generatedFileTarget`) and a language's `elements` (`SourceElement`), which fed only usage fields that were never written. Metadata files are unchanged.

### Patch Changes

- [#2768](https://github.com/generaltranslation/gt/pull/2768) [`68be231`](https://github.com/generaltranslation/gt/commit/68be2311b370e197b43ea177b473a5ebb4bcbaab) Thanks [@JacksonO123](https://github.com/JacksonO123)! - Make `paraglide-context` and `collectContext()` faster and lighter on memory, so that large projects finish: a run is about twice as fast on one core, a large project is analyzed on every core, and the syntax trees a run holds no longer grow with the project. `PARAGLIDE_CONTEXT_THREADS` sets the number of threads; `0` analyzes in the main thread. `PARAGLIDE_CONTEXT_MEMORY_MB` sets the memory the run plans for, in place of the machine's or container's. Metadata files are written in pieces, and only the lines around each usage are held: a project whose metadata is longer than the longest string Node holds no longer runs out of memory, and its metadata file can be read back. A barrel of many `export *` no longer makes a run quadratic, an outdir with one file per message is read at once, and Vue, Svelte and Astro components cost less. A Vue or VitePress file's generated code is no longer kept for the rest of the run. The metadata files are unchanged. Source files are now read at most 64 at a time. Before, on Node 24 and older, a project with more files than the process's open-file limit could leave usages out of the metadata files without a warning.

  With the `cache` option (`paraglide-context --cache`), off by default, a run keeps what it found of each file in the `paraglide-usage-context` section of the project's `gt-lock.json`, which is committed: the next run, e.g. in CI, indexes again only the files that changed. Without a lock file, or past 2 MB, it is kept in `node_modules/.cache/paraglide-usage-context.json`. Merging the lock file with `gt`'s merge driver takes a `gt` release that keeps the section.

## 0.2.1

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.13

## 0.2.1-samsara.3

### Patch Changes

- Updated dependencies [8954422]
  - generaltranslation@10.0.0-samsara.14

## 0.2.1-samsara.2

### Patch Changes

- generaltranslation@10.0.0-samsara.13

## 0.2.1-samsara.1

### Patch Changes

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

## 0.2.1-samsara.0

### Patch Changes

- ea9a12e: From `main` (`@generaltranslation/paraglide-js` 0.2.0): a Vue component's pug template that is skipped without `@vue/language-plugin-pug` is now reported, plain Markdown such as a README no longer asks for the Vue tools, and a tool that is installed but fails to load is no longer reported as not installed (#2691).
- Updated dependencies [7d841de]
- Updated dependencies [c8e2b0b]
  - generaltranslation@10.0.0-samsara.11

## 0.2.0

### Minor Changes

- [#2714](https://github.com/generaltranslation/gt/pull/2714) [`ab192e7`](https://github.com/generaltranslation/gt/commit/ab192e7cf830c437ecd87404fd91f3d334a54cc3) Thanks [@JacksonO123](https://github.com/JacksonO123)! - Add `paraglide-context install <language...>`: it installs the packages that the named languages' files need (for example `svelte2tsx` for `.svelte` files) as dev dependencies, with the project's package manager, and skips the ones already installed. Warnings and errors are now written with `createDiagnosticMessage`, like the other General Translation packages: "paraglide-context Warning: …" and "paraglide-context Error: …".

### Patch Changes

- [#2691](https://github.com/generaltranslation/gt/pull/2691) [`c612d29`](https://github.com/generaltranslation/gt/commit/c612d296340602c6d7e568bd3ac50fc779e1712b) Thanks [@JacksonO123](https://github.com/JacksonO123)! - Fix the warnings about missing language tools: a Vue component's pug template that is skipped without `@vue/language-plugin-pug` is now reported, plain Markdown such as a README no longer asks for the Vue tools, and a tool that is installed but fails to load is no longer reported as not installed.

## 0.2.0-samsara.3

### Patch Changes

- Updated dependencies [2c3f4f6]
- Updated dependencies [2c3f4f6]
- Updated dependencies [cdee423]
- Updated dependencies [5cb51b4]
- Updated dependencies [c0f8d3d]
- Updated dependencies [b078069]
  - generaltranslation@10.0.0-samsara.10

## 0.2.0-samsara.2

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
- Updated dependencies [a191c9a]
- Updated dependencies [2d7f9bd]
- Updated dependencies [1a5e9ae]
- Updated dependencies [e29f6f9]
  - generaltranslation@10.0.0-samsara.9

## 0.2.0-samsara.1

### Patch Changes

- generaltranslation@10.0.0-samsara.8

## 0.2.0-samsara.0

### Minor Changes

- 27c26cd: Add `paraglide-context install <language...>`: it installs the packages that the named languages' files need (for example `svelte2tsx` for `.svelte` files) as dev dependencies, with the project's package manager, and skips the ones already installed. Warnings and errors are now written with `createDiagnosticMessage`, like the other General Translation packages: "paraglide-context Warning: …" and "paraglide-context Error: …".

### Patch Changes

- 27c26cd: `paraglide-context` no longer stops with "Maximum call stack size exceeded" on a variable that is assigned a spread of itself, like `msgs = { ...msgs }`. The right side now reads what the variable held before the assignment.
- 27c26cd: When two inlang projects use the same base-locale message file, its metadata file now gets the source code of both projects' usages. Each project wrote the file with only its own usages, so the last write dropped the other's.
  - generaltranslation@10.0.0-samsara.7

## 0.1.0

### Minor Changes

- [#2689](https://github.com/generaltranslation/gt/pull/2689) [`e982909`](https://github.com/generaltranslation/gt/commit/e982909453e085350382f2a075fa1d924296c0f7) Thanks [@JacksonO123](https://github.com/JacksonO123)! - Add `@generaltranslation/paraglide-js`: the `paraglide-context` CLI and `collectContext()` find every usage of a Paraglide message in an app's source and write the surrounding code to a `<name>.metadata.json` file next to the base-locale message file, which `gt translate` uploads as translation context.
