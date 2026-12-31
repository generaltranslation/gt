# @generaltranslation/web

## 12.3.0

### Patch Changes

- Updated dependencies [[`99ab369`](https://github.com/generaltranslation/gt/commit/99ab36998a9e91529bdf9d72169030e33c8ec61f), [`9b95d82`](https://github.com/generaltranslation/gt/commit/9b95d82c8f7f5b95a582dceb3b1e24f2d203f969)]:
  - generaltranslation@12.3.0
  - gt-i18n@12.3.0

## 12.2.1

### Patch Changes

- [#3451](https://github.com/generaltranslation/gt/pull/3451) [`4c42fd5`](https://github.com/generaltranslation/gt/commit/4c42fd50f7677fbff80915ad44b26855545cb593) Thanks [@archie-mckenzie](https://github.com/archie-mckenzie)! - Fix Vessel browser builds by letting `gt-react` import the shared request parser from `@generaltranslation/web/client`. Existing imports of `parseLocale()` and `@generaltranslation/web/server` continue to work.
- Updated dependencies []:
  - generaltranslation@12.2.1
  - gt-i18n@12.2.1

## 12.2.0

### Patch Changes

- Updated dependencies []:
  - generaltranslation@12.2.0
  - gt-i18n@12.2.0

## 12.1.0

### Patch Changes

- [#3433](https://github.com/generaltranslation/gt/pull/3433) [`a12080c`](https://github.com/generaltranslation/gt/commit/a12080c0d41b3629db8245c95964e15527fc73a7) Thanks [@eoinest](https://github.com/eoinest)! - Update package READMEs with concise descriptions, installation commands, and links to the relevant documentation.
- Updated dependencies [[`a12080c`](https://github.com/generaltranslation/gt/commit/a12080c0d41b3629db8245c95964e15527fc73a7)]:
  - generaltranslation@12.1.0
  - gt-i18n@12.1.0

## 12.0.0

`@generaltranslation/web` helps General Translation’s web SDKs read locale preferences and load credentials. Apps can use their framework’s setup functions and Vite plugin without installing or importing this package directly.

### Vite credentials

The React, Vue, and Svelte plugins reject any Vite `envPrefix` that matches `GT_API_KEY`. Remove matching prefixes such as `GT_` from your Vite config to keep the key out of client bundles.

The plugins include `GT_PROJECT_ID` in client and server builds. They expose `GT_API_KEY` only through the dev server, never in builds or `vite preview`. They read `.env` files without changing `process.env`, so pass credentials explicitly or set them in the shell for server code that runs outside Vite.

### Upgrading a custom integration

If you used web helpers from `gt-i18n/internal` or `gt-i18n/internal/cookies`, add `@generaltranslation/web` as a direct dependency and move your imports.

- Import `parseAcceptLanguage` from `@generaltranslation/web/server`. This module also exports `getRequestLocaleCandidates`, which lists the saved locale ahead of `Accept-Language` preferences.
- Import `getBrowserCookieValue` and `setBrowserCookieValue` from `@generaltranslation/web/client`.
- Import `getCookieValue`, `defaultLocaleCookieName`, and `defaultResetLocaleCookieName` from `@generaltranslation/web/cookies`.

Remove `defaultRegionCookieName` and `defaultEnableI18nCookieName`. GT no longer reads or writes those cookies.
