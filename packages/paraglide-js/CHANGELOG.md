# @generaltranslation/paraglide-js

## 12.0.0

### Major Changes

- [#3272](https://github.com/generaltranslation/gt/pull/3272) [`d933cfb`](https://github.com/generaltranslation/gt/commit/d933cfb58cdd949f6cee0ac7f47317b627610209) Thanks [@eoinest](https://github.com/eoinest)! - Every General Translation package now releases under one shared version number, starting at 12.0.0. A package whose number jumps, such as `gt` from 3 to 12, has no extra changes because of the jump.

### Patch Changes

- [#2751](https://github.com/generaltranslation/gt/pull/2751) [`27c26cd`](https://github.com/generaltranslation/gt/commit/27c26cd0a5952b69446d5dd6c9cdb5dbc5a81e2b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `paraglide-context` no longer stops with "Maximum call stack size exceeded" on a variable that is assigned a spread of itself, like `msgs = { ...msgs }`. The right side now reads what the variable held before the assignment.

- [#2751](https://github.com/generaltranslation/gt/pull/2751) [`27c26cd`](https://github.com/generaltranslation/gt/commit/27c26cd0a5952b69446d5dd6c9cdb5dbc5a81e2b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - When two inlang projects use the same base-locale message file, its metadata file now gets the source code of both projects' usages. Each project wrote the file with only its own usages, so the last write dropped the other's.

- [#3235](https://github.com/generaltranslation/gt/pull/3235) [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Extracting from a `.marko` file outside a Marko project no longer crashes with `@marko/compiler` 5.43 and later. `oxc-parser` is updated to 0.161.

- [#3332](https://github.com/generaltranslation/gt/pull/3332) [`20222d5`](https://github.com/generaltranslation/gt/commit/20222d5ca9e6f5a196fa17a1cdd9cb1e5264d808) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Clarify parameter, option and component prop descriptions and defaults in IntelliSense and the v12 SDK reference. Runtime behavior is unchanged.

- [#3199](https://github.com/generaltranslation/gt/pull/3199) [`1754055`](https://github.com/generaltranslation/gt/commit/17540550bcc88a0c8fd563085ca35350da8728c0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - From `main` (@generaltranslation/paraglide-js 0.3.0): `paraglide-context` and `collectContext()` are faster and lighter on memory, so that large projects finish. A large project is analyzed on every core, metadata files are written in pieces, and only the lines around each usage are held. `PARAGLIDE_CONTEXT_THREADS` sets the number of threads (`0` analyzes in the main thread) and `PARAGLIDE_CONTEXT_MEMORY_MB` the memory a run plans for. With the `cache` option (`paraglide-context --cache`), off by default, a run keeps what it found of each file in the `paraglide-usage-context` section of `gt-lock.json`, or in `node_modules/.cache/paraglide-usage-context.json` without a lock file or past 2 MB, and the next run indexes only the files that changed. Only message usages are tracked: `runtimeTarget`, `serverTarget`, `registryTarget`, `adapterTargets`, `packageTarget`, `generatedFileTarget` and a language's `elements` (`SourceElement`) are removed from `@generaltranslation/paraglide-js/compiler`. Metadata files are unchanged ([#2725](https://github.com/generaltranslation/gt/issues/2725), [#2769](https://github.com/generaltranslation/gt/issues/2769), [#2693](https://github.com/generaltranslation/gt/issues/2693) to [#2810](https://github.com/generaltranslation/gt/issues/2810)).

- [#2920](https://github.com/generaltranslation/gt/pull/2920) [`ea9a12e`](https://github.com/generaltranslation/gt/commit/ea9a12ef489acc9f36e7bb2c2c6afaa8ce3dc408) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - From `main` (`@generaltranslation/paraglide-js` 0.2.0): a Vue component's pug template that is skipped without `@vue/language-plugin-pug` is now reported, plain Markdown such as a README no longer asks for the Vue tools, and a tool that is installed but fails to load is no longer reported as not installed ([#2691](https://github.com/generaltranslation/gt/issues/2691)).
- Updated dependencies [[`346b23e`](https://github.com/generaltranslation/gt/commit/346b23eedf321946521c98a9e8e4c0eab50a0b27), [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07), [`568b308`](https://github.com/generaltranslation/gt/commit/568b3082c06eabf60565a865bbaf1a43c86f493e), [`8525f79`](https://github.com/generaltranslation/gt/commit/8525f79a1cced1f57ab7a1e6e383d56a9f1f96df), [`0a1d1aa`](https://github.com/generaltranslation/gt/commit/0a1d1aa169049e6e5a5f08a7fd9ce6476df239b4), [`8de189a`](https://github.com/generaltranslation/gt/commit/8de189a8b4f4cc54af63fb412ef26b39deb389d7), [`96f428a`](https://github.com/generaltranslation/gt/commit/96f428a194a915560cef68d1d25169e061e87372), [`22b6915`](https://github.com/generaltranslation/gt/commit/22b6915da8334ed93e0c53d5ebc5b11906de33df), [`be8f9b0`](https://github.com/generaltranslation/gt/commit/be8f9b053c2c41248d59ce0057d6549c0345c104), [`8954422`](https://github.com/generaltranslation/gt/commit/8954422d08e79e40fa71856c2d8b6f75375c85c6), [`f3ed76d`](https://github.com/generaltranslation/gt/commit/f3ed76d6ea74c1f17f00d18076d8987de9801270), [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`2c3f4f6`](https://github.com/generaltranslation/gt/commit/2c3f4f63d93b5427ee39c007f12add558597ffd5), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`63b6748`](https://github.com/generaltranslation/gt/commit/63b6748a6031e2189db539af6600fae2443f98f9), [`ea429a2`](https://github.com/generaltranslation/gt/commit/ea429a2735d3bc7364db9254b8efc4bd1f2cf1c5), [`8f82244`](https://github.com/generaltranslation/gt/commit/8f822443ec1e91fa3fddde0e9ddca92178a13ecf), [`da7213c`](https://github.com/generaltranslation/gt/commit/da7213ce0275762885384baff6074a77c1cb8d5d), [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b), [`4b6ea22`](https://github.com/generaltranslation/gt/commit/4b6ea2280aa54d1b9008c71eed664ab1bcead635), [`da7af80`](https://github.com/generaltranslation/gt/commit/da7af805d46b3f7085b1dd3c3f1fd1783db4df3c), [`fa6bee9`](https://github.com/generaltranslation/gt/commit/fa6bee9f4b5015e4f6d354b8edfb84d6f4ec1006), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`fcf06f1`](https://github.com/generaltranslation/gt/commit/fcf06f1fa1ca79e5e28b464fa1824dee124b701d), [`e43db74`](https://github.com/generaltranslation/gt/commit/e43db745b64eb982709ac7a72ca8199e53a9211f), [`3a8cb11`](https://github.com/generaltranslation/gt/commit/3a8cb11ae99ae5d1e4deed499e5c556aecf7461b), [`2c3f4f6`](https://github.com/generaltranslation/gt/commit/2c3f4f63d93b5427ee39c007f12add558597ffd5), [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf), [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67), [`bb107a8`](https://github.com/generaltranslation/gt/commit/bb107a80392a877076b96baed72cb14184b39a54), [`90042b1`](https://github.com/generaltranslation/gt/commit/90042b1fd35a046fe144d31f4f526682a51a3470), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`3832c15`](https://github.com/generaltranslation/gt/commit/3832c1538258281f066cc35a1851f897525d80a5), [`da7213c`](https://github.com/generaltranslation/gt/commit/da7213ce0275762885384baff6074a77c1cb8d5d), [`cdee423`](https://github.com/generaltranslation/gt/commit/cdee4235e61fa8e4ca35ab8ee002a634a2a30b9e), [`6440bd1`](https://github.com/generaltranslation/gt/commit/6440bd10bada166a09960c515615009b4705bc21), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`cc73381`](https://github.com/generaltranslation/gt/commit/cc73381cc669133956a183e776a14d4beaaa3920), [`3c013b5`](https://github.com/generaltranslation/gt/commit/3c013b5bb8f572a4014df12bd78dba243b24099b), [`726168a`](https://github.com/generaltranslation/gt/commit/726168a36d149b60dccb3c84d59cda64c8413460), [`67eeb1d`](https://github.com/generaltranslation/gt/commit/67eeb1d720d272e5b138d1c45f815ce24f8e1f45), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279), [`5cb51b4`](https://github.com/generaltranslation/gt/commit/5cb51b453238dae971e85b5437ab63902fffddf6), [`c0f8d3d`](https://github.com/generaltranslation/gt/commit/c0f8d3db3f41915ab1cf677537fe2776f9cbaf84), [`b078069`](https://github.com/generaltranslation/gt/commit/b0780694a444ac3c8a08b91ad7753758c3e79e05), [`a191c9a`](https://github.com/generaltranslation/gt/commit/a191c9a9793f4f402b23bc3be4920af8c734f6d1), [`ada6894`](https://github.com/generaltranslation/gt/commit/ada6894744c2c8b32bb2866bc2cf80aaca035626), [`886232a`](https://github.com/generaltranslation/gt/commit/886232a680c8d384ff4c293743080e3c31c996aa), [`fe4122c`](https://github.com/generaltranslation/gt/commit/fe4122c428c7e279ba5efd3e27b1cc0d521693ca), [`b6ff9c3`](https://github.com/generaltranslation/gt/commit/b6ff9c341902333f14652b3964e7af42e3b21d93), [`b05e6d7`](https://github.com/generaltranslation/gt/commit/b05e6d7133ad445d1a484fe8fe7557d67cdb7d49), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279), [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67), [`7d841de`](https://github.com/generaltranslation/gt/commit/7d841de0fa7887c536ebcabad1142316aa35a0e7), [`85454c2`](https://github.com/generaltranslation/gt/commit/85454c2fdd6cf64da718bbd0a340df729410dc23), [`c8e2b0b`](https://github.com/generaltranslation/gt/commit/c8e2b0baecfcbd450eaa4930af9c1f41c4173d52), [`d666481`](https://github.com/generaltranslation/gt/commit/d666481034f5b2a359293bf03ff5a82e62fda904), [`5854cdd`](https://github.com/generaltranslation/gt/commit/5854cdd5cbf22c919d6b6486cd44e2ed6c158130), [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f), [`9c0ad37`](https://github.com/generaltranslation/gt/commit/9c0ad378c2d91a285b89aa975ef7328357430964), [`1a5e9ae`](https://github.com/generaltranslation/gt/commit/1a5e9ae91f560ed2507cdbcf12a7c639fda4568f), [`e29f6f9`](https://github.com/generaltranslation/gt/commit/e29f6f991145fb02691ecdd98514844f131e212c), [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07), [`20222d5`](https://github.com/generaltranslation/gt/commit/20222d5ca9e6f5a196fa17a1cdd9cb1e5264d808), [`1a8e58d`](https://github.com/generaltranslation/gt/commit/1a8e58d5dbbe130294ef9f3facfe06748fd0b68e), [`002f579`](https://github.com/generaltranslation/gt/commit/002f579af9bdd0585d27a7aaa43eb0a72d253843), [`d933cfb`](https://github.com/generaltranslation/gt/commit/d933cfb58cdd949f6cee0ac7f47317b627610209), [`a8cafdf`](https://github.com/generaltranslation/gt/commit/a8cafdf44d53fb67eb071b044196977f74657146), [`1754055`](https://github.com/generaltranslation/gt/commit/17540550bcc88a0c8fd563085ca35350da8728c0), [`cf23e00`](https://github.com/generaltranslation/gt/commit/cf23e0084160dbe3a98f0f7dc91b0224b8a5dc08), [`040ea63`](https://github.com/generaltranslation/gt/commit/040ea63fbf42e33e5a51611af8aa32b2bc4f025c), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279)]:
  - generaltranslation@12.0.0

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
