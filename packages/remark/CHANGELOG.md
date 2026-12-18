# gt-remark

## 12.0.0

### Major Changes

- [#2505](https://github.com/generaltranslation/gt/pull/2505) [`13dae8a`](https://github.com/generaltranslation/gt/commit/13dae8a080865f0f5527bc9a0dd7ba5245733184) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove the default export; import `escapeHtmlInTextNodes` by name.

- [#3272](https://github.com/generaltranslation/gt/pull/3272) [`d933cfb`](https://github.com/generaltranslation/gt/commit/d933cfb58cdd949f6cee0ac7f47317b627610209) Thanks [@eoinest](https://github.com/eoinest)! - Every General Translation package now releases under one shared version number, starting at 12.0.0. A package whose number jumps, such as `gt` from 3 to 12, has no extra changes because of the jump.

### Patch Changes

- [#3242](https://github.com/generaltranslation/gt/pull/3242) [`4e78cca`](https://github.com/generaltranslation/gt/commit/4e78ccaafcbe82866eff24857f08730618cf6e32) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Declare the type packages that the published declarations import. The React packages list `@types/react` as an optional peer dependency, from the oldest version their declarations and client components type-check with: 18.2.8 for `gt-react`, `gt-next`, `gt-tanstack-start` and `@generaltranslation/react-core`, 18.2.6 for `gt-rrweb`, and 19.0.0 for `gt-react-native` and `gt-payload`. In a pnpm workspace with `hoist=false` where only the app, not the workspace root, depends on `@types/react`, TypeScript could not find React's types from inside these packages, and with `skipLibCheck` on, component props silently became `any`. `GTProvider` from `gt-react/testing` and `gt-react-native/testing` returns `ReactElement`, where its inferred type needed `@types/react` 19.1. `gt-react-native` lists `@types/babel__core` as a dependency, for the types of `gt-react-native/plugin`. `gt-remark` lists `unified` and `@types/mdast` as dependencies, like other remark plugins. `gt-react` no longer lists `react-dom` as a peer dependency, because it does not import it. No public API changes.

- [#3235](https://github.com/generaltranslation/gt/pull/3235) [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Update runtime dependencies within the Node versions each package already supports: `@noble/hashes` 2.4, `open` 11, `openid-client` 6.9, Babel 7.29.16, `web-tree-sitter` 0.27, `magic-string` 1.4.5, the `mdast-util-*` packages, and `parse5` 8.

- [#2501](https://github.com/generaltranslation/gt/pull/2501) [`0604209`](https://github.com/generaltranslation/gt/commit/0604209bed808215a4f2489bd05af0e1973f69d8) Thanks [@eoinest](https://github.com/eoinest)! - Seed the Samsara prerelease channel.

## 12.0.0-samsara.23

No changes in this release.

## 12.0.0-samsara.22

No changes in this release.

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
- 03cd970: Update runtime dependencies within the Node versions each package already supports: `@noble/hashes` 2.4, `open` 11, `openid-client` 6.9, Babel 7.29.16, `web-tree-sitter` 0.27, `magic-string` 1.4.5, the `mdast-util-*` packages, and `parse5` 8.

## 2.0.0-samsara.1

### Major Changes

- 13dae8a: Remove the default export; import `escapeHtmlInTextNodes` by name.

## 1.0.13-samsara.0

### Patch Changes

- 0604209: Seed the Samsara prerelease channel.

## 1.0.12-iris.0

### Patch Changes

- 5d8b78a: Migrate the package license from FSL-1.1-ALv2 to MIT.

## 1.0.12

### Patch Changes

- [#2074](https://github.com/generaltranslation/gt/pull/2074) [`240a65e`](https://github.com/generaltranslation/gt/commit/240a65e9305a74cdfd4df07537fb4cfae8a2eac8) Thanks [@eoinest](https://github.com/eoinest)! - Migrate the package license from FSL-1.1-ALv2 to MIT.

## 1.0.11

### Patch Changes

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`d48604e`](https://github.com/generaltranslation/gt/commit/d48604e2171aa84c76873cacb6eb8d43c2f17546) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Trigger an odysseus prerelease patch for all publishable packages.

## 1.0.11-odysseus.0

### Patch Changes

- [#1508](https://github.com/generaltranslation/gt/pull/1508) [`cc1499d`](https://github.com/generaltranslation/gt/commit/cc1499d12789ffd7ee3c6ca20d2eec734a1c9575) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Trigger an odysseus prerelease patch for all publishable packages.

## 1.0.10

### Patch Changes

- [#1583](https://github.com/generaltranslation/gt/pull/1583) [`a41729b`](https://github.com/generaltranslation/gt/commit/a41729b0f6f42ec3bccd6d99299b35eebfb0cc6e) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Adding escape plugin for MDX JSX text nodes

## 1.0.9

### Patch Changes

- [#1563](https://github.com/generaltranslation/gt/pull/1563) [`34aae81`](https://github.com/generaltranslation/gt/commit/34aae8107d69e6cc1a54cde5d7645ebcd8e14d21) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Escaping terminal backslashes

## 1.0.8

### Patch Changes

- [#1526](https://github.com/generaltranslation/gt/pull/1526) [`1245397`](https://github.com/generaltranslation/gt/commit/12453971eac9dbdea5abac0d2ad67d56e5f1580a) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add backtick escaping

## 1.0.10

### Patch Changes

- [#1583](https://github.com/generaltranslation/gt/pull/1583) [`a41729b`](https://github.com/generaltranslation/gt/commit/a41729b0f6f42ec3bccd6d99299b35eebfb0cc6e) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Adding escape plugin for MDX JSX text nodes

## 1.0.9

### Patch Changes

- [#1563](https://github.com/generaltranslation/gt/pull/1563) [`34aae81`](https://github.com/generaltranslation/gt/commit/34aae8107d69e6cc1a54cde5d7645ebcd8e14d21) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Escaping terminal backslashes

## 1.0.8

### Patch Changes

- [#1526](https://github.com/generaltranslation/gt/pull/1526) [`1245397`](https://github.com/generaltranslation/gt/commit/12453971eac9dbdea5abac0d2ad67d56e5f1580a) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add backtick escaping

## 1.0.7

### Patch Changes

- [#1161](https://github.com/generaltranslation/gt/pull/1161) [`eca3d8d`](https://github.com/generaltranslation/gt/commit/eca3d8d8298969258bb4ab576b698c48cfbc318f) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Update logo blocks in READMEs

## 1.0.6

### Patch Changes

- [#1125](https://github.com/generaltranslation/gt/pull/1125) [`c3f8a78`](https://github.com/generaltranslation/gt/commit/c3f8a782f692fd69998a44b8116a3adfab6ea7c8) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Fix logo URLs in README files (updated to `/brand/gt-logo-*.svg`)

## 1.0.5

### Patch Changes

- [#1063](https://github.com/generaltranslation/gt/pull/1063) [`e7b1bb0`](https://github.com/generaltranslation/gt/commit/e7b1bb079145809d66296c0ad6628079f784b88e) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Adding CJK parser to gt-remark, bumping CLI

## 1.0.4

### Patch Changes

- [#940](https://github.com/generaltranslation/gt/pull/940) [`defee33`](https://github.com/generaltranslation/gt/commit/defee33267734041e58b6c76564f9903c95ba37e) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Remove underscore escaping from headers

## 1.0.3

### Patch Changes

- [#938](https://github.com/generaltranslation/gt/pull/938) [`24987af`](https://github.com/generaltranslation/gt/commit/24987afd74ba3ab95d0d52b0486d452b51afa9cf) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Adding custom GFM plugin

## 1.0.2

### Patch Changes

- [#698](https://github.com/generaltranslation/gt/pull/698) [`9eefc14`](https://github.com/generaltranslation/gt/commit/9eefc14577013fcfa699344c4a950c12d3b3350b) Thanks [@brian-lou](https://github.com/brian-lou)! - Switch monorepo package manager to pnpm (no new features or bugs fixed). Please report issues to https://github.com/generaltranslation/gt

## 1.0.1

### Patch Changes

- [#665](https://github.com/generaltranslation/gt/pull/665) [`814cb12`](https://github.com/generaltranslation/gt/commit/814cb122e68a51ea1a513e9f6e51249af345db64) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Migrating CLI to gt-remark plugin, updating plugin

## 1.0.0

### Major Changes

- [#663](https://github.com/generaltranslation/gt/pull/663) [`706aa53`](https://github.com/generaltranslation/gt/commit/706aa538005454290a5f0714e7f61715443b7849) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Releasing gt-remark, a remark-stringify plugin
