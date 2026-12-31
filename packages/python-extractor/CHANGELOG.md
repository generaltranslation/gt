# @generaltranslation/python-extractor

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

`@generaltranslation/python-extractor` now reports which Python files it couldn’t fully parse, even when it extracted some messages from them.

### Upgrading

- The `@generaltranslation/python-extractor/types` entry was removed. Import `ExtractionResult` and `ExtractionMetadata` from `@generaltranslation/python-extractor`.
- The package root no longer exports `PYTHON_*` constants. Import them from `@generaltranslation/python-extractor/constants`.

### Highlights

- Call `startExtraction()` once at the start of each project scan to clear cached imports and the previous list of incomplete files. After running `extractFromPythonSource()` on all files, call `getIncompleteFiles()` to get the paths of files the parser couldn’t fully read, including imported modules used by `derive()`.
- When a scan is incomplete, `gt generate` warns you and keeps existing messages and translations by default. Passing `--ignore-errors` can remove entries the scan missed.
- TypeScript now resolves the package’s declarations with `moduleResolution` set to `node16` or `nodenext`.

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

### Patch Changes

- 03cd970: Update runtime dependencies within the Node versions each package already supports: `@noble/hashes` 2.4, `open` 11, `openid-client` 6.9, Babel 7.29.16, `web-tree-sitter` 0.27, `magic-string` 1.4.5, the `mdast-util-*` packages, and `parse5` 8.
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

## 1.0.0-samsara.8

### Patch Changes

- Updated dependencies [8954422]
  - generaltranslation@10.0.0-samsara.14

## 1.0.0-samsara.7

### Patch Changes

- generaltranslation@10.0.0-samsara.13

## 1.0.0-samsara.6

### Minor Changes

- d83ae4b: `gt generate` no longer removes translations when it could not parse a source file. A file with a syntax error, or with syntax the scanner does not read, is skipped, and the messages in it used to be removed from the source file and from every locale's file, hand-written translations included. Now, when a file was skipped, every message and translation already saved is kept, and a warning names the files. Pass `--ignore-errors` to remove what was not found anyway.

  This covers a file the scan reads, a file a `useGT()` or `getGT()` tag is followed into, a file a function called inside `<Derive>` is imported from, a JSON dictionary that is not valid JSON, and a Python file with a syntax error, including a module that `derive()` reads a function or a value from. While a file is skipped, a locale file that is new gets every kept message, and a source translation file that is not valid JSON stops the run, since its messages could not be kept.

  The Python extractor exports `getIncompleteFiles()`: the files that could not be fully parsed, among those given to `extractFromPythonSource()` and the modules read for them, so that calls may be missing from what was extracted. It also exports `startExtraction()`, which starts a scan of a project afresh: a module read by an earlier scan in the same process is read again.

## 1.0.0-samsara.5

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

## 1.0.0-samsara.4

### Patch Changes

- Updated dependencies [7d841de]
- Updated dependencies [c8e2b0b]
  - generaltranslation@10.0.0-samsara.11

## 1.0.0-samsara.3

### Patch Changes

- Updated dependencies [2c3f4f6]
- Updated dependencies [2c3f4f6]
- Updated dependencies [cdee423]
- Updated dependencies [5cb51b4]
- Updated dependencies [c0f8d3d]
- Updated dependencies [b078069]
  - generaltranslation@10.0.0-samsara.10

## 1.0.0-samsara.2

### Major Changes

- 943c094: Each name is now exported from one entry:
  - `@generaltranslation/python-extractor/types` is removed. Import `ExtractionResult` and `ExtractionMetadata` from `@generaltranslation/python-extractor`.
  - The `PYTHON_*` constants are no longer exported from `@generaltranslation/python-extractor`. Import them from `@generaltranslation/python-extractor/constants`.

### Patch Changes

- 82999f0: Import tree-sitter types from `web-tree-sitter` instead of through the internal parser module. No public API change.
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

## 0.2.70

### Patch Changes

- [#3142](https://github.com/generaltranslation/gt/pull/3142) [`1629092`](https://github.com/generaltranslation/gt/commit/16290925bb73460be5c05cfb5a7ba79d9b6eb60f) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Republish packages whose previous versions failed to publish

- Updated dependencies []:
  - generaltranslation@9.5.15

## 0.2.69

### Patch Changes

- Updated dependencies [[`b7547d9`](https://github.com/generaltranslation/gt/commit/b7547d9b175143c0431fa575022d390827cb46db)]:
  - generaltranslation@9.5.14

## 0.2.68

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.13

## 0.2.68-samsara.1

### Patch Changes

- generaltranslation@10.0.0-samsara.8

## 0.2.68-samsara.0

### Patch Changes

- generaltranslation@10.0.0-samsara.7

## 0.2.67

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.12

## 0.2.67-samsara.3

### Patch Changes

- Updated dependencies [6440bd1]
- Updated dependencies [ada6894]
  - generaltranslation@10.0.0-samsara.6

## 0.2.67-samsara.2

### Patch Changes

- Updated dependencies [886232a]
  - generaltranslation@10.0.0-samsara.5

## 0.2.67-samsara.1

### Patch Changes

- Updated dependencies [7ef8d91]
- Updated dependencies [7ef8d91]
- Updated dependencies [3c013b5]
  - generaltranslation@10.0.0-samsara.4

## 0.2.67-samsara.0

### Patch Changes

- Updated dependencies [cf23e00]
  - generaltranslation@10.0.0-samsara.3

## 0.2.66

### Patch Changes

- Updated dependencies [[`b3c3647`](https://github.com/generaltranslation/gt/commit/b3c3647239a6c44c3549e722b7001b83624865f8)]:
  - generaltranslation@9.5.11

## 0.2.65

### Patch Changes

- Updated dependencies [[`e1c64a3`](https://github.com/generaltranslation/gt/commit/e1c64a3c27c7a05ffeb81eb2d04ace795d0c3ab5)]:
  - generaltranslation@9.5.10

## 0.2.65-samsara.1

### Patch Changes

- generaltranslation@10.0.0-samsara.2

## 0.2.65-samsara.0

### Patch Changes

- Updated dependencies [22b6915]
- Updated dependencies [f3ed76d]
- Updated dependencies [4b6ea22]
- Updated dependencies [cc73381]
- Updated dependencies [726168a]
- Updated dependencies [040ea63]
  - generaltranslation@10.0.0-samsara.1

## 0.2.64

### Patch Changes

- Updated dependencies [[`c460193`](https://github.com/generaltranslation/gt/commit/c46019337dda8440a7174d783ad94a0f9b15f79a)]:
  - generaltranslation@9.5.9

## 0.2.64-samsara.0

### Patch Changes

- bb107a8: Fix published type declarations that failed to resolve, or resolved to CommonJS types, under `moduleResolution` `node16` or `nodenext`.
- Updated dependencies [da7af80]
- Updated dependencies [bb107a8]
- Updated dependencies [002f579]
  - generaltranslation@10.0.0-samsara.0

## 0.2.63

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.8

## 0.2.63-samsara.0

### Patch Changes

- generaltranslation@9.5.8-samsara.0

## 0.2.62

### Patch Changes

- Updated dependencies [[`c220f39`](https://github.com/generaltranslation/gt/commit/c220f39182a61be3d8139bfe18c5bced0f2956dc)]:
  - generaltranslation@9.5.7

## 0.2.61

### Patch Changes

- Updated dependencies [[`fe9f4b8`](https://github.com/generaltranslation/gt/commit/fe9f4b898548b94d7809be18f5e0dd9e80987428)]:
  - generaltranslation@9.5.6

## 0.2.60

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.5

## 0.2.59

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.4

## 0.2.58

### Patch Changes

- [#2362](https://github.com/generaltranslation/gt/pull/2362) [`b7c2a15`](https://github.com/generaltranslation/gt/commit/b7c2a154b35ed7348a078d1319ee8b0e90b4669e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Bundle the tree-sitter Python grammar WASM instead of depending on `tree-sitter-python`, so installs no longer trigger its native build script (which pnpm 11 blocks by default).

## 0.2.57

### Patch Changes

- Updated dependencies [[`24db902`](https://github.com/generaltranslation/gt/commit/24db9022171bb47160545d94691ba528d93a08f3)]:
  - generaltranslation@9.5.3

## 0.2.56

### Patch Changes

- Updated dependencies [[`458398d`](https://github.com/generaltranslation/gt/commit/458398de6b89cb7124a838581cc5660aac25574b)]:
  - generaltranslation@9.5.2

## 0.2.55

### Patch Changes

- Updated dependencies [[`5d75eb4`](https://github.com/generaltranslation/gt/commit/5d75eb475a9e36a61845f0368566a9d40466251c)]:
  - generaltranslation@9.5.1

## 0.2.54

### Patch Changes

- Updated dependencies [[`87fa5b1`](https://github.com/generaltranslation/gt/commit/87fa5b17cc2dcd265bc96ab77259e4bc4a6c987f), [`78e3a57`](https://github.com/generaltranslation/gt/commit/78e3a57c19caffe8fbce2e9bc74e573071d662e8), [`0e87e42`](https://github.com/generaltranslation/gt/commit/0e87e42ac5d93a1c9ee1f5993d074d4c9a4ae387), [`370c31f`](https://github.com/generaltranslation/gt/commit/370c31f975cd1d2bfa9609ea1827c2900f812665), [`c734b08`](https://github.com/generaltranslation/gt/commit/c734b084f0a50d1b2787c86ec790403f88803650), [`322e927`](https://github.com/generaltranslation/gt/commit/322e9279b7efb17faf220e626a5a3696efc5d863), [`052d499`](https://github.com/generaltranslation/gt/commit/052d499556f3dcf7c6801d2ba91399783608e70b), [`d5649a4`](https://github.com/generaltranslation/gt/commit/d5649a4d9711c3f752a1706348398935bf44e8e1), [`abc7fea`](https://github.com/generaltranslation/gt/commit/abc7feaeb8be41709178d34db550d7af36c809af)]:
  - generaltranslation@9.5.0

## 0.2.53

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.4.3

## 0.2.52

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.4.2

## 0.2.51

### Patch Changes

- Updated dependencies [[`90109bf`](https://github.com/generaltranslation/gt/commit/90109bf9ec4900819023176320629a5069fd7b51)]:
  - generaltranslation@9.4.1

## 0.2.50

### Patch Changes

- Updated dependencies [[`50098c6`](https://github.com/generaltranslation/gt/commit/50098c68e33b13585dde418e227cfca1cef3bf7e), [`5f5843b`](https://github.com/generaltranslation/gt/commit/5f5843b94066d9ee9c0703722105a189d2a4e3d5)]:
  - generaltranslation@9.4.0

## 0.2.49

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.3.1

## 0.2.48

### Patch Changes

- Updated dependencies [[`8e59be2`](https://github.com/generaltranslation/gt/commit/8e59be28c129b4b9509ce8897156de3282b2a295)]:
  - generaltranslation@9.3.0

## 0.2.47

### Patch Changes

- Updated dependencies [[`8725a5c`](https://github.com/generaltranslation/gt/commit/8725a5c9235926cf1653a9306cca44045874c0dc), [`0e5d7e0`](https://github.com/generaltranslation/gt/commit/0e5d7e0efd48f98659a8229f7e48273070981f5b), [`3c33a75`](https://github.com/generaltranslation/gt/commit/3c33a75c738c2f433cfdf4e19d75b189c0100f38), [`4496e16`](https://github.com/generaltranslation/gt/commit/4496e161d7885f329bdfd7f4d04a7a58ed12d9d1), [`6ac4ba3`](https://github.com/generaltranslation/gt/commit/6ac4ba33a0230fb8aecae7c7677cfd38c361bd9c)]:
  - generaltranslation@9.2.0

## 0.2.46

### Patch Changes

- Updated dependencies [[`de66e5f`](https://github.com/generaltranslation/gt/commit/de66e5f41e05f22d51661faacae78b4fb3d86035)]:
  - generaltranslation@9.1.13

## 0.2.45

### Patch Changes

- Updated dependencies [[`44aabc7`](https://github.com/generaltranslation/gt/commit/44aabc734d99fab4fcab7faedc84d20b5772bde3)]:
  - generaltranslation@9.1.12

## 0.2.44

### Patch Changes

- Updated dependencies [[`091c964`](https://github.com/generaltranslation/gt/commit/091c964b45eba191d6e35bc1cdb93cc3683a3f71), [`b8a9679`](https://github.com/generaltranslation/gt/commit/b8a96797860f2bb7b12f3c307d47c9b1fead2096)]:
  - generaltranslation@9.1.11

## 0.2.43

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.1.10

## 0.2.42

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.1.9

## 0.2.41

### Patch Changes

- Updated dependencies [[`34845f9`](https://github.com/generaltranslation/gt/commit/34845f92d64fd9c94a712e4710e8958022066b7b)]:
  - generaltranslation@9.1.8

## 0.2.40

### Patch Changes

- Updated dependencies [[`f2204b9`](https://github.com/generaltranslation/gt/commit/f2204b990278865c54d14d337392930ea1ec31bf), [`b05b470`](https://github.com/generaltranslation/gt/commit/b05b4703fbbfd34a3cbee335c786e2e606346167)]:
  - generaltranslation@9.1.7

## 0.2.36-iris.0

### Patch Changes

- 5d8b78a: Migrate the package license from FSL-1.1-ALv2 to MIT.
- Updated dependencies [f2204b9]
- Updated dependencies [b05b470]
- Updated dependencies [5d8b78a]
  - generaltranslation@9.1.3-iris.0

## 0.2.39

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.1.6

## 0.2.38

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.1.5

## 0.2.37

### Patch Changes

- Updated dependencies [[`6607925`](https://github.com/generaltranslation/gt/commit/660792523b15d2e43e9752ea599e5229c1b45bc7)]:
  - generaltranslation@9.1.4

## 0.2.36

### Patch Changes

- [#2074](https://github.com/generaltranslation/gt/pull/2074) [`240a65e`](https://github.com/generaltranslation/gt/commit/240a65e9305a74cdfd4df07537fb4cfae8a2eac8) Thanks [@eoinest](https://github.com/eoinest)! - Migrate the package license from FSL-1.1-ALv2 to MIT.

- Updated dependencies [[`240a65e`](https://github.com/generaltranslation/gt/commit/240a65e9305a74cdfd4df07537fb4cfae8a2eac8)]:
  - generaltranslation@9.1.3

## 0.2.35

### Patch Changes

- Updated dependencies [[`b00b93e`](https://github.com/generaltranslation/gt/commit/b00b93eb3b830b8528ef3dbd5f503ff76d1b338a)]:
  - generaltranslation@9.1.2

## 0.2.34

### Patch Changes

- Updated dependencies [[`9b3eb92`](https://github.com/generaltranslation/gt/commit/9b3eb92fb1a916b5f47d15f51a9f39f6c62840a9)]:
  - generaltranslation@9.1.1

## 0.2.33

### Patch Changes

- Updated dependencies [[`bd961d1`](https://github.com/generaltranslation/gt/commit/bd961d1474547f7c6d470583c1b1190dce0112ca)]:
  - generaltranslation@9.1.0

## 0.2.32

### Patch Changes

- Updated dependencies [[`29cd6b8`](https://github.com/generaltranslation/gt/commit/29cd6b89f3587d3253cfadde6bec925d8697324b)]:
  - generaltranslation@9.0.5

## 0.2.31

### Patch Changes

- Updated dependencies [[`bbf4eb0`](https://github.com/generaltranslation/gt/commit/bbf4eb0cf77160baa615776619acd7afe35697ba), [`f53bb5e`](https://github.com/generaltranslation/gt/commit/f53bb5ea4b4989a2a4ad3aebf464011f01e029ad)]:
  - generaltranslation@9.0.4

## 0.2.30

### Patch Changes

- Updated dependencies [[`c658e7e`](https://github.com/generaltranslation/gt/commit/c658e7e1f6929965e3752a6828e3658dd8c527a8)]:
  - generaltranslation@9.0.3

## 0.2.29

### Patch Changes

- Updated dependencies [[`5d93858`](https://github.com/generaltranslation/gt/commit/5d9385872eb041af0991fc273d5eddd7a032e584), [`5721267`](https://github.com/generaltranslation/gt/commit/57212672a595c8c8578366636767bcbfe8ab6e57), [`8b9b440`](https://github.com/generaltranslation/gt/commit/8b9b4404b703b552b9aa327dc0ae85fce584c97c)]:
  - generaltranslation@9.0.2

## 0.2.28

### Patch Changes

- Updated dependencies [[`3ad93f8`](https://github.com/generaltranslation/gt/commit/3ad93f89da099ef345b707bf37db425662d87e2a)]:
  - generaltranslation@9.0.1

## 0.2.27

### Patch Changes

- [#1873](https://github.com/generaltranslation/gt/pull/1873) [`2e57a08`](https://github.com/generaltranslation/gt/commit/2e57a08a3f8539400f0aef5b90fff25c0a44dce1) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Retrigger package publication after repairing release workspace dependency resolution.

## 0.2.26

### Patch Changes

- [#1866](https://github.com/generaltranslation/gt/pull/1866) [`53e61ab`](https://github.com/generaltranslation/gt/commit/53e61abbb4522631f252bcd268eae9c079dd9967) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Recover the stable releases skipped after the Odysseus version regression and publish the accumulated package changes under new npm versions.

## 0.2.23

### Patch Changes

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`d48604e`](https://github.com/generaltranslation/gt/commit/d48604e2171aa84c76873cacb6eb8d43c2f17546) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Trigger an odysseus prerelease patch for all publishable packages.

- Updated dependencies [[`b72c30b`](https://github.com/generaltranslation/gt/commit/b72c30bc603562310a51b656fb003f1486315a8a), [`72e9e16`](https://github.com/generaltranslation/gt/commit/72e9e1643797be8e4ae1453897fd0b023fce2674), [`5adeede`](https://github.com/generaltranslation/gt/commit/5adeede157922d547a33a078d0f527f572c9a8b4), [`d48604e`](https://github.com/generaltranslation/gt/commit/d48604e2171aa84c76873cacb6eb8d43c2f17546), [`e12fb17`](https://github.com/generaltranslation/gt/commit/e12fb17d41cfa5fa231e64fe70423434739ea985), [`5752fe8`](https://github.com/generaltranslation/gt/commit/5752fe81bf5b5deaae878638e0de99959bf719be), [`97dc7f4`](https://github.com/generaltranslation/gt/commit/97dc7f4818476a319a54b1519e994a62d5a9a3a5), [`693288d`](https://github.com/generaltranslation/gt/commit/693288d632c42b923920a2fdd9ae2babc1bc28f5), [`2e85ebd`](https://github.com/generaltranslation/gt/commit/2e85ebd1528a4f99a8e36e1d8d6714a639040596), [`d5cf2d3`](https://github.com/generaltranslation/gt/commit/d5cf2d34f412ad49e8b2818fe788b870a5964d65), [`4986567`](https://github.com/generaltranslation/gt/commit/498656728741898a56ae348a536107bd92f95c04), [`795edc8`](https://github.com/generaltranslation/gt/commit/795edc8a2b3e91fc9801d726f4b5cd6fbbc98fb0)]:
  - generaltranslation@9.0.0

## 0.2.23-odysseus.6

### Patch Changes

- Updated dependencies [b72c30b]
- Updated dependencies [d5cf2d3]
  - generaltranslation@9.0.0-odysseus.6

## 0.2.23-odysseus.5

### Patch Changes

- Updated dependencies [72e9e16]
- Updated dependencies [5adeede]
- Updated dependencies [2e85ebd]
  - generaltranslation@9.0.0-odysseus.5

## 0.2.23-odysseus.4

### Patch Changes

- Updated dependencies [26faa87]
  - generaltranslation@9.0.0-odysseus.4

## 0.2.23-odysseus.3

### Patch Changes

- Updated dependencies [b1eef00]
  - generaltranslation@9.0.0-odysseus.3

## 0.2.23-odysseus.2

### Patch Changes

- Updated dependencies [[`4b97bc3`](https://github.com/generaltranslation/gt/commit/4b97bc360b2869bbb6e5f214589ef84f6d58a660), [`020c6bd`](https://github.com/generaltranslation/gt/commit/020c6bdd8c604bc07d80d75e8ea2ace1e70d7447)]:
  - generaltranslation@9.0.0-odysseus.2

## 0.2.23-odysseus.1

### Patch Changes

- Updated dependencies [[`87d6320`](https://github.com/generaltranslation/gt/commit/87d6320d271a1bf455f4e283dc1bb23893c7ba64)]:
  - generaltranslation@9.0.0-odysseus.1

## 0.2.23-odysseus.0

### Patch Changes

- [#1508](https://github.com/generaltranslation/gt/pull/1508) [`cc1499d`](https://github.com/generaltranslation/gt/commit/cc1499d12789ffd7ee3c6ca20d2eec734a1c9575) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Trigger an odysseus prerelease patch for all publishable packages.

- Updated dependencies [[`cc1499d`](https://github.com/generaltranslation/gt/commit/cc1499d12789ffd7ee3c6ca20d2eec734a1c9575), [`bd0d788`](https://github.com/generaltranslation/gt/commit/bd0d7883601a183a31b47b36ea4ea2dca69c62d0)]:
  - generaltranslation@9.0.0-odysseus.0

## 0.2.24

### Patch Changes

- Updated dependencies [[`9709a2f`](https://github.com/generaltranslation/gt/commit/9709a2f2b97b9d8239298e39bb31e57692bbffd8)]:
  - generaltranslation@8.2.18

## 0.2.23

### Patch Changes

- Updated dependencies [[`3197028`](https://github.com/generaltranslation/gt/commit/319702855a7b129f95217d41be9f2402680a2f01)]:
  - generaltranslation@8.2.17

## 0.2.22

### Patch Changes

- Updated dependencies [[`e041312`](https://github.com/generaltranslation/gt/commit/e04131263dd61e469db977bcc196dc1283e773d0)]:
  - generaltranslation@8.2.16

## 0.2.25

### Patch Changes

- Updated dependencies [[`6945a98`](https://github.com/generaltranslation/gt/commit/6945a9871ea260dd999dcb2246c48b21134721f6)]:
  - generaltranslation@8.2.19

## 0.2.24

### Patch Changes

- Updated dependencies [[`9709a2f`](https://github.com/generaltranslation/gt/commit/9709a2f2b97b9d8239298e39bb31e57692bbffd8)]:
  - generaltranslation@8.2.18

## 0.2.23

### Patch Changes

- Updated dependencies [[`3197028`](https://github.com/generaltranslation/gt/commit/319702855a7b129f95217d41be9f2402680a2f01)]:
  - generaltranslation@8.2.17

## 0.2.22

### Patch Changes

- Updated dependencies [[`e041312`](https://github.com/generaltranslation/gt/commit/e04131263dd61e469db977bcc196dc1283e773d0)]:
  - generaltranslation@8.2.16

## 0.2.21

### Patch Changes

- Updated dependencies [[`bb3624e`](https://github.com/generaltranslation/gt/commit/bb3624e58546c334c04370a1f5a262238bd040fa), [`a877a2a`](https://github.com/generaltranslation/gt/commit/a877a2a5bd5ca47b199c6caf53a6d60d96e3a300)]:
  - generaltranslation@8.2.15

## 0.2.20

### Patch Changes

- Updated dependencies [[`73f3ac1`](https://github.com/generaltranslation/gt/commit/73f3ac1308df11c1e6230c13c1999bfc5f6afc99), [`425d3e4`](https://github.com/generaltranslation/gt/commit/425d3e4e6c61afd108c65c27f7693ba2470b33c6)]:
  - generaltranslation@8.2.14

## 0.2.19

### Patch Changes

- Updated dependencies [[`e88fd39`](https://github.com/generaltranslation/gt/commit/e88fd399683868d5af1fe2b0ba2974fe5b17d7a7), [`95f852a`](https://github.com/generaltranslation/gt/commit/95f852ae086ac79d2c446f4d3072d8fd18688796)]:
  - generaltranslation@8.2.13

## 0.2.18

### Patch Changes

- Updated dependencies [[`9eae4d9`](https://github.com/generaltranslation/gt/commit/9eae4d93476688b621c739683c8bac64cbf50bf0)]:
  - generaltranslation@8.2.12

## 0.2.17

### Patch Changes

- Updated dependencies [[`fecaf93`](https://github.com/generaltranslation/gt/commit/fecaf93d1dcae65598b3f81b8eeabaeb35be13c6)]:
  - generaltranslation@8.2.11

## 0.2.16

### Patch Changes

- [#1294](https://github.com/generaltranslation/gt/pull/1294) [`a6c4adb`](https://github.com/generaltranslation/gt/commit/a6c4adbc46f3297bad11bf9f9d2eba7ba545c90a) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: bun vs node behavior for python extraction with wasm

## 0.2.15

### Patch Changes

- Updated dependencies [[`20276d0`](https://github.com/generaltranslation/gt/commit/20276d03cc1494e79d93d9dc131eee2815a4fae6)]:
  - generaltranslation@8.2.10

## 0.2.14

### Patch Changes

- Updated dependencies [[`ce0933a`](https://github.com/generaltranslation/gt/commit/ce0933ab102d34a0c38634f7c2b0d634c9a620a8)]:
  - generaltranslation@8.2.9

## 0.2.13

### Patch Changes

- Updated dependencies [[`b12d57d`](https://github.com/generaltranslation/gt/commit/b12d57dab1d5cb1f602c5ac24a702b48cda7f11e)]:
  - generaltranslation@8.2.8

## 0.2.12

### Patch Changes

- Updated dependencies [[`e3a8008`](https://github.com/generaltranslation/gt/commit/e3a8008ed0a3ab82d053f549265f9de7829e94c5), [`fc3c699`](https://github.com/generaltranslation/gt/commit/fc3c699d2c952710cc975e26629ac309063dcbc7)]:
  - generaltranslation@8.2.7

## 0.2.11

### Patch Changes

- Updated dependencies [[`8b75420`](https://github.com/generaltranslation/gt/commit/8b7542091233fb2c87284a365cc9ab8ce70371d3)]:
  - generaltranslation@8.2.6

## 0.2.10

### Patch Changes

- Updated dependencies [[`02ef6fc`](https://github.com/generaltranslation/gt/commit/02ef6fcbd979247b9157e768e5a07b3285aaa6ec)]:
  - generaltranslation@8.2.5

## 0.2.9

### Patch Changes

- Updated dependencies [[`151f516`](https://github.com/generaltranslation/gt/commit/151f51686e52e70176f659a5d297a074a17fe20f)]:
  - generaltranslation@8.2.4

## 0.2.8

### Patch Changes

- Updated dependencies [[`792f96d`](https://github.com/generaltranslation/gt/commit/792f96d92386985f424bd40f678564b2371b8b47)]:
  - generaltranslation@8.2.3

## 0.2.7

### Patch Changes

- [#1173](https://github.com/generaltranslation/gt/pull/1173) [`6b0b56b`](https://github.com/generaltranslation/gt/commit/6b0b56b2253e389913fe67eb19f0ba6ebf2c7a53) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - add context derivation

## 0.2.6

### Patch Changes

- Updated dependencies [[`5b85ccd`](https://github.com/generaltranslation/gt/commit/5b85ccd80b93b91eae9c873b258a13b6a57443c8)]:
  - generaltranslation@8.2.2

## 0.2.5

### Patch Changes

- Updated dependencies [[`eca3d8d`](https://github.com/generaltranslation/gt/commit/eca3d8d8298969258bb4ab576b698c48cfbc318f)]:
  - generaltranslation@8.2.1

## 0.2.4

### Patch Changes

- Updated dependencies [[`9d2349c`](https://github.com/generaltranslation/gt/commit/9d2349cfc41862d9e3d8364659b678055b9fa290), [`df6bea8`](https://github.com/generaltranslation/gt/commit/df6bea819a4274018d6d99c7d3e00e7c5372ccbc)]:
  - generaltranslation@8.2.0

## 0.2.3

### Patch Changes

- Updated dependencies [[`d7d9b99`](https://github.com/generaltranslation/gt/commit/d7d9b9952f3a96dde2b89f206d47c491d503727f)]:
  - generaltranslation@8.1.23

## 0.2.2

### Patch Changes

- Updated dependencies [[`16521f8`](https://github.com/generaltranslation/gt/commit/16521f83be814ca75be7956b00fc644e60f72e8e)]:
  - generaltranslation@8.1.22

## 0.2.1

### Patch Changes

- Updated dependencies [[`d688831`](https://github.com/generaltranslation/gt/commit/d688831d124f9719357100a93e5a7c37729e751e), [`46e089c`](https://github.com/generaltranslation/gt/commit/46e089c63725acc2c478a4c1965bebd6f2d2cc0e)]:
  - generaltranslation@8.1.21

## 0.2.0

### Minor Changes

- [#1137](https://github.com/generaltranslation/gt/pull/1137) [`f8993aa`](https://github.com/generaltranslation/gt/commit/f8993aabe07acdfaf8a97177f038c408a8fc4c45) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: object derivation

## 0.1.6

### Patch Changes

- Updated dependencies [[`c3f8a78`](https://github.com/generaltranslation/gt/commit/c3f8a782f692fd69998a44b8116a3adfab6ea7c8)]:
  - generaltranslation@8.1.20

## 0.1.5

### Patch Changes

- [#1129](https://github.com/generaltranslation/gt/pull/1129) [`aabe764`](https://github.com/generaltranslation/gt/commit/aabe76422bfbba80ed3453667f82f01b1a195281) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: derivation support for the t macro

- [#1127](https://github.com/generaltranslation/gt/pull/1127) [`84c1443`](https://github.com/generaltranslation/gt/commit/84c1443bda85ccbd8d8dbf56ede341de974db522) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Add support for `derive()` as the primary function name (replacing `declare_static()`). `declare_static()` remains supported for backwards compatibility.

- Updated dependencies [[`aabe764`](https://github.com/generaltranslation/gt/commit/aabe76422bfbba80ed3453667f82f01b1a195281)]:
  - generaltranslation@8.1.19

## 0.1.4

### Patch Changes

- Updated dependencies [[`6d516a7`](https://github.com/generaltranslation/gt/commit/6d516a784f1192f7758689fcf4557e8a19de740a)]:
  - generaltranslation@8.1.18

## 0.1.3

### Patch Changes

- Updated dependencies [[`2274e23`](https://github.com/generaltranslation/gt/commit/2274e23d448c8a96d661d30e5c7fc737814c1fb0)]:
  - generaltranslation@8.1.17

## 0.1.2

### Patch Changes

- Updated dependencies [[`e364093`](https://github.com/generaltranslation/gt/commit/e3640931cf0ca2df08dcadbae30b1668e14a3ed8)]:
  - generaltranslation@8.1.16

## 0.1.1

### Patch Changes

- Updated dependencies [[`1793010`](https://github.com/generaltranslation/gt/commit/1793010ea33ceceba307832195433ff3b7f1143e)]:
  - generaltranslation@8.1.15

## 0.1.0

### Minor Changes

- [#1088](https://github.com/generaltranslation/gt/pull/1088) [`2cad388`](https://github.com/generaltranslation/gt/commit/2cad38875e4dccdd7d90de3eba6997eb75371db3) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add python support for registration
