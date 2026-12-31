# @generaltranslation/auth

## 12.3.0

### Patch Changes

- Updated dependencies [[`99ab369`](https://github.com/generaltranslation/gt/commit/99ab36998a9e91529bdf9d72169030e33c8ec61f), [`248bbc3`](https://github.com/generaltranslation/gt/commit/248bbc3dc1724cdb705dbd80ce485bd92503d080), [`8e98555`](https://github.com/generaltranslation/gt/commit/8e9855572f30768ca1b4bc4fc135d75366f142be), [`9b95d82`](https://github.com/generaltranslation/gt/commit/9b95d82c8f7f5b95a582dceb3b1e24f2d203f969)]:
  - generaltranslation@12.3.0
  - @generaltranslation/api@12.3.0

## 12.2.1

### Patch Changes

- Updated dependencies []:
  - @generaltranslation/api@12.2.1
  - generaltranslation@12.2.1

## 12.2.0

### Patch Changes

- Updated dependencies [[`f93dc8c`](https://github.com/generaltranslation/gt/commit/f93dc8c5aea4bd5db36adbb92895c466b523e7ac)]:
  - @generaltranslation/api@12.2.0
  - generaltranslation@12.2.0

## 12.1.0

### Patch Changes

- [#3433](https://github.com/generaltranslation/gt/pull/3433) [`a12080c`](https://github.com/generaltranslation/gt/commit/a12080c0d41b3629db8245c95964e15527fc73a7) Thanks [@eoinest](https://github.com/eoinest)! - Update package READMEs with concise descriptions, installation commands, and links to the relevant documentation.
- Updated dependencies [[`a12080c`](https://github.com/generaltranslation/gt/commit/a12080c0d41b3629db8245c95964e15527fc73a7)]:
  - @generaltranslation/api@12.1.0
  - generaltranslation@12.1.0

## 12.0.0

`@generaltranslation/auth` manages the account session that General Translation command-line tools share through `gt login`. Concurrent commands now share token refreshes to prevent unexpected sign-outs.

The package requires Node.js 20.19.0 or later and supports ESM only.

- Use `hasLogin()` to check for a saved session locally. It doesn’t verify the session with the server.
- Call `login()` to sign in through the browser. Over SSH or with `noBrowser: true`, you must provide an `onDeviceCode` callback to display the verification URL and code.
- General Translation CLI integrations use `createUserTokenProvider()` to supply and refresh access tokens.

Each session is tied to one API. If you use a custom `baseUrl`, use the same URL for sign-in, session checks and token refresh.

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
