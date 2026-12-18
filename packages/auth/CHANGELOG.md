# @generaltranslation/auth

## 12.0.0

### Major Changes

- [#3272](https://github.com/generaltranslation/gt/pull/3272) [`d933cfb`](https://github.com/generaltranslation/gt/commit/d933cfb58cdd949f6cee0ac7f47317b627610209) Thanks [@eoinest](https://github.com/eoinest)! - Every General Translation package now releases under one shared version number, starting at 12.0.0. A package whose number jumps, such as `gt` from 3 to 12, has no extra changes because of the jump.

### Minor Changes

- [#2941](https://github.com/generaltranslation/gt/pull/2941) [`f253d7f`](https://github.com/generaltranslation/gt/commit/f253d7f9fbde497e1ae9f3cf903deccdcedacf95) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - - New package `@generaltranslation/auth`: the General Translation account login that `gt` uses, for other command-line tools to share. It exports `login`, `logout`, `whoAmI`, `hasLogin`, `createUserTokenProvider` and `UserAuthError`. Tools built on it share one session with `gt`, so a user who ran `gt login` is signed in to all of them.
  - `gt` signs in through `@generaltranslation/auth`. Its commands and stored login are unchanged.
  - `gt` commands that run at the same time no longer sign you out. Two commands that found the same login expired each sent its refresh token, and the server ends every session when a refresh token is sent twice. A login is now refreshed by one process at a time.

### Patch Changes

- [#2974](https://github.com/generaltranslation/gt/pull/2974) [`082c21a`](https://github.com/generaltranslation/gt/commit/082c21abf22300a6634495414436845be8ba70a8) Thanks [@pie575](https://github.com/pie575)! - Declare the Node.js version the package needs: `engines.node` is `>=20.19.0`. Login combines abort signals with `AbortSignal.any`, which Node.js added in 20.3.0, and the `@noble/hashes` dependency of `generaltranslation` requires Node.js 20.19.0. On an older Node.js, login failed at runtime with `AbortSignal.any is not a function` instead of warning at install time.

- [#3047](https://github.com/generaltranslation/gt/pull/3047) [`0dc235a`](https://github.com/generaltranslation/gt/commit/0dc235a40dabd9de32cbdde5b5f87a2077b1081a) Thanks [@kevinwu98](https://github.com/kevinwu98)! - `login` takes a `utm` option, such as `{ source: 'inlang', medium: 'cli' }`, and adds it to the sign-in URLs as `utm_*` parameters, so sign-ups can be attributed to the tool that started them.

- [#3012](https://github.com/generaltranslation/gt/pull/3012) [`b778af3`](https://github.com/generaltranslation/gt/commit/b778af398a4dce1db791770440aec12deda2cef4) Thanks [@archie-mckenzie](https://github.com/archie-mckenzie)! - Replace the retired GT monogram on the CLI sign-in callback page with the current refined globe logo.

- [#3235](https://github.com/generaltranslation/gt/pull/3235) [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Update runtime dependencies within the Node versions each package already supports: `@noble/hashes` 2.4, `open` 11, `openid-client` 6.9, Babel 7.29.16, `web-tree-sitter` 0.27, `magic-string` 1.4.5, the `mdast-util-*` packages, and `parse5` 8.
- Updated dependencies [[`346b23e`](https://github.com/generaltranslation/gt/commit/346b23eedf321946521c98a9e8e4c0eab50a0b27), [`2c3f4f6`](https://github.com/generaltranslation/gt/commit/2c3f4f63d93b5427ee39c007f12add558597ffd5), [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752), [`8f82244`](https://github.com/generaltranslation/gt/commit/8f822443ec1e91fa3fddde0e9ddca92178a13ecf), [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752), [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752), [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752), [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752), [`8ba23e5`](https://github.com/generaltranslation/gt/commit/8ba23e52c746727c4213253198833e3e555adbee), [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b), [`3b0eeea`](https://github.com/generaltranslation/gt/commit/3b0eeeadf2bd3edd99161c5a9dc486750f2c481a), [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07), [`568b308`](https://github.com/generaltranslation/gt/commit/568b3082c06eabf60565a865bbaf1a43c86f493e), [`8525f79`](https://github.com/generaltranslation/gt/commit/8525f79a1cced1f57ab7a1e6e383d56a9f1f96df), [`0a1d1aa`](https://github.com/generaltranslation/gt/commit/0a1d1aa169049e6e5a5f08a7fd9ce6476df239b4), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`fcf06f1`](https://github.com/generaltranslation/gt/commit/fcf06f1fa1ca79e5e28b464fa1824dee124b701d), [`8de189a`](https://github.com/generaltranslation/gt/commit/8de189a8b4f4cc54af63fb412ef26b39deb389d7), [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752), [`96f428a`](https://github.com/generaltranslation/gt/commit/96f428a194a915560cef68d1d25169e061e87372), [`22b6915`](https://github.com/generaltranslation/gt/commit/22b6915da8334ed93e0c53d5ebc5b11906de33df), [`be8f9b0`](https://github.com/generaltranslation/gt/commit/be8f9b053c2c41248d59ce0057d6549c0345c104), [`8954422`](https://github.com/generaltranslation/gt/commit/8954422d08e79e40fa71856c2d8b6f75375c85c6), [`f3ed76d`](https://github.com/generaltranslation/gt/commit/f3ed76d6ea74c1f17f00d18076d8987de9801270), [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`2c3f4f6`](https://github.com/generaltranslation/gt/commit/2c3f4f63d93b5427ee39c007f12add558597ffd5), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`63b6748`](https://github.com/generaltranslation/gt/commit/63b6748a6031e2189db539af6600fae2443f98f9), [`ea429a2`](https://github.com/generaltranslation/gt/commit/ea429a2735d3bc7364db9254b8efc4bd1f2cf1c5), [`8f82244`](https://github.com/generaltranslation/gt/commit/8f822443ec1e91fa3fddde0e9ddca92178a13ecf), [`da7213c`](https://github.com/generaltranslation/gt/commit/da7213ce0275762885384baff6074a77c1cb8d5d), [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b), [`4b6ea22`](https://github.com/generaltranslation/gt/commit/4b6ea2280aa54d1b9008c71eed664ab1bcead635), [`da7af80`](https://github.com/generaltranslation/gt/commit/da7af805d46b3f7085b1dd3c3f1fd1783db4df3c), [`fa6bee9`](https://github.com/generaltranslation/gt/commit/fa6bee9f4b5015e4f6d354b8edfb84d6f4ec1006), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`fcf06f1`](https://github.com/generaltranslation/gt/commit/fcf06f1fa1ca79e5e28b464fa1824dee124b701d), [`e43db74`](https://github.com/generaltranslation/gt/commit/e43db745b64eb982709ac7a72ca8199e53a9211f), [`3a8cb11`](https://github.com/generaltranslation/gt/commit/3a8cb11ae99ae5d1e4deed499e5c556aecf7461b), [`2c3f4f6`](https://github.com/generaltranslation/gt/commit/2c3f4f63d93b5427ee39c007f12add558597ffd5), [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf), [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67), [`bb107a8`](https://github.com/generaltranslation/gt/commit/bb107a80392a877076b96baed72cb14184b39a54), [`90042b1`](https://github.com/generaltranslation/gt/commit/90042b1fd35a046fe144d31f4f526682a51a3470), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`3832c15`](https://github.com/generaltranslation/gt/commit/3832c1538258281f066cc35a1851f897525d80a5), [`da7213c`](https://github.com/generaltranslation/gt/commit/da7213ce0275762885384baff6074a77c1cb8d5d), [`cdee423`](https://github.com/generaltranslation/gt/commit/cdee4235e61fa8e4ca35ab8ee002a634a2a30b9e), [`6440bd1`](https://github.com/generaltranslation/gt/commit/6440bd10bada166a09960c515615009b4705bc21), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`cc73381`](https://github.com/generaltranslation/gt/commit/cc73381cc669133956a183e776a14d4beaaa3920), [`3c013b5`](https://github.com/generaltranslation/gt/commit/3c013b5bb8f572a4014df12bd78dba243b24099b), [`726168a`](https://github.com/generaltranslation/gt/commit/726168a36d149b60dccb3c84d59cda64c8413460), [`67eeb1d`](https://github.com/generaltranslation/gt/commit/67eeb1d720d272e5b138d1c45f815ce24f8e1f45), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279), [`5cb51b4`](https://github.com/generaltranslation/gt/commit/5cb51b453238dae971e85b5437ab63902fffddf6), [`c0f8d3d`](https://github.com/generaltranslation/gt/commit/c0f8d3db3f41915ab1cf677537fe2776f9cbaf84), [`b078069`](https://github.com/generaltranslation/gt/commit/b0780694a444ac3c8a08b91ad7753758c3e79e05), [`a191c9a`](https://github.com/generaltranslation/gt/commit/a191c9a9793f4f402b23bc3be4920af8c734f6d1), [`ada6894`](https://github.com/generaltranslation/gt/commit/ada6894744c2c8b32bb2866bc2cf80aaca035626), [`886232a`](https://github.com/generaltranslation/gt/commit/886232a680c8d384ff4c293743080e3c31c996aa), [`fe4122c`](https://github.com/generaltranslation/gt/commit/fe4122c428c7e279ba5efd3e27b1cc0d521693ca), [`b6ff9c3`](https://github.com/generaltranslation/gt/commit/b6ff9c341902333f14652b3964e7af42e3b21d93), [`b05e6d7`](https://github.com/generaltranslation/gt/commit/b05e6d7133ad445d1a484fe8fe7557d67cdb7d49), [`124bbf0`](https://github.com/generaltranslation/gt/commit/124bbf0261fdf7213f56137439de6339deb4634f), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279), [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67), [`7d841de`](https://github.com/generaltranslation/gt/commit/7d841de0fa7887c536ebcabad1142316aa35a0e7), [`85454c2`](https://github.com/generaltranslation/gt/commit/85454c2fdd6cf64da718bbd0a340df729410dc23), [`c8e2b0b`](https://github.com/generaltranslation/gt/commit/c8e2b0baecfcbd450eaa4930af9c1f41c4173d52), [`d666481`](https://github.com/generaltranslation/gt/commit/d666481034f5b2a359293bf03ff5a82e62fda904), [`5854cdd`](https://github.com/generaltranslation/gt/commit/5854cdd5cbf22c919d6b6486cd44e2ed6c158130), [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f), [`9c0ad37`](https://github.com/generaltranslation/gt/commit/9c0ad378c2d91a285b89aa975ef7328357430964), [`1a5e9ae`](https://github.com/generaltranslation/gt/commit/1a5e9ae91f560ed2507cdbcf12a7c639fda4568f), [`e29f6f9`](https://github.com/generaltranslation/gt/commit/e29f6f991145fb02691ecdd98514844f131e212c), [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07), [`0604209`](https://github.com/generaltranslation/gt/commit/0604209bed808215a4f2489bd05af0e1973f69d8), [`20222d5`](https://github.com/generaltranslation/gt/commit/20222d5ca9e6f5a196fa17a1cdd9cb1e5264d808), [`1a8e58d`](https://github.com/generaltranslation/gt/commit/1a8e58d5dbbe130294ef9f3facfe06748fd0b68e), [`002f579`](https://github.com/generaltranslation/gt/commit/002f579af9bdd0585d27a7aaa43eb0a72d253843), [`d933cfb`](https://github.com/generaltranslation/gt/commit/d933cfb58cdd949f6cee0ac7f47317b627610209), [`a8cafdf`](https://github.com/generaltranslation/gt/commit/a8cafdf44d53fb67eb071b044196977f74657146), [`1754055`](https://github.com/generaltranslation/gt/commit/17540550bcc88a0c8fd563085ca35350da8728c0), [`cf23e00`](https://github.com/generaltranslation/gt/commit/cf23e0084160dbe3a98f0f7dc91b0224b8a5dc08), [`040ea63`](https://github.com/generaltranslation/gt/commit/040ea63fbf42e33e5a51611af8aa32b2bc4f025c), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279)]:
  - generaltranslation@12.0.0
  - @generaltranslation/api@12.0.0

## 12.0.0-samsara.23

### Patch Changes

- Updated dependencies [268d9d4]
  - @generaltranslation/api@12.0.0-samsara.23
  - generaltranslation@12.0.0-samsara.23

## 12.0.0-samsara.22

### Patch Changes

- Updated dependencies [20222d5]
  - @generaltranslation/api@12.0.0-samsara.22
  - generaltranslation@12.0.0-samsara.22

## 12.0.0-samsara.21

### Patch Changes

- generaltranslation@12.0.0-samsara.21
  - @generaltranslation/api@12.0.0-samsara.21

## 12.0.0-samsara.20

### Patch Changes

- Updated dependencies [124bbf0]
  - @generaltranslation/api@12.0.0-samsara.20
  - generaltranslation@12.0.0-samsara.20

## 12.0.0-samsara.19

### Patch Changes

- Updated dependencies [be8f9b0]
- Updated dependencies [d666481]
  - generaltranslation@12.0.0-samsara.19
  - @generaltranslation/api@12.0.0-samsara.19

## 12.0.0-samsara.18

### Patch Changes

- Updated dependencies [8525f79]
  - @generaltranslation/api@12.0.0-samsara.18
  - generaltranslation@12.0.0-samsara.18

## 12.0.0-samsara.17

### Major Changes

- d933cfb: Every General Translation package now releases under one shared version number, starting at 12.0.0. A package whose number jumps, such as `gt` from 3 to 12, has no extra changes because of the jump.

### Patch Changes

- b778af3: Replace the retired GT monogram on the CLI sign-in callback page with the current refined globe logo.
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
  - @generaltranslation/api@12.0.0-samsara.17
  - generaltranslation@12.0.0-samsara.17

## 0.1.0-samsara.3

### Patch Changes

- Updated dependencies [8954422]
  - generaltranslation@10.0.0-samsara.14

## 0.1.0-samsara.2

### Patch Changes

- generaltranslation@10.0.0-samsara.13

## 0.1.0-samsara.1

### Patch Changes

- 082c21a: Declare the Node.js version the package needs: `engines.node` is `>=20.19.0`. Login combines abort signals with `AbortSignal.any`, which Node.js added in 20.3.0, and the `@noble/hashes` dependency of `generaltranslation` requires Node.js 20.19.0. On an older Node.js, login failed at runtime with `AbortSignal.any is not a function` instead of warning at install time.
- 0dc235a: `login` takes a `utm` option, such as `{ source: 'inlang', medium: 'cli' }`, and adds it to the sign-in URLs as `utm_*` parameters, so sign-ups can be attributed to the tool that started them.
- Updated dependencies [8f82244]
- Updated dependencies [fcf06f1]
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
  - @generaltranslation/api@0.7.0-samsara.4
  - generaltranslation@10.0.0-samsara.12

## 0.1.0-samsara.0

### Minor Changes

- f253d7f: - New package `@generaltranslation/auth`: the General Translation account login that `gt` uses, for other command-line tools to share. It exports `login`, `logout`, `whoAmI`, `hasLogin`, `createUserTokenProvider` and `UserAuthError`. Tools built on it share one session with `gt`, so a user who ran `gt login` is signed in to all of them.
  - `gt` signs in through `@generaltranslation/auth`. Its commands and stored login are unchanged.
  - `gt` commands that run at the same time no longer sign you out. Two commands that found the same login expired each sent its refresh token, and the server ends every session when a refresh token is sent twice. A login is now refreshed by one process at a time.

### Patch Changes

- Updated dependencies [7d841de]
- Updated dependencies [c8e2b0b]
  - generaltranslation@10.0.0-samsara.11
