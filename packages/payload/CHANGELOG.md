# gt-payload

## 12.3.0

### Patch Changes

- Updated dependencies [[`99ab369`](https://github.com/generaltranslation/gt/commit/99ab36998a9e91529bdf9d72169030e33c8ec61f), [`248bbc3`](https://github.com/generaltranslation/gt/commit/248bbc3dc1724cdb705dbd80ce485bd92503d080), [`8e98555`](https://github.com/generaltranslation/gt/commit/8e9855572f30768ca1b4bc4fc135d75366f142be), [`9b95d82`](https://github.com/generaltranslation/gt/commit/9b95d82c8f7f5b95a582dceb3b1e24f2d203f969)]:
  - generaltranslation@12.3.0
  - @generaltranslation/api@12.3.0
  - @generaltranslation/format@12.3.0

## 12.2.1

### Patch Changes

- Updated dependencies []:
  - @generaltranslation/api@12.2.1
  - generaltranslation@12.2.1
  - @generaltranslation/format@12.2.1

## 12.2.0

### Patch Changes

- Updated dependencies [[`06aa89b`](https://github.com/generaltranslation/gt/commit/06aa89bdff23de75af08ff68de1b4a76149258c0), [`f93dc8c`](https://github.com/generaltranslation/gt/commit/f93dc8c5aea4bd5db36adbb92895c466b523e7ac)]:
  - @generaltranslation/format@12.2.0
  - @generaltranslation/api@12.2.0
  - generaltranslation@12.2.0

## 12.1.0

### Patch Changes

- [#3433](https://github.com/generaltranslation/gt/pull/3433) [`a12080c`](https://github.com/generaltranslation/gt/commit/a12080c0d41b3629db8245c95964e15527fc73a7) Thanks [@eoinest](https://github.com/eoinest)! - Update package READMEs with concise descriptions, installation commands, and links to the relevant documentation.
- Updated dependencies [[`a12080c`](https://github.com/generaltranslation/gt/commit/a12080c0d41b3629db8245c95964e15527fc73a7)]:
  - @generaltranslation/api@12.1.0
  - generaltranslation@12.1.0
  - @generaltranslation/format@12.1.0

## 12.0.0

`gt-payload` now supports Payload 4 and translates blocks referenced by slug in both `blocks` fields and Lexical rich text. Slug fields stay unchanged.

### Upgrading

- Upgrade `payload`, `@payloadcms/next`, and `@payloadcms/ui` to v4 and use Next.js `>=16.4.0 <17`. If you’re staying on Payload 3, keep `gt-payload@^0.1`.
- Regenerate the admin import map with `npx payload generate:importmap`. On PostgreSQL or SQLite, run `npx payload migrate:create` and apply the migration with `npx payload migrate`. In `gt-translation-runs`, `billingMessage` and `billingCode` replace `usageLimitReached`.
- Load `GT_API_KEY` and `GT_PROJECT_ID` before calling `gtPlugin()`, which reads them only once. Nonempty `apiKey` and `projectId` options take precedence. Missing credentials fail the first run that needs them.
- Replace `TranslateResult.usageLimitReached` with `TranslateResult.billingError`. For HTTP 402 responses, it contains the API’s `message` and optional `code`. The admin panel explains how to resolve the billing issue.

### Custom clients

If you pass `client` to `gtPlugin()` or `gt` to a server function, replace `new GT({ apiKey, projectId, customMapping })` with `new GeneralTranslation({ apiKey, projectId, localeConfig: { customMapping } })` from `generaltranslation`. Keep `customMapping` at the top level of `gtPlugin()` for the admin panel.

`GtClient` now requires a [subset of `ProjectHandle`](https://generaltranslation.com/docs/integrations/payload/v12/reference/api#gtclient).

- Replace `enqueueFiles` with `translateFiles`. Return jobs with Payload’s configured locale codes. The plugin no longer reads `client.customMapping`.
- Replace `downloadFileBatch` with `queryFilesContent` and `checkJobStatus` with `queryJobs`.
- `awaitJobs` takes job IDs and returns `{ complete, jobs }`. Each job has an `id`, a `status`, and an optional `error`.
- `uploadSourceFiles` and `uploadTranslations` return `{ summary, results }`.

### Highlights

- **Translate** appears only for editable documents and globals with translatable fields. Site-wide runs skip documents the user can’t edit, including in `translateSite` and `saveSiteTranslations` with a `user`. Server calls without a `user` still bypass access checks.
- `POST /gt/runs` rejects the source locale and unsupported or unconfigured targets with HTTP 400, naming each invalid locale. Server functions still filter out the source locale.
- Runs report individual source and translation upload failures and continue with successfully uploaded documents.
- Invalid link and text style references in translated rich text no longer produce malformed Lexical nodes.

## 12.0.0-samsara.23

### Patch Changes

- Updated dependencies [268d9d4]
  - @generaltranslation/api@12.0.0-samsara.23
  - generaltranslation@12.0.0-samsara.23
  - @generaltranslation/format@12.0.0-samsara.23

## 12.0.0-samsara.22

### Patch Changes

- 20222d5: Clarify parameter, option and component prop descriptions and defaults in IntelliSense and the v12 SDK reference. Runtime behavior is unchanged.
- Updated dependencies [20222d5]
  - @generaltranslation/api@12.0.0-samsara.22
  - @generaltranslation/format@12.0.0-samsara.22
  - generaltranslation@12.0.0-samsara.22

## 12.0.0-samsara.21

### Patch Changes

- generaltranslation@12.0.0-samsara.21
  - @generaltranslation/format@12.0.0-samsara.21
  - @generaltranslation/api@12.0.0-samsara.21

## 12.0.0-samsara.20

### Patch Changes

- Updated dependencies [124bbf0]
  - @generaltranslation/api@12.0.0-samsara.20
  - generaltranslation@12.0.0-samsara.20
  - @generaltranslation/format@12.0.0-samsara.20

## 12.0.0-samsara.19

### Patch Changes

- Updated dependencies [be8f9b0]
- Updated dependencies [d666481]
  - generaltranslation@12.0.0-samsara.19
  - @generaltranslation/format@12.0.0-samsara.19
  - @generaltranslation/api@12.0.0-samsara.19

## 12.0.0-samsara.18

### Patch Changes

- Updated dependencies [8525f79]
  - @generaltranslation/api@12.0.0-samsara.18
  - generaltranslation@12.0.0-samsara.18
  - @generaltranslation/format@12.0.0-samsara.18

## 12.0.0-samsara.17

### Major Changes

- d933cfb: Every General Translation package now releases under one shared version number, starting at 12.0.0. A package whose number jumps, such as `gt` from 3 to 12, has no extra changes because of the jump.

### Patch Changes

- 4e78cca: Declare the type packages that the published declarations import. The React packages list `@types/react` as an optional peer dependency, from the oldest version their declarations and client components type-check with: 18.2.8 for `gt-react`, `gt-next`, `gt-tanstack-start` and `@generaltranslation/react-core`, 18.2.6 for `gt-rrweb`, and 19.0.0 for `gt-react-native` and `gt-payload`. In a pnpm workspace with `hoist=false` where only the app, not the workspace root, depends on `@types/react`, TypeScript could not find React's types from inside these packages, and with `skipLibCheck` on, component props silently became `any`. `GTProvider` from `gt-react/testing` and `gt-react-native/testing` returns `ReactElement`, where its inferred type needed `@types/react` 19.1. `gt-react-native` lists `@types/babel__core` as a dependency, for the types of `gt-react-native/plugin`. `gt-remark` lists `unified` and `@types/mdast` as dependencies, like other remark plugins. `gt-react` no longer lists `react-dom` as a peer dependency, because it does not import it. No public API changes.
- 67eeb1d: More fixes found by checking every array and record lookup (`noUncheckedIndexedAccess`):

  - `gt-payload`: a translation whose inline tag has a negative number, such as `data-gt-link--1`, is reported as an unknown link or text style, on an element without text too. It passed validation and produced a node with no type.
  - `gt-sanity`: an array member whose HTML holds no block, such as an empty `<div></div>`, is left out like any other member that cannot be read; it became a block with no children. A translation status the API does not return counts as not found.
  - `gt-vue`: a `<Branch>` or `<Plural>` option named like an `Object.prototype` member, such as `constructor`, no longer reads the inherited value.

- 03cd970: Update runtime dependencies within the Node versions each package already supports: `@noble/hashes` 2.4, `open` 11, `openid-client` 6.9, Babel 7.29.16, `web-tree-sitter` 0.27, `magic-string` 1.4.5, the `mdast-util-*` packages, and `parse5` 8.
- Updated dependencies [03cd970]
- Updated dependencies [568b308]
- Updated dependencies [0a1d1aa]
- Updated dependencies [8de189a]
- Updated dependencies [57f0acb]
- Updated dependencies [95bec0c]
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
  - @generaltranslation/format@12.0.0-samsara.17

## 1.0.0-samsara.15

### Patch Changes

- Updated dependencies [8954422]
  - generaltranslation@10.0.0-samsara.14

## 1.0.0-samsara.14

### Patch Changes

- generaltranslation@10.0.0-samsara.13
- @generaltranslation/format@1.0.0-samsara.13

## 1.0.0-samsara.13

### Patch Changes

- Updated dependencies [8f82244]
- Updated dependencies [fcf06f1]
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
  - @generaltranslation/format@1.0.0-samsara.12

## 1.0.0-samsara.12

### Patch Changes

- Updated dependencies [622199e]
- Updated dependencies [7d841de]
- Updated dependencies [c8e2b0b]
  - @generaltranslation/format@1.0.0-samsara.11
  - generaltranslation@10.0.0-samsara.11

## 1.0.0-samsara.11

### Patch Changes

- Updated dependencies [2c3f4f6]
- Updated dependencies [3b0eeea]
- Updated dependencies [2c3f4f6]
- Updated dependencies [2c3f4f6]
- Updated dependencies [cdee423]
- Updated dependencies [c30676f]
- Updated dependencies [5cb51b4]
- Updated dependencies [c0f8d3d]
- Updated dependencies [b078069]
  - @generaltranslation/api@0.7.0-samsara.3
  - generaltranslation@10.0.0-samsara.10
  - @generaltranslation/format@1.0.0-samsara.10

## 1.0.0-samsara.10

### Major Changes

- 1a5e9ae: `GT_PROJECT_ID` and `GT_API_KEY` are read once, when GT is initialized, and never after. Each option wins over its variable, and an empty string counts as unset.
  - gt-i18n no longer reads `GT_API_KEY` when a runtime translation is requested. A variable set after initialization is not picked up: load your `.env` file before you call `initializeGT()`, or pass `apiKey`.
  - gt-node: `initializeGT()` reads both variables when it is called.
  - gt-payload: `gtPlugin()` reads both variables when it is called, not when the first translation runs. An empty-string `apiKey` or `projectId` option now falls back to the variable. A missing key still fails the run that needs it, not the Payload config.
  - gt-react: `initializeGT()` from the `react-server` entry reads both variables, like the server and client entries. Before, it read neither.
  - gt-next: a `projectId` in `gt.config.json` or `withGTConfig()` props now reaches the runtime, where it is used before `GT_PROJECT_ID`, as in every other package. Before, production read only `GT_PROJECT_ID`, so a project ID set only in `gt.config.json` loaded no translations. `withGTConfig()` accepts `projectId` again, and throws when the configured project ID and `GT_PROJECT_ID` differ. A project ID set only through `GT_PROJECT_ID` is not built into the app, so each deployment still reads its own. The API key is still read only from `GT_API_KEY`.
  - The CLI behaves as before.

### Minor Changes

- 831d39f: Use canonical GT methods. Report per-document source-upload failures and per-translation upload failures while continuing with saved documents.

  When billing stops a translation (HTTP 402), the admin panel shows the API's message with a hint for where to fix it in the dashboard. `TranslateResult.usageLimitReached` is replaced by `billingError` (`{ message, code? }`, the API's 402 message and error code as sent), and the runs collection's `usageLimitReached` field by the text fields `billingMessage` and `billingCode`; on Postgres or SQLite run `payload migrate:create` to replace the column. Failed plugin requests return the API error `code` with `error`, and the admin panel advises trying again only for failures that may clear.

  Custom `GtClient` implementations must replace `enqueueFiles`, `downloadFileBatch`, and `checkJobStatus` with `translateFiles`, `queryFilesContent`, and `queryJobs`. `awaitJobs`, `uploadSourceFiles`, and `uploadTranslations` follow `generaltranslation` 10: `awaitJobs` takes job IDs and returns `{ id, status, error? }` jobs, and uploads return `{ summary, results }`. `GtClient` is the subset of `ProjectHandle` the plugin uses, without `customMapping`: pass `client: new GeneralTranslation({ apiKey, projectId, localeConfig: { customMapping } })` instead of `client: new GT({ apiKey, projectId, customMapping })`. Without an `apiKey` option or `GT_API_KEY`, the run fails with a gt-payload error. The plugin no longer maps job locales back through `customMapping`; a project handle already reports them under the configured codes.

### Patch Changes

- ea429a2: Locale options now take their types from `GTConfig` or `LocaleConfig` instead of repeating them: `VueCompilerOptions`, gt-vue's `CreateGTOptions` and `InitializeGTSPAOptions`, gt-sanity's `GTPluginConfig`, gt-payload's `GtPluginOptions` and the gt-react-native plugin's `config` option. The accepted values are unchanged. gt-sanity links to the dashboard URL from `generaltranslation`.
- 82999f0: Import format types and `ApiError` from `@generaltranslation/format` and `@generaltranslation/api` instead of through `generaltranslation`. `GTIntl` still comes from `generaltranslation`, which fills in its defaults. gt-payload now depends directly on `@generaltranslation/format` and `@generaltranslation/api`. No public API change.
- 943c094: Import types and helpers from their single owning entry now that the types-only subpaths are removed. No public API change.
- Updated dependencies [ac29d18]
- Updated dependencies [ac29d18]
- Updated dependencies [ac29d18]
- Updated dependencies [ac29d18]
- Updated dependencies [ac29d18]
- Updated dependencies [8ba23e5]
- Updated dependencies [82999f0]
- Updated dependencies [ba09ee2]
- Updated dependencies [ac29d18]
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
- Updated dependencies [ba09ee2]
- Updated dependencies [82999f0]
- Updated dependencies [96f428a]
- Updated dependencies [3832c15]
- Updated dependencies [943c094]
- Updated dependencies [a191c9a]
- Updated dependencies [2d7f9bd]
- Updated dependencies [1a5e9ae]
- Updated dependencies [e29f6f9]
  - @generaltranslation/api@0.7.0-samsara.2
  - generaltranslation@10.0.0-samsara.9
  - @generaltranslation/format@1.0.0-samsara.9

## 0.2.0-samsara.9

### Patch Changes

- generaltranslation@10.0.0-samsara.8

## 0.2.0-samsara.8

### Patch Changes

- generaltranslation@10.0.0-samsara.7

## 0.2.0-samsara.7

### Patch Changes

- Updated dependencies [6440bd1]
- Updated dependencies [ada6894]
  - generaltranslation@10.0.0-samsara.6

## 0.2.0-samsara.6

### Patch Changes

- Updated dependencies [886232a]
  - generaltranslation@10.0.0-samsara.5

## 0.2.0-samsara.5

### Patch Changes

- Updated dependencies [7ef8d91]
- Updated dependencies [7ef8d91]
- Updated dependencies [3c013b5]
  - generaltranslation@10.0.0-samsara.4

## 0.2.0-samsara.4

### Patch Changes

- Updated dependencies [cf23e00]
  - generaltranslation@10.0.0-samsara.3

## 0.2.0-samsara.3

### Patch Changes

- generaltranslation@10.0.0-samsara.2

## 0.2.0-samsara.2

### Patch Changes

- Updated dependencies [22b6915]
- Updated dependencies [f3ed76d]
- Updated dependencies [4b6ea22]
- Updated dependencies [cc73381]
- Updated dependencies [726168a]
- Updated dependencies [040ea63]
  - generaltranslation@10.0.0-samsara.1

## 0.2.0-samsara.1

### Minor Changes

- dc7e89b: Support Payload 4 and drop Payload 3. On Payload 3, stay on `gt-payload@^0.1`.
  - Requires `payload`, `@payloadcms/next` and `@payloadcms/ui` 4, and Next.js 16.4 or later.
  - Translating without a signed-in user, as from server code or Payload's job queue, still skips access rules now that Payload's Local API applies them by default.
  - The Translate button on globals moves to `admin.components.edit.beforeDocumentControls`, where Payload 4 renders it.
  - Blocks referenced by slug, in blocks fields and in Lexical rich text, are translated.
  - Payload's `slug` field type is left to Payload and the editor, as the slug field was before.
  - The admin panel uses Payload 4's design tokens, and the Translations page has its own title and breadcrumb.
  - The Translate button appears only on documents with text to translate and only for users who may save them. A refused request says the user lacks permission instead of asking them to try again.
  - A site-wide run by a signed-in user covers only the documents they may edit, instead of reporting the rest as failed. This also applies to `translateSite` and `saveSiteTranslations` with a `user`.
  - A run that asks for a locale General Translation cannot translate into, or one outside the Payload config, is refused with a 400 naming it, instead of quietly translating less than asked.

## 0.1.9

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.15

## 0.1.8

### Patch Changes

- Updated dependencies [[`b7547d9`](https://github.com/generaltranslation/gt/commit/b7547d9b175143c0431fa575022d390827cb46db)]:
  - generaltranslation@9.5.14

## 0.1.7

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.13

## 0.1.6

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.12

## 0.1.5

### Patch Changes

- Updated dependencies [[`b3c3647`](https://github.com/generaltranslation/gt/commit/b3c3647239a6c44c3549e722b7001b83624865f8)]:
  - generaltranslation@9.5.11

## 0.1.4

### Patch Changes

- Updated dependencies [[`e1c64a3`](https://github.com/generaltranslation/gt/commit/e1c64a3c27c7a05ffeb81eb2d04ace795d0c3ab5)]:
  - generaltranslation@9.5.10

## 0.1.3-samsara.0

### Patch Changes

- bb107a8: Fix published type declarations that failed to resolve, or resolved to CommonJS types, under `moduleResolution` `node16` or `nodenext`.
- Updated dependencies [da7af80]
- Updated dependencies [bb107a8]
- Updated dependencies [002f579]
  - generaltranslation@10.0.0-samsara.0

## 0.1.3

### Patch Changes

- Updated dependencies [[`c460193`](https://github.com/generaltranslation/gt/commit/c46019337dda8440a7174d783ad94a0f9b15f79a)]:
  - generaltranslation@9.5.9

## 0.1.2

### Patch Changes

- Updated dependencies []:
  - generaltranslation@9.5.8

## 0.1.2-samsara.0

### Patch Changes

- generaltranslation@9.5.8-samsara.0

## 0.1.1

### Patch Changes

- Updated dependencies [[`c220f39`](https://github.com/generaltranslation/gt/commit/c220f39182a61be3d8139bfe18c5bced0f2956dc)]:
  - generaltranslation@9.5.7

## 0.1.0

### Minor Changes

- [#2429](https://github.com/generaltranslation/gt/pull/2429) [`2b4862d`](https://github.com/generaltranslation/gt/commit/2b4862d30c0a7ddcade5fd7b457f732e73b8c590) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add `gt-payload`, a plugin that translates a Payload CMS site's localized fields from a button on each document or for the whole site, and saves edits made in Payload back to General Translation.
