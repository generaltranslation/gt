# gtx-cli

## 12.0.0

### Major Changes

- [#3235](https://github.com/generaltranslation/gt/pull/3235) [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** the CLI updates commander to 14, which rejects extra positional arguments. For example, `gt translate foo` now exits with an error instead of ignoring `foo`.

  The CLI also moves to `@clack/prompts` 1, dotenv 17, open 11, string-width 8, esbuild-wasm 0.28 and jsonpath-plus 10.4, which includes a security fix. Prompts now show keyboard hints, and dotenv warnings start with `⚠`. The supported Node versions are unchanged.

- [#3257](https://github.com/generaltranslation/gt/pull/3257) [`7ecae95`](https://github.com/generaltranslation/gt/commit/7ecae95c2b9d0b8e4fba1639e7c1035f4fd749a2) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `Libraries`, exported from `gt/functions` and `gtx-cli/functions`, is an `as const` object instead of a TypeScript `enum`. Reading a member, as in `Libraries.GT_REACT`, is unchanged, and a plain `'gt-react'` is now accepted wherever a member was expected.

  `getValidateJson()` passes its `pkg` argument on as given; it no longer reads an unlisted package as `gt-react`.

  Migration:

  - A member used as a type: `Libraries.GT_REACT` → `typeof Libraries.GT_REACT`.
  - `Libraries` used as a type: `lib: Libraries` → `lib: InlineLibrary`, from the same entry.

- [#2573](https://github.com/generaltranslation/gt/pull/2573) [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt/types`, `gtx-cli/types/index` and the `gtx-cli/index` alias are removed. Import those types from `gt` (or `gtx-cli`), and replace `gtx-cli/index` with `gtx-cli`. `Updates` is no longer re-exported; import it from `generaltranslation`.

- [#3272](https://github.com/generaltranslation/gt/pull/3272) [`d933cfb`](https://github.com/generaltranslation/gt/commit/d933cfb58cdd949f6cee0ac7f47317b627610209) Thanks [@eoinest](https://github.com/eoinest)! - Every General Translation package now releases under one shared version number, starting at 12.0.0. A package whose number jumps, such as `gt` from 3 to 12, has no extra changes because of the jump.

### Patch Changes

- [#2555](https://github.com/generaltranslation/gt/pull/2555) [`bb107a8`](https://github.com/generaltranslation/gt/commit/bb107a80392a877076b96baed72cb14184b39a54) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Fix published type declarations that failed to resolve, or resolved to CommonJS types, under `moduleResolution` `node16` or `nodenext`.

- [#3209](https://github.com/generaltranslation/gt/pull/3209) [`e082f8f`](https://github.com/generaltranslation/gt/commit/e082f8f3675c14cb2d9cb4ce1c6dd55e68601b6d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Drop dependencies the packages no longer use, so installs pull in less. `gt` drops `@babel/plugin-transform-react-jsx`, `html-entities`, `json-pointer` and `mdast-util-find-and-replace`, `gtx-cli` drops `dotenv` (the `gt` CLI it wraps still loads `.env` files), and `gt-react-native` drops `@generaltranslation/format`. No public API changes.
- Updated dependencies [[`f719ff8`](https://github.com/generaltranslation/gt/commit/f719ff82ae7fb43e7f0b3e6fc2fbe02c1a1de510), [`25b051a`](https://github.com/generaltranslation/gt/commit/25b051a0e39ae886ecc54e4f846e7df118bd8ed9), [`0ce85b7`](https://github.com/generaltranslation/gt/commit/0ce85b72893e0ce1ff1ef96b3c63b83ea3b7f5be), [`65ff4b2`](https://github.com/generaltranslation/gt/commit/65ff4b206fe66d8ae021eeddf9630a58858578f3), [`c8b9bfc`](https://github.com/generaltranslation/gt/commit/c8b9bfcb14ae6fe219778003211faef25325f315), [`825afd7`](https://github.com/generaltranslation/gt/commit/825afd79e14b812e6140ffeb9ddfdf30af642000), [`962b4b1`](https://github.com/generaltranslation/gt/commit/962b4b16e4a6977907c29f2089b4e2f0742cd861), [`f26bb8e`](https://github.com/generaltranslation/gt/commit/f26bb8eb4bbe50769afa5dec003558104f608ac7), [`5da171a`](https://github.com/generaltranslation/gt/commit/5da171af3f2dc50cd055de1fea1c2fd3571561c1), [`8525f79`](https://github.com/generaltranslation/gt/commit/8525f79a1cced1f57ab7a1e6e383d56a9f1f96df), [`0a1d1aa`](https://github.com/generaltranslation/gt/commit/0a1d1aa169049e6e5a5f08a7fd9ce6476df239b4), [`8de189a`](https://github.com/generaltranslation/gt/commit/8de189a8b4f4cc54af63fb412ef26b39deb389d7), [`f253d7f`](https://github.com/generaltranslation/gt/commit/f253d7f9fbde497e1ae9f3cf903deccdcedacf95), [`96f428a`](https://github.com/generaltranslation/gt/commit/96f428a194a915560cef68d1d25169e061e87372), [`b541712`](https://github.com/generaltranslation/gt/commit/b541712818a8a55fff50086b78fad24f1e0d9eae), [`f4f6490`](https://github.com/generaltranslation/gt/commit/f4f649001ca467e7a3a7d26e535ede5b8599e4d5), [`c4457d5`](https://github.com/generaltranslation/gt/commit/c4457d5303e65247815df4332f589e1fc223f72a), [`831d39f`](https://github.com/generaltranslation/gt/commit/831d39f89ecddd8d7448c33540829bfe39d878c9), [`6bc233c`](https://github.com/generaltranslation/gt/commit/6bc233c6e11970937cb1f77cf4ed5dbea111d2c7), [`63b6748`](https://github.com/generaltranslation/gt/commit/63b6748a6031e2189db539af6600fae2443f98f9), [`ea429a2`](https://github.com/generaltranslation/gt/commit/ea429a2735d3bc7364db9254b8efc4bd1f2cf1c5), [`8f82244`](https://github.com/generaltranslation/gt/commit/8f822443ec1e91fa3fddde0e9ddca92178a13ecf), [`9f98f4f`](https://github.com/generaltranslation/gt/commit/9f98f4f9de4ba043c7572f9ed77f2cf51514de7c), [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07), [`4604ac9`](https://github.com/generaltranslation/gt/commit/4604ac95d67721c9fd68229f14bdc4264956f4dd), [`d04f77d`](https://github.com/generaltranslation/gt/commit/d04f77de70b1f9b3bdddfc904d6f06ca30ecf4ee), [`289b5c0`](https://github.com/generaltranslation/gt/commit/289b5c0e35da0edae959f6b59394aea8a81c7094), [`6d94125`](https://github.com/generaltranslation/gt/commit/6d941250b0c422328cf78bd699c235894ab2cfc5), [`bb107a8`](https://github.com/generaltranslation/gt/commit/bb107a80392a877076b96baed72cb14184b39a54), [`b3b9698`](https://github.com/generaltranslation/gt/commit/b3b96985a84c95a315700f22448593d80c16435f), [`88454f5`](https://github.com/generaltranslation/gt/commit/88454f5849391b3705635d0759d32cf26d189a9a), [`a3060d0`](https://github.com/generaltranslation/gt/commit/a3060d08bf1b34de4c9064aa15ce5dfa901e7460), [`4604ac9`](https://github.com/generaltranslation/gt/commit/4604ac95d67721c9fd68229f14bdc4264956f4dd), [`0e539ae`](https://github.com/generaltranslation/gt/commit/0e539aef7f7e9bcced81b4f1d12ad2ed0721c017), [`66a1470`](https://github.com/generaltranslation/gt/commit/66a1470e0f13f12306fbedec9233002834c797b4), [`9863807`](https://github.com/generaltranslation/gt/commit/9863807f96ae52a2d699646cb59791ac36b6e1ba), [`d83ae4b`](https://github.com/generaltranslation/gt/commit/d83ae4ba075955929aa6a0d876be07379d139351), [`86e86b9`](https://github.com/generaltranslation/gt/commit/86e86b92044f66bbc3d0ce98f05c2af40a6927b1), [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b), [`7ecae95`](https://github.com/generaltranslation/gt/commit/7ecae95c2b9d0b8e4fba1639e7c1035f4fd749a2), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`107aa79`](https://github.com/generaltranslation/gt/commit/107aa79d5ef4154b2d681dc455bc08e58fbcda59), [`c2f4c18`](https://github.com/generaltranslation/gt/commit/c2f4c18e71b1dbe6225b7a5db28befb359341da6), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279), [`17ec54f`](https://github.com/generaltranslation/gt/commit/17ec54fc6e86b789242491ce8a7f5bdcd5ac2986), [`831d39f`](https://github.com/generaltranslation/gt/commit/831d39f89ecddd8d7448c33540829bfe39d878c9), [`d09371d`](https://github.com/generaltranslation/gt/commit/d09371df8ee06196b971fb8857bf2f07133eef04), [`5cc0c24`](https://github.com/generaltranslation/gt/commit/5cc0c241c73d9a0a4a9bf4130d7b47e3d96a1027), [`469b2e2`](https://github.com/generaltranslation/gt/commit/469b2e256309471d033aceb5bb012c717e32be52), [`2eec421`](https://github.com/generaltranslation/gt/commit/2eec4214df34bab355cb1812ae1ca866982281a4), [`00227d1`](https://github.com/generaltranslation/gt/commit/00227d1f14e1c99880dddc2016c5c182118f618c), [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f), [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf), [`22b6915`](https://github.com/generaltranslation/gt/commit/22b6915da8334ed93e0c53d5ebc5b11906de33df), [`63b6748`](https://github.com/generaltranslation/gt/commit/63b6748a6031e2189db539af6600fae2443f98f9), [`1336e43`](https://github.com/generaltranslation/gt/commit/1336e431a563501c6e51c5d452daf42fcca4c9e7), [`b3d67d4`](https://github.com/generaltranslation/gt/commit/b3d67d4ae3e54cf7b7aaa18d1991ebca5eba9382), [`f3ed76d`](https://github.com/generaltranslation/gt/commit/f3ed76d6ea74c1f17f00d18076d8987de9801270), [`4b6ea22`](https://github.com/generaltranslation/gt/commit/4b6ea2280aa54d1b9008c71eed664ab1bcead635), [`bb107a8`](https://github.com/generaltranslation/gt/commit/bb107a80392a877076b96baed72cb14184b39a54), [`7e717f6`](https://github.com/generaltranslation/gt/commit/7e717f62ec80c53ea8c4edf1fabda6b57ab4d3e5), [`1754055`](https://github.com/generaltranslation/gt/commit/17540550bcc88a0c8fd563085ca35350da8728c0), [`726168a`](https://github.com/generaltranslation/gt/commit/726168a36d149b60dccb3c84d59cda64c8413460), [`6c19119`](https://github.com/generaltranslation/gt/commit/6c191196fafcad8099f552568cf7545106178535), [`67eeb1d`](https://github.com/generaltranslation/gt/commit/67eeb1d720d272e5b138d1c45f815ce24f8e1f45), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279), [`5cb51b4`](https://github.com/generaltranslation/gt/commit/5cb51b453238dae971e85b5437ab63902fffddf6), [`911fad6`](https://github.com/generaltranslation/gt/commit/911fad631e1010bec3808c408cad9d054a1df9cd), [`c0f8d3d`](https://github.com/generaltranslation/gt/commit/c0f8d3db3f41915ab1cf677537fe2776f9cbaf84), [`b078069`](https://github.com/generaltranslation/gt/commit/b0780694a444ac3c8a08b91ad7753758c3e79e05), [`e082f8f`](https://github.com/generaltranslation/gt/commit/e082f8f3675c14cb2d9cb4ce1c6dd55e68601b6d), [`a3a9b6a`](https://github.com/generaltranslation/gt/commit/a3a9b6a2705cf155d315bc94dfd29aaf44ae71bb), [`a191c9a`](https://github.com/generaltranslation/gt/commit/a191c9a9793f4f402b23bc3be4920af8c734f6d1), [`886232a`](https://github.com/generaltranslation/gt/commit/886232a680c8d384ff4c293743080e3c31c996aa), [`7d49a34`](https://github.com/generaltranslation/gt/commit/7d49a344ba71f5a3e58db4b1e2bc93342a0f850d), [`b6ff9c3`](https://github.com/generaltranslation/gt/commit/b6ff9c341902333f14652b3964e7af42e3b21d93), [`b05e6d7`](https://github.com/generaltranslation/gt/commit/b05e6d7133ad445d1a484fe8fe7557d67cdb7d49), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279), [`7d841de`](https://github.com/generaltranslation/gt/commit/7d841de0fa7887c536ebcabad1142316aa35a0e7), [`855c426`](https://github.com/generaltranslation/gt/commit/855c42668238b08e02a66944a6f05ff4f49987ff), [`c8e2b0b`](https://github.com/generaltranslation/gt/commit/c8e2b0baecfcbd450eaa4930af9c1f41c4173d52), [`3c2ba91`](https://github.com/generaltranslation/gt/commit/3c2ba916b566ae88fef640551dc2e034cad9ae5d), [`b32ce03`](https://github.com/generaltranslation/gt/commit/b32ce038404e57000ac49e6b4719f58eed2878cd), [`1a5e9ae`](https://github.com/generaltranslation/gt/commit/1a5e9ae91f560ed2507cdbcf12a7c639fda4568f), [`1a8e58d`](https://github.com/generaltranslation/gt/commit/1a8e58d5dbbe130294ef9f3facfe06748fd0b68e), [`d933cfb`](https://github.com/generaltranslation/gt/commit/d933cfb58cdd949f6cee0ac7f47317b627610209), [`a8cafdf`](https://github.com/generaltranslation/gt/commit/a8cafdf44d53fb67eb071b044196977f74657146), [`cf23e00`](https://github.com/generaltranslation/gt/commit/cf23e0084160dbe3a98f0f7dc91b0224b8a5dc08), [`27c26cd`](https://github.com/generaltranslation/gt/commit/27c26cd0a5952b69446d5dd6c9cdb5dbc5a81e2b), [`27c26cd`](https://github.com/generaltranslation/gt/commit/27c26cd0a5952b69446d5dd6c9cdb5dbc5a81e2b), [`ea9a12e`](https://github.com/generaltranslation/gt/commit/ea9a12ef489acc9f36e7bb2c2c6afaa8ce3dc408), [`1754055`](https://github.com/generaltranslation/gt/commit/17540550bcc88a0c8fd563085ca35350da8728c0), [`1754055`](https://github.com/generaltranslation/gt/commit/17540550bcc88a0c8fd563085ca35350da8728c0), [`1754055`](https://github.com/generaltranslation/gt/commit/17540550bcc88a0c8fd563085ca35350da8728c0), [`1754055`](https://github.com/generaltranslation/gt/commit/17540550bcc88a0c8fd563085ca35350da8728c0), [`1754055`](https://github.com/generaltranslation/gt/commit/17540550bcc88a0c8fd563085ca35350da8728c0), [`040ea63`](https://github.com/generaltranslation/gt/commit/040ea63fbf42e33e5a51611af8aa32b2bc4f025c), [`5a90ce8`](https://github.com/generaltranslation/gt/commit/5a90ce844dc0bb5fa970d8b99d50c0ac0f3f533a), [`07209de`](https://github.com/generaltranslation/gt/commit/07209de9a5e9811c03c0df28e4905b5c03542445)]:
  - gt@12.0.0

## 12.0.0-samsara.23

### Patch Changes

- Updated dependencies [7e717f6]
- Updated dependencies [6c19119]
- Updated dependencies [855c426]
  - gt@12.0.0-samsara.23

## 12.0.0-samsara.22

### Patch Changes

- gt@12.0.0-samsara.22

## 12.0.0-samsara.21

### Patch Changes

- gt@12.0.0-samsara.21

## 12.0.0-samsara.20

### Patch Changes

- gt@12.0.0-samsara.20

## 12.0.0-samsara.19

### Patch Changes

- Updated dependencies [a3060d0]
- Updated dependencies [107aa79]
- Updated dependencies [3c2ba91]
  - gt@12.0.0-samsara.19

## 12.0.0-samsara.18

### Patch Changes

- Updated dependencies [8525f79]
- Updated dependencies [9f98f4f]
- Updated dependencies [4604ac9]
- Updated dependencies [289b5c0]
- Updated dependencies [4604ac9]
- Updated dependencies [9863807]
- Updated dependencies [d09371d]
- Updated dependencies [5cc0c24]
- Updated dependencies [1336e43]
- Updated dependencies [b3d67d4]
  - gt@12.0.0-samsara.18

## 12.0.0-samsara.17

### Major Changes

- 03cd970: **Breaking:** the CLI updates commander to 14, which rejects extra positional arguments. For example, `gt translate foo` now exits with an error instead of ignoring `foo`.

  The CLI also moves to `@clack/prompts` 1, dotenv 17, open 11, string-width 8, esbuild-wasm 0.28 and jsonpath-plus 10.4, which includes a security fix. Prompts now show keyboard hints, and dotenv warnings start with `⚠`. The supported Node versions are unchanged.

- 7ecae95: **Breaking:** `Libraries`, exported from `gt/functions` and `gtx-cli/functions`, is an `as const` object instead of a TypeScript `enum`. Reading a member, as in `Libraries.GT_REACT`, is unchanged, and a plain `'gt-react'` is now accepted wherever a member was expected.

  `getValidateJson()` passes its `pkg` argument on as given; it no longer reads an unlisted package as `gt-react`.

  Migration:

  - A member used as a type: `Libraries.GT_REACT` → `typeof Libraries.GT_REACT`.
  - `Libraries` used as a type: `lib: Libraries` → `lib: InlineLibrary`, from the same entry.

- d933cfb: Every General Translation package now releases under one shared version number, starting at 12.0.0. A package whose number jumps, such as `gt` from 3 to 12, has no extra changes because of the jump.

### Patch Changes

- e082f8f: Drop dependencies the packages no longer use, so installs pull in less. `gt` drops `@babel/plugin-transform-react-jsx`, `html-entities`, `json-pointer` and `mdast-util-find-and-replace`, `gtx-cli` drops `dotenv` (the `gt` CLI it wraps still loads `.env` files), and `gt-react-native` drops `@generaltranslation/format`. No public API changes.
- Updated dependencies [0a1d1aa]
- Updated dependencies [8de189a]
- Updated dependencies [03cd970]
- Updated dependencies [b3b9698]
- Updated dependencies [7ecae95]
- Updated dependencies [c2f4c18]
- Updated dependencies [17ec54f]
- Updated dependencies [1754055]
- Updated dependencies [67eeb1d]
- Updated dependencies [e082f8f]
- Updated dependencies [b6ff9c3]
- Updated dependencies [d933cfb]
- Updated dependencies [a8cafdf]
- Updated dependencies [1754055]
- Updated dependencies [1754055]
- Updated dependencies [1754055]
- Updated dependencies [1754055]
- Updated dependencies [1754055]
  - gt@12.0.0-samsara.17

## 3.0.0-samsara.16

### Patch Changes

- Updated dependencies [88454f5]
- Updated dependencies [5a90ce8]
  - gt@3.0.0-samsara.16

## 3.0.0-samsara.15

### Patch Changes

- Updated dependencies [6bc233c]
  - gt@3.0.0-samsara.15

## 3.0.0-samsara.14

### Patch Changes

- Updated dependencies [d04f77d]
- Updated dependencies [66a1470]
- Updated dependencies [d83ae4b]
  - gt@3.0.0-samsara.14

## 3.0.0-samsara.13

### Patch Changes

- Updated dependencies [b541712]
- Updated dependencies [f4f6490]
- Updated dependencies [c4457d5]
- Updated dependencies [8f82244]
- Updated dependencies [0e539ae]
- Updated dependencies [5b1c74c]
- Updated dependencies [5b1c74c]
- Updated dependencies [b05e6d7]
- Updated dependencies [5b1c74c]
- Updated dependencies [1a8e58d]
  - gt@3.0.0-samsara.13

## 3.0.0-samsara.12

### Patch Changes

- Updated dependencies [f253d7f]
- Updated dependencies [7d841de]
- Updated dependencies [c8e2b0b]
- Updated dependencies [ea9a12e]
  - gt@3.0.0-samsara.12

## 3.0.0-samsara.11

### Patch Changes

- Updated dependencies [6d94125]
- Updated dependencies [2eec421]
- Updated dependencies [5cb51b4]
- Updated dependencies [911fad6]
- Updated dependencies [c0f8d3d]
- Updated dependencies [b078069]
- Updated dependencies [7d49a34]
  - gt@3.0.0-samsara.11

## 3.0.0-samsara.10

### Major Changes

- 943c094: `gt/types`, `gtx-cli/types/index` and the `gtx-cli/index` alias are removed. Import those types from `gt` (or `gtx-cli`), and replace `gtx-cli/index` with `gtx-cli`. `Updates` is no longer re-exported; import it from `generaltranslation`.

### Patch Changes

- Updated dependencies [96f428a]
- Updated dependencies [831d39f]
- Updated dependencies [63b6748]
- Updated dependencies [ea429a2]
- Updated dependencies [86e86b9]
- Updated dependencies [82999f0]
- Updated dependencies [831d39f]
- Updated dependencies [2d7f9bd]
- Updated dependencies [943c094]
- Updated dependencies [63b6748]
- Updated dependencies [a191c9a]
- Updated dependencies [1a5e9ae]
  - gt@3.0.0-samsara.10

## 3.0.0-samsara.9

### Patch Changes

- gt@3.0.0-samsara.9

## 3.0.0-samsara.8

### Patch Changes

- Updated dependencies [27c26cd]
- Updated dependencies [27c26cd]
  - gt@3.0.0-samsara.8

## 3.0.0-samsara.7

### Patch Changes

- gt@3.0.0-samsara.7

## 3.0.0-samsara.6

### Patch Changes

- Updated dependencies [886232a]
  - gt@3.0.0-samsara.6

## 3.0.0-samsara.5

### Patch Changes

- Updated dependencies [7ef8d91]
  - gt@3.0.0-samsara.5

## 3.0.0-samsara.4

### Patch Changes

- Updated dependencies [cf23e00]
  - gt@3.0.0-samsara.4

## 3.0.0-samsara.3

### Patch Changes

- gt@3.0.0-samsara.3

## 3.0.0-samsara.2

### Patch Changes

- Updated dependencies [22b6915]
- Updated dependencies [f3ed76d]
- Updated dependencies [4b6ea22]
- Updated dependencies [726168a]
- Updated dependencies [f3c2c34]
- Updated dependencies [b32ce03]
- Updated dependencies [040ea63]
- Updated dependencies [07209de]
  - gt@3.0.0-samsara.2

## 3.0.0-samsara.1

### Patch Changes

- gt@3.0.0-samsara.1

## 3.0.0-samsara.0

### Patch Changes

- bb107a8: Fix published type declarations that failed to resolve, or resolved to CommonJS types, under `moduleResolution` `node16` or `nodenext`.
- Updated dependencies [bb107a8]
- Updated dependencies [469b2e2]
- Updated dependencies [00227d1]
- Updated dependencies [bb107a8]
- Updated dependencies [de29049]
- Updated dependencies [e6dac30]
  - gt@3.0.0-samsara.0

## 2.29.0

### Patch Changes

- Updated dependencies [[`bca6cde`](https://github.com/generaltranslation/gt/commit/bca6cde376fd8b27df9f97d19c6c79a31548dcd0)]:
  - gt@2.29.0

## 2.28.8

### Patch Changes

- Updated dependencies []:
  - gt@2.28.8

## 2.28.7

### Patch Changes

- Updated dependencies [[`b7547d9`](https://github.com/generaltranslation/gt/commit/b7547d9b175143c0431fa575022d390827cb46db)]:
  - gt@2.28.7

## 2.28.6

### Patch Changes

- Updated dependencies [[`ced9ba5`](https://github.com/generaltranslation/gt/commit/ced9ba5584abbc578377862b8dce9cc157339cef), [`ced9ba5`](https://github.com/generaltranslation/gt/commit/ced9ba5584abbc578377862b8dce9cc157339cef), [`4efec79`](https://github.com/generaltranslation/gt/commit/4efec7904694cdb7fa985d4d89c1a4ba2d55b328)]:
  - gt@2.28.6

## 2.28.5

### Patch Changes

- Updated dependencies [[`5cc2d0e`](https://github.com/generaltranslation/gt/commit/5cc2d0e20aeae715c460edafdfa2514ae1ce4ec0)]:
  - gt@2.28.5

## 2.28.4

### Patch Changes

- Updated dependencies []:
  - gt@2.28.4

## 2.28.3

### Patch Changes

- Updated dependencies [[`903fb03`](https://github.com/generaltranslation/gt/commit/903fb0384f1a13778e769cd9b5bd60142b7c398f)]:
  - gt@2.28.3

## 2.28.2

### Patch Changes

- Updated dependencies []:
  - gt@2.28.2

## 2.28.1

### Patch Changes

- Updated dependencies [[`691493b`](https://github.com/generaltranslation/gt/commit/691493b9f75b10bcafc2fe50e0361a68b76ebd45)]:
  - gt@2.28.1

## 2.28.0

### Patch Changes

- Updated dependencies [[`2d4868c`](https://github.com/generaltranslation/gt/commit/2d4868c0ca2b2d61931446256b993999cab0284a), [`caea70d`](https://github.com/generaltranslation/gt/commit/caea70d11ba6f7a23d1cc8c14a9e1bec3704c493), [`a3a9b6a`](https://github.com/generaltranslation/gt/commit/a3a9b6a2705cf155d315bc94dfd29aaf44ae71bb), [`69738aa`](https://github.com/generaltranslation/gt/commit/69738aa6f8a67aca67a10e3717d942db9f7410ac)]:
  - gt@2.28.0

## 2.27.3

### Patch Changes

- Updated dependencies [[`b3c3647`](https://github.com/generaltranslation/gt/commit/b3c3647239a6c44c3549e722b7001b83624865f8)]:
  - gt@2.27.3

## 2.27.2

### Patch Changes

- Updated dependencies [[`bc88c3f`](https://github.com/generaltranslation/gt/commit/bc88c3f850e75d38e1459ae6ad612c1da0917813)]:
  - gt@2.27.2

## 2.27.1

### Patch Changes

- Updated dependencies [[`c18b328`](https://github.com/generaltranslation/gt/commit/c18b3284c1a7cd9d6e3884a9ed35abfe6ee36b30), [`f3c2c34`](https://github.com/generaltranslation/gt/commit/f3c2c343edb5a2e11cc8120513564095fc491979), [`b90cb80`](https://github.com/generaltranslation/gt/commit/b90cb8012c05262ce6669d31d67cf62c6a1bcf43), [`7fbf1fa`](https://github.com/generaltranslation/gt/commit/7fbf1fa6955150868eec6bcf085005d4cbe0c78e), [`69e313d`](https://github.com/generaltranslation/gt/commit/69e313d1f508a850012f6163327f2a139fd4c86e)]:
  - gt@2.27.1

## 2.27.0

### Patch Changes

- Updated dependencies [[`c460193`](https://github.com/generaltranslation/gt/commit/c46019337dda8440a7174d783ad94a0f9b15f79a)]:
  - gt@2.27.0

## 2.26.12

### Patch Changes

- Updated dependencies [[`ae3fac1`](https://github.com/generaltranslation/gt/commit/ae3fac17d59ff74c5a0c5886fcdd1f671e59746a)]:
  - gt@2.26.12

## 2.26.11

### Patch Changes

- Updated dependencies [[`de29049`](https://github.com/generaltranslation/gt/commit/de29049fa16e7c4f60c4cf2baf1a83def5168479)]:
  - gt@2.26.11

## 2.26.10

### Patch Changes

- Updated dependencies [[`9e9b6d8`](https://github.com/generaltranslation/gt/commit/9e9b6d866cae109f7ec13f5b1d1182ccfb87d947)]:
  - gt@2.26.10

## 2.26.9

### Patch Changes

- Updated dependencies [[`aee1350`](https://github.com/generaltranslation/gt/commit/aee135077ebef9d98378b68d5898df548d83f137)]:
  - gt@2.26.9

## 2.26.8

### Patch Changes

- Updated dependencies [[`a0ba4ab`](https://github.com/generaltranslation/gt/commit/a0ba4aba791a99026b2900991fa6608c3cf1bd93)]:
  - gt@2.26.8

## 2.26.7

### Patch Changes

- Updated dependencies [[`4fee937`](https://github.com/generaltranslation/gt/commit/4fee937e7c8645f8c05a7d4ef82867e2776648da), [`e5bc047`](https://github.com/generaltranslation/gt/commit/e5bc04712794f7c9d08e83ad7b0e22cd38a853ce), [`e2aee57`](https://github.com/generaltranslation/gt/commit/e2aee57260df269e77b7082ae2b428c2ec9076bb)]:
  - gt@2.26.7

## 2.26.7-samsara.0

### Patch Changes

- gt@2.26.7-samsara.0

## 2.26.6

### Patch Changes

- Updated dependencies [[`81cc726`](https://github.com/generaltranslation/gt/commit/81cc7269baa6a5acf476eeeaccf40bbecf0eeb61)]:
  - gt@2.26.6

## 2.26.5

### Patch Changes

- Updated dependencies []:
  - gt@2.26.5

## 2.26.4

### Patch Changes

- Updated dependencies [[`aafa001`](https://github.com/generaltranslation/gt/commit/aafa0010d06d13d0c2d4f33a5cd86907037396b8)]:
  - gt@2.26.4

## 2.26.3

### Patch Changes

- Updated dependencies [[`77d1437`](https://github.com/generaltranslation/gt/commit/77d14376ca70fd00c11806d6a721add6481b48cb)]:
  - gt@2.26.3

## 2.26.2

### Patch Changes

- Updated dependencies [[`d7943fe`](https://github.com/generaltranslation/gt/commit/d7943fee01740975387a6e1ff43a71c8ed78b886)]:
  - gt@2.26.2

## 2.26.1

### Patch Changes

- Updated dependencies [[`01f8a21`](https://github.com/generaltranslation/gt/commit/01f8a21cd2abdf1945e172e57344b0b98cec8311)]:
  - gt@2.26.1

## 2.26.0

### Patch Changes

- Updated dependencies [[`94ee3b4`](https://github.com/generaltranslation/gt/commit/94ee3b4b895b86db6ae942ec78621a5927d1b2f3), [`fe2e16a`](https://github.com/generaltranslation/gt/commit/fe2e16a904e0e9287e19be9a212e628fc3fd77fc), [`98ef8cd`](https://github.com/generaltranslation/gt/commit/98ef8cd8e2fc2af495ecc45e1d126ae862fa4671), [`1e4135b`](https://github.com/generaltranslation/gt/commit/1e4135b754c47c37ec9dcdd7d2cb815f6d9ba2eb)]:
  - gt@2.26.0

## 2.25.2

### Patch Changes

- Updated dependencies [[`60deece`](https://github.com/generaltranslation/gt/commit/60deececd8d1339aef7ef642d0e0f0f0b1d189d7)]:
  - gt@2.25.2

## 2.25.1

### Patch Changes

- Updated dependencies []:
  - gt@2.25.1

## 2.25.0

### Patch Changes

- Updated dependencies [[`64db558`](https://github.com/generaltranslation/gt/commit/64db558404e9124f9f6101262a69346e66e54dca), [`df1e47a`](https://github.com/generaltranslation/gt/commit/df1e47a3c8767546f61608c25d6183af96a7da82), [`c725b79`](https://github.com/generaltranslation/gt/commit/c725b797bf00e75241306f15b2690a8b467e80b5)]:
  - gt@2.25.0

## 2.24.0

### Patch Changes

- Updated dependencies [[`64f5530`](https://github.com/generaltranslation/gt/commit/64f553012418753076aff2782c876e66ee7da97a), [`b7c2a15`](https://github.com/generaltranslation/gt/commit/b7c2a154b35ed7348a078d1319ee8b0e90b4669e), [`168665b`](https://github.com/generaltranslation/gt/commit/168665bb48f60ba1d68d32137b777e6355f61b64), [`d7f8f92`](https://github.com/generaltranslation/gt/commit/d7f8f9284e3afcf530e5cc97d0f6dc1b93c380e4), [`aa64eb4`](https://github.com/generaltranslation/gt/commit/aa64eb4f5b8bbaac2d995dd76368ea7cad47f92f), [`2856ede`](https://github.com/generaltranslation/gt/commit/2856edeb435795d48ddfae914712ea852a1daf49), [`cb8ff12`](https://github.com/generaltranslation/gt/commit/cb8ff122716f8878f5b0ef95c908aca7b7a02090)]:
  - gt@2.24.0

## 2.23.2

### Patch Changes

- Updated dependencies []:
  - gt@2.23.2

## 2.23.1

### Patch Changes

- Updated dependencies [[`24db902`](https://github.com/generaltranslation/gt/commit/24db9022171bb47160545d94691ba528d93a08f3)]:
  - gt@2.23.1

## 2.23.0

### Patch Changes

- Updated dependencies [[`d76457e`](https://github.com/generaltranslation/gt/commit/d76457e4d9fc055cab9b46a35c50968b6093e956), [`1c6abfb`](https://github.com/generaltranslation/gt/commit/1c6abfb87494e66fc1ea87989040bd2b1ef8edf6), [`458398d`](https://github.com/generaltranslation/gt/commit/458398de6b89cb7124a838581cc5660aac25574b), [`680c595`](https://github.com/generaltranslation/gt/commit/680c5951efb93177f7c87e8df6809d7a624a3268), [`80cb896`](https://github.com/generaltranslation/gt/commit/80cb896a3cc032456dcbf491a7dea5fe290b12c2)]:
  - gt@2.23.0

## 2.22.4

### Patch Changes

- Updated dependencies [[`f3f7051`](https://github.com/generaltranslation/gt/commit/f3f7051c0e27ae4b6521805e610164c2a768d168)]:
  - gt@2.22.4

## 2.22.3

### Patch Changes

- Updated dependencies []:
  - gt@2.22.3

## 2.22.2

### Patch Changes

- Updated dependencies [[`5d75eb4`](https://github.com/generaltranslation/gt/commit/5d75eb475a9e36a61845f0368566a9d40466251c)]:
  - gt@2.22.2

## 2.22.1

### Patch Changes

- Updated dependencies [[`61c78cc`](https://github.com/generaltranslation/gt/commit/61c78ccf818f801ed8aa87ee3901b583c7c101e0), [`a9d5143`](https://github.com/generaltranslation/gt/commit/a9d51435cdfb05a98253838aa78ffbfa2703fa16)]:
  - gt@2.22.1

## 2.22.0

### Patch Changes

- [#2205](https://github.com/generaltranslation/gt/pull/2205) [`200a14e`](https://github.com/generaltranslation/gt/commit/200a14e66fd83d4d6c47043223d618e6fc47a2b1) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Keep dotenv startup warnings on stderr so API-key creation prints only the new key to stdout.

- Updated dependencies [[`5382de5`](https://github.com/generaltranslation/gt/commit/5382de503a626beb394e01cad92882b78c2a0aa8), [`87fa5b1`](https://github.com/generaltranslation/gt/commit/87fa5b17cc2dcd265bc96ab77259e4bc4a6c987f), [`78e3a57`](https://github.com/generaltranslation/gt/commit/78e3a57c19caffe8fbce2e9bc74e573071d662e8), [`370c31f`](https://github.com/generaltranslation/gt/commit/370c31f975cd1d2bfa9609ea1827c2900f812665), [`c734b08`](https://github.com/generaltranslation/gt/commit/c734b084f0a50d1b2787c86ec790403f88803650), [`f6d1bae`](https://github.com/generaltranslation/gt/commit/f6d1bae8489ef37377bd45ec27f60e05e1f152d3), [`052d499`](https://github.com/generaltranslation/gt/commit/052d499556f3dcf7c6801d2ba91399783608e70b), [`08e6d82`](https://github.com/generaltranslation/gt/commit/08e6d82df8f02045f43bfcc87b35e9a4ae4a9f69), [`abc7fea`](https://github.com/generaltranslation/gt/commit/abc7feaeb8be41709178d34db550d7af36c809af)]:
  - gt@2.22.0

## 2.21.5

### Patch Changes

- Updated dependencies [[`c3b0483`](https://github.com/generaltranslation/gt/commit/c3b048335fa15edd3c0957d7c7c99f4232d00a40)]:
  - gt@2.21.5

## 2.21.4

### Patch Changes

- Updated dependencies []:
  - gt@2.21.4

## 2.21.3

### Patch Changes

- Updated dependencies [[`90109bf`](https://github.com/generaltranslation/gt/commit/90109bf9ec4900819023176320629a5069fd7b51)]:
  - gt@2.21.3

## 2.21.2

### Patch Changes

- Updated dependencies [[`5f5843b`](https://github.com/generaltranslation/gt/commit/5f5843b94066d9ee9c0703722105a189d2a4e3d5)]:
  - gt@2.21.2

## 2.21.1

### Patch Changes

- Updated dependencies [[`bf3ce1e`](https://github.com/generaltranslation/gt/commit/bf3ce1eb967e1798c95b78c04313de2c8362932c)]:
  - gt@2.21.1

## 2.21.0

### Patch Changes

- Updated dependencies [[`e3aae42`](https://github.com/generaltranslation/gt/commit/e3aae423660e8d9116a08afc337ff3b587786a96), [`8e59be2`](https://github.com/generaltranslation/gt/commit/8e59be28c129b4b9509ce8897156de3282b2a295)]:
  - gt@2.21.0

## 2.20.4

### Patch Changes

- Updated dependencies [[`c2c9048`](https://github.com/generaltranslation/gt/commit/c2c9048ffbe98b7aa77b0dee034e5e324bbb6395)]:
  - gt@2.20.4

## 2.20.3

### Patch Changes

- Updated dependencies [[`8a3c49c`](https://github.com/generaltranslation/gt/commit/8a3c49cbf48b09d1687eb3e5202bd12c4221d3ad)]:
  - gt@2.20.3

## 2.20.2

### Patch Changes

- Updated dependencies [[`210e98e`](https://github.com/generaltranslation/gt/commit/210e98eaf746e4340b29f8e6751bf4959d5c1840)]:
  - gt@2.20.2

## 2.20.1

### Patch Changes

- Updated dependencies [[`7799ee9`](https://github.com/generaltranslation/gt/commit/7799ee9f427fa300f83081099c2948b6152d8a61)]:
  - gt@2.20.1

## 2.20.0

### Patch Changes

- Updated dependencies [[`8725a5c`](https://github.com/generaltranslation/gt/commit/8725a5c9235926cf1653a9306cca44045874c0dc), [`6ac4ba3`](https://github.com/generaltranslation/gt/commit/6ac4ba33a0230fb8aecae7c7677cfd38c361bd9c), [`33ea383`](https://github.com/generaltranslation/gt/commit/33ea383b5d1593793b0a704b35b8a750ea8c3274)]:
  - gt@2.20.0

## 2.19.0

### Patch Changes

- Updated dependencies [[`de66e5f`](https://github.com/generaltranslation/gt/commit/de66e5f41e05f22d51661faacae78b4fb3d86035)]:
  - gt@2.19.0

## 2.18.1

### Patch Changes

- Updated dependencies [[`44aabc7`](https://github.com/generaltranslation/gt/commit/44aabc734d99fab4fcab7faedc84d20b5772bde3)]:
  - gt@2.18.1

## 2.18.0

### Patch Changes

- Updated dependencies [[`091c964`](https://github.com/generaltranslation/gt/commit/091c964b45eba191d6e35bc1cdb93cc3683a3f71), [`b8a9679`](https://github.com/generaltranslation/gt/commit/b8a96797860f2bb7b12f3c307d47c9b1fead2096)]:
  - gt@2.18.0

## 2.17.3

### Patch Changes

- Updated dependencies [[`cadd04a`](https://github.com/generaltranslation/gt/commit/cadd04a07d73fd6090c3f72a199f03e443b5db10)]:
  - gt@2.17.3

## 2.17.2

### Patch Changes

- Updated dependencies []:
  - gt@2.17.2

## 2.17.1

### Patch Changes

- Updated dependencies []:
  - gt@2.17.1

## 2.17.0

### Patch Changes

- Updated dependencies [[`c47eed5`](https://github.com/generaltranslation/gt/commit/c47eed504a90505490cb30cd640ca53ba0ae10e8), [`01ba884`](https://github.com/generaltranslation/gt/commit/01ba88485971eadde117b3b31e8dea7b36cb4571), [`b05b470`](https://github.com/generaltranslation/gt/commit/b05b4703fbbfd34a3cbee335c786e2e606346167)]:
  - gt@2.17.0

## 2.17.0-iris.1

### Patch Changes

- Updated dependencies [c47eed5]
  - gt@2.17.0-iris.1

## 2.17.0-iris.0

### Patch Changes

- 5d8b78a: Migrate the package license from FSL-1.1-ALv2 to MIT.
- Updated dependencies [5d8b78a]
- Updated dependencies [b05b470]
  - gt@2.17.0-iris.0

## 2.16.3-iris.0

### Patch Changes

- Updated dependencies [01ba884]
  - gt@2.16.3-iris.0

## 2.16.8

### Patch Changes

- Updated dependencies []:
  - gt@2.16.8

## 2.16.7

### Patch Changes

- Updated dependencies []:
  - gt@2.16.7

## 2.16.6

### Patch Changes

- Updated dependencies []:
  - gt@2.16.6

## 2.16.5

### Patch Changes

- [#2074](https://github.com/generaltranslation/gt/pull/2074) [`240a65e`](https://github.com/generaltranslation/gt/commit/240a65e9305a74cdfd4df07537fb4cfae8a2eac8) Thanks [@eoinest](https://github.com/eoinest)! - Migrate the package license from FSL-1.1-ALv2 to MIT.

- Updated dependencies [[`240a65e`](https://github.com/generaltranslation/gt/commit/240a65e9305a74cdfd4df07537fb4cfae8a2eac8)]:
  - gt@2.16.5

## 2.16.4

### Patch Changes

- Updated dependencies []:
  - gt@2.16.4

## 2.16.3

### Patch Changes

- Updated dependencies [[`79e6836`](https://github.com/generaltranslation/gt/commit/79e6836349191220ee8f5848b5e6ff287246f162)]:
  - gt@2.16.3

## 2.16.2

### Patch Changes

- Updated dependencies [[`c1fd8a0`](https://github.com/generaltranslation/gt/commit/c1fd8a05c5325775e3ec8104e2d48d35da864de6)]:
  - gt@2.16.2

## 2.16.1

### Patch Changes

- Updated dependencies [[`60d154c`](https://github.com/generaltranslation/gt/commit/60d154c851d6ae0510447b7d66ec5e12104f0d1b), [`8066d0a`](https://github.com/generaltranslation/gt/commit/8066d0ad64d4f9c3475a935e6bbb27d9f7389b20)]:
  - gt@2.16.1

## 2.16.0

### Patch Changes

- Updated dependencies [[`bd961d1`](https://github.com/generaltranslation/gt/commit/bd961d1474547f7c6d470583c1b1190dce0112ca)]:
  - gt@2.16.0

## 2.15.0

### Patch Changes

- Updated dependencies [[`f2c196b`](https://github.com/generaltranslation/gt/commit/f2c196b6d37c4abb646961826f2a2154f8cabbc8), [`29cd6b8`](https://github.com/generaltranslation/gt/commit/29cd6b89f3587d3253cfadde6bec925d8697324b), [`7cb2dfe`](https://github.com/generaltranslation/gt/commit/7cb2dfef077ee642f211996b0d729844a18258a8)]:
  - gt@2.15.0

## 2.14.66

### Patch Changes

- Updated dependencies [[`f53bb5e`](https://github.com/generaltranslation/gt/commit/f53bb5ea4b4989a2a4ad3aebf464011f01e029ad)]:
  - gt@2.14.66

## 2.14.65

### Patch Changes

- Updated dependencies [[`99f63e6`](https://github.com/generaltranslation/gt/commit/99f63e6826244cb07c18382031cce3fd8ca4ffc2)]:
  - gt@2.14.65

## 2.14.64

### Patch Changes

- Updated dependencies []:
  - gt@2.14.64

## 2.14.63

### Patch Changes

- Updated dependencies [[`a7aea57`](https://github.com/generaltranslation/gt/commit/a7aea57b1c6ecdc3edc0ace4cb21a859ac6ef508), [`6feb7b7`](https://github.com/generaltranslation/gt/commit/6feb7b79f0320d54d341f06b1482a9153e69d909), [`288a47d`](https://github.com/generaltranslation/gt/commit/288a47dccfa7572b381bf76cc0bfc863436ae4a4)]:
  - gt@2.14.63

## 2.14.62

### Patch Changes

- Updated dependencies []:
  - gt@2.14.62

## 2.14.61

### Patch Changes

- Updated dependencies [[`ae59375`](https://github.com/generaltranslation/gt/commit/ae593758047e32396e8eb7eeca9b38b86a20a909)]:
  - gt@2.14.61

## 2.14.60

### Patch Changes

- Updated dependencies [[`2e57a08`](https://github.com/generaltranslation/gt/commit/2e57a08a3f8539400f0aef5b90fff25c0a44dce1)]:
  - gt@2.14.60

## 2.14.59

### Patch Changes

- Updated dependencies [[`53e61ab`](https://github.com/generaltranslation/gt/commit/53e61abbb4522631f252bcd268eae9c079dd9967)]:
  - gt@2.14.59

## 2.14.53

### Patch Changes

- Updated dependencies [[`70813b2`](https://github.com/generaltranslation/gt/commit/70813b23e62ec1afbee54dd8fd41186b913242c4)]:
  - gt@2.14.53

## 2.14.52

### Patch Changes

- Updated dependencies [[`b4ef241`](https://github.com/generaltranslation/gt/commit/b4ef2412635f7bc64886b8babde475c6ea1c3503)]:
  - gt@2.14.52

## 2.14.51

### Patch Changes

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`d48604e`](https://github.com/generaltranslation/gt/commit/d48604e2171aa84c76873cacb6eb8d43c2f17546) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Trigger an odysseus prerelease patch for all publishable packages.

- Updated dependencies [[`b72c30b`](https://github.com/generaltranslation/gt/commit/b72c30bc603562310a51b656fb003f1486315a8a), [`d48604e`](https://github.com/generaltranslation/gt/commit/d48604e2171aa84c76873cacb6eb8d43c2f17546), [`3d95277`](https://github.com/generaltranslation/gt/commit/3d95277a057b28fffc73b3fa616210bdcb447e85), [`693288d`](https://github.com/generaltranslation/gt/commit/693288d632c42b923920a2fdd9ae2babc1bc28f5), [`ce8a665`](https://github.com/generaltranslation/gt/commit/ce8a665fd077ce2acb66c3f81db3bad5a781e9a7)]:
  - gt@2.14.51

## 2.14.51-odysseus.7

### Patch Changes

- Updated dependencies [b72c30b]
- Updated dependencies [ce8a665]
  - gt@2.14.51-odysseus.7

## 2.14.51-odysseus.6

### Patch Changes

- gt@2.14.51-odysseus.6

## 2.14.51-odysseus.5

### Patch Changes

- Updated dependencies [4a5f8e8]
  - gt@2.14.51-odysseus.5

## 2.14.51-odysseus.4

### Patch Changes

- gt@2.14.51-odysseus.4

## 2.14.51-odysseus.3

### Patch Changes

- gt@2.14.51-odysseus.3

## 2.14.51-odysseus.2

### Patch Changes

- Updated dependencies []:
  - gt@2.14.51-odysseus.2

## 2.14.51-odysseus.1

### Patch Changes

- Updated dependencies [[`87d6320`](https://github.com/generaltranslation/gt/commit/87d6320d271a1bf455f4e283dc1bb23893c7ba64)]:
  - gt@2.14.51-odysseus.1

## 2.14.51-odysseus.0

### Patch Changes

- [#1508](https://github.com/generaltranslation/gt/pull/1508) [`cc1499d`](https://github.com/generaltranslation/gt/commit/cc1499d12789ffd7ee3c6ca20d2eec734a1c9575) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Trigger an odysseus prerelease patch for all publishable packages.

- Updated dependencies [[`cc1499d`](https://github.com/generaltranslation/gt/commit/cc1499d12789ffd7ee3c6ca20d2eec734a1c9575)]:
  - gt@2.14.51-odysseus.0

## 2.14.56

### Patch Changes

- Updated dependencies [[`dd0d1cd`](https://github.com/generaltranslation/gt/commit/dd0d1cd0276cd0a158fc3dd73a312502066782a7)]:
  - gt@2.14.56

## 2.14.55

### Patch Changes

- Updated dependencies []:
  - gt@2.14.55

## 2.14.54

### Patch Changes

- Updated dependencies [[`9709a2f`](https://github.com/generaltranslation/gt/commit/9709a2f2b97b9d8239298e39bb31e57692bbffd8)]:
  - gt@2.14.54

## 2.14.53

### Patch Changes

- Updated dependencies [[`28b1b59`](https://github.com/generaltranslation/gt/commit/28b1b59d13422ef665490a5500cacaabaa00541d)]:
  - gt@2.14.53

## 2.14.52

### Patch Changes

- Updated dependencies []:
  - gt@2.14.52

## 2.14.51

### Patch Changes

- Updated dependencies [[`69172dc`](https://github.com/generaltranslation/gt/commit/69172dc72e3fe22b6072b4c60e26c3de2cd68494)]:
  - gt@2.14.51

## 2.14.50

### Patch Changes

- Updated dependencies [[`81d0d09`](https://github.com/generaltranslation/gt/commit/81d0d09db3f0d9d8a2ce7fc45f76bf5dd34fa34a)]:
  - gt@2.14.50

## 2.14.49

### Patch Changes

- Updated dependencies []:
  - gt@2.14.49

## 2.14.48

### Patch Changes

- Updated dependencies [[`1e5e748`](https://github.com/generaltranslation/gt/commit/1e5e748b1aef33eb58f536496592a6258fc441e5)]:
  - gt@2.14.48

## 2.14.47

### Patch Changes

- Updated dependencies []:
  - gt@2.14.47

## 2.14.46

### Patch Changes

- Updated dependencies [[`e64b96d`](https://github.com/generaltranslation/gt/commit/e64b96db770c0049551277b2d4ed1034ad977ce5)]:
  - gt@2.14.46

## 2.14.45

### Patch Changes

- Updated dependencies []:
  - gt@2.14.45

## 2.14.44

### Patch Changes

- Updated dependencies [[`bda984e`](https://github.com/generaltranslation/gt/commit/bda984e3351520e49314d1b3601a362ea9eb7396)]:
  - gt@2.14.44

## 2.14.43

### Patch Changes

- Updated dependencies [[`0c5cb81`](https://github.com/generaltranslation/gt/commit/0c5cb817468acf1b140ec5371aa003c739584579)]:
  - gt@2.14.43

## 2.14.42

### Patch Changes

- Updated dependencies [[`205c246`](https://github.com/generaltranslation/gt/commit/205c24647b9f50a68358ee6c3332d110a77ce1b3)]:
  - gt@2.14.42

## 2.14.41

### Patch Changes

- Updated dependencies []:
  - gt@2.14.41

## 2.14.40

### Patch Changes

- Updated dependencies [[`8094012`](https://github.com/generaltranslation/gt/commit/8094012f9827f3a35e053776946bea67492da9db)]:
  - gt@2.14.40

## 2.14.39

### Patch Changes

- [#1448](https://github.com/generaltranslation/gt/pull/1448) [`f19bade`](https://github.com/generaltranslation/gt/commit/f19bade4741e934505e75880218599d27873e864) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Fix CLI binary release builds by resolving Ink's devtools peer dependency and failing binary build scripts on compile errors.

- Updated dependencies [[`cd8fa50`](https://github.com/generaltranslation/gt/commit/cd8fa505c90624160d6ef4d044946b3bf230f646), [`f19bade`](https://github.com/generaltranslation/gt/commit/f19bade4741e934505e75880218599d27873e864)]:
  - gt@2.14.39

## 2.14.38

### Patch Changes

- Updated dependencies []:
  - gt@2.14.38

## 2.14.58

### Patch Changes

- Updated dependencies [[`6945a98`](https://github.com/generaltranslation/gt/commit/6945a9871ea260dd999dcb2246c48b21134721f6)]:
  - gt@2.14.58

## 2.14.57

### Patch Changes

- [#1768](https://github.com/generaltranslation/gt/pull/1768) [`da5385f`](https://github.com/generaltranslation/gt/commit/da5385f6ce6497c542a68d4c9207ce2bd0aa2a25) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Retry main releases that were blocked by recent release workflow failures.

- Updated dependencies []:
  - gt@2.14.57

## 2.14.56

### Patch Changes

- Updated dependencies [[`dd0d1cd`](https://github.com/generaltranslation/gt/commit/dd0d1cd0276cd0a158fc3dd73a312502066782a7)]:
  - gt@2.14.56

## 2.14.55

### Patch Changes

- Updated dependencies []:
  - gt@2.14.55

## 2.14.54

### Patch Changes

- Updated dependencies [[`9709a2f`](https://github.com/generaltranslation/gt/commit/9709a2f2b97b9d8239298e39bb31e57692bbffd8)]:
  - gt@2.14.54

## 2.14.53

### Patch Changes

- Updated dependencies [[`28b1b59`](https://github.com/generaltranslation/gt/commit/28b1b59d13422ef665490a5500cacaabaa00541d)]:
  - gt@2.14.53

## 2.14.52

### Patch Changes

- Updated dependencies []:
  - gt@2.14.52

## 2.14.51

### Patch Changes

- Updated dependencies [[`69172dc`](https://github.com/generaltranslation/gt/commit/69172dc72e3fe22b6072b4c60e26c3de2cd68494)]:
  - gt@2.14.51

## 2.14.50

### Patch Changes

- Updated dependencies [[`81d0d09`](https://github.com/generaltranslation/gt/commit/81d0d09db3f0d9d8a2ce7fc45f76bf5dd34fa34a)]:
  - gt@2.14.50

## 2.14.49

### Patch Changes

- Updated dependencies []:
  - gt@2.14.49

## 2.14.48

### Patch Changes

- Updated dependencies [[`1e5e748`](https://github.com/generaltranslation/gt/commit/1e5e748b1aef33eb58f536496592a6258fc441e5)]:
  - gt@2.14.48

## 2.14.47

### Patch Changes

- Updated dependencies []:
  - gt@2.14.47

## 2.14.46

### Patch Changes

- Updated dependencies [[`e64b96d`](https://github.com/generaltranslation/gt/commit/e64b96db770c0049551277b2d4ed1034ad977ce5)]:
  - gt@2.14.46

## 2.14.45

### Patch Changes

- Updated dependencies []:
  - gt@2.14.45

## 2.14.44

### Patch Changes

- Updated dependencies [[`bda984e`](https://github.com/generaltranslation/gt/commit/bda984e3351520e49314d1b3601a362ea9eb7396)]:
  - gt@2.14.44

## 2.14.43

### Patch Changes

- Updated dependencies [[`0c5cb81`](https://github.com/generaltranslation/gt/commit/0c5cb817468acf1b140ec5371aa003c739584579)]:
  - gt@2.14.43

## 2.14.42

### Patch Changes

- Updated dependencies [[`205c246`](https://github.com/generaltranslation/gt/commit/205c24647b9f50a68358ee6c3332d110a77ce1b3)]:
  - gt@2.14.42

## 2.14.41

### Patch Changes

- Updated dependencies []:
  - gt@2.14.41

## 2.14.40

### Patch Changes

- Updated dependencies [[`8094012`](https://github.com/generaltranslation/gt/commit/8094012f9827f3a35e053776946bea67492da9db)]:
  - gt@2.14.40

## 2.14.39

### Patch Changes

- [#1448](https://github.com/generaltranslation/gt/pull/1448) [`f19bade`](https://github.com/generaltranslation/gt/commit/f19bade4741e934505e75880218599d27873e864) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Fix CLI binary release builds by resolving Ink's devtools peer dependency and failing binary build scripts on compile errors.

- Updated dependencies [[`cd8fa50`](https://github.com/generaltranslation/gt/commit/cd8fa505c90624160d6ef4d044946b3bf230f646), [`f19bade`](https://github.com/generaltranslation/gt/commit/f19bade4741e934505e75880218599d27873e864)]:
  - gt@2.14.39

## 2.14.38

### Patch Changes

- Updated dependencies []:
  - gt@2.14.38

## 2.14.37

### Patch Changes

- Updated dependencies [[`a5e6975`](https://github.com/generaltranslation/gt/commit/a5e697561776466763ee1d6cae1f4b905eed581d)]:
  - gt@2.14.37

## 2.14.36

### Patch Changes

- Updated dependencies [[`6a0e55b`](https://github.com/generaltranslation/gt/commit/6a0e55b6787b8e05f6c1fef7796e1b8b68f6d87b), [`a877a2a`](https://github.com/generaltranslation/gt/commit/a877a2a5bd5ca47b199c6caf53a6d60d96e3a300), [`347cb48`](https://github.com/generaltranslation/gt/commit/347cb4844bba2007c7942f3f0e6a2ede4a1aa73e)]:
  - gt@2.14.36

## 2.14.35

### Patch Changes

- Updated dependencies [[`425d3e4`](https://github.com/generaltranslation/gt/commit/425d3e4e6c61afd108c65c27f7693ba2470b33c6)]:
  - gt@2.14.35

## 2.14.34

### Patch Changes

- Updated dependencies [[`bcb2b91`](https://github.com/generaltranslation/gt/commit/bcb2b91581d1edb134a451f9713c3a899e32282a), [`e88fd39`](https://github.com/generaltranslation/gt/commit/e88fd399683868d5af1fe2b0ba2974fe5b17d7a7)]:
  - gt@2.14.34

## 2.14.33

### Patch Changes

- Updated dependencies []:
  - gt@2.14.33

## 2.14.32

### Patch Changes

- Updated dependencies [[`66b5df5`](https://github.com/generaltranslation/gt/commit/66b5df57a69d224345ad0a6191437ba8aca3a19d), [`a13629f`](https://github.com/generaltranslation/gt/commit/a13629f2c5e5a2fcc22c34704507bcc591174825)]:
  - gt@2.14.32

## 2.14.31

### Patch Changes

- Updated dependencies []:
  - gt@2.14.31

## 2.14.30

### Patch Changes

- Updated dependencies [[`c15ecf5`](https://github.com/generaltranslation/gt/commit/c15ecf581821a2feac72f53c5470b5b9b163564a)]:
  - gt@2.14.30

## 2.14.29

### Patch Changes

- Updated dependencies []:
  - gt@2.14.29

## 2.14.28

### Patch Changes

- Updated dependencies [[`17cf156`](https://github.com/generaltranslation/gt/commit/17cf156403de524a665903c9d45262acf4dbe657)]:
  - gt@2.14.28

## 2.14.27

### Patch Changes

- Updated dependencies [[`0404f04`](https://github.com/generaltranslation/gt/commit/0404f04be055275048ab3db03013cecb0d3d9153), [`5eae67c`](https://github.com/generaltranslation/gt/commit/5eae67c47b14edf65f7a8911559aa154db19f437)]:
  - gt@2.14.27

## 2.14.26

### Patch Changes

- Updated dependencies [[`7172355`](https://github.com/generaltranslation/gt/commit/71723554db498946450606442c2a42c23caf8abb)]:
  - gt@2.14.26

## 2.14.25

### Patch Changes

- Updated dependencies []:
  - gt@2.14.25

## 2.14.24

### Patch Changes

- Updated dependencies [[`37f9e7e`](https://github.com/generaltranslation/gt/commit/37f9e7eb2d78df4008c9b64d782f6ebe53f5ef5d)]:
  - gt@2.14.24

## 2.14.23

### Patch Changes

- Updated dependencies [[`756f963`](https://github.com/generaltranslation/gt/commit/756f963c370243ecca09cda4824d666d58c04b1c)]:
  - gt@2.14.23

## 2.14.22

### Patch Changes

- Updated dependencies [[`b12d57d`](https://github.com/generaltranslation/gt/commit/b12d57dab1d5cb1f602c5ac24a702b48cda7f11e)]:
  - gt@2.14.22

## 2.14.21

### Patch Changes

- Updated dependencies [[`a2c5c2e`](https://github.com/generaltranslation/gt/commit/a2c5c2e8c748c9d3d81dc3c99800ea17e2f2c9b9)]:
  - gt@2.14.21

## 2.14.20

### Patch Changes

- Updated dependencies []:
  - gt@2.14.20

## 2.14.19

### Patch Changes

- Updated dependencies [[`c4c8b9c`](https://github.com/generaltranslation/gt/commit/c4c8b9c0429ce10d98ebdfaabc1213bd85a572bf)]:
  - gt@2.14.19

## 2.14.18

### Patch Changes

- Updated dependencies [[`a0e19f6`](https://github.com/generaltranslation/gt/commit/a0e19f64a17d1a439d2352a6bc3ca7390c4ed401)]:
  - gt@2.14.18

## 2.14.17

### Patch Changes

- Updated dependencies [[`d5bfe1d`](https://github.com/generaltranslation/gt/commit/d5bfe1d0768006eda5842a548651c6be73d69a55)]:
  - gt@2.14.17

## 2.14.16

### Patch Changes

- Updated dependencies []:
  - gt@2.14.16

## 2.14.15

### Patch Changes

- Updated dependencies [[`38e21c1`](https://github.com/generaltranslation/gt/commit/38e21c10bcbd2c5b767793b9659583cf6d03c867)]:
  - gt@2.14.15

## 2.14.14

### Patch Changes

- Updated dependencies []:
  - gt@2.14.14

## 2.14.13

### Patch Changes

- Updated dependencies [[`792f96d`](https://github.com/generaltranslation/gt/commit/792f96d92386985f424bd40f678564b2371b8b47)]:
  - gt@2.14.13

## 2.14.12

### Patch Changes

- Updated dependencies [[`aea881c`](https://github.com/generaltranslation/gt/commit/aea881c7009eea528338872da9afe175484cec8d)]:
  - gt@2.14.12

## 2.14.11

### Patch Changes

- Updated dependencies [[`cf8bee6`](https://github.com/generaltranslation/gt/commit/cf8bee67159eeafccf22ac06861905b0a672f64a), [`1828cd4`](https://github.com/generaltranslation/gt/commit/1828cd4eafb1f3ea868b437b914c844670d2c50f), [`fbb9d26`](https://github.com/generaltranslation/gt/commit/fbb9d268dbee58142e305b9076e44000205d5437)]:
  - gt@2.14.11

## 2.14.10

### Patch Changes

- Updated dependencies [[`2090de3`](https://github.com/generaltranslation/gt/commit/2090de3613b9684fd43adc3b83f677bc33c1d9a6)]:
  - gt@2.14.10

## 2.14.9

### Patch Changes

- Updated dependencies [[`0c24b75`](https://github.com/generaltranslation/gt/commit/0c24b7563005a967a2b8916fabf60ee203466087)]:
  - gt@2.14.9

## 2.14.8

### Patch Changes

- [#1180](https://github.com/generaltranslation/gt/pull/1180) [`04c142e`](https://github.com/generaltranslation/gt/commit/04c142e0a45ba1a433c53bcb6dab08bb6e5658b1) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Changed default translation output directory for Vite projects from `./public/_gt` to `./src/_gt` in the setup wizard.

- Updated dependencies [[`9281fe5`](https://github.com/generaltranslation/gt/commit/9281fe5d9c2f3e35b67ccedb9c444aebbb6a8bd1), [`121be24`](https://github.com/generaltranslation/gt/commit/121be24def7f9dc464b8589bf0be14d04ac3e6e1), [`7a3c7de`](https://github.com/generaltranslation/gt/commit/7a3c7de8e5d5103bd9fec893a677a13068f822e6)]:
  - gt@2.14.8

## 2.14.7

### Patch Changes

- [#1179](https://github.com/generaltranslation/gt/pull/1179) [`8db46eb`](https://github.com/generaltranslation/gt/commit/8db46ebc61932c42d0ab08e4846ff625f71b3d35) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Fixed setup wizard to not prefix GT*API_KEY with framework-specific prefixes (VITE*, NEXT*PUBLIC*, etc.) since production API keys should never be exposed to the client bundle.

- Updated dependencies []:
  - gt@2.14.7

## 2.14.6

### Patch Changes

- Updated dependencies [[`6b0b56b`](https://github.com/generaltranslation/gt/commit/6b0b56b2253e389913fe67eb19f0ba6ebf2c7a53)]:
  - gt@2.14.6

## 2.14.5

### Patch Changes

- Updated dependencies [[`4730814`](https://github.com/generaltranslation/gt/commit/4730814799ba5487b45477094c6ca581ac56c3ff)]:
  - gt@2.14.5

## 2.14.4

### Patch Changes

- Updated dependencies [[`5b85ccd`](https://github.com/generaltranslation/gt/commit/5b85ccd80b93b91eae9c873b258a13b6a57443c8)]:
  - gt@2.14.4

## 2.14.3

### Patch Changes

- Updated dependencies [[`55d7ccd`](https://github.com/generaltranslation/gt/commit/55d7ccd82683992f8d9a0cfa9d380dd95b24b85e)]:
  - gt@2.14.3

## 2.14.2

### Patch Changes

- [#1161](https://github.com/generaltranslation/gt/pull/1161) [`eca3d8d`](https://github.com/generaltranslation/gt/commit/eca3d8d8298969258bb4ab576b698c48cfbc318f) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Update logo blocks in READMEs

- Updated dependencies [[`eca3d8d`](https://github.com/generaltranslation/gt/commit/eca3d8d8298969258bb4ab576b698c48cfbc318f)]:
  - gt@2.14.2

## 2.14.1

### Patch Changes

- Updated dependencies [[`faa90dc`](https://github.com/generaltranslation/gt/commit/faa90dca8f855712f0f99cd9c9644fb2cf69524f)]:
  - gt@2.14.1

## 2.14.0

### Patch Changes

- Updated dependencies [[`9d2349c`](https://github.com/generaltranslation/gt/commit/9d2349cfc41862d9e3d8364659b678055b9fa290), [`df6bea8`](https://github.com/generaltranslation/gt/commit/df6bea819a4274018d6d99c7d3e00e7c5372ccbc)]:
  - gt@2.14.0

## 2.13.3

### Patch Changes

- Updated dependencies [[`0606939`](https://github.com/generaltranslation/gt/commit/0606939da3b78c7423688fd8ee5cbb6af035c193)]:
  - gt@2.13.3

## 2.13.2

### Patch Changes

- Updated dependencies [[`d7d9b99`](https://github.com/generaltranslation/gt/commit/d7d9b9952f3a96dde2b89f206d47c491d503727f)]:
  - gt@2.13.2

## 2.13.1

### Patch Changes

- Updated dependencies [[`16521f8`](https://github.com/generaltranslation/gt/commit/16521f83be814ca75be7956b00fc644e60f72e8e)]:
  - gt@2.13.1

## 2.13.0

### Patch Changes

- Updated dependencies [[`4820643`](https://github.com/generaltranslation/gt/commit/4820643665d5aecacc34c52707c0c81bf4da18ca)]:
  - gt@2.13.0

## 2.12.1

### Patch Changes

- Updated dependencies [[`46e089c`](https://github.com/generaltranslation/gt/commit/46e089c63725acc2c478a4c1965bebd6f2d2cc0e)]:
  - gt@2.12.1

## 2.12.0

### Patch Changes

- Updated dependencies [[`f8993aa`](https://github.com/generaltranslation/gt/commit/f8993aabe07acdfaf8a97177f038c408a8fc4c45)]:
  - gt@2.12.0

## 2.11.3

### Patch Changes

- Updated dependencies [[`4de22d7`](https://github.com/generaltranslation/gt/commit/4de22d7548b5d34c0d7e465132878d192c2f41e0)]:
  - gt@2.11.3

## 2.11.2

### Patch Changes

- [#1125](https://github.com/generaltranslation/gt/pull/1125) [`c3f8a78`](https://github.com/generaltranslation/gt/commit/c3f8a782f692fd69998a44b8116a3adfab6ea7c8) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Fix logo URLs in README files (updated to `/brand/gt-logo-*.svg`)

- Updated dependencies [[`c3f8a78`](https://github.com/generaltranslation/gt/commit/c3f8a782f692fd69998a44b8116a3adfab6ea7c8), [`a83a130`](https://github.com/generaltranslation/gt/commit/a83a130944193ec4b9784fb7687808936e175d19)]:
  - gt@2.11.2

## 2.11.1

### Patch Changes

- [#1129](https://github.com/generaltranslation/gt/pull/1129) [`aabe764`](https://github.com/generaltranslation/gt/commit/aabe76422bfbba80ed3453667f82f01b1a195281) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: derivation support for the t macro

- Updated dependencies [[`aabe764`](https://github.com/generaltranslation/gt/commit/aabe76422bfbba80ed3453667f82f01b1a195281)]:
  - gt@2.11.1

## 2.11.0

### Patch Changes

- Updated dependencies [[`6d516a7`](https://github.com/generaltranslation/gt/commit/6d516a784f1192f7758689fcf4557e8a19de740a)]:
  - gt@2.11.0

## 2.10.8

### Patch Changes

- Updated dependencies [[`3f6242c`](https://github.com/generaltranslation/gt/commit/3f6242cd5775ff894fecffe4c8279059eebf008a)]:
  - gt@2.10.8

## 2.10.7

### Patch Changes

- Updated dependencies [[`de6a2d1`](https://github.com/generaltranslation/gt/commit/de6a2d1caa150383c70844b3ee6b9b2e66f77769)]:
  - gt@2.10.7

## 2.10.6

### Patch Changes

- Updated dependencies [[`2274e23`](https://github.com/generaltranslation/gt/commit/2274e23d448c8a96d661d30e5c7fc737814c1fb0)]:
  - gt@2.10.6

## 2.10.5

### Patch Changes

- Updated dependencies [[`31d7229`](https://github.com/generaltranslation/gt/commit/31d7229e3893b712e2007369e8b3d219bcc9bde8)]:
  - gt@2.10.5

## 2.10.4

### Patch Changes

- [#1113](https://github.com/generaltranslation/gt/pull/1113) [`7e2bbc5`](https://github.com/generaltranslation/gt/commit/7e2bbc575d9d2bcc358bfa11c880a7bf4aac8636) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add string translation function t()

- Updated dependencies [[`7e2bbc5`](https://github.com/generaltranslation/gt/commit/7e2bbc575d9d2bcc358bfa11c880a7bf4aac8636)]:
  - gt@2.10.4

## 2.10.3

### Patch Changes

- Updated dependencies [[`38ecda0`](https://github.com/generaltranslation/gt/commit/38ecda003b6873464e350aff0463a8dc64030565)]:
  - gt@2.10.3

## 2.10.2

### Patch Changes

- Updated dependencies [[`2dff603`](https://github.com/generaltranslation/gt/commit/2dff6036382040438a3fa8bbd4c2475da7617f93)]:
  - gt@2.10.2

## 2.10.1

### Patch Changes

- Updated dependencies [[`952a515`](https://github.com/generaltranslation/gt/commit/952a51528c298ad2466ca6cb73302eae06f56c45)]:
  - gt@2.10.1

## 2.10.0

### Patch Changes

- Updated dependencies [[`437a389`](https://github.com/generaltranslation/gt/commit/437a3898f1daa0a40ac033c2cc1bb94b4a0fd86b), [`51430bd`](https://github.com/generaltranslation/gt/commit/51430bd1d85a4937ff3b4dcd0090d79e3b4c1504), [`7164ceb`](https://github.com/generaltranslation/gt/commit/7164ceb9785863cdf4dc659fe5bd0f87511a5bed)]:
  - gt@2.10.0

## 2.9.0

### Patch Changes

- Updated dependencies [[`e364093`](https://github.com/generaltranslation/gt/commit/e3640931cf0ca2df08dcadbae30b1668e14a3ed8)]:
  - gt@2.9.0

## 2.8.2

### Patch Changes

- Updated dependencies [[`612ace4`](https://github.com/generaltranslation/gt/commit/612ace4bb30aaa3406b949931c8ffdb3f43ebd9f)]:
  - gt@2.8.2

## 2.8.1

### Patch Changes

- Updated dependencies [[`69a13a5`](https://github.com/generaltranslation/gt/commit/69a13a5791254ebb4a2679321d24fecebb1fef11)]:
  - gt@2.8.1

## 2.8.0

### Patch Changes

- Updated dependencies [[`2cad388`](https://github.com/generaltranslation/gt/commit/2cad38875e4dccdd7d90de3eba6997eb75371db3)]:
  - gt@2.8.0

## 2.7.1

### Patch Changes

- Updated dependencies [[`dad7824`](https://github.com/generaltranslation/gt/commit/dad78246d164b201d4fc14c89213cc04f21c8b76), [`3cb3bbd`](https://github.com/generaltranslation/gt/commit/3cb3bbd13046e6c1f6f9d4b5286669b96b4a85b2), [`19ae4eb`](https://github.com/generaltranslation/gt/commit/19ae4eb0baf7e6f15d19f9fad384621d38d73d57)]:
  - gt@2.7.1

## 2.7.0

### Minor Changes

- [#1069](https://github.com/generaltranslation/gt/pull/1069) [`ff38c7c`](https://github.com/generaltranslation/gt/commit/ff38c7c72886882ddb8851fc8173e1ba863d0078) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add new gt package

### Patch Changes

- Updated dependencies [[`ff38c7c`](https://github.com/generaltranslation/gt/commit/ff38c7c72886882ddb8851fc8173e1ba863d0078)]:
  - gt@2.7.0
