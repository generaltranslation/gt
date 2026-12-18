# generaltranslation

## 12.0.0

### Major Changes

- [#3235](https://github.com/generaltranslation/gt/pull/3235) [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** the API client is regenerated with `@hey-api/openapi-ts` 0.99.

  - Permission enum keys no longer contain colons. For example, `ProjectApiKeyPermission['PROJECT:WRITE']` is now `ProjectApiKeyPermission.PROJECT_WRITE`, and `OrgApiKeyPermission` changes the same way. The string values are unchanged.
  - Without `throwOnError`, a successful response whose body can't be decoded now resolves to `{ error }` instead of rejecting.
  - Request `Options` take an optional third type parameter for the response type.

  To migrate, replace bracket access on permission enums with the underscore keys.

- [#3256](https://github.com/generaltranslation/gt/pull/3256) [`568b308`](https://github.com/generaltranslation/gt/commit/568b3082c06eabf60565a865bbaf1a43c86f493e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** the SDK functions of `@generaltranslation/api` (also exported from `generaltranslation/api`) run on a small client written for this API, not on the fetch client that `@hey-api/openapi-ts` generates. `createApiClient()` returns it. Calling an SDK function with it is unchanged: `listProjects({ client })`, the `{ data, error, response }` result and `throwOnError` work as before. What the old client had beyond that is gone:

  - `client.sse`, `client.interceptors`, `client.getConfig()`, `client.setConfig()`, `client.buildUrl()`, and the `connect`, `head`, `options` and `trace` methods. For a method without a helper, call `client.request({ method: 'HEAD', url })`. In place of an interceptor, wrap the `fetch` you pass to `createApiClient({ fetch })`.
  - A client-wide `throwOnError`. Pass `throwOnError: true` to the call.
  - The per-call `baseUrl`, `fetch` and `auth` options, which are now ignored: a call uses its client's. For another API URL, transport or key, create a second client with `createApiClient()`; for one call's credentials, pass the `Authorization` header in `headers`.
  - The request options `bodySerializer`, `querySerializer`, `responseStyle`, `responseTransformer`, `requestValidator`, `responseValidator`, `security`, and the `RequestInit` fields other than `signal`. A body that is a string or bytes is sent as it is, so `bodySerializer: () => body` becomes `body`. Any other value is sent as JSON, a `Blob` or a stream included: pass `await blob.arrayBuffer()`.
  - `parseAs`. A call returns the decoded JSON body. For the response as it arrived, body unread whatever its status, call `client.send({ method, url, headers, body })`; it replaces `parseAs: 'stream'`, which read the body of a failed response.
  - With `throwOnError: true`, a successful response whose body is not JSON throws an `ApiError` with the response's status. It threw the `SyntaxError`.

  `generaltranslation/runtime` sends its translation requests through the same client without the retry code, so the bundles that translate at run time (`gt-i18n`, `gt-react`, `gt-next`, `gt-node` and the other frameworks) no longer contain the generated client or its server-sent-events code.

- [#3174](https://github.com/generaltranslation/gt/pull/3174) [`0a1d1aa`](https://github.com/generaltranslation/gt/commit/0a1d1aa169049e6e5a5f08a7fd9ce6476df239b4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The published OpenAPI specification now holds only the public API: internal operations and the `UserBearerAuth` and `GoogleIdentityToken` security schemes are left out.

  - `@generaltranslation/api/spec/openapi.json` is now the public specification. The SDK is still generated from the full contract, so its functions are unchanged. The file on disk moved to `spec/openapi.public.json`: a tool that takes a filename and was given `node_modules/@generaltranslation/api/spec/openapi.json` should be given `require.resolve('@generaltranslation/api/spec/openapi.json')` instead.
  - `generaltranslation/api/openapi.json` is now the public specification.
  - `gt api --list` and `gt api --spec` show only public operations, so `gt api --spec createOrgApiKey` now reports that no operation matches. A raw request such as `gt api /v2/orgs/<orgId>/api-keys --method POST` still works; internal endpoints are only gone from `--list`, `--spec` and the exported JSON.

- [#2833](https://github.com/generaltranslation/gt/pull/2833) [`2c3f4f6`](https://github.com/generaltranslation/gt/commit/2c3f4f63d93b5427ee39c007f12add558597ffd5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Batched writes (`uploadSourceFiles`, `uploadTranslations`, `moveFiles`, `overwriteTranslations`, `publishFiles`, `upsertAssets`) return `BatchWriteResponse<Response>`, where `Response` is the API's response type, such as `UploadSourceFilesResponse` from `@generaltranslation/api`, in place of `Response` itself. Each result is a `BatchWriteResult`: succeeded as the API describes it, or failed with an `error` and a `code` that may be any API `ErrorCode`, or `undefined` when its whole request failed without one, such as after a network error. Narrow on `status` before reading `error` or `code`; after `result.status === 'failed'`, `error` is a `string`. Code that annotated these results with the generated types moves to the new ones: `UploadSourceFilesResponse` → `BatchWriteResponse<UploadSourceFilesResponse>`, and `UploadSourceFilesResponse['results'][number]` → `BatchWriteResult<UploadSourceFilesResponse['results'][number]>`, both imported from `generaltranslation`. Runtime behavior is unchanged.

- [#2484](https://github.com/generaltranslation/gt/pull/2484) [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `GT` is renamed to `GeneralTranslation`: `import { GT } from 'generaltranslation'` → `import { GeneralTranslation } from 'generaltranslation'`.

  `GeneralTranslation` calls only the canonical `2026-10-08.v1` API, with project IDs in paths rather than `gt-project-id`. Runtime translation uses `POST /v2/projects/{projectId}/translate` and splits entries across requests that stay under its 4MB body limit. Batched methods split requests at the server caps: 25 moves, 10 fonts, and 100 for the rest, and every one of them also at the 4MB body limit; move lists require disjoint file IDs, and publish lists may name each file version once. Batched writes return `summary` and per-item `results`; a failed item is reported there instead of thrown.

  Removed `GT` methods and their replacements on the project-scoped `GeneralTranslation` (below):

  - `getProjectInfo()`, `getProjectData()` → `get()`
  - `queryBranchData()` → `listBranches()`
  - `getOrphanedFiles()` → `listBranchFiles()`
  - `processFileMoves()` → `moveFiles()`
  - `setupProject()` → `generateProjectContext()`
  - `checkJobStatus()` → `queryJobs()` or `getJob()`
  - `enqueueFiles()` → `translateFiles()`
  - `createTag()` → `setTag()`, which returns the tag itself
  - `submitUserEditDiffs()` → `overwriteTranslations()`
  - `queryFileData()` → `queryFiles()`
  - `querySourceFile()` → `getFileStatus()`
  - `downloadFile()` → `getFileContent()`
  - `downloadFileBatch()` → `queryFilesContent()`
  - `uploadFonts()` → `account.org(orgId).upsertAssets()` on an account-scoped `GeneralTranslation`

  `update()`, `updateBranch()`, `createApiKey(body)`, `listApiKeys()`, `getApiKey(apiKeyId)` and `deleteApiKey(apiKeyId)` are new. `createApiKey(body)` creates a project API key with exactly the requested permissions and returns it with its `key`, which no later call returns. `syncDefaultLocale(locale)` sets the project's default locale unless it already is, and returns a missing `project:write` permission as `{ status: 'permission_missing', previousDefaultLocale, error }` instead of throwing it. `createOrReuseBranch({ name, isDefault })` creates a branch or returns the one the project already has with that name.

  Changed methods:

  - `createBranch()` takes `{ name, isDefault }` only, returns the branch itself rather than `{ branch }`, and sends only the create request: a name the project already has throws an `ApiError` with code `already_exists`. To reuse an existing branch, call `createOrReuseBranch()`.
  - `awaitJobs(jobIds, options)` takes job IDs only and returns jobs as `{ id, status, subject?, error? }`, with `error` a string. A job the project does not have is `not_found`; `unknown` means the job was not polled before the timeout. `options.onPoll` receives each poll's statuses.
  - `queryJobs(jobIds, { signal, timeout })` takes an optional `signal` that aborts in-flight requests.
  - `translate()` and `translateMany()` failures (`TranslationError`) carry the API's string error `code` (for example `plan_feature_unavailable`) instead of a number; a missing or invalid translation reads `internal_error`.
  - `uploadSourceFiles()` and `uploadTranslations()` return `{ summary, results }`, without `uploadedFiles`, `count`, or `message`.
  - `uploadSourceFiles(files, options?)` sends `options.sourceLocale`, else `localeConfig.defaultLocale`; with neither, the request has no `sourceLocale` and the project's default locale applies.
  - `uploadSourceFiles()` and `uploadTranslations()` send content through `createFileUploads` and reference it by hash when no request holds it inline: a file over 4MB, or what a source and its translations hold past 4MB together. Requests are split so none names more than 150MB of uploads; a source whose translations exceed that goes with each part of them. A source's `formatMetadata` goes with its content: inline as `{ content }`, or PUT as JSON and referenced as `{ upload }`. A translation upload's source no longer takes `formatMetadata`.
  - `overwriteTranslations()` takes `TranslationOverwrite` entries, with the translation's text as `content` in place of `localContent` and no `diff`, and `upsertAssets()` takes `AssetUpload` entries; both send content no request holds inline by reference too, through `createFileUploads` and `createAssetUploads`, and overwrites are split the same way.
  - `FileUpload` follows the API's source file and accepts `metadata.previewUrl`; it no longer has `transformFormat`. Translations take `TranslationUpload` (`fileName`, `fileFormat`, `dataFormat`, `locale`, `content`), whose `fileFormat` is the format the translation is saved in, so `uploadTranslations()` no longer checks `transformFormat`.
  - `generaltranslation/internal` exports `credentialScope(credentials)`: `'project'` for a project API key, otherwise `'account'`.
  - `publishFiles()` returns one result per file version, with each translation's `locale` and `status` under `translations`, and no `success`. `PublishFileEntry` has no `fileName`.
  - Job results from `translateFiles()`, `queryJobs()`, `getJob()`, and `awaitJobs()` report `subject.locale` as the configured locale with that code, else its `customMapping` alias, like other results.
  - `queryFiles()` and `queryFilesContent()` send selectors that resolve to the same file, branch, version, and locale once, and return a result for every selector in order with its requested locale.

  `generaltranslation/types` removes `AwaitJobsOptions`, `AwaitJobsResult`, `BranchDataResult`, `BranchQuery`, `CheckJobStatusResult`, `CreateTagOptions`, `CreateTagResult`, `DownloadedFile`, `DownloadFileBatchResult`, `EnqueueFilesOptions`, `EnqueueFilesResult`, `FileDataQuery`, `FileDataResult`, `GetOrphanedFilesResult`, `JobResult`, `JobStatus`, `MoveResult`, `OrphanedFile`, `ProcessMovesResponse`, `SetupProjectFileReference`, `SubmitUserEditDiff`, and `SubmitUserEditDiffsPayload`; job types come from `generaltranslation/api`.

  `generaltranslation/api` re-exports `@generaltranslation/api`, whose canonical operations and types replace the old generated ones: `awaitJobs(client, projectId, jobIds, options)` polls `queryJobs`, and `ApiClientConfig` has no `projectId`. `generaltranslation/internal` no longer exports the API adapter (`createGtApiAdapter`, `GtApiAdapter`, `GtApiAdapterConfig`); use `GeneralTranslation`.

  `GeneralTranslation`, `GTRuntime`, and the new `GTIntl` split credentials, translation, and formatting. Each takes its locales as `localeConfig`, plain data (`{ defaultLocale, locales, customMapping, timeZone }`, type `LocaleConfig`). `GTIntl` from `generaltranslation` fills in the default locale and the host's time zone; the one in `@generaltranslation/format` takes both as given:

  - Project work: `new GT({ apiKey, projectId, sourceLocale, locales, customMapping })` → `new GeneralTranslation({ apiKey, projectId, localeConfig: { defaultLocale, locales, customMapping } })`. With `projectId`, `GeneralTranslation` is project-scoped (class `ProjectHandle`): every project and file method, plus `translate()` and `translateMany()`.
  - Account work: `new GeneralTranslation({ apiKey })` without `projectId` is account-scoped (class `GTAccount`): `listOrgs()` and `listProjects()` (new), `account.project(projectId)` (a `ProjectHandle`), and `account.org(orgId)` (an `OrgHandle` with `upsertAssets()` and the new `createProject()` and `createApiKey()`, which return the project and the key). `upsertAssets()` no longer looks up the project's organization; with only a project: `account.org((await project.get()).orgId)`. A project key (`gtx-api-…`) without `projectId` throws.
  - Runtime translation: `new GTRuntime({ apiKey, projectId, targetLocale: 'es' }).translate(source, 'es')` → `new GTRuntime({ apiKey, projectId, localeConfig }).translate(source, 'es')`. `GTRuntime` only translates, and `projectId` is required. The instance `targetLocale` is gone, so JavaScript calls that omitted the target and relied on it now throw; pass the target locale on each call.
  - Formatting and locale helpers: `new GT({ targetLocale: 'es', customMapping }).formatNum(n)` → `new GTIntl({ customMapping }, { locale: 'es' }).formatNum(n)`, and `gt.formatNum(n, { locales: ['fr'] })` keeps working as `intl.formatNum(n, { locales: ['fr'] })`. `GTIntl` takes no credentials; `options.locale` overrides its locale for one call. `GeneralTranslation` and `GTRuntime` no longer format or resolve locales, and `LocaleConfig` (from `@generaltranslation/format`) is a type, not a class.
  - `GTIntl` methods take the values they act on positionally and an options object last: `gt.requiresTranslation(source, target)` → `intl.requiresTranslation({ locale: target, sourceLocale: source })`, `gt.determineLocale(candidates, approved)` → `new GTIntl({ locales: approved, customMapping }).determineLocale(candidates)`, `gt.getRegionProperties(region)` → `intl.getRegionProperties(region, { locale })`. `getLocaleName`, `getLocaleProperties`, `getLocaleEmoji`, and `getLocaleDirection` describe the target locale when called without one, as before (`gt.getLocaleName()` → `intl.getLocaleName()`), and name locales in the target locale rather than the default locale; `{ locale }` overrides it per call. No method takes a per-call `customMapping`; `standardizeLocale` only normalizes spelling and does not resolve aliases.
  - Credentials: `GeneralTranslation` and `GTRuntime` require exactly one of `apiKey` or `userTokenProvider` (type `GTCredentials`) and no longer read `GT_API_KEY` or `GT_PROJECT_ID`: `new GT({ projectId })` → `new GeneralTranslation({ apiKey: process.env.GT_API_KEY!, projectId })`.
  - Configuration is fixed at construction: `setConfig()` is removed, and `GeneralTranslation`, `GTRuntime`, their handles, and `GTIntl` copy and freeze the `localeConfig` you pass, including its `locales` array and `customMapping` entries, so later changes to your objects have no effect and the exposed configuration is readonly. `GeneralTranslation`, `GTRuntime`, and handle instances are frozen. Locale codes are no longer validated at construction. A `userTokenProvider` is still asked for a token on each request.
  - Constructor types: `GTConstructorParams` is replaced by `GTProjectConfig` (credentials, a required `projectId`, optional `localeConfig` and `baseUrl`), which the project-scoped `GeneralTranslation` and `GTRuntime` take, and `GTAccountConfig` (the same without `projectId`), which the account-scoped `GeneralTranslation` takes. The `GeneralTranslation` type is `ProjectHandle | GTAccount`, and `instanceof GeneralTranslation` is true for both. A `projectId` typed `string | undefined` is a type error: check it, then construct the project-scoped or the account-scoped client. `generaltranslation` exports `ProjectHandle` and `GTAccount` for `instanceof` checks.
  - `projectId`, `project(id)`, and `org(id)` must be non-empty strings. The `ProjectHandle`, `OrgHandle`, `GTAccountConfig`, and `LocaleConfig` types are exported from `generaltranslation`; `generaltranslation/runtime` exports `GTRuntime` and the `GTProjectConfig` and `GTCredentials` types.

  API failures throw `ApiError` with the HTTP `status` and the API's error `code` (see `@generaltranslation/api`); local validation and misconfiguration (a missing ID, a project key without `projectId`, and invalid arguments such as repeated move or publish entries) throw a plain `Error` with a diagnostic message.

- [#2563](https://github.com/generaltranslation/gt/pull/2563) [`63b6748`](https://github.com/generaltranslation/gt/commit/63b6748a6031e2189db539af6600fae2443f98f9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add the `generaltranslation/config-schema` entry point. It exports `GTConfigSchema`, a [valibot](https://valibot.dev) schema with a description for every `gt.config.json` key that more than one package reads, its `files.gt` subschema, `validateGTConfig()`, which checks a value against `GTConfigSchema` and returns the parsed config or the diagnostic fields of `describeConfigIssues()`, and `describeConfigIssues()`, which turns validation issues into the `whatHappened`, `fix` and `details` of one diagnostic message, naming the config that failed and the invalid key inside a union option, and never prints the values of `apiKey` or `devApiKey`. `describeConfigParseError()` does the same for a file that is not valid JSON and leaves out the part of the file that the JSON parser quotes, which can hold credentials. The entry point is Node-only and is the only one that loads valibot; browser bundles do not change.

  `GTConfig`, `GTFilesConfig`, `GTOutputFileConfig` and `GTParsingFlags` are now inferred from these schemas, so `valibot` is a dependency of `generaltranslation`. `GTConfig` now also lists `renderSettings`. Keys only one library reads stay in that library: gt-next's routing keys are in gt-next. The schema also describes the file's `dictionary` path, but `GTConfig` leaves it out so a `GTConfig` still passes to `initializeGT()`, whose `dictionary` is the loaded dictionary. `GTConfigSchema`, `files` and `parsingFlags` accept unknown keys so every reader accepts the whole file, but the inferred types list only the known ones.

  **Breaking:** `GTConfig.modelProvider` and gt-i18n's `I18nCacheConstructorParams.modelProvider` are typed as `ModelProvider` (the values of `ModelProvider` from `generaltranslation/api`) instead of `string`, and `GTConfig.renderSettings.method` as `'skeleton' | 'replace' | 'default'`. A `gt.config.json` imported in TypeScript widens these values to `string`, so cast it (`config as GTConfig`) or check it with `GTConfigSchema` where a `GTConfig` is expected; `satisfies GTConfig` only narrows object literals written in TypeScript. `I18nCacheConstructorParams` now picks the `GTConfig` keys it reads instead of omitting the ones it does not, so keys it does not read are not accepted there.

- [#2948](https://github.com/generaltranslation/gt/pull/2948) [`8f82244`](https://github.com/generaltranslation/gt/commit/8f822443ec1e91fa3fddde0e9ddca92178a13ecf) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `overwriteTranslations()` takes `TranslationOverwrite` entries: `{ localContent, diff }` → `{ content }`, the translation's full text. `upsertAssets()` takes `AssetUpload` entries. Both send content too large for one 4MB request by reference, through `createFileUploads` and `createAssetUploads`, and overwrites are split so no request names more than 150MB of uploads. A call's `timeout` also bounds each upload the call makes, for these and for `uploadSourceFiles()` and `uploadTranslations()`.

- [#2996](https://github.com/generaltranslation/gt/pull/2996) [`fa6bee9`](https://github.com/generaltranslation/gt/commit/fa6bee9f4b5015e4f6d354b8edfb84d6f4ec1006) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `GTRuntime` and project-scoped `GeneralTranslation` instances no longer expose the credentials they were created with:

  - `runtime.apiKey` and `runtime.userTokenProvider` are removed. Keep the value you pass to the constructor: `const runtime = new GTRuntime({ apiKey, projectId }); runtime.apiKey` → `apiKey`.

- [#2484](https://github.com/generaltranslation/gt/pull/2484) [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove the remaining backward compatibility:

  - `GeneralTranslation`/`GTRuntime` drop `devApiKey` and no longer read `GT_DEV_API_KEY`; pass `apiKey`. `GTRuntime.reverseCustomMapping` is removed.
  - `translate()`/`translateMany()` treat `timeout: 0` as a zero timeout; omit `timeout` for the default.
  - `TranslateOptions` no longer accepts arbitrary extra keys; `sourceLocale`, `targetLocale` and `modelProvider` remain. Only `modelProvider` is sent in request metadata.
  - `uploadTranslations(files, options)` takes only `{ timeout }`: no `sourceLocale` and no missing-source-locale error. Upload options drop `modelProvider`.
  - `hashSource` no longer reads `id`; IDs are metadata only.
  - `GTConfig` drops `devApiKey`, `files.gt.includeSourceCodeContext` (use `files.gt.parsingFlags.includeSourceCodeContext`), and `parsingFlags.legacyGtReactImportSource`.
  - `generaltranslation/internal` drops `createDiagnosticMessage`, `formatDiagnosticErrorDetails`, `DiagnosticMessageInput`, `DiagnosticSeverity` (use `generaltranslation/diagnostics`), `API_VERSION` (use `generaltranslation/api`), `derive` and `decodeVars` (removed: see the tagged-template API changeset), and `isErrorResult`.
  - `generaltranslation/types` drops `CheckFileTranslationsOptions`, `DownloadFileOptions`, `DownloadFileBatchOptions`, `ProcessMovesOptions`, `PublishFilesResult` (use `PublishFilesResponse` from `generaltranslation/api`), `TranslationResultReference`, and `CreateBranchQuery` (use `CreateBranchData['body']`).
  - The root entry no longer re-exports the standalone locale functions `determineLocale`, `getLocaleDirection`, `getLocaleEmoji`, `getLocaleName`, `getLocaleProperties`, `getRegionProperties`, `isSameDialect`, `isSameLanguage`, `isSupersetLocale`, `isValidLocale`, `requiresTranslation`, `resolveAliasLocale`, `resolveCanonicalLocale`, and `standardizeLocale`; use `GTIntl`, or import them from `@generaltranslation/format`. The formatters (`formatCurrency`, `formatCutoff`, `formatDateTime`, `formatList`, `formatListToParts`, `formatNum`, `formatRelativeTime`, `formatRelativeTimeFromDate`) stay on the root entry: these are the versions that fill in the locale, the time zone and the base date, while the ones in `@generaltranslation/format` take every argument.
  - The `generaltranslation/errors` entry is removed; import `ApiError` from `generaltranslation/api`.
  - `generaltranslation/types` drops `TranslateConfig`, `TranslationRequestConfig`, `BINARY_FILE_FORMATS` (use `isBinaryFileFormat`), and `Metadata`.
  - `generaltranslation/internal` drops `pluralForms`, `encodeFileContent`, `decodeFileContent`, `unwrapApiResult`, and the `JsxChildren`, `JsxChild`, `JsxElement`, and `LocaleProperties` types (use `generaltranslation`).
  - `generaltranslation/internal` drops `isModelProvider` and `supportedModelProviders`. To list the supported providers, use `Object.values(ModelProvider)` with `ModelProvider` from `generaltranslation/api`.
  - `generaltranslation/internal` drops `defaultDefaultLocale`. There is no default locale to import: a config names its own.
  - The core logger is removed: a missing target locale throws without also logging, and `_GT_LOG_LEVEL` has no effect. A runtime translation timeout rejects with `Request timed out after <ms>ms`.
  - `TranslateOptions.modelProvider` is typed as `ModelProvider` instead of `string`. The client no longer checks the value at runtime: `translate()`, `translateMany()` and `translateFiles()` send it as given, and an unsupported provider fails with the API's error.

- [#2833](https://github.com/generaltranslation/gt/pull/2833) [`2c3f4f6`](https://github.com/generaltranslation/gt/commit/2c3f4f63d93b5427ee39c007f12add558597ffd5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `uploadTranslations` takes each source as a `TranslationSourceUpload`, which has no `locale`, and no longer sends one: the API looks the source file up and keeps the locale it was uploaded with. Remove `locale` from the `source` you pass. It also sends and uploads only the fields the request takes, so a source or translation passed with other fields, such as `formatMetadata`, no longer has them sent or uploaded.

- [#2573](https://github.com/generaltranslation/gt/pull/2573) [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Each name is now exported from one entry, and types are exported from the same entry as their values:

  - `generaltranslation/types` is removed. Import its public types, `HTML_CONTENT_PROPS` and `isBinaryFileFormat` from `generaltranslation`. Import `FileFormat`, `RuntimeFileFormat`, `JsonObject` and `JsonValue` from `generaltranslation/api`.
  - The unused `EntryActionType` alias is removed.
  - `GTRuntime`, `GTProjectConfig` and `GTCredentials` are no longer exported from `generaltranslation`. Use `import { GTRuntime } from 'generaltranslation/runtime'`.
  - `LocaleConfig` is no longer exported from `generaltranslation/runtime`. Import it from `generaltranslation`.
  - `ModelProvider` is no longer exported from `generaltranslation/internal`. Import it from `generaltranslation/api`.
  - `VAR_IDENTIFIER` is no longer exported from `generaltranslation/internal`. Import `RESERVED_NAME_PREFIX` from `@generaltranslation/icu/internal`.

- [#3030](https://github.com/generaltranslation/gt/pull/3030) [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `CustomMapping` is read-only, and `LocaleConfig.customMapping` is a `CustomMapping`, so the frozen mapping a `GTIntl` keeps type-checks where a `CustomMapping` is expected.

  **Breaking:** code that writes to a value typed `CustomMapping` no longer compiles. That includes what `useCustomMapping()` returns. Build the mapping first, or copy one to change it:

  ```diff
  - const mapping: CustomMapping = {};
  - mapping.portal_fr = { code: 'fr' };
  + const mapping: CustomMapping = { portal_fr: { code: 'fr' } };

  - const mapping = useCustomMapping();
  - mapping.fr = 'French';
  + const mapping = { ...useCustomMapping(), fr: 'French' };
  ```

- [#2555](https://github.com/generaltranslation/gt/pull/2555) [`bb107a8`](https://github.com/generaltranslation/gt/commit/bb107a80392a877076b96baed72cb14184b39a54) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove `typesVersions`. Subpath types such as `gt-next/server` now resolve only through `exports`, which needs `moduleResolution` `bundler` (TypeScript 5.0+) or `node16`/`nodenext` (TypeScript 4.7+). `moduleResolution` `node` (node10) is no longer supported, including its implicit use with `module: commonjs` in TypeScript 5.9 and earlier and in create-next-app projects from Next.js 13.4.10 and earlier.

- [#3025](https://github.com/generaltranslation/gt/pull/3025) [`90042b1`](https://github.com/generaltranslation/gt/commit/90042b1fd35a046fe144d31f4f526682a51a3470) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `formatCurrency()` and `GTIntl.formatCurrency()` format in the currency they are given, whatever the options say. `formatCurrency(5, 'EUR', { locales: 'en-US', currency: 'USD' })` returned `$5.00` and `{ style: 'percent' }` returned `500%`; both now return `€5.00`. In gt-react and gt-svelte, `<Currency>` with `options={{ style: 'percent' }}` renders money again.

  **Breaking:** the option types no longer accept `currency` or `style`. An options literal that passes either stops compiling, even `{ style: 'currency' }`. A saved options object that holds them can still compile, and both are ignored when it is formatted, so check those too. Remove `style`, and pass the currency as the second argument:

  ```diff
  - formatCurrency(5, 'EUR', { locales: 'en-US', style: 'currency', currency: 'USD' })
  + formatCurrency(5, 'USD', { locales: 'en-US' })
  ```

- [#2888](https://github.com/generaltranslation/gt/pull/2888) [`cdee423`](https://github.com/generaltranslation/gt/commit/cdee4235e61fa8e4ca35ab8ee002a634a2a30b9e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `GTIntl` formats in one locale: the `locale` of the call, else of the instance, else the default locale. It no longer puts the default locale and `en` behind it as fallbacks.

  - A locale `Intl` has no data for formats in the host's locale, as `Intl` does on its own, where it used to format in the default locale. To keep that fallback, pass the list: `intl.formatNum(value, { locales: [locale, defaultLocale] })`. A call's `locales` reach `Intl` as they are.
  - A custom alias is still replaced by its code before it reaches `Intl`.

  Formatting a message tree through `GTIntl` is 2.4 times faster for a catalog that is mostly plain text, and 25% faster for one where every message has structure.

- [#2872](https://github.com/generaltranslation/gt/pull/2872) [`5cb51b4`](https://github.com/generaltranslation/gt/commit/5cb51b453238dae971e85b5437ab63902fffddf6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `<Plural>` and `<Select>` now choose a branch the way `plural()` and `select()` do, in React, Vue and Svelte.

  - **ICU plural selection.** `<Plural>` picks an exact branch first, then the locale's plural category for `n`, then its children. `zero`, `one` and `two` are plural categories, no longer the numbers 0, 1 and 2: in English `zero` never matches, and in Japanese neither does `one`. For an exact number write `_0`, `_1` and so on, the JSX spelling of ICU's `=0`: `<Plural n={count} _0="No items" one="1 item">Many items</Plural>`. Stored content and translations use the ICU key, `=0`.
  - **No aliases.** The `singular`, `plural` and `dual` branches are removed: write `one`, the children and `two`. `PluralType` from `generaltranslation` no longer includes them.
  - **The children are the fallback, and `other` is not a prop.** The children of a `<Plural>` or a `<Select>` are what `other` is in `plural()` and `select()`: the content for a value with no branch of its own. In Vue that is the default slot. `<Plural other="...">` no longer works, and `<Select other="...">`, which used to match only the value `"other"`, no longer does: write the content as the children. `gt`, the compiler and the Vue and Svelte extractors report an `other` prop, slot or snippet as an error. Stored content and translations hold the children under the ICU key `other`, with the other branches. `gt` and the compiler also warn about a `<Plural>` prop that looks like an exact number but is not one, such as `_01` or `_1e3`.
  - **Stricter props.** `<Plural>` requires children, takes `n` as a `number` or a `bigint`, and no longer has a `locales` prop, so in Vue a `locales` attribute is a branch like any other. `<Select>` requires children unless its branches cover every value of `value`, as in `<Select value={isAdmin} true="Admin" false="Member" />`. `_locale` and `_enableI18n` are no longer in the prop types of `<Plural>` and `<Select>`. `gt-react` exports the `SelectProps` type beside `PluralProps`.
  - **The translation picks the branch.** In a translated locale, the branch is chosen among the translation's branches, and the source branch of the same name fills in its variables and elements; when the source has no branch of that name, its children do. A source `_0` branch no longer renders untranslated in a locale whose translation has no `=0` branch. A translation with no branch for the value renders the source: that element in React and Vue, the whole `<T>` in Svelte.
  - **Errors.** In React, an `n` that is not a number or a bigint, and a value with no branch and no children, throw in development. In production they log an error; a non-numeric `n` renders the children, and a missing branch renders nothing. Children that are empty, such as `{null}`, are a fallback that renders nothing. A `bigint` too large to have a plural category throws a `RangeError` unless an exact branch matches it, as in `plural()`. In Svelte, a branch passed as `undefined` counts as absent, as in React.
  - **Synchronous `<Select>` in gt-next.** In a Server Component, gt-next's `<Select>` is now gt-react's component and no longer an async wrapper around it: choosing a branch never needed the request's locale.

  A `<T>` with a `<Plural>` or a `<Select>` has new source content, so its hash changes and it is translated again: the children are stored as the `other` branch, and the elements and unnamed variables after them are numbered from the component, not from its children. `gt`, the compiler, the gt-next SWC plugin and the Vue and Svelte extractors all read the new props, so update them together with the runtime packages.

  The `static-jsx` lint rule's fix writes `{x && "Active"}` as `<Select value={!!x} true="Active">{null}</Select>`, since a `false` value needs a fallback, and a `null` alternative of a ternary the same way. A string that JSX text would not read back as written, such as `"&amp;"` or `"a < b"`, is written in braces.

- [#2875](https://github.com/generaltranslation/gt/pull/2875) [`c0f8d3d`](https://github.com/generaltranslation/gt/commit/c0f8d3db3f41915ab1cf677537fe2776f9cbaf84) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** a variable in the content of a `<T>` is found by its id, and has a name only when its author gave it one. A variable component without a `name` used to get a generated one, such as `_gt_cost_2`.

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

- [#3038](https://github.com/generaltranslation/gt/pull/3038) [`fe4122c`](https://github.com/generaltranslation/gt/commit/fe4122c428c7e279ba5efd3e27b1cc0d521693ca) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `generaltranslation` and `@generaltranslation/format` no longer format ICU strings. `formatMessage` is removed from both, as a function and as a method of `GTIntl`, with the `FormatVariables` type. They format values and message trees; an ICU string is formatted by `formatIcu` from `@generaltranslation/icu/parser`, which an app that calls it adds to its own dependencies.

  `GTIntl.formatMessage()` also kept the ICU string parser, about 21 kB minified, in the bundle of every app built on gt-react, gt-next, gt-react-native or gt-tanstack-start, through the configuration that extends `GTIntl`. A bundle that tree-shakes no longer holds the parser unless the app uses the dictionary API under `/compat` or imports the parser itself.

  - `formatMessage(icu, { locales, variables })` → `formatIcu(icu, locales, variables, { timeZone })` from `@generaltranslation/icu/parser`. It takes every argument: `locales`, the values, which may be `{}`, and the time zone of the ICU string's dates and times, such as `Intl.DateTimeFormat().resolvedOptions().timeZone` for the host's.
  - `intl.formatMessage(icu, { variables })` on a `GTIntl` → `formatIcu(icu, intl.resolveCanonicalLocale(intl.locale || intl.defaultLocale), variables, { timeZone: intl.timeZone })`, which formats in the instance's locale and time zone as the method did.
  - With `dataFormat: 'STRING'`, `formatMessage` returned the text as it was. A string that is not ICU needs no formatting, so do not call it.
  - The `FormatVariables` type has no replacement: `formatIcu` types its own values.

  **If you used a `samsara` prerelease,** this is `formatIcu` and `GTIntl.formatIcu()` from `generaltranslation` and `@generaltranslation/format`, and the `FormatValues` type: the same replacements apply, with `values` where these lines say `variables`.

- [#3138](https://github.com/generaltranslation/gt/pull/3138) [`b6ff9c3`](https://github.com/generaltranslation/gt/commit/b6ff9c341902333f14652b3964e7af42e3b21d93) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** the library has no default locale any more. `defaultDefaultLocale` is removed from `@generaltranslation/format/internal`, and nothing falls back to English.

  `generaltranslation`:

  - A formatting helper that is given no locale formats in the host's, as the `Intl` formatters do and as it already did for the time zone: `formatNum()`, `formatCurrency()`, `formatDateTime()`, `formatList()`, `formatListToParts()`, `formatRelativeTime()`, `formatRelativeTimeFromDate()`, `formatCutoff()`, `formatIcu()`, `formatMessageTree()` and `getPluralForm()`. A `GTIntl` created without `defaultLocale` has the host's too.
  - `translate()` and `translateMany()` throw `Cannot translate without a source locale` when neither `sourceLocale` nor the instance's `localeConfig.defaultLocale` names one. They used to send `en`.

  `@generaltranslation/format`:

  - `getLocaleName(locale)` and `getLocaleProperties(locale)` without a display locale name the locale in itself: `getLocaleName('fr-FR')` is `français (France)`, where it was `French (France)`. Pass the display locale for another: `getLocaleName('fr-FR', 'en')`.
  - When the runtime has display names in none of the locales asked for, each name is its own code: `getLocaleProperties('la-VA')` has the region name `VA` and the script name `Latn`. `Intl.DisplayNames` would pick the language of the host there, which differs between a server and a browser.
  - `getRegionProperties(region, defaultLocale)` requires the locale to name the region in.
  - English is no longer a last resort behind the display locale that is given.
  - `CutoffFormat` without a locale uses the terminators of no language (`und`).

  The `gt` CLI keeps naming locales in English in its prompts and in the `{localeName}` placeholders of file transforms, now as an explicit choice (`LOCALE_NAME_LANGUAGE`).

- [#2985](https://github.com/generaltranslation/gt/pull/2985) [`b05e6d7`](https://github.com/generaltranslation/gt/commit/b05e6d7133ad445d1a484fe8fe7557d67cdb7d49) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** the `number()` helper is now `num()`, the name of the `<Num>` component. It takes the same arguments and builds the same message, so hashes and translations do not change.

  ```ts
  // Before
  import { number } from 'gt-react';
  t`Total: ${number({ price }, { style: 'currency', currency: 'USD' })}`;

  // After
  import { num } from 'gt-react';
  t`Total: ${num({ price }, { style: 'currency', currency: 'USD' })}`;
  ```

  `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next`, `gt-tanstack-start` and `gt-node` export it under the new name, and `number` is no longer exported. `gt` and the compiler recognize `num`, and `GTMessageHelperName` from `generaltranslation/internal` lists it in place of `number`. The ICU keyword in a message string and the `number` node of a message tree keep their name.

- [#2913](https://github.com/generaltranslation/gt/pull/2913) [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** the `selectordinal()` helper is now `ordinal()`, the name of the `<Ordinal>` component. It takes the same arguments and builds the same message, so hashes and translations do not change.

  ```ts
  // Before
  import { selectordinal } from 'gt-react';
  t`You finished ${selectordinal({ place }, { one: part`${n}st`, two: part`${n}nd`, few: part`${n}rd`, other: part`${n}th` })}!`;

  // After
  import { ordinal } from 'gt-react';
  t`You finished ${ordinal({ place }, { one: part`${n}st`, two: part`${n}nd`, few: part`${n}rd`, other: part`${n}th` })}!`;
  ```

  `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next`, `gt-tanstack-start` and `gt-node` export it under the new name, and `selectordinal` is no longer exported. `gt`, the compiler and the `static-branch` lint rule recognize `ordinal`, and `GTMessageHelperName` from `generaltranslation/internal` lists it in place of `selectordinal`. The ICU keyword in a message string and the `selectordinal` node of a message tree keep their name. The error for a plural count outside a branch now says "a cardinal or ordinal plural branch", which names no helper.

- [#2926](https://github.com/generaltranslation/gt/pull/2926) [`c8e2b0b`](https://github.com/generaltranslation/gt/commit/c8e2b0baecfcbd450eaa4930af9c1f41c4173d52) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** the tagged-template API is now the message API of the main entries, and the string functions it replaces are removed. `t`, `msg`, `tx`, and the functions that `useGT()`, `getGT()`, `useMessages()` and `getMessages()` return no longer take an ICU string. The dictionary API under `/compat` is unchanged.

  ```diff
    const t = useGT(); // or await getGT(), or the t that gt-react exports
  - t('Hello, {name}!', { name });
  + t`Hello, ${{ name }}!`;
  - t('Save', { $context: 'button', $maxChars: 10 });
  + t({ context: 'button', maxChars: 10 })`Save`;
  - t('{count, plural, one {# item} other {# items}}', { count });
  + t`${plural({ count }, { one: part`${n} item`, other: part`${n} items` })}`;

  - const greeting = msg('Hello, {name}!', { name });
  + const greeting = msg`Hello, ${{ name }}!`;
    m(greeting); // m from useMessages() or getMessages()

  - await tx('Hello, {name}!', { name, $context: 'greeting' });
  + await tx({ context: 'greeting' })`Hello, ${{ name }}!`;
  - await tx(userText);
  + await tx`${dyn(userText)}`;
  ```

  A tagged template is stored as a message tree, not as an ICU string, and its hash is not the hash of the string it replaces, so a migrated message is translated again. That includes `msg('Save')`, which reads the same as before. If you use the platform, run `gt migrate` with your project ID and an API key (strongly recommended) or a saved `gt login` session before `gt translate` or `gt stage`. Use `gt migrate --local` before `gt generate` only if you do not use the platform. In both cases, `gt migrate` carries the translations of messages whose text and variable names did not change to their new hashes, so only the others are translated again.

  **The functions that keep their name**, on `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next`, `gt-next/server`, `gt-tanstack-start` and `gt-node`, wherever each was exported:

  - `t` and the function from `useGT()` or `getGT()`: `t('Hello, {name}!', { name })` → `` t`Hello, ${{ name }}!` ``. Template text is literal, so `{`, `#` and `'` need no escaping.
  - Options: `$context`, `$maxChars` and `$requiresReview` → `t({ context, maxChars, requiresReview })` before the template. `$id`, `$format`, `$locale` and `$_hash` have no replacement.
  - ICU `plural`, `selectordinal` and `select` arguments → `plural()`, `ordinal()` and `select()`, with `` part`...` `` for a branch that holds values and `n` for the count. ICU number, date and time arguments → `num()`, `date()` and `time()`. The main entries now export these helpers.
  - `useGT(messages)`, `useMessages(messages)` and `getGT(messages)` → `useGT()`, `useMessages()` and `getGT()`: they take no argument.
  - `msg('Hello, {name}!', { name })` → `` msg`Hello, ${{ name }}!` ``, and `msg('Save', { $context: 'button' })` → `` msg({ context: 'button' })`Save` ``. `msg('Save')` still works. `msg(['Save', 'Cancel'])` → one `msg()` call for each message.
  - A message defined before its values exist, as in a table of messages: `plural()` types its count as `number | bigint` and `select()` its value as a string, so strict TypeScript rejects `undefined` there. Return the message from a function that takes the values instead: `` const files = (count: number) => msg`${plural({ count }, { one: 'One file', other: part`${n} files` })}` ``, rendered with `m(files(count))`. `m(message, values)` still overrides a named value, and a plural or select picks its branch from the override. The CLI extracts a `msg` inside such a function.
  - `m(message, options)` from `useMessages()` or `getMessages()`, and `mFallback(message, options)` → `m(message, values)` and `mSource(message, values)`: the second argument holds values only, and a string is rendered as literal text.
  - `tx('Hello', { $context })` from `gt-next/server` or `gt-node` → `` await tx({ context })`Hello` ``. `tx(text)` for text known only at runtime → `` tx`${dyn(text)}` ``, with `dyn` from the same entry. `tx` has no `$locale` option: it translates into the request locale in gt-next, and into the `withGT()` locale in gt-node.
  - `derive` is the tagged-template helper, as in `` t`Welcome ${derive(status)}!` ``: its argument is typed as a string literal or a union of them, and it returns a placeholder, not its argument. It is the only `derive`: `generaltranslation` no longer exports one.
  - `<T context={derive(getFormality())}>` works with it: `<T>` and `<Tx>` read the placeholder as their context, and the CLI extracts one entry for each value, which it finds by following the argument through the code (a call to a function that returns string literals, a `const`, or a conditional of them). TypeScript also checks the argument against `derive`'s type, so a function annotated `: string` needs a narrower return type.
  - `derive()` must be the whole context. `<T context={'tone: ' + derive(getFormality())}>`, a template literal around `derive()`, and `derive()` in one branch of a conditional → `<T context={derive(getTone())}>`, with `getTone()` returning the full text, as in ``return `tone: ${getFormality()}` as const``. The CLI and the compiler report the old forms as errors.
  - `t` and the new `m` from `gt-react` are still exported only under the `browser` condition, for client-rendered (SPA) apps. `gt-next`, `gt-tanstack-start`, `gt-react-native` and `gt-node` export neither.

  **Removed and moved exports:**

  - `decodeMsg` and `decodeOptions` from `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next`, `gt-tanstack-start` and `gt-node`, and `gtFallback` from all of them but `gt-node`: no replacement. `msg('Save')` returns its text, and any other message from `msg` is a plain object that `m()` or `mSource()` renders.
  - `declareVar` and `decodeVars` from the same entries and from `generaltranslation`: no replacement. A value in a tagged template is `${value}` or `${{ name }}`, and a `derive()` context has no values: every context is a string the CLI can read.
  - `derive` from `generaltranslation` → `derive` from `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next`, `gt-tanstack-start` or `gt-node`, in a tagged template or as a `<T>` context.
  - The type `StringFormat` from `gt-next` → import it from `generaltranslation`.
  - Types `GTTranslationOptions` and `RuntimeTranslationOptions` from `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next` and `gt-node` → `GTOptions`. Types `GTFunctionType` and `MFunctionType` from `gt-i18n` and `gt-node` → `GT` and `M`.
  - `gt-i18n` also drops the types `TemplateSyncResolutionFunction`, `SyncResolutionFunction`, `SyncResolutionFunctionWithFallback`, `RegisteredMessage` and `LookupOptionsFor`, with no replacement. `TranslationVariables` → import it from `gt-i18n/internal`; `JsxTranslationOptions` → `JsxLookupOptions` from `gt-i18n/internal`.
  - The string `msg`, `decodeOptions` and the types `GTFunctionType`, `MFunctionType`, `GTTranslationOptions`, `EncodedTranslationOptions` and `RegisterableMessages` leave the `gt-i18n` root for `gt-i18n/internal/string`, which still serves the dictionary API.
  - `gt-i18n/internal`: `getGT()`, `getMessages()` and `tx` are the tagged ones, so `getGT()` → `getGT({ locale })`, and the same for `getMessages`. `getGTInternal`, `getMessagesInternal`, `txInternal`, `GtInternalRuntimeTranslateString` and `extractVariables` are removed. `interpolateMessage` → import it from `gt-i18n/internal/string`.
  - `gt-react` no longer exports `GtInternalRuntimeTranslateString`, which the compiler no longer injects.
  - `@generaltranslation/react-core`: `t` from `/pure`, and `useGT` and `useMessages` from `/hooks`, are the tagged ones. `/pure` adds `m`.
  - `generaltranslation/internal` no longer exports `extractVars` and `condenseVars`.

  **`gt` (CLI):** `gt translate`, `gt validate` and the other commands that read source extract `t`, `msg` and the functions from `useGT()` and `getGT()` as message trees when they are imported by name from a main entry. They no longer extract a string call such as `t('Hello')` or `msg('Hello, {name}!', { name })`, nor a `t` that is not imported, such as a global. A string call left in the code gets a warning that names it as one. `msg('Save')` is still extracted, as a message tree. In a `<T>` context, the CLI no longer reads `declareVar()`, and it reports a `derive()` it cannot resolve as an error: it used to upload the source text of the expression as the context. The CLI now warns when a main entry is loaded through `require()`, `import()`, a namespace import or a re-export that could carry one of these functions, since it follows only named imports. It no longer warns about `useGT()` in an async function or `getGT()` in a synchronous one. In Vue and Svelte projects, import standalone `t` from `gt-vue/spa` or `gt-svelte/spa`. JavaScript and TypeScript modules use the shared tagged-template extractor; component files use their framework's extractor.

  **`@generaltranslation/compiler`:**

  - The `enableMacroTransform` and `stringTranslationMacro` options are removed, with no replacement: the compiler no longer rewrites `` t`...` `` into a string call, and no longer adds an import for a `t` that has none. Import `t` from `gt-react`.
  - It no longer hashes string calls, passes the collected messages to `useGT()` and `getGT()`, or translates strings in dev hot reload. With `compileTimeHash`, it injects `$_hash` into the tagged templates of `t`, `msg`, `useGT()` and `getGT()` imported from a main entry.
  - `autoderive` and `devHotReload` apply to JSX only: `autoderive` is a boolean and `devHotReload` is `{ jsx: true }`, in the plugin options and in `gt.config.json` (below).
  - The `context` of a `<T>` is a string literal or one `derive()` call with one argument. The argument no longer has to be a call: `derive(tone)` and `derive(formal ? 'formal' : 'casual')` are accepted.
  - gt-next's SWC plugin (`compilerOptions.type: 'swc'`) handles `<T>` only. It leaves tagged templates as they are, and the runtime hashes them.

  **`gt.config.json`:** `files.gt.parsingFlags.autoderive` takes `true` or `false`, and `files.gt.parsingFlags.devHotReload` takes `{ "jsx": true }` or `{ "jsx": false }`. The forms that only configured string messages are removed, and a config that uses one is invalid: the CLI and gt-next stop with a message such as `files.gt.parsingFlags.devHotReload.strings: Invalid key`, and the compiler warns and builds without the file.

  - `"autoderive": { "jsx": true }` or `{ "jsx": true, "strings": true }` → `"autoderive": true`. `{ "strings": true }` alone → remove the flag.
  - `"devHotReload": { "jsx": true, "strings": true }` → `"devHotReload": { "jsx": true }`.
  - `"devHotReload": true` or `{ "strings": true }` → remove the flag. It only translated new string messages during development, which tagged templates now do at runtime without it.
  - `resolveAutoderive` from `generaltranslation/config-schema` is removed: read `parsingFlags.autoderive`, a boolean.

  **`@generaltranslation/react-core-linter`:** `static-string` now checks only `msg()`, whose argument must be a single string literal, as in `msg('Save')`. It no longer checks the string passed to the function from `useGT()` or `getGT()`, no longer validates ICU syntax, and has no autofix.

  **If you used a `samsara` prerelease,** the experimental `/unstable` entries are removed. Everything they exported is on the main entry:

  - `gt-i18n/unstable` → `gt-i18n`, and `gt-i18n/unstable/internal` → `gt-i18n/internal`, without its `tx`: build one with `createTx`.
  - `gt-react/unstable` → `gt-react`, and `t` and `m` → `gt-react/spa`.
  - `gt-react-native/unstable` → `gt-react-native`.
  - `gt-next/unstable` → `gt-next`, and `gt-next/unstable/server` → `gt-next/server`.
  - `gt-tanstack-start/unstable` → `gt-tanstack-start`.
  - `gt-node/unstable` → `gt-node`.
  - `@generaltranslation/react-core/unstable` → `t` and `m` from `@generaltranslation/react-core/pure`, and `useGT` and `useMessages` from `@generaltranslation/react-core/hooks`.
  - `generaltranslation/internal`: `isUnstableGTImportSource` → `isGTMessageImportSource`, `isUnstableGTHelperName` → `isGTMessageHelperName`, `UNSTABLE_GT_HELPER_NAMES` → `GT_MESSAGE_HELPER_NAMES`, and the type `UnstableGTHelperName` → `GTMessageHelperName`.
  - The lint rule `@generaltranslation/react-core-linter/unstable-static-branch` → `@generaltranslation/react-core-linter/static-branch`.

- [#3164](https://github.com/generaltranslation/gt/pull/3164) [`5854cdd`](https://github.com/generaltranslation/gt/commit/5854cdd5cbf22c919d6b6486cd44e2ed6c158130) Thanks [@eoinest](https://github.com/eoinest)! - **Breaking:** translation can no longer be turned off at runtime. The condition store keeps only the locale, and content always renders in it. To show the source text, render the default locale.

  - `enableI18n` in `gt.config.json` and in `withGTConfig()` from `gt-next`: removed. Delete it; translation is always on. It is gone from `GTConfig` and `GTConfigSchema` in `generaltranslation`, from the hosted schema at https://assets.gtx.dev/config-schema.json, and from the `config-schema.json` of `gt-next`, `gt-react`, `gt-react-native`, `gt-tanstack-start`, `gt-node`, `gt-vue` and `gt-svelte`, so an editor that validates `gt.config.json` against its `$schema` reports it as an unknown key, and `withGTConfig({ enableI18n })` is a type error. Loading a `gt.config.json` that still has it does not fail: the CLI, `gt-next` and the other loaders accept unknown keys and ignore this one.
  - `useEnableI18n()` and `useSetEnableI18n()` from `gt-react`, `gt-react-native`, `gt-tanstack-start` and `@generaltranslation/react-core/hooks`: removed.
  - `getEnableI18n()` from `gt-tanstack-start`: removed.
  - `setEnableI18n()` from `gt-i18n/internal`: removed. `onLocaleChange()` listeners are no longer told when translation is turned on or off. They still hear each locale change, and once when the starting locale's translations arrive after the store started in source text.
  - `enableI18n` prop of `<GTProvider>`: removed. `<GTProvider enableI18n={false}>` becomes `<GTProvider locale={defaultLocale}>`, which renders source text unless the provider is given `translations` with entries for the default locale; leave those out to guarantee source text.
  - `enableI18n` and `_getEnableI18n` options of `initializeGTSPA()` from `gt-react/spa` and of `createOrUpdateBrowserConditionStore()` from `gt-react`: removed. Delete them. A `_reload` callback now receives `{ locale }`, without `enableI18n`.
  - `enableI18nCookieName` option of `initializeGT()` from `gt-react` and `gt-react-native`, of `initializeGTSPA()` from `gt-react/spa`, of `ReactI18nConfig`, and of the `gt-tanstack-start` plugin: removed. `ReactI18nConfig.getEnableI18nCookieName()` is removed too.
  - `headersAndCookies.enableI18nCookieName` option of `withGTConfig()` from `gt-next`: removed.
  - `defaultEnableI18nCookieName` from `gt-i18n/internal/cookies`: removed. The `generaltranslation.enable-i18n` cookie is no longer read or written, and the chunk translations startup script of `@generaltranslation/compiler` no longer reads it.
  - `withGTServerSideProps()` from `gt-next` no longer returns an `enableI18n` prop.
  - `gt-i18n/internal`: `getGT({ locale, enableI18n })` → `getGT({ locale })`, and the same for `getMessages()`, `loadCreateGTParams()`, `createTx()` and `getTranslationsInternal()` from `gt-i18n/internal/compat`. `getEnableI18n` is removed from `CreateGTParams`, `renderCachedMessage()` no longer takes `enabled`, and condition stores no longer have `getEnableI18n()` or `setEnableI18n()`, nor take `enableI18n`.
  - `@generaltranslation/react-core`: `enableI18n` and `setEnableI18n` props of `InternalGTProvider` and the `enableI18n` prop of `SelfLoadingGTProvider`: removed. The RSC `T` and `Tx` and the `Resolved…Props` types no longer take `_enableI18n`. `getFormatLocales({ locale, enableI18n })` from `@generaltranslation/react-core/pure` → `getFormatLocales(locale)`.
  - gt-node's internal `AsyncConditionStore` no longer has `getEnableI18n()` or `setEnableI18n()`.
  - `@generaltranslation/react-core-linter`: `translation-function-placement` no longer checks `getEnableI18n()`.

- [#3135](https://github.com/generaltranslation/gt/pull/3135) [`9c0ad37`](https://github.com/generaltranslation/gt/commit/9c0ad378c2d91a285b89aa975ef7328357430964) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** a config has to name its `defaultLocale`. GT no longer assumes that source text is written in English when the config says nothing.

  - `initializeGT()` of every package, `initializeGTSPA()` and `gtPlugin()` of `gt-sanity` throw an error that says so when the config has no `defaultLocale`. Their types require it, and so does the `GTConfig` type and the schema of `gt.config.json`.
  - `withGTConfig()` of `gt-next` takes it from its options or from `gt.config.json`, and fails the build when neither names it. A module that imports `gt-next` outside a build that went through `withGTConfig()`, as a unit test does, is no longer set up with English: what needs a locale there says that GT is not initialized.
  - `mSource()` formats in the config's default locale, so it needs GT set up first. A message can still be written with `msg()` before that.
  - The `/testing` entries of `gt-react` and `gt-react-native` no longer set themselves up when they are imported. Call their `initializeGT({ defaultLocale })` once, in the setup file of the tests.
  - The Babel plugin of `gt-react-native` adds no `Intl` polyfill when it finds no locale to add the data of. It used to add them with the data of English.
  - `gtPlugin()` of `gt-sanity` requires `sourceLocale` or `defaultLocale` in its type too.
  - A config file that lacks a required key is reported as `key: Required, but missing`.

  To migrate, add `"defaultLocale"`, the locale your source text is written in, to `gt.config.json` or to the config you pass in.

- [#2984](https://github.com/generaltranslation/gt/pull/2984) [`1a8e58d`](https://github.com/generaltranslation/gt/commit/1a8e58d5dbbe130294ef9f3facfe06748fd0b68e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** the `<Branch>` component is now `<Select>`, the name of the `select()` helper, and its `branch` prop is now `value`. It renders as before.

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

- [#3272](https://github.com/generaltranslation/gt/pull/3272) [`d933cfb`](https://github.com/generaltranslation/gt/commit/d933cfb58cdd949f6cee0ac7f47317b627610209) Thanks [@eoinest](https://github.com/eoinest)! - Every General Translation package now releases under one shared version number, starting at 12.0.0. A package whose number jumps, such as `gt` from 3 to 12, has no extra changes because of the jump.

- [#2913](https://github.com/generaltranslation/gt/pull/2913) [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `Transformation`, `TransformationPrefix`, `VariableTransformationSuffix` and `InjectionType` are removed, with no replacement. They described the internal `_gtt` marker of the React components, which `@generaltranslation/react-core` now owns as a typed object: `Plural._gtt` is `{ kind: 'plural' }`, where it was the string `'plural'`.

### Minor Changes

- [#2548](https://github.com/generaltranslation/gt/pull/2548) [`22b6915`](https://github.com/generaltranslation/gt/commit/22b6915da8334ed93e0c53d5ebc5b11906de33df) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The CLI extracts tagged-template messages written with `t`, `useGT()`, and `getGT()`, imported from a GT entry such as `gt-react` or `gt-i18n`, as message trees. It supports `` t`...` `` and `` t({ context, maxChars, requiresReview })`...` ``, bare values as anonymous variables, `${{ name }}` variables, the `plural`, `ordinal`, `select`, `num`, `date`, `part`, and `derive` helpers, and `n` for the plural count. It reads `derive()` variants and whether a bare value, or a helper value passed without a name, is a plain value from TypeScript types, using the project's `typescript` package (an optional peer dependency; TypeScript 6 and earlier, or 7.1 and later, since 7.0 has no compiler API) and the nearest tsconfig that includes the file; a `derive()` argument must be typed as a string literal or a union of them. A `Date` is a plain value only as a helper's value, as in `date(due)`; a bare `Date` is skipped, since it needs `date()` to be formatted. Without `strictNullChecks`, TypeScript hides `undefined`, which `derive()` renders as no text, so the empty variant is extracted too. A branch template literal with values that is not `part`...``skips the message, since the runtime would render the values as text. It hashes each tree with`hashSource`and uploads it as an`MESSAGE_TREE` entry in the GTJSON file. A message that cannot be analyzed statically is skipped with a warning.

  `Updates`, now derived from `ContentByFormat`, and `GTJsonFormatMetadata` accept `MESSAGE_TREE` message tree entries.

- [#2545](https://github.com/generaltranslation/gt/pull/2545) [`4b6ea22`](https://github.com/generaltranslation/gt/commit/4b6ea2280aa54d1b9008c71eed664ab1bcead635) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Message trees are a data format: `DataFormat` adds `'MESSAGE_TREE'`, and `ContentByFormat` and `ContentFor` in `@generaltranslation/format` and `generaltranslation` map each data format to its content, and `Content` covers every data format, message trees included. `hashSource` in `generaltranslation/id` hashes a message tree passed with `dataFormat: 'MESSAGE_TREE'` like any other source, with its `context`, `maxChars` and `requiresReview`; object key order is ignored, and the format in the hashed data keeps tree keys apart from string and JSX keys. The API contract and runtime translation accept `MESSAGE_TREE`.

- [#2484](https://github.com/generaltranslation/gt/pull/2484) [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `project.updateFiles(files)` updates source files, or their translations when a file names a locale, such as a version's `metadata.previewUrl`. It replaces the 2.x adapter's `updateFiles` ([#2653](https://github.com/generaltranslation/gt/issues/2653)), in batches of 100 that each write all or nothing. Each branch, file, version, and locale may appear once in the list; a repeated target throws before any request is sent.

- [#2556](https://github.com/generaltranslation/gt/pull/2556) [`3832c15`](https://github.com/generaltranslation/gt/commit/3832c1538258281f066cc35a1851f897525d80a5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `determineLocale` now follows standard locale matching, selected by a new `localeMatcher` option (`'lookup' | 'best fit'`, default `'best fit'`) on `LocaleConfig`, `GTConfig`, gt-i18n's `I18nConfig` params, and gt-next's `withGTConfig` / `gt.config.json`. The `LocaleMatcher` type is exported next to `LocaleConfig` and limits the option to these values; gt-next, the gt CLI, the compiler and gt-react-native reject any other value when they load `gt.config.json` or `withGTConfig()` props.

  Requested and configured locales are canonicalized the same way (`customMapping` alias → code, invalid tags skipped, standardized; a requested tag only needs a valid language-script-region base, so extension and private-use subtags are allowed), and the result is always the configured spelling. `determineLocale` never applies `defaultLocale`; callers keep owning the fallback.

  - `'lookup'` (RFC 4647 §3.4 Lookup): for each requested locale in priority order, truncate it from the end (a single-letter subtag is removed with the subtag after it, so `zh-Hant-CN-x-private1-private2` → `zh-Hant-CN-x-private1` → `zh-Hant-CN` → `zh-Hant` → `zh`) and return the first configured locale equal to a truncation; `*` is skipped.
  - `'best fit'`: take the requested languages in order of first appearance. For each language, run Lookup over the requested locales of that language against the configured locales of that language, accepting only a match with the same likely script (`Intl.Locale.prototype.maximize`); if nothing matches, return the first configured locale of that language (configured order) whose likely script equals the script of a requested locale of that language, trying requested locales in order. If no configured locale of that language shares a script, plain Lookup applies, so `zh-TW` resolves to `zh-Hant` when it is configured and to a bare `zh` only when it is not. Then move to the next language. A region difference is acceptable; a script difference is not (no `sr-Latn` ↔ `sr-Cyrl` exception). Tags without a derivable script, such as `qaa`, compare as an empty script.

  The standalone `determineLocale(locales, approvedLocales, customMapping)` now delegates to `new GTIntl({ locales: approvedLocales, customMapping }).determineLocale(locales)`, so it resolves aliases and returns the configured spelling. It always uses `'best fit'`. gt-vue's `initializeGTSPA()` accepts `localeMatcher` too, so a `gt.config.json` object passed to it keeps its matcher.

  Behavior changes (before → after, default `'best fit'`):

  | Requested → configured                      | Before      | After       |
  | ------------------------------------------- | ----------- | ----------- |
  | ------------------------------------------- | ----------- | ----------- |
  | `en` → `en-GB, fr-FR`                       | `undefined` | `en-GB`     |
  | `['en', 'fr']` → `en-GB, fr-FR`             | `fr-FR`     | `en-GB`     |
  | `en-AU` → `en-GB`                           | `undefined` | `en-GB`     |
  | `['en-AU', 'en-GB']` → `en-US, en-GB`       | `en-US`     | `en-GB`     |
  | `zh-TW` → `zh-CN, en`                       | `zh-CN`     | `undefined` |
  | `sr-Latn` → `sr-Cyrl`                       | `sr-Cyrl`   | `undefined` |
  | `en` → `en-GB, en-US`                       | `en-US`     | `en-GB`     |
  | standalone, `brand-fr` aliased and approved | `brand-FR`  | `brand-fr`  |

- [#2730](https://github.com/generaltranslation/gt/pull/2730) [`6440bd1`](https://github.com/generaltranslation/gt/commit/6440bd10bada166a09960c515615009b4705bc21) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove the `IcuMessage`, `I18nextMessage` and `StringMessage` types from `@generaltranslation/format`, `@generaltranslation/format/types` and `generaltranslation/types`. Each was an alias of `string` and checked nothing; use `string`. `ContentByFormat`, `ContentFor`, `StringContent` and `Content` are unchanged.

- [#2546](https://github.com/generaltranslation/gt/pull/2546) [`cc73381`](https://github.com/generaltranslation/gt/commit/cc73381cc669133956a183e776a14d4beaaa3920) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add tagged-template messages to `gt-i18n`. `t` is a tagged template (`` t`Hello, ${{ name }}!` `` or `` t({ context })`Save` ``) that builds a message tree from the template, hashes it with `hashSource`, and formats loaded tree translations without the ICU string parser. Helpers `plural`, `ordinal`, `select`, `num`, `date`, `part`, `derive`, and `n` are exported from `gt-i18n`; framework packages use `createGT` and `getGT` from `gt-i18n/internal`. Missing tree translations render the source message and, in dev hot reload, are sent for runtime translation like string and JSX messages. Template text is always literal, including ICU syntax such as `#`. A bare value (`` t`Hi ${name}` ``) is an anonymous variable and `${{ name }}` a named one; either renders like a template literal (`true` as `'true'`, `12n` as `'12'`, `null` and `undefined` as nothing), and a `Date` is a type error that points to `date()`; helpers take either form, as in `plural({ count }, ...)` or `plural(count, ...)`. Plural and select branches are strings, or `part` templates when they hold placeholders, and a plain template literal with values in a branch is a type error; `n` is the count of the nearest plural (`` part`${n} items` ``). `derive()` inlines static text chosen in code; its argument must be typed as a string literal or a union of them, so the CLI can read every variant from the type.

  `Content` from `@generaltranslation/format` and `generaltranslation` replaces the `Translation` type, which `gt-i18n/types` no longer exports. Loaded catalogs, translation loaders, and the translations passed to React Core providers, gt-react-native's `LocaleTranslations`, and gt-svelte's `loadTranslations()` and `<GTProvider>` can hold message trees alongside string and JSX entries. Translation lookups and runtime translation take message trees with `$format: 'MESSAGE_TREE'`, like any other format.

- [#2544](https://github.com/generaltranslation/gt/pull/2544) [`726168a`](https://github.com/generaltranslation/gt/commit/726168a36d149b60dccb3c84d59cda64c8413460) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Move the ICU string parser to `@generaltranslation/icu/parser`. The root entry no longer exports `parse`, `formatMessage`, `printAST`, the syntax-tree types, `TYPE`, or `SKELETON_TYPE`; import them from `@generaltranslation/icu/parser` instead, where `formatMessage` is named `formatIcu`. `formatIcu` parses to a message tree and formats it exactly like `formatMessageTree`, with the same types. This changes how plain values render in ICU strings, including through the string API built on it: they format like a template literal, so `true` is `'true'`, `false` is `'false'`, and bigints and Dates in a plain `{value}` are text (`null` and `undefined` stay empty). Previously intl-messageformat's rules kept `true`, bigints and Dates as parts, which the string API joined with commas, as in `'before ,true, after'`.

  The root entry now ships without the parser and works with message trees, a compact JSON form of a message where text is a string, `#` is `0`, and each placeholder is a tuple such as `['count', 'plural', { one: [0, ' file'], other: [0, ' files'] }]`. It adds `formatMessageTree` for formatting them (plain values, Dates included, format as text, like a template literal, so the result is typed `string` unless a value is rich, such as a React element or a tag formatter's result), and `validateMessageTree` and `isMessageTree` for checking untrusted trees against the `MessageTree` type. The new `@generaltranslation/icu/internal` entry, shared by General Translation packages and not a public API, holds `templateToMessage` for building canonical trees from template parts (template text is always literal, including `#`; a `pound` hole is the plural count) and `findConflictingFormat` for finding a variable with two formats ICU spells the same way, which a translation cannot tell apart. The new `@generaltranslation/icu/convert` entry converts ICU strings to message trees with `icuToMessageTree` and prints trees as ICU with `messageTreeToIcu`; printing writes Intl options as an ICU skeleton such as `::currency/USD` (or the named `percent` style) that `icuToMessageTree` reads back as the same format, so every ICU string it reads prints back, leaves out tree-only options with no ICU spelling (such as `timeZone`), and `icuToMessageTree(icu, { source })` restores those from the tree the string was printed from.

- [#2913](https://github.com/generaltranslation/gt/pull/2913) [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `<Ordinal>` is `<Plural>` for ordinals such as 1st, 2nd and 3rd: it picks among the locale's ordinal categories, where `<Plural>` picks among its plural categories.

  ```jsx
  <Ordinal
    n={place}
    one={
      <>
        <Num>{place}</Num>st
      </>
    }
    two={
      <>
        <Num>{place}</Num>nd
      </>
    }
    few={
      <>
        <Num>{place}</Num>rd
      </>
    }
  >
    <Num>{place}</Num>th
  </Ordinal>
  ```

  In English this renders 1st, 2nd, 3rd, 4th, 11th, 21st and so on. Everything else is as in `<Plural>`: the category branches `zero`, `one`, `two`, `few` and `many`, exact branches such as `_1`, the children as the fallback, `<N />` for its count in React, and the same errors and warnings. A translation picks among its own branches with the target locale's ordinal rules: French has `one` and the fallback, and Welsh has all six categories.

  `gt-react`, `gt-react-native`, `gt-next` and `gt-tanstack-start` export it wherever they export `<Plural>`. `gt-vue` and `gt-svelte` have the same component: `<Ordinal :n="place" one="1st" two="2nd">nth</Ordinal>` in Vue, and `<Ordinal {n} one="first" two="second">later</Ordinal>` in Svelte, with slots and snippets for the branches as in `<Plural>`.

  `gt`, the compiler, the gt-next SWC plugin and the Vue and Svelte extractors read `<Ordinal>` as they read `<Plural>`: an `other` prop, slot or snippet and a spread attribute in translated content are errors. The `static-jsx` lint rule checks its branches as it checks those of `<Plural>`.

  Stored content marks an ordinal plural with `t: 'o'` in an element's GT data, beside `'p'` for a plural and `'s'` for a select, so `GTProp['t']` from `@generaltranslation/format` is now `'s' | 'p' | 'o'`. An `<Ordinal>` hashes differently from a `<Plural>` with the same branches.

- [#2870](https://github.com/generaltranslation/gt/pull/2870) [`b078069`](https://github.com/generaltranslation/gt/commit/b0780694a444ac3c8a08b91ad7753758c3e79e05) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The variable components `<Num>`, `<Currency>`, `<DateTime>` and `<RelativeTime>` take the same values and format the same way as `num()`, `date()` and `time()` in a `` t`…` `` message. In gt-vue and gt-svelte the value is the `value` prop where gt-react takes children.

  - `<Currency>` requires `currency`; it no longer defaults to `USD`: `<Currency>{price}</Currency>` → `<Currency currency="USD">{price}</Currency>`.
  - `<Num>` and `<Currency>` take a `number` or a `bigint`, not a string: `<Num>1000</Num>` → `<Num>{1000}</Num>`, `<Num>{text}</Num>` → `<Num>{Number(text)}</Num>`. gt-vue no longer renders text that is not a number as it is.
  - `<DateTime>` takes a `Date` or a timestamp, not a string: in gt-vue, `<DateTime value="2024-01-01" />` → `<DateTime :value="new Date('2024-01-01')" />`.
  - `<DateTime>` without a style or a date or time field in `options` formats in the medium date style, like `date(value)`: `Mar 14, 2024`, not `3/14/2024`. For the old output, pass `options={{ year: 'numeric', month: 'numeric', day: 'numeric' }}`.
  - `<DateTime>` keeps the direction marks of the formatted date, which it removed. The Arabic `14‏/3‏/2024` holds two right-to-left marks that keep its parts in order inside left-to-right text.
  - `<RelativeTime>` takes the date as children, like `<DateTime>`, and no longer has the `date` prop: `<RelativeTime date={date} />` → `<RelativeTime>{date}</RelativeTime>`. A count still takes `value` and `unit`.
  - The `currency` prop of `<Currency>` wins over `options.currency`.
  - The `locales` prop is removed from `<Num>`, `<Currency>`, `<DateTime>`, `<RelativeTime>` and gt-react's `<Plural>`. They format in the current locale, then the default locale. To format in another locale, call a formatter: `<Num locales={['de']}>{n}</Num>` → `{formatNum(n, { locales: ['de'] })}` with `formatNum` from `generaltranslation`, wrapped in `<Var>` inside a `<T>`.
  - `useFormatLocales()` takes no argument and returns the current locale, then the default locale: `useFormatLocales(['de'])` → `useFormatLocales()`. `getFormatLocales()` from `@generaltranslation/react-core/pure` no longer takes `localesProp`.
  - The prop types `NumProps`, `CurrencyProps`, `DateTimeProps` and `RelativeTimeProps`, and the props of `<Var>`, no longer have the internal `_locale` and `_enableI18n`; the `Resolved…Props` types still have `_locale`.

  `formatNum()` and `formatCurrency()` from `generaltranslation` and `@generaltranslation/format` accept a `bigint`, and `formatDateTime()` accepts a timestamp, as do the `GTIntl` methods.

- [#2625](https://github.com/generaltranslation/gt/pull/2625) [`a191c9a`](https://github.com/generaltranslation/gt/commit/a191c9a9793f4f402b23bc3be4920af8c734f6d1) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt download` saves translated media over 20MB, which the API returns as `data: null` and a signed `downloadUrl`, instead of reporting it as failed. It streams the file to disk through a temporary `.part` file, so a download that is cut off leaves the previous file in place, and requests the file again if the download broke off mid-stream; a download request the API client already retried fails the file. It asks for each file's URL when that file's turn comes, so a long queue of downloads does not outlive the 15-minute URLs: a file the API reports `pending` again is requested again, and any other status fails the file and is reported.

  `project.fetchFileDownload(downloadUrl)` in `generaltranslation` opens such a URL and returns the file as a stream, so it can be saved without holding it in memory. `getFileContent()` and `queryFilesContent()` return these results as the API sends them. `fetchFileDownload(downloadUrl)` in `@generaltranslation/api` is the underlying request, sent without API credentials. Reading the stream fails when the download sends nothing for the request timeout (60 seconds), so a stalled download does not hang.

- [#2731](https://github.com/generaltranslation/gt/pull/2731) [`ada6894`](https://github.com/generaltranslation/gt/commit/ada6894744c2c8b32bb2866bc2cf80aaca035626) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Rename three names to match `GLOSSARY.md`. No behavior changes.

  - The `Message` type in `gt-i18n/types`, a string message with its metadata as passed to `getGT()` and `useGT()`, was renamed `RegisteredMessage` and then removed, since those functions take no messages now (see the tagged-template API changeset). `Message` is left to mean a message tree and its formats.
  - `hashMessage` in `gt-i18n/internal` is now `hashContent`: it hashes content in any data format, JSX included.
  - `LocaleConfig.formatMessageTree()` takes the data for its variables as `values`, not `variables`, as `formatMessageTree` does everywhere else. This also applies to `LocaleConfig` in `generaltranslation` and `I18nConfig` in `gt-i18n`.

- [#2716](https://github.com/generaltranslation/gt/pull/2716) [`886232a`](https://github.com/generaltranslation/gt/commit/886232a680c8d384ff4c293743080e3c31c996aa) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The data format of a message tree is named `MESSAGE_TREE`. It was `ICU_TREE`, which reads as the ICU parser's syntax tree, the one tree it is not; everything else already calls it a message tree (`MessageTree`, `formatMessageTree`, `messageTreeToIcu`).

  The name is part of what `hashSource` hashes, so every tagged-template message gets a new hash: regenerate the translations of tagged-template messages. A server that still expects `ICU_TREE` rejects the new name, and the other way round.

- [#2976](https://github.com/generaltranslation/gt/pull/2976) [`85454c2`](https://github.com/generaltranslation/gt/commit/85454c2fdd6cf64da718bbd0a340df729410dc23) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `<Plural>` and `<Ordinal>` in gt-react and gt-svelte select by the code of a `customMapping` alias. An alias that `Intl` cannot read, like `portal_fr` for `fr`, threw a `RangeError`, and one it can read, like `pirate`, selected by the rules of the host's locale.

  `GTIntl` gains `getPluralRules()`, the plural rules of its target locale, and the `GTIntl` of `generaltranslation` gains `getPluralForm(n, forms)`, which picks a branch by them. Both read a locale alias as its code, like the formatters.

### Patch Changes

- [#2815](https://github.com/generaltranslation/gt/pull/2815) [`346b23e`](https://github.com/generaltranslation/gt/commit/346b23eedf321946521c98a9e8e4c0eab50a0b27) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The web SDKs share credential resolution, request negotiation, browser cookies and Vite integration through `@generaltranslation/web`. `gtReact()` still exposes `GT_PROJECT_ID` to client code, and `GT_API_KEY` only while the dev server runs, and production browser code still drops an API key with a warning. Vite preview no longer receives development credentials.

  Each Vite dev server supplies its own `.env` credentials to the code it transforms without writing them to `process.env`. Server code that Vite leaves external needs explicit credentials or shell environment variables.

  Vite SSR builds using the framework plugin retain the build's `GT_PROJECT_ID` without embedding `GT_API_KEY`.

  For internal integrations, replace `gt-i18n/internal/request` with `@generaltranslation/web/server`. Move browser cookie reads and writes from `gt-i18n/internal/cookies` to `@generaltranslation/web/client`, and cookie names and `getCookieValue` to `@generaltranslation/web/cookies`. Application imports from the framework SDKs are unchanged.

- [#3297](https://github.com/generaltranslation/gt/pull/3297) [`8525f79`](https://github.com/generaltranslation/gt/commit/8525f79a1cced1f57ab7a1e6e383d56a9f1f96df) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `PDF` to the SDK’s `FileFormat`. The client preserves base64-encoded PDF bytes on upload and download, and the CLI maps the API’s `PDF` format to `.pdf`. This does not add PDF to the file types you can configure in `gt.config.json`.

- [#3261](https://github.com/generaltranslation/gt/pull/3261) [`8de189a`](https://github.com/generaltranslation/gt/commit/8de189a8b4f4cc54af63fb412ef26b39deb389d7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Sync the SDK with the current GT API contract, so it matches the published OpenAPI specification.

  - `FileFormat` gains `GIF`, `MP3` and `WEBM`. `isBinaryFileFormat()` is true for them, and the CLI writes them as `.gif`, `.mp3` and `.webm`. They are not file types that `gt.config.json` translates.
  - The config schema's `transformationFormat` now lists only the formats that a supported file type can be written as. It no longer offers `GTJSON`, `SVG` and `MP4`, which the CLI rejected for every file type.
  - Each translation in a file status response has `reviews`, its review tasks; a translation found by a file query has it too.
  - Adds the internal Webflow panel operations. Their 401 and 404 error types carry the `linked`, `linkUrl` and `connected` fields those responses send.

- [#2708](https://github.com/generaltranslation/gt/pull/2708) [`96f428a`](https://github.com/generaltranslation/gt/commit/96f428a194a915560cef68d1d25169e061e87372) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - - `generaltranslation` no longer exports the `JsonPrimitive` type; use `string | number | boolean | null`.
  - `@generaltranslation/api`: `ApiClientConfig.timeoutMs` takes only a number; `timeoutMs: false` is removed. To let a custom `fetch` own timeouts, pass a `timeoutMs` longer than its own; any larger value works, `Infinity` included.
  - `@generaltranslation/api` no longer exports the `PresignedFileUpload` type; use `Parameters<typeof putFileUpload>[0]`.

- [#3302](https://github.com/generaltranslation/gt/pull/3302) [`be8f9b0`](https://github.com/generaltranslation/gt/commit/be8f9b053c2c41248d59ce0057d6549c0345c104) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - React production clients read translation snapshots instead of creating a runtime translation cache and store. The browser loads a locale on demand, shares pending loads and picks up translations that arrive in chunks. Servers, React Native and dictionary integrations still use the cache. No new app configuration is required.

  The ICU, format, core and i18n packages preserve module boundaries in their ESM builds so bundlers can leave out the parser and runtime translation code that an app does not use.

  For callers of `InternalGTProvider`, replace `translations={{}} i18nStore={sourceOnlyI18nStore}` with `translations={null}` and remove the `sourceOnlyI18nStore` import from `@generaltranslation/react-core/pure`. On the public `GTProvider`, omit `translations` and pass a `fallback` as before.

  For callers of `gt-i18n/internal`:

  - Replace `await config.getTranslationRuntime()` with `new GTRuntime(getTranslationRuntimeParams(config))`. Import `GTRuntime` from `generaltranslation/runtime` and `getTranslationRuntimeParams` from `gt-i18n/internal`.
  - Replace `config.isDevHotReloadEnabled()` with `isDevHotReloadEnabled(config)` and `cache.getVersionId()` with `config.getVersionId()`.
  - Pass `lookupTranslation` to `createGT` and `createMessages`. Use `lookupCachedTranslation` for the previous cache behavior.

- [#3088](https://github.com/generaltranslation/gt/pull/3088) [`8954422`](https://github.com/generaltranslation/gt/commit/8954422d08e79e40fa71856c2d8b6f75375c85c6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The bundler plugin reads less of an app that it has nothing to do in.

  - A file that names no GT package is no longer parsed. Every pass starts from an import of one, so such a file had nothing for them. A file whose import names its package through an escape, as in `'gt\x2dreact'`, is still parsed.
  - A file that imports no `<T>`, only helpers such as `useGT` or `msg`, components such as `<Var>`, or types, skips the passes that compile `<T>` and the copy of the file they read.

  What the plugin writes is unchanged. With `enableAutoJsxInjection`, every file is still read in full, since its JSX is translated without an import.

- [#2549](https://github.com/generaltranslation/gt/pull/2549) [`f3ed76d`](https://github.com/generaltranslation/gt/commit/f3ed76d6ea74c1f17f00d18076d8987de9801270) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Inject compile-time `$_hash` values into statically analyzable tagged templates (`t`, `useGT()`, `getGT()`), so the runtime skips hashing them. Templates using `derive()` or other non-static values are left for the runtime to hash. The list of entries that export the message helpers lives in `generaltranslation/internal`.

- [#2561](https://github.com/generaltranslation/gt/pull/2561) [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Browsers now keep a leading byte order mark when decoding base64 file content, matching Node.js.

- [#2484](https://github.com/generaltranslation/gt/pull/2484) [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Batched writes (`uploadSourceFiles`, `uploadTranslations`, `moveFiles`, `publishFiles`, `overwriteTranslations`, `upsertAssets`) no longer drop the batches the API saved when another batch fails: each item of a failed batch is reported in `results` with `status: 'failed'` and the batch's `error` and `code`, including codes newer than the generated `ErrorCode` list. The error is still thrown when every batch fails, so calls of one batch behave as before.

- [#2564](https://github.com/generaltranslation/gt/pull/2564) [`ea429a2`](https://github.com/generaltranslation/gt/commit/ea429a2735d3bc7364db9254b8efc4bd1f2cf1c5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `generaltranslation/internal` exports `defaultDashboardUrl`, and `generaltranslation/config-schema` exports `gtConfigFilePaths` (the `gt.config.json` locations the CLI and gt-next search, in order) and `resolveAutoderive()`, so the CLI, the compiler and gt-next share one copy. The `vueCompilerOptions.whitespace` and `delimiters` options are now described in the `gt.config.json` schema. `GTConfig['customMapping']` is typed as `CustomMapping` again, so its objects name the locale properties.

- [#2977](https://github.com/generaltranslation/gt/pull/2977) [`da7213c`](https://github.com/generaltranslation/gt/commit/da7213ce0275762885384baff6074a77c1cb8d5d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `formatMessageTree()` in `generaltranslation/internal` takes one options object, like `GTIntl.formatMessageTree()` and the other standalone formatters: `formatMessageTree(tree, { locales, values, formats })`. It took the locales and the values as separate arguments.

- [#2570](https://github.com/generaltranslation/gt/pull/2570) [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Internal modules import format and API symbols from `@generaltranslation/format` and `@generaltranslation/api` instead of through pass-through modules or the package's own entries. The public entries export the same names; no public API change.

- [#2539](https://github.com/generaltranslation/gt/pull/2539) [`da7af80`](https://github.com/generaltranslation/gt/commit/da7af805d46b3f7085b1dd3c3f1fd1783db4df3c) Thanks [@dyc3](https://github.com/dyc3)! - Export `PluralType` from `generaltranslation`: the six CLDR plural categories, `zero`, `one`, `two`, `few`, `many` and `other`. `<Plural>` takes a branch for each of them but `other`, which is its children, and for exact numbers written `_0`, `_1` and so on.

- [#2946](https://github.com/generaltranslation/gt/pull/2946) [`fcf06f1`](https://github.com/generaltranslation/gt/commit/fcf06f1fa1ca79e5e28b464fa1824dee124b701d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Keep every request within the API's limits. Every batched call splits its requests at the 4MB body limit as well as by item count. `uploadSourceFiles()` and `uploadTranslations()` send content by reference only when no request holds it inline, and split their requests so none names more than 150MB of uploaded bytes. A source whose translations exceed that goes with each part of them; a source and one translation that together pass 150MB still go in one request. `uploadTranslations()` throws an `ApiError` with `invalid_request`, before sending anything, when a file and locale are named twice in one call.

- [#2997](https://github.com/generaltranslation/gt/pull/2997) [`e43db74`](https://github.com/generaltranslation/gt/commit/e43db745b64eb982709ac7a72ca8199e53a9211f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `GeneralTranslation`, `GTRuntime`, `project(id)` and `org(id)` no longer check that an ID is a string, which the types already require. An empty or blank ID still throws the same error. Other values from untyped code are no longer rejected with it: a number or `null` throws a `TypeError` instead.

- [#2998](https://github.com/generaltranslation/gt/pull/2998) [`3a8cb11`](https://github.com/generaltranslation/gt/commit/3a8cb11ae99ae5d1e4deed499e5c556aecf7461b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The error for an empty target locale no longer names the method called. `translate()` and `translateMany()` both throw "Cannot translate without a target locale".

- [#2679](https://github.com/generaltranslation/gt/pull/2679) [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - ICU dates and times format as ICU does. The named styles, as in `{d, date, medium}` and `{t, time, short}`, use Intl's `dateStyle` and `timeStyle`, and a date or time without a style is the medium style: `{d, date}` is `May 6, 2020` in `en-US`, not `5/6/2020`. Skeletons read `S` as fractional seconds, `B` as the day period and `O` or `v` as the time zone name, and `::unit/` keeps a compound unit such as `kilometer-per-hour`.

- [#2977](https://github.com/generaltranslation/gt/pull/2977) [`da7213c`](https://github.com/generaltranslation/gt/commit/da7213ce0275762885384baff6074a77c1cb8d5d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `GTIntl.formatMessageTree()` returns a `string` when every value is plain: a string, number, bigint, boolean, `Date`, `null` or `undefined`. It returned `unknown`, and still does for rich values and tag formatters. `formatMessageTree()` in `generaltranslation/internal` does the same.

- [#2679](https://github.com/generaltranslation/gt/pull/2679) [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `num()`, `date()` and the new `time()` split their options. Message options (`style`, `unit`, date and time fields) are part of the message and must be one literal. `date()` and `time()` name their style `style`, as `num()` does: `date({ due }, { style: 'medium' })` and `time({ start }, { style: 'short' })`, not Intl's `dateStyle` and `timeStyle`. Formatting context, such as `currency` or `timeZone`, may be any value and never changes the message's hash, so `currency: order.currency` is translated once; a `Msg` carries it in `formats`, which is `{}` when there is none. A `timeZone` in `gt.config.json`, `initializeGT()` or `withGTConfig()` sets the default time zone of every date and time formatted without one, in a message or in `<DateTime>`; the `GT` class takes the same `timeZone`. A message without placeholders is one string tree, so its hash changes once.

- [#2678](https://github.com/generaltranslation/gt/pull/2678) [`3c013b5`](https://github.com/generaltranslation/gt/commit/3c013b5bb8f572a4014df12bd78dba243b24099b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `@generaltranslation/icu` and `@generaltranslation/format` share one cache of Intl formatters, and take what they format with as arguments.

  - `formatMessage` and `formatMessageTree` cache the locale they resolve and the Intl formatters they build, instead of creating them on every call, and return a plain-text message tree as is. Messages that format a number, a plural or a date render about 20 times faster.
  - `@generaltranslation/icu` and `@generaltranslation/format` apply no defaults to their own parameters and read neither the host's time zone nor the clock. The `locales`, a message's `variables`, the `timeZone` of dates and times, and the `baseDate` of `formatRelativeTimeFromDate` are required, as are `LocaleConfig`'s `defaultLocale`, `locales` and `timeZone`.
  - `generaltranslation` is the only package that resolves what a caller leaves out: its formatting functions and `LocaleConfig` keep their optional arguments, and it reads the host's time zone, once for the process. gt-i18n formats through it and no longer fills in a default itself.
  - The cache holds at most 256 instances of each constructor. It had no limit.
  - gt-i18n cuts an ICU message with `$maxChars` using the terminator of its locale, as it does a plain string. It used the English one.

- [#3211](https://github.com/generaltranslation/gt/pull/3211) [`67eeb1d`](https://github.com/generaltranslation/gt/commit/67eeb1d720d272e5b138d1c45f815ce24f8e1f45) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Fixes found by checking every array and record lookup (`noUncheckedIndexedAccess`):

  - `@generaltranslation/icu`: a message tree over a fractional `maxNodes` reports the branch that exceeded it; its error path held `undefined`.
  - `@generaltranslation/compiler`: a `<T>` helper call with no arguments reports "Missing parameters" where it threw a `TypeError`, and a source map with segments past the end of the code no longer gets `NaN` columns.
  - `generaltranslation`: when the API returns fewer file results than requested, the error says so.
  - `gt`: a `files` pattern with a brace group or an extglob beside `[locale]`, such as `docs/{api,reference}/[locale]/*.md`, keeps each section's own path; it replaced the section name with the locale too, so two sections could write to one file. A `[locale]` in a file name followed by a wildcard, such as `[locale]-*.md`, keeps the rest of the name; it kept only the last part, so `en-start-guide.md` and `en-setup-guide.md` both wrote to `fr-guide.md`. Source and translated path lists of different lengths, and a Mintlify reference with an empty JSON pointer, no longer crash or write under a key named `undefined`. `gt project status` reports a missing job as an error message.
  - `gt-react`: an entry in the `localStorage` translation cache that is not an object with a numeric `exp` counts as expired.

- [#3030](https://github.com/generaltranslation/gt/pull/3030) [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The CLDR plural categories are listed once, in `@generaltranslation/icu`; `generaltranslation` derives `PluralType` from that list. `@generaltranslation/format/internal` no longer exports `getCachedPluralRules`; `generaltranslation` reads plural rules from icu's shared Intl cache.

- [#2927](https://github.com/generaltranslation/gt/pull/2927) [`7d841de`](https://github.com/generaltranslation/gt/commit/7d841de0fa7887c536ebcabad1142316aa35a0e7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `<N />` is the count of the `<Plural>` it is in, formatted as a number, as `#` is in ICU.

  ```tsx
  <Plural n={count} one='One file'>
    <N /> files
  </Plural>
  ```

  Use it instead of `<Num>{count}</Num>` for the count. A translation can then show the count in any branch: English `one` only covers 1, so "One file" has none, but Russian uses `one` for 21 and 31 too and renders "21 файл". `<N />` takes no props. With no `<Plural>` to give it a count, it is an error in development and renders nothing in production.

  It is stored as a variable of the new type `#`, which the runtime fills from the plural's `n` wherever a translation puts it.

- [#3302](https://github.com/generaltranslation/gt/pull/3302) [`d666481`](https://github.com/generaltranslation/gt/commit/d666481034f5b2a359293bf03ff5a82e62fda904) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Browser bundles that import only `msg` from `gt-react` can drop the locale selector, browser setup and an unused regular expression for derived variables.

- [#2561](https://github.com/generaltranslation/gt/pull/2561) [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove runtime checks that TypeScript already guarantees and duplicated locale resolution. gt-react's browser condition store now resolves the locale once on initialization and server updates, and gt-vue's `initializeGTSPA()` builds its locale matcher once instead of on every lookup. Translation hashes do not change.

  Two observable changes:

  - `generaltranslation`: runtime translation results from the General Translation API are no longer shape-checked on the client; their type comes from the generated API client. A successful result whose `translation` did not match its `dataFormat` used to become `{ success: false, error: 'Invalid translation returned', code: 500 }`; it is now returned as the service sent it. Failed requests, missing entries (`'No translation returned'`) and network errors behave as before.
  - `gt-tanstack-start`: request locales are now resolved against the configuration that `initializeGT()` already loaded, instead of a copy rebuilt on every request. That configuration always includes `defaultLocale` among the supported locales, so with `defaultLocale: 'en'`, `locales: ['fr']` and `Accept-Language: en, fr`, the request locale is now `en` (previously `fr`), matching path-based locale detection.

- [#2700](https://github.com/generaltranslation/gt/pull/2700) [`1a5e9ae`](https://github.com/generaltranslation/gt/commit/1a5e9ae91f560ed2507cdbcf12a7c639fda4568f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `GT_PROJECT_ID` and `GT_API_KEY` are read once, when GT is initialized, and never after. Each option wins over its variable, and an empty string counts as unset.

  - gt-i18n no longer reads `GT_API_KEY` when a runtime translation is requested. A variable set after initialization is not picked up: load your `.env` file before you call `initializeGT()`, or pass `apiKey`.
  - gt-node: `initializeGT()` reads both variables when it is called.
  - gt-payload: `gtPlugin()` reads both variables when it is called, not when the first translation runs. An empty-string `apiKey` or `projectId` option now falls back to the variable. A missing key still fails the run that needs it, not the Payload config.
  - gt-react: `initializeGT()` from the `react-server` entry reads both variables, like the server and client entries. Before, it read neither.
  - gt-next: a `projectId` in `gt.config.json` or `withGTConfig()` props now reaches the runtime, where it is used before `GT_PROJECT_ID`, as in every other package. Before, production read only `GT_PROJECT_ID`, so a project ID set only in `gt.config.json` loaded no translations. `withGTConfig()` accepts `projectId` again, and throws when the configured project ID and `GT_PROJECT_ID` differ. A project ID set only through `GT_PROJECT_ID` is not built into the app, so each deployment still reads its own. The API key is still read only from `GT_API_KEY`.
  - The CLI behaves as before.

- [#2701](https://github.com/generaltranslation/gt/pull/2701) [`e29f6f9`](https://github.com/generaltranslation/gt/commit/e29f6f991145fb02691ecdd98514844f131e212c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Resolve option defaults once, where the options are accepted, and pass required values to the code below. No behaviour change for apps.

  - `@generaltranslation/api` exports `DEFAULT_TIMEOUT_MS`, the default request timeout.
  - `gt-i18n/internal`: `I18nConfig`'s `resolveSupportedLocale(candidates)` no longer takes a config override and uses the configuration GT was initialized with. `determineSupportedLocale(candidates)` is removed; use `determineLocale(candidates)`, which matches the same way. `LocaleResolverConfig` is no longer exported.
  - `gt-i18n/internal/compat`: `new DictionaryManager()` takes a config with `dictionary`, `loadDictionary` and `cacheExpiryTime` all set. `initializeDictionaryManager()` still accepts the optional params and fills in the defaults.

- [#3235](https://github.com/generaltranslation/gt/pull/3235) [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Update runtime dependencies within the Node versions each package already supports: `@noble/hashes` 2.4, `open` 11, `openid-client` 6.9, Babel 7.29.16, `web-tree-sitter` 0.27, `magic-string` 1.4.5, the `mdast-util-*` packages, and `parse5` 8.

- [#3332](https://github.com/generaltranslation/gt/pull/3332) [`20222d5`](https://github.com/generaltranslation/gt/commit/20222d5ca9e6f5a196fa17a1cdd9cb1e5264d808) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Clarify parameter, option and component prop descriptions and defaults in IntelliSense and the v12 SDK reference. Runtime behavior is unchanged.

- [#2420](https://github.com/generaltranslation/gt/pull/2420) [`002f579`](https://github.com/generaltranslation/gt/commit/002f579af9bdd0585d27a7aaa43eb0a72d253843) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Export `GTCompilerOptions` from `generaltranslation`, the compiler options that framework integrations pass to `@generaltranslation/compiler`. The compiler's `PluginConfig`, gt-next's `compilerOptions` and gt-tanstack-start's `compilerOptions` now share it instead of repeating its fields.

- [#3131](https://github.com/generaltranslation/gt/pull/3131) [`a8cafdf`](https://github.com/generaltranslation/gt/commit/a8cafdf44d53fb67eb071b044196977f74657146) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** the build tools follow `t`, `m` and `initializeGTSPA()` to `gt-react/spa`.

  - `experimentalSplitTranslations` finds the `initializeGTSPA` that starts the app in an import from `gt-react/spa`, and no longer in one from `gt-react`.
  - The compiler precomputes a `t` imported from `gt-react/spa`, and the CLI extracts it.
  - `gt init` writes `import { initializeGTSPA } from 'gt-react/spa'` into a Vite app's entry.

  To migrate, import the three from `gt-react/spa`.

- [#3199](https://github.com/generaltranslation/gt/pull/3199) [`1754055`](https://github.com/generaltranslation/gt/commit/17540550bcc88a0c8fd563085ca35350da8728c0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - From `main` (gt 2.28.7): add PNG, JPEG, WebP, TIFF, BMP, AVIF and HEIC images as supported file types, uploaded as bytes and translated by the image translation agent. `FileFormat` gains `WEBP`, `TIFF`, `BMP`, `AVIF` and `HEIC` ([#3129](https://github.com/generaltranslation/gt/issues/3129)).

- [#2668](https://github.com/generaltranslation/gt/pull/2668) [`cf23e00`](https://github.com/generaltranslation/gt/commit/cf23e0084160dbe3a98f0f7dc91b0224b8a5dc08) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - From `main` (generaltranslation 9.5.10, `@generaltranslation/api` 0.5.7): the API client and adapter add `updateFiles` for updating source files and translations ([#2653](https://github.com/generaltranslation/gt/issues/2653)). `main`'s large-upload helpers (`createFileUploads`, `putFileUpload`, `uploadSourceFileReferences`, from [#2661](https://github.com/generaltranslation/gt/issues/2661) in `@generaltranslation/api` 0.6.0) are not included.

- [#2623](https://github.com/generaltranslation/gt/pull/2623) [`040ea63`](https://github.com/generaltranslation/gt/commit/040ea63fbf42e33e5a51611af8aa32b2bc4f025c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - From `main` (generaltranslation 9.5.9): the shared API adapter adds `createOrgApiKey` ([#2604](https://github.com/generaltranslation/gt/issues/2604)).
- Updated dependencies [[`2c3f4f6`](https://github.com/generaltranslation/gt/commit/2c3f4f63d93b5427ee39c007f12add558597ffd5), [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752), [`8f82244`](https://github.com/generaltranslation/gt/commit/8f822443ec1e91fa3fddde0e9ddca92178a13ecf), [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752), [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752), [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752), [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752), [`8ba23e5`](https://github.com/generaltranslation/gt/commit/8ba23e52c746727c4213253198833e3e555adbee), [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b), [`3b0eeea`](https://github.com/generaltranslation/gt/commit/3b0eeeadf2bd3edd99161c5a9dc486750f2c481a), [`03cd970`](https://github.com/generaltranslation/gt/commit/03cd970ebcc36e61057633b5a25d4bc821b98f07), [`568b308`](https://github.com/generaltranslation/gt/commit/568b3082c06eabf60565a865bbaf1a43c86f493e), [`8525f79`](https://github.com/generaltranslation/gt/commit/8525f79a1cced1f57ab7a1e6e383d56a9f1f96df), [`0a1d1aa`](https://github.com/generaltranslation/gt/commit/0a1d1aa169049e6e5a5f08a7fd9ce6476df239b4), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`fcf06f1`](https://github.com/generaltranslation/gt/commit/fcf06f1fa1ca79e5e28b464fa1824dee124b701d), [`8de189a`](https://github.com/generaltranslation/gt/commit/8de189a8b4f4cc54af63fb412ef26b39deb389d7), [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752), [`96f428a`](https://github.com/generaltranslation/gt/commit/96f428a194a915560cef68d1d25169e061e87372), [`be8f9b0`](https://github.com/generaltranslation/gt/commit/be8f9b053c2c41248d59ce0057d6549c0345c104), [`4b6ea22`](https://github.com/generaltranslation/gt/commit/4b6ea2280aa54d1b9008c71eed664ab1bcead635), [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67), [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67), [`bb107a8`](https://github.com/generaltranslation/gt/commit/bb107a80392a877076b96baed72cb14184b39a54), [`90042b1`](https://github.com/generaltranslation/gt/commit/90042b1fd35a046fe144d31f4f526682a51a3470), [`57f0acb`](https://github.com/generaltranslation/gt/commit/57f0acb1b3331dd1b8b0fb44b3665a9bbdb2b5e6), [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b), [`96f428a`](https://github.com/generaltranslation/gt/commit/96f428a194a915560cef68d1d25169e061e87372), [`3832c15`](https://github.com/generaltranslation/gt/commit/3832c1538258281f066cc35a1851f897525d80a5), [`da7213c`](https://github.com/generaltranslation/gt/commit/da7213ce0275762885384baff6074a77c1cb8d5d), [`cdee423`](https://github.com/generaltranslation/gt/commit/cdee4235e61fa8e4ca35ab8ee002a634a2a30b9e), [`90042b1`](https://github.com/generaltranslation/gt/commit/90042b1fd35a046fe144d31f4f526682a51a3470), [`c30676f`](https://github.com/generaltranslation/gt/commit/c30676f5117c50016bd32ebda7f0d37c35109475), [`6440bd1`](https://github.com/generaltranslation/gt/commit/6440bd10bada166a09960c515615009b4705bc21), [`943c094`](https://github.com/generaltranslation/gt/commit/943c094aee573dcd9c299a809b589f8861724caf), [`95bec0c`](https://github.com/generaltranslation/gt/commit/95bec0c37201aa0edbb2eb5acfc993c8207ab8b3), [`f7b407b`](https://github.com/generaltranslation/gt/commit/f7b407b5a7a2ee1d1da1d15dbf6326f3e26aad92), [`cc73381`](https://github.com/generaltranslation/gt/commit/cc73381cc669133956a183e776a14d4beaaa3920), [`25de010`](https://github.com/generaltranslation/gt/commit/25de010f11444b51953d21d56ded5031b59344aa), [`930e443`](https://github.com/generaltranslation/gt/commit/930e443a98646b72cbcdb09ce25da9b62a8bf160), [`b1b9d26`](https://github.com/generaltranslation/gt/commit/b1b9d26d806698d73c80b2e049fc6cc5d5266840), [`fe7b0cc`](https://github.com/generaltranslation/gt/commit/fe7b0cc48902fa421252c89c8bcf8152f6310266), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`2a5fe85`](https://github.com/generaltranslation/gt/commit/2a5fe85e9f9ff5593d3e8495f157b83b83794615), [`27c26cd`](https://github.com/generaltranslation/gt/commit/27c26cd0a5952b69446d5dd6c9cdb5dbc5a81e2b), [`b2aaf5e`](https://github.com/generaltranslation/gt/commit/b2aaf5e71b80c5295e4703e8d694a292db208a9c), [`7b5075a`](https://github.com/generaltranslation/gt/commit/7b5075ad2ff0e833774b5930b6dff5977d7c68c1), [`8dde4bb`](https://github.com/generaltranslation/gt/commit/8dde4bbebdb0f78cd3ef32c3cdf287963baee79b), [`3c013b5`](https://github.com/generaltranslation/gt/commit/3c013b5bb8f572a4014df12bd78dba243b24099b), [`06ccdfd`](https://github.com/generaltranslation/gt/commit/06ccdfdf09c8116cfd59ea30a50f255b0c799c60), [`2eec421`](https://github.com/generaltranslation/gt/commit/2eec4214df34bab355cb1812ae1ca866982281a4), [`12b611f`](https://github.com/generaltranslation/gt/commit/12b611f4467ffd13c4749a038c5ae967f5b534c1), [`48db495`](https://github.com/generaltranslation/gt/commit/48db495f25fedfb645e3e06cc98a61d1dc7ffe05), [`c7ae5e3`](https://github.com/generaltranslation/gt/commit/c7ae5e3642265c59a83f759f8b7e644ee231fa69), [`7ef8d91`](https://github.com/generaltranslation/gt/commit/7ef8d91da3a60afded9abcb1b9d14fecfd9efc52), [`884e499`](https://github.com/generaltranslation/gt/commit/884e499aeabd6c844b92c2299b1d3951cb616980), [`48db495`](https://github.com/generaltranslation/gt/commit/48db495f25fedfb645e3e06cc98a61d1dc7ffe05), [`726168a`](https://github.com/generaltranslation/gt/commit/726168a36d149b60dccb3c84d59cda64c8413460), [`a186111`](https://github.com/generaltranslation/gt/commit/a186111888bbbfae113dce5959cb58667ea592dd), [`984147d`](https://github.com/generaltranslation/gt/commit/984147dae92df972946e24afed690790ae4fe9df), [`63851ee`](https://github.com/generaltranslation/gt/commit/63851eef55282dbd05fca6987a51b122e2bd5995), [`2eadfe1`](https://github.com/generaltranslation/gt/commit/2eadfe1a5093159fb64cf1eaf599c17e2b74208e), [`84d0104`](https://github.com/generaltranslation/gt/commit/84d01049dfc755b2644f61c8e2dfcca88eb20eeb), [`550e8ca`](https://github.com/generaltranslation/gt/commit/550e8caf7e83ee81103a229f8f2992193866b7bd), [`2a5fe85`](https://github.com/generaltranslation/gt/commit/2a5fe85e9f9ff5593d3e8495f157b83b83794615), [`7d841de`](https://github.com/generaltranslation/gt/commit/7d841de0fa7887c536ebcabad1142316aa35a0e7), [`b7fdac5`](https://github.com/generaltranslation/gt/commit/b7fdac5ee8163e42a6d0f8c1cfabca3953345281), [`67eeb1d`](https://github.com/generaltranslation/gt/commit/67eeb1d720d272e5b138d1c45f815ce24f8e1f45), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279), [`5cb51b4`](https://github.com/generaltranslation/gt/commit/5cb51b453238dae971e85b5437ab63902fffddf6), [`c0f8d3d`](https://github.com/generaltranslation/gt/commit/c0f8d3db3f41915ab1cf677537fe2776f9cbaf84), [`b078069`](https://github.com/generaltranslation/gt/commit/b0780694a444ac3c8a08b91ad7753758c3e79e05), [`a191c9a`](https://github.com/generaltranslation/gt/commit/a191c9a9793f4f402b23bc3be4920af8c734f6d1), [`ada6894`](https://github.com/generaltranslation/gt/commit/ada6894744c2c8b32bb2866bc2cf80aaca035626), [`886232a`](https://github.com/generaltranslation/gt/commit/886232a680c8d384ff4c293743080e3c31c996aa), [`fe4122c`](https://github.com/generaltranslation/gt/commit/fe4122c428c7e279ba5efd3e27b1cc0d521693ca), [`b6ff9c3`](https://github.com/generaltranslation/gt/commit/b6ff9c341902333f14652b3964e7af42e3b21d93), [`124bbf0`](https://github.com/generaltranslation/gt/commit/124bbf0261fdf7213f56137439de6339deb4634f), [`5b1c74c`](https://github.com/generaltranslation/gt/commit/5b1c74c5234b2284c61ceac97cf4b1e75a1bf279), [`a43f5a2`](https://github.com/generaltranslation/gt/commit/a43f5a2f195a9f5b16ec450b2979d22cfccc8b67), [`7d841de`](https://github.com/generaltranslation/gt/commit/7d841de0fa7887c536ebcabad1142316aa35a0e7), [`85454c2`](https://github.com/generaltranslation/gt/commit/85454c2fdd6cf64da718bbd0a340df729410dc23), [`464490d`](https://github.com/generaltranslation/gt/commit/464490d52bf7d7e0160e750928efded964656dde), [`2d7f9bd`](https://github.com/generaltranslation/gt/commit/2d7f9bdc46cf5a995ce1bdfb49dcffa5f231c38f), [`e29f6f9`](https://github.com/generaltranslation/gt/commit/e29f6f991145fb02691ecdd98514844f131e212c), [`0604209`](https://github.com/generaltranslation/gt/commit/0604209bed808215a4f2489bd05af0e1973f69d8), [`20222d5`](https://github.com/generaltranslation/gt/commit/20222d5ca9e6f5a196fa17a1cdd9cb1e5264d808), [`1a8e58d`](https://github.com/generaltranslation/gt/commit/1a8e58d5dbbe130294ef9f3facfe06748fd0b68e), [`297c199`](https://github.com/generaltranslation/gt/commit/297c1992d1d9af20d9ea1cd63e1c8fa2bdff2855), [`d933cfb`](https://github.com/generaltranslation/gt/commit/d933cfb58cdd949f6cee0ac7f47317b627610209), [`1754055`](https://github.com/generaltranslation/gt/commit/17540550bcc88a0c8fd563085ca35350da8728c0), [`cf23e00`](https://github.com/generaltranslation/gt/commit/cf23e0084160dbe3a98f0f7dc91b0224b8a5dc08), [`27c26cd`](https://github.com/generaltranslation/gt/commit/27c26cd0a5952b69446d5dd6c9cdb5dbc5a81e2b)]:
  - @generaltranslation/api@12.0.0
  - @generaltranslation/format@12.0.0
  - @generaltranslation/icu@12.0.0

## 12.0.0-samsara.23

### Patch Changes

- Updated dependencies [268d9d4]
  - @generaltranslation/api@12.0.0-samsara.23
  - @generaltranslation/format@12.0.0-samsara.23
  - @generaltranslation/icu@12.0.0-samsara.23

## 12.0.0-samsara.22

### Patch Changes

- 20222d5: Clarify parameter, option and component prop descriptions and defaults in IntelliSense and the v12 SDK reference. Runtime behavior is unchanged.
- Updated dependencies [20222d5]
  - @generaltranslation/api@12.0.0-samsara.22
  - @generaltranslation/format@12.0.0-samsara.22
  - @generaltranslation/icu@12.0.0-samsara.22

## 12.0.0-samsara.21

### Patch Changes

- Updated dependencies [297c199]
  - @generaltranslation/icu@12.0.0-samsara.21
  - @generaltranslation/format@12.0.0-samsara.21
  - @generaltranslation/api@12.0.0-samsara.21

## 12.0.0-samsara.20

### Patch Changes

- Updated dependencies [124bbf0]
  - @generaltranslation/api@12.0.0-samsara.20
  - @generaltranslation/format@12.0.0-samsara.20
  - @generaltranslation/icu@12.0.0-samsara.20

## 12.0.0-samsara.19

### Patch Changes

- be8f9b0: React production clients read translation snapshots instead of creating a runtime translation cache and store. The browser loads a locale on demand, shares pending loads and picks up translations that arrive in chunks. Servers, React Native and dictionary integrations still use the cache. No new app configuration is required.

  The ICU, format, core and i18n packages preserve module boundaries in their ESM builds so bundlers can leave out the parser and runtime translation code that an app does not use.

  For callers of `InternalGTProvider`, replace `translations={{}} i18nStore={sourceOnlyI18nStore}` with `translations={null}` and remove the `sourceOnlyI18nStore` import from `@generaltranslation/react-core/pure`. On the public `GTProvider`, omit `translations` and pass a `fallback` as before.

  For callers of `gt-i18n/internal`:

  - Replace `await config.getTranslationRuntime()` with `new GTRuntime(getTranslationRuntimeParams(config))`. Import `GTRuntime` from `generaltranslation/runtime` and `getTranslationRuntimeParams` from `gt-i18n/internal`.
  - Replace `config.isDevHotReloadEnabled()` with `isDevHotReloadEnabled(config)` and `cache.getVersionId()` with `config.getVersionId()`.
  - Pass `lookupTranslation` to `createGT` and `createMessages`. Use `lookupCachedTranslation` for the previous cache behavior.

- d666481: Browser bundles that import only `msg` from `gt-react` can drop the locale selector, browser setup and an unused regular expression for derived variables.
- Updated dependencies [be8f9b0]
  - @generaltranslation/format@12.0.0-samsara.19
  - @generaltranslation/icu@12.0.0-samsara.19
  - @generaltranslation/api@12.0.0-samsara.19

## 12.0.0-samsara.18

### Patch Changes

- 8525f79: Add `PDF` to the SDK’s `FileFormat`. The client preserves base64-encoded PDF bytes on upload and download, and the CLI maps the API’s `PDF` format to `.pdf`. This does not add PDF to the file types you can configure in `gt.config.json`.
- Updated dependencies [8525f79]
  - @generaltranslation/api@12.0.0-samsara.18
  - @generaltranslation/format@12.0.0-samsara.18
  - @generaltranslation/icu@12.0.0-samsara.18

## 12.0.0-samsara.17

### Major Changes

- 03cd970: **Breaking:** the API client is regenerated with `@hey-api/openapi-ts` 0.99.

  - Permission enum keys no longer contain colons. For example, `ProjectApiKeyPermission['PROJECT:WRITE']` is now `ProjectApiKeyPermission.PROJECT_WRITE`, and `OrgApiKeyPermission` changes the same way. The string values are unchanged.
  - Without `throwOnError`, a successful response whose body can't be decoded now resolves to `{ error }` instead of rejecting.
  - Request `Options` take an optional third type parameter for the response type.

  To migrate, replace bracket access on permission enums with the underscore keys.

- 568b308: **Breaking:** the SDK functions of `@generaltranslation/api` (also exported from `generaltranslation/api`) run on a small client written for this API, not on the fetch client that `@hey-api/openapi-ts` generates. `createApiClient()` returns it. Calling an SDK function with it is unchanged: `listProjects({ client })`, the `{ data, error, response }` result and `throwOnError` work as before. What the old client had beyond that is gone:

  - `client.sse`, `client.interceptors`, `client.getConfig()`, `client.setConfig()`, `client.buildUrl()`, and the `connect`, `head`, `options` and `trace` methods. For a method without a helper, call `client.request({ method: 'HEAD', url })`. In place of an interceptor, wrap the `fetch` you pass to `createApiClient({ fetch })`.
  - A client-wide `throwOnError`. Pass `throwOnError: true` to the call.
  - The per-call `baseUrl`, `fetch` and `auth` options, which are now ignored: a call uses its client's. For another API URL, transport or key, create a second client with `createApiClient()`; for one call's credentials, pass the `Authorization` header in `headers`.
  - The request options `bodySerializer`, `querySerializer`, `responseStyle`, `responseTransformer`, `requestValidator`, `responseValidator`, `security`, and the `RequestInit` fields other than `signal`. A body that is a string or bytes is sent as it is, so `bodySerializer: () => body` becomes `body`. Any other value is sent as JSON, a `Blob` or a stream included: pass `await blob.arrayBuffer()`.
  - `parseAs`. A call returns the decoded JSON body. For the response as it arrived, body unread whatever its status, call `client.send({ method, url, headers, body })`; it replaces `parseAs: 'stream'`, which read the body of a failed response.
  - With `throwOnError: true`, a successful response whose body is not JSON throws an `ApiError` with the response's status. It threw the `SyntaxError`.

  `generaltranslation/runtime` sends its translation requests through the same client without the retry code, so the bundles that translate at run time (`gt-i18n`, `gt-react`, `gt-next`, `gt-node` and the other frameworks) no longer contain the generated client or its server-sent-events code.

- 0a1d1aa: The published OpenAPI specification now holds only the public API: internal operations and the `UserBearerAuth` and `GoogleIdentityToken` security schemes are left out.

  - `@generaltranslation/api/spec/openapi.json` is now the public specification. The SDK is still generated from the full contract, so its functions are unchanged. The file on disk moved to `spec/openapi.public.json`: a tool that takes a filename and was given `node_modules/@generaltranslation/api/spec/openapi.json` should be given `require.resolve('@generaltranslation/api/spec/openapi.json')` instead.
  - `generaltranslation/api/openapi.json` is now the public specification.
  - `gt api --list` and `gt api --spec` show only public operations, so `gt api --spec createOrgApiKey` now reports that no operation matches. A raw request such as `gt api /v2/orgs/<orgId>/api-keys --method POST` still works; internal endpoints are only gone from `--list`, `--spec` and the exported JSON.

- b6ff9c3: **Breaking:** the library has no default locale any more. `defaultDefaultLocale` is removed from `@generaltranslation/format/internal`, and nothing falls back to English.

  `generaltranslation`:

  - A formatting helper that is given no locale formats in the host's, as the `Intl` formatters do and as it already did for the time zone: `formatNum()`, `formatCurrency()`, `formatDateTime()`, `formatList()`, `formatListToParts()`, `formatRelativeTime()`, `formatRelativeTimeFromDate()`, `formatCutoff()`, `formatIcu()`, `formatMessageTree()` and `getPluralForm()`. A `GTIntl` created without `defaultLocale` has the host's too.
  - `translate()` and `translateMany()` throw `Cannot translate without a source locale` when neither `sourceLocale` nor the instance's `localeConfig.defaultLocale` names one. They used to send `en`.

  `@generaltranslation/format`:

  - `getLocaleName(locale)` and `getLocaleProperties(locale)` without a display locale name the locale in itself: `getLocaleName('fr-FR')` is `français (France)`, where it was `French (France)`. Pass the display locale for another: `getLocaleName('fr-FR', 'en')`.
  - When the runtime has display names in none of the locales asked for, each name is its own code: `getLocaleProperties('la-VA')` has the region name `VA` and the script name `Latn`. `Intl.DisplayNames` would pick the language of the host there, which differs between a server and a browser.
  - `getRegionProperties(region, defaultLocale)` requires the locale to name the region in.
  - English is no longer a last resort behind the display locale that is given.
  - `CutoffFormat` without a locale uses the terminators of no language (`und`).

  The `gt` CLI keeps naming locales in English in its prompts and in the `{localeName}` placeholders of file transforms, now as an explicit choice (`LOCALE_NAME_LANGUAGE`).

- 5854cdd: **Breaking:** translation can no longer be turned off at runtime. The condition store keeps only the locale, and content always renders in it. To show the source text, render the default locale.

  - `enableI18n` in `gt.config.json` and in `withGTConfig()` from `gt-next`: removed. Delete it; translation is always on. It is gone from `GTConfig` and `GTConfigSchema` in `generaltranslation`, from the hosted schema at https://assets.gtx.dev/config-schema.json, and from the `config-schema.json` of `gt-next`, `gt-react`, `gt-react-native`, `gt-tanstack-start`, `gt-node`, `gt-vue` and `gt-svelte`, so an editor that validates `gt.config.json` against its `$schema` reports it as an unknown key, and `withGTConfig({ enableI18n })` is a type error. Loading a `gt.config.json` that still has it does not fail: the CLI, `gt-next` and the other loaders accept unknown keys and ignore this one.
  - `useEnableI18n()` and `useSetEnableI18n()` from `gt-react`, `gt-react-native`, `gt-tanstack-start` and `@generaltranslation/react-core/hooks`: removed.
  - `getEnableI18n()` from `gt-tanstack-start`: removed.
  - `setEnableI18n()` from `gt-i18n/internal`: removed. `onLocaleChange()` listeners are no longer told when translation is turned on or off. They still hear each locale change, and once when the starting locale's translations arrive after the store started in source text.
  - `enableI18n` prop of `<GTProvider>`: removed. `<GTProvider enableI18n={false}>` becomes `<GTProvider locale={defaultLocale}>`, which renders source text unless the provider is given `translations` with entries for the default locale; leave those out to guarantee source text.
  - `enableI18n` and `_getEnableI18n` options of `initializeGTSPA()` from `gt-react/spa` and of `createOrUpdateBrowserConditionStore()` from `gt-react`: removed. Delete them. A `_reload` callback now receives `{ locale }`, without `enableI18n`.
  - `enableI18nCookieName` option of `initializeGT()` from `gt-react` and `gt-react-native`, of `initializeGTSPA()` from `gt-react/spa`, of `ReactI18nConfig`, and of the `gt-tanstack-start` plugin: removed. `ReactI18nConfig.getEnableI18nCookieName()` is removed too.
  - `headersAndCookies.enableI18nCookieName` option of `withGTConfig()` from `gt-next`: removed.
  - `defaultEnableI18nCookieName` from `gt-i18n/internal/cookies`: removed. The `generaltranslation.enable-i18n` cookie is no longer read or written, and the chunk translations startup script of `@generaltranslation/compiler` no longer reads it.
  - `withGTServerSideProps()` from `gt-next` no longer returns an `enableI18n` prop.
  - `gt-i18n/internal`: `getGT({ locale, enableI18n })` → `getGT({ locale })`, and the same for `getMessages()`, `loadCreateGTParams()`, `createTx()` and `getTranslationsInternal()` from `gt-i18n/internal/compat`. `getEnableI18n` is removed from `CreateGTParams`, `renderCachedMessage()` no longer takes `enabled`, and condition stores no longer have `getEnableI18n()` or `setEnableI18n()`, nor take `enableI18n`.
  - `@generaltranslation/react-core`: `enableI18n` and `setEnableI18n` props of `InternalGTProvider` and the `enableI18n` prop of `SelfLoadingGTProvider`: removed. The RSC `T` and `Tx` and the `Resolved…Props` types no longer take `_enableI18n`. `getFormatLocales({ locale, enableI18n })` from `@generaltranslation/react-core/pure` → `getFormatLocales(locale)`.
  - gt-node's internal `AsyncConditionStore` no longer has `getEnableI18n()` or `setEnableI18n()`.
  - `@generaltranslation/react-core-linter`: `translation-function-placement` no longer checks `getEnableI18n()`.

- 9c0ad37: **Breaking:** a config has to name its `defaultLocale`. GT no longer assumes that source text is written in English when the config says nothing.

  - `initializeGT()` of every package, `initializeGTSPA()`, `createGT()` of `gt-vue` and `gtPlugin()` of `gt-sanity` throw an error that says so when the config has no `defaultLocale`. Their types require it, and so does the `GTConfig` type and the schema of `gt.config.json`.
  - `withGTConfig()` of `gt-next` takes it from its options or from `gt.config.json`, and fails the build when neither names it. A module that imports `gt-next` outside a build that went through `withGTConfig()`, as a unit test does, is no longer set up with English: what needs a locale there says that GT is not initialized.
  - `mSource()` formats in the config's default locale, so it needs GT set up first. A message can still be written with `msg()` before that.
  - The `/testing` entries of `gt-react` and `gt-react-native` no longer set themselves up when they are imported. Call their `initializeGT({ defaultLocale })` once, in the setup file of the tests.
  - The Babel plugin of `gt-react-native` adds no `Intl` polyfill when it finds no locale to add the data of. It used to add them with the data of English.
  - `gtPlugin()` of `gt-sanity` requires `sourceLocale` or `defaultLocale` in its type too.
  - A config file that lacks a required key is reported as `key: Required, but missing`.

  To migrate, add `"defaultLocale"`, the locale your source text is written in, to `gt.config.json` or to the config you pass in.

- d933cfb: Every General Translation package now releases under one shared version number, starting at 12.0.0. A package whose number jumps, such as `gt` from 3 to 12, has no extra changes because of the jump.

### Patch Changes

- 8de189a: Sync the SDK with the current GT API contract, so it matches the published OpenAPI specification.

  - `FileFormat` gains `GIF`, `MP3` and `WEBM`. `isBinaryFileFormat()` is true for them, and the CLI writes them as `.gif`, `.mp3` and `.webm`. They are not file types that `gt.config.json` translates.
  - The config schema's `transformationFormat` now lists only the formats that a supported file type can be written as. It no longer offers `GTJSON`, `SVG` and `MP4`, which the CLI rejected for every file type.
  - Each translation in a file status response has `reviews`, its review tasks; a translation found by a file query has it too.
  - Adds the internal Webflow panel operations. Their 401 and 404 error types carry the `linked`, `linkUrl` and `connected` fields those responses send.

- 67eeb1d: Fixes found by checking every array and record lookup (`noUncheckedIndexedAccess`):

  - `@generaltranslation/icu`: a message tree over a fractional `maxNodes` reports the branch that exceeded it; its error path held `undefined`.
  - `@generaltranslation/compiler`: a `<T>` helper call with no arguments reports "Missing parameters" where it threw a `TypeError`, and a source map with segments past the end of the code no longer gets `NaN` columns.
  - `generaltranslation`: when the API returns fewer file results than requested, the error says so.
  - `gt`: a `files` pattern with a brace group or an extglob beside `[locale]`, such as `docs/{api,reference}/[locale]/*.md`, keeps each section's own path; it replaced the section name with the locale too, so two sections could write to one file. A `[locale]` in a file name followed by a wildcard, such as `[locale]-*.md`, keeps the rest of the name; it kept only the last part, so `en-start-guide.md` and `en-setup-guide.md` both wrote to `fr-guide.md`. Source and translated path lists of different lengths, and a Mintlify reference with an empty JSON pointer, no longer crash or write under a key named `undefined`. `gt project status` reports a missing job as an error message.
  - `gt-react`: an entry in the `localStorage` translation cache that is not an object with a numeric `exp` counts as expired.

- 03cd970: Update runtime dependencies within the Node versions each package already supports: `@noble/hashes` 2.4, `open` 11, `openid-client` 6.9, Babel 7.29.16, `web-tree-sitter` 0.27, `magic-string` 1.4.5, the `mdast-util-*` packages, and `parse5` 8.
- a8cafdf: **Breaking:** the build tools follow `t`, `m` and `initializeGTSPA()` to `gt-react/spa`.

  - `experimentalSplitTranslations` finds the `initializeGTSPA` that starts the app in an import from `gt-react/spa`, and no longer in one from `gt-react`.
  - The compiler precomputes a `t` imported from `gt-react/spa`, and the CLI extracts it.
  - `gt init` writes `import { initializeGTSPA } from 'gt-react/spa'` into a Vite app's entry.

  To migrate, import the three from `gt-react/spa`.

- 1754055: From `main` (gt 2.28.7): add PNG, JPEG, WebP, TIFF, BMP, AVIF and HEIC images as supported file types, uploaded as bytes and translated by the image translation agent. `FileFormat` gains `WEBP`, `TIFF`, `BMP`, `AVIF` and `HEIC` (#3129).
- Updated dependencies [03cd970]
- Updated dependencies [568b308]
- Updated dependencies [0a1d1aa]
- Updated dependencies [8de189a]
- Updated dependencies [57f0acb]
- Updated dependencies [95bec0c]
- Updated dependencies [67eeb1d]
- Updated dependencies [b6ff9c3]
- Updated dependencies [d933cfb]
- Updated dependencies [1754055]
  - @generaltranslation/api@12.0.0-samsara.17
  - @generaltranslation/format@12.0.0-samsara.17
  - @generaltranslation/icu@12.0.0-samsara.17

## 10.0.0-samsara.14

### Patch Changes

- 8954422: The bundler plugin reads less of an app that it has nothing to do in.
  - A file that names no GT package is no longer parsed. Every pass starts from an import of one, so such a file had nothing for them. A file whose import names its package through an escape, as in `'gt\x2dreact'`, is still parsed.
  - A file that imports no `<T>`, only helpers such as `useGT` or `msg`, components such as `<Var>`, or types, skips the passes that compile `<T>` and the copy of the file they read.

  What the plugin writes is unchanged. With `enableAutoJsxInjection`, every file is still read in full, since its JSX is translated without an import.

## 10.0.0-samsara.13

### Patch Changes

- Updated dependencies [12b611f]
  - @generaltranslation/icu@1.0.0-samsara.11
  - @generaltranslation/format@1.0.0-samsara.13

## 10.0.0-samsara.12

### Major Changes

- 8f82244: `overwriteTranslations()` takes `TranslationOverwrite` entries: `{ localContent, diff }` → `{ content }`, the translation's full text. `upsertAssets()` takes `AssetUpload` entries. Both send content too large for one 4MB request by reference, through `createFileUploads` and `createAssetUploads`, and overwrites are split so no request names more than 150MB of uploads. A call's `timeout` also bounds each upload the call makes, for these and for `uploadSourceFiles()` and `uploadTranslations()`.
- fa6bee9: `GTRuntime` and project-scoped `GeneralTranslation` instances no longer expose the credentials they were created with:
  - `runtime.apiKey` and `runtime.userTokenProvider` are removed. Keep the value you pass to the constructor: `const runtime = new GTRuntime({ apiKey, projectId }); runtime.apiKey` → `apiKey`.

- a43f5a2: `CustomMapping` is read-only, and `LocaleConfig.customMapping` is a `CustomMapping`, so the frozen mapping a `GTIntl` keeps type-checks where a `CustomMapping` is expected.

  **Breaking:** code that writes to a value typed `CustomMapping` no longer compiles. That includes what `useCustomMapping()` returns. Build the mapping first, or copy one to change it:

  ```diff
  - const mapping: CustomMapping = {};
  - mapping.portal_fr = { code: 'fr' };
  + const mapping: CustomMapping = { portal_fr: { code: 'fr' } };

  - const mapping = useCustomMapping();
  - mapping.fr = 'French';
  + const mapping = { ...useCustomMapping(), fr: 'French' };
  ```

- 90042b1: `formatCurrency()` and `GTIntl.formatCurrency()` format in the currency they are given, whatever the options say. `formatCurrency(5, 'EUR', { locales: 'en-US', currency: 'USD' })` returned `$5.00` and `{ style: 'percent' }` returned `500%`; both now return `€5.00`. In gt-react and gt-svelte, `<Currency>` with `options={{ style: 'percent' }}` renders money again.

  **Breaking:** the option types no longer accept `currency` or `style`. An options literal that passes either stops compiling, even `{ style: 'currency' }`. A saved options object that holds them can still compile, and both are ignored when it is formatted, so check those too. Remove `style`, and pass the currency as the second argument:

  ```diff
  - formatCurrency(5, 'EUR', { locales: 'en-US', style: 'currency', currency: 'USD' })
  + formatCurrency(5, 'USD', { locales: 'en-US' })
  ```

- fe4122c: **Breaking:** `generaltranslation` and `@generaltranslation/format` no longer format ICU strings. `formatMessage` is removed from both, as a function and as a method of `GTIntl`, with the `FormatVariables` type. They format values and message trees; an ICU string is formatted by `formatIcu` from `@generaltranslation/icu/parser`, which an app that calls it adds to its own dependencies.

  `GTIntl.formatMessage()` also kept the ICU string parser, about 21 kB minified, in the bundle of every app built on gt-react, gt-next, gt-react-native or gt-tanstack-start, through the configuration that extends `GTIntl`. A bundle that tree-shakes no longer holds the parser unless the app uses the dictionary API under `/compat` or imports the parser itself.
  - `formatMessage(icu, { locales, variables })` → `formatIcu(icu, locales, variables, { timeZone })` from `@generaltranslation/icu/parser`. It takes every argument: `locales`, the values, which may be `{}`, and the time zone of the ICU string's dates and times, such as `Intl.DateTimeFormat().resolvedOptions().timeZone` for the host's.
  - `intl.formatMessage(icu, { variables })` on a `GTIntl` → `formatIcu(icu, intl.resolveCanonicalLocale(intl.locale || intl.defaultLocale), variables, { timeZone: intl.timeZone })`, which formats in the instance's locale and time zone as the method did.
  - With `dataFormat: 'STRING'`, `formatMessage` returned the text as it was. A string that is not ICU needs no formatting, so do not call it.
  - The `FormatVariables` type has no replacement: `formatIcu` types its own values.

  **If you used a `samsara` prerelease,** this is `formatIcu` and `GTIntl.formatIcu()` from `generaltranslation` and `@generaltranslation/format`, and the `FormatValues` type: the same replacements apply, with `values` where these lines say `variables`.

- b05e6d7: **Breaking:** the `number()` helper is now `num()`, the name of the `<Num>` component. It takes the same arguments and builds the same message, so hashes and translations do not change.

  ```ts
  // Before
  import { number } from 'gt-react';
  t`Total: ${number({ price }, { style: 'currency', currency: 'USD' })}`;

  // After
  import { num } from 'gt-react';
  t`Total: ${num({ price }, { style: 'currency', currency: 'USD' })}`;
  ```

  `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next`, `gt-tanstack-start` and `gt-node` export it under the new name, and `number` is no longer exported. `gt` and the compiler recognize `num`, and `GTMessageHelperName` from `generaltranslation/internal` lists it in place of `number`. The ICU keyword in a message string and the `number` node of a message tree keep their name.

- 5b1c74c: **Breaking:** the `selectordinal()` helper is now `ordinal()`, the name of the `<Ordinal>` component. It takes the same arguments and builds the same message, so hashes and translations do not change.

  ```ts
  // Before
  import { selectordinal } from 'gt-react';
  t`You finished ${selectordinal(
    { place },
    {
      one: part`${n}st`,
      two: part`${n}nd`,
      few: part`${n}rd`,
      other: part`${n}th`,
    }
  )}!`;

  // After
  import { ordinal } from 'gt-react';
  t`You finished ${ordinal(
    { place },
    {
      one: part`${n}st`,
      two: part`${n}nd`,
      few: part`${n}rd`,
      other: part`${n}th`,
    }
  )}!`;
  ```

  `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next`, `gt-tanstack-start` and `gt-node` export it under the new name, and `selectordinal` is no longer exported. `gt`, the compiler and the `static-branch` lint rule recognize `ordinal`, and `GTMessageHelperName` from `generaltranslation/internal` lists it in place of `selectordinal`. The ICU keyword in a message string and the `selectordinal` node of a message tree keep their name. The error for a plural count outside a branch now says "a cardinal or ordinal plural branch", which names no helper.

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

- 5b1c74c: `Transformation`, `TransformationPrefix`, `VariableTransformationSuffix` and `InjectionType` are removed, with no replacement. They described the internal `_gtt` marker of the React components, which `@generaltranslation/react-core` now owns as a typed object: `Plural._gtt` is `{ kind: 'plural' }`, where it was the string `'plural'`.

### Minor Changes

- 5b1c74c: `<Ordinal>` is `<Plural>` for ordinals such as 1st, 2nd and 3rd: it picks among the locale's ordinal categories, where `<Plural>` picks among its plural categories.

  ```jsx
  <Ordinal
    n={place}
    one={
      <>
        <Num>{place}</Num>st
      </>
    }
    two={
      <>
        <Num>{place}</Num>nd
      </>
    }
    few={
      <>
        <Num>{place}</Num>rd
      </>
    }
  >
    <Num>{place}</Num>th
  </Ordinal>
  ```

  In English this renders 1st, 2nd, 3rd, 4th, 11th, 21st and so on. Everything else is as in `<Plural>`: the category branches `zero`, `one`, `two`, `few` and `many`, exact branches such as `_1`, the children as the fallback, `<N />` for its count in React, and the same errors and warnings. A translation picks among its own branches with the target locale's ordinal rules: French has `one` and the fallback, and Welsh has all six categories.

  `gt-react`, `gt-react-native`, `gt-next` and `gt-tanstack-start` export it wherever they export `<Plural>`. `gt-vue` and `gt-svelte` have the same component: `<Ordinal :n="place" one="1st" two="2nd">nth</Ordinal>` in Vue, and `<Ordinal {n} one="first" two="second">later</Ordinal>` in Svelte, with slots and snippets for the branches as in `<Plural>`.

  `gt`, the compiler, the gt-next SWC plugin and the Vue and Svelte extractors read `<Ordinal>` as they read `<Plural>`: an `other` prop, slot or snippet and a spread attribute in translated content are errors. The `static-jsx` lint rule checks its branches as it checks those of `<Plural>`.

  Stored content marks an ordinal plural with `t: 'o'` in an element's GT data, beside `'p'` for a plural and `'s'` for a select, so `GTProp['t']` from `@generaltranslation/format` is now `'s' | 'p' | 'o'`. An `<Ordinal>` hashes differently from a `<Plural>` with the same branches.

- 85454c2: `<Plural>` and `<Ordinal>` in gt-react and gt-svelte select by the code of a `customMapping` alias. An alias that `Intl` cannot read, like `portal_fr` for `fr`, threw a `RangeError`, and one it can read, like `pirate`, selected by the rules of the host's locale.

  `GTIntl` gains `getPluralRules()`, the plural rules of its target locale, and the `GTIntl` of `generaltranslation` gains `getPluralForm(n, forms)`, which picks a branch by them. Both read a locale alias as its code, like the formatters.

### Patch Changes

- da7213c: `formatMessageTree()` in `generaltranslation/internal` takes one options object, like `GTIntl.formatMessageTree()` and the other standalone formatters: `formatMessageTree(tree, { locales, values, formats })`. It took the locales and the values as separate arguments.
- fcf06f1: Keep every request within the API's limits. Every batched call splits its requests at the 4MB body limit as well as by item count. `uploadSourceFiles()` and `uploadTranslations()` send content by reference only when no request holds it inline, and split their requests so none names more than 150MB of uploaded bytes. A source whose translations exceed that goes with each part of them; a source and one translation that together pass 150MB still go in one request. `uploadTranslations()` throws an `ApiError` with `invalid_request`, before sending anything, when a file and locale are named twice in one call.
- e43db74: `GeneralTranslation`, `GTRuntime`, `project(id)` and `org(id)` no longer check that an ID is a string, which the types already require. An empty or blank ID still throws the same error. Other values from untyped code are no longer rejected with it: a number or `null` throws a `TypeError` instead.
- 3a8cb11: The error for an empty target locale no longer names the method called. `translate()` and `translateMany()` both throw "Cannot translate without a target locale".
- da7213c: `GTIntl.formatMessageTree()` returns a `string` when every value is plain: a string, number, bigint, boolean, `Date`, `null` or `undefined`. It returned `unknown`, and still does for rich values and tag formatters. `formatMessageTree()` in `generaltranslation/internal` does the same.
- a43f5a2: The CLDR plural categories are listed once, in `@generaltranslation/icu`; `generaltranslation` derives `PluralType` from that list. `@generaltranslation/format/internal` no longer exports `getCachedPluralRules`; `generaltranslation` reads plural rules from icu's shared Intl cache.
- Updated dependencies [8f82244]
- Updated dependencies [fcf06f1]
- Updated dependencies [a43f5a2]
- Updated dependencies [a43f5a2]
- Updated dependencies [90042b1]
- Updated dependencies [da7213c]
- Updated dependencies [90042b1]
- Updated dependencies [f7b407b]
- Updated dependencies [25de010]
- Updated dependencies [5b1c74c]
- Updated dependencies [fe4122c]
- Updated dependencies [5b1c74c]
- Updated dependencies [a43f5a2]
- Updated dependencies [85454c2]
- Updated dependencies [464490d]
- Updated dependencies [1a8e58d]
  - @generaltranslation/api@0.7.0-samsara.4
  - @generaltranslation/format@1.0.0-samsara.12
  - @generaltranslation/icu@1.0.0-samsara.10

## 10.0.0-samsara.11

### Major Changes

- c8e2b0b: **Breaking:** the tagged-template API is now the message API of the main entries, and the string functions it replaces are removed. `t`, `msg`, `tx`, and the functions that `useGT()`, `getGT()`, `useMessages()` and `getMessages()` return no longer take an ICU string. `<T>` and the other components, the dictionary API under `/compat`, gt-svelte and gt-vue are unchanged.

  ```diff
    const t = useGT(); // or await getGT(), or the t that gt-react exports
  - t('Hello, {name}!', { name });
  + t`Hello, ${{ name }}!`;
  - t('Save', { $context: 'button', $maxChars: 10 });
  + t({ context: 'button', maxChars: 10 })`Save`;
  - t('{count, plural, one {# item} other {# items}}', { count });
  + t`${plural({ count }, { one: part`${n} item`, other: part`${n} items` })}`;

  - const greeting = msg('Hello, {name}!', { name });
  + const greeting = msg`Hello, ${{ name }}!`;
    m(greeting); // m from useMessages() or getMessages()

  - await tx('Hello, {name}!', { name, $context: 'greeting' });
  + await tx({ context: 'greeting' })`Hello, ${{ name }}!`;
  - await tx(userText);
  + await tx`${dyn(userText)}`;
  ```

  A tagged template is stored as a message tree, not as an ICU string, and its hash is not the hash of the string it replaces, so every migrated message is translated again. That includes `msg('Save')`, which reads the same as before. Run `gt translate` after migrating.

  **The functions that keep their name**, on `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next`, `gt-next/server`, `gt-tanstack-start` and `gt-node`, wherever each was exported:
  - `t` and the function from `useGT()` or `getGT()`: `t('Hello, {name}!', { name })` → `` t`Hello, ${{ name }}!` ``. Template text is literal, so `{`, `#` and `'` need no escaping.
  - Options: `$context`, `$maxChars` and `$requiresReview` → `t({ context, maxChars, requiresReview })` before the template. `$id`, `$format`, `$locale` and `$_hash` have no replacement.
  - ICU `plural`, `selectordinal` and `select` arguments → `plural()`, `selectordinal()` and `select()`, with `` part`...` `` for a branch that holds values and `n` for the count. ICU number, date and time arguments → `number()`, `date()` and `time()`. The main entries now export these helpers.
  - `useGT(messages)`, `useMessages(messages)` and `getGT(messages)` → `useGT()`, `useMessages()` and `getGT()`: they take no argument.
  - `msg('Hello, {name}!', { name })` → `` msg`Hello, ${{ name }}!` ``, and `msg('Save', { $context: 'button' })` → `` msg({ context: 'button' })`Save` ``. `msg('Save')` still works. `msg(['Save', 'Cancel'])` → one `msg()` call for each message.
  - `m(message, options)` from `useMessages()` or `getMessages()`, and `mFallback(message, options)` → `m(message, values)` and `mFallback(message, values)`: the second argument holds values only, and a string is rendered as literal text.
  - `tx('Hello', { $context })` from `gt-next/server` or `gt-node` → `` await tx({ context })`Hello` ``. `tx(text)` for text known only at runtime → `` tx`${dyn(text)}` ``, with `dyn` from the same entry. `tx` has no `$locale` option: it translates into the request locale in gt-next, and into the `withGT()` locale in gt-node.
  - `derive` is the tagged-template helper, as in `` t`Welcome ${derive(status)}!` ``: its argument is typed as a string literal or a union of them, and it returns a placeholder, not its argument. It is the only `derive`: `generaltranslation` no longer exports one.
  - `<T context={derive(getFormality())}>` works with it: `<T>` and `<Tx>` read the placeholder as their context, and the CLI extracts one entry for each value, which it finds by following the argument through the code (a call to a function that returns string literals, a `const`, or a conditional of them). TypeScript also checks the argument against `derive`'s type, so a function annotated `: string` needs a narrower return type.
  - `derive()` must be the whole context. `<T context={'tone: ' + derive(getFormality())}>`, a template literal around `derive()`, and `derive()` in one branch of a conditional → `<T context={derive(getTone())}>`, with `getTone()` returning the full text, as in ``return `tone: ${getFormality()}` as const``. The CLI and the compiler report the old forms as errors.
  - `t` and the new `m` from `gt-react` are still exported only under the `browser` condition, for client-rendered (SPA) apps. `gt-next`, `gt-tanstack-start`, `gt-react-native` and `gt-node` export neither.

  **Removed and moved exports:**
  - `decodeMsg` and `decodeOptions` from `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next`, `gt-tanstack-start` and `gt-node`, and `gtFallback` from all of them but `gt-node`: no replacement. `msg('Save')` returns its text, and any other message from `msg` is a plain object that `m()` or `mFallback()` renders.
  - `declareVar` and `decodeVars` from the same entries and from `generaltranslation`: no replacement. A value in a tagged template is `${value}` or `${{ name }}`, and a `derive()` context has no values: every context is a string the CLI can read.
  - `derive` from `generaltranslation` → `derive` from `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next`, `gt-tanstack-start` or `gt-node`, in a tagged template or as a `<T>` context.
  - The type `StringFormat` from `gt-next` → import it from `generaltranslation`.
  - Types `GTTranslationOptions` and `RuntimeTranslationOptions` from `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next` and `gt-node` → `GTOptions`. Types `GTFunctionType` and `MFunctionType` from `gt-i18n` and `gt-node` → `GT` and `M`.
  - `gt-i18n` also drops the types `TemplateSyncResolutionFunction`, `SyncResolutionFunction`, `SyncResolutionFunctionWithFallback`, `RegisteredMessage` and `LookupOptionsFor`, with no replacement. `TranslationVariables` and `JsxTranslationOptions` → import them from `gt-i18n/internal`.
  - The string `msg`, `decodeOptions` and the types `GTFunctionType`, `MFunctionType`, `GTTranslationOptions`, `EncodedTranslationOptions` and `RegisterableMessages` leave the `gt-i18n` root for `gt-i18n/internal/string`, which still serves gt-svelte, gt-vue and the dictionary API.
  - `gt-i18n/internal`: `getGT()`, `getMessages()` and `tx` are the tagged ones, so `getGT()` → `getGT({ locale, enableI18n })`, and the same for `getMessages`. `getGTInternal`, `getMessagesInternal`, `txInternal`, `GtInternalRuntimeTranslateString` and `extractVariables` are removed. `interpolateMessage` → import it from `gt-i18n/internal/string`.
  - `gt-react` no longer exports `GtInternalRuntimeTranslateString`, which the compiler no longer injects.
  - `@generaltranslation/react-core`: `t` from `/pure`, and `useGT` and `useMessages` from `/hooks`, are the tagged ones. `/pure` adds `m`.
  - `generaltranslation/internal` no longer exports `extractVars` and `condenseVars`.

  **`gt` (CLI):** `gt translate`, `gt validate` and the other commands that read source extract `t`, `msg` and the functions from `useGT()` and `getGT()` as message trees when they are imported by name from a main entry. They no longer extract a string call such as `t('Hello')` or `msg('Hello, {name}!', { name })`, nor a `t` that is not imported, such as a global. A string call left in the code gets a warning that names it as one. `msg('Save')` is still extracted, as a message tree. In a `<T>` context, the CLI no longer reads `declareVar()`, and it reports a `derive()` it cannot resolve as an error: it used to upload the source text of the expression as the context. The CLI now warns when a main entry is loaded through `require()`, `import()`, a namespace import or a re-export that could carry one of these functions, since it follows only named imports. It no longer warns about `useGT()` in an async function or `getGT()` in a synchronous one. In a gt-svelte project, string calls in JavaScript and TypeScript modules are now extracted by the same rules as in `.svelte` files: an alias of `t` such as `const translate = t`, a `t` passed to a function in another file, and a literal `m('...')` call are no longer followed.

  **`@generaltranslation/compiler`:**
  - The `enableMacroTransform` and `stringTranslationMacro` options are removed, with no replacement: the compiler no longer rewrites `` t`...` `` into a string call, and no longer adds an import for a `t` that has none. Import `t` from `gt-react`.
  - It no longer hashes string calls, passes the collected messages to `useGT()` and `getGT()`, or translates strings in dev hot reload. With `compileTimeHash`, it injects `$_hash` into the tagged templates of `t`, `msg`, `useGT()` and `getGT()` imported from a main entry.
  - `autoderive` and `devHotReload` apply to JSX only: `autoderive` is a boolean and `devHotReload` is `{ jsx: true }`, in the plugin options and in `gt.config.json` (below).
  - The `context` of a `<T>` is a string literal or one `derive()` call with one argument. The argument no longer has to be a call: `derive(tone)` and `derive(formal ? 'formal' : 'casual')` are accepted.
  - gt-next's SWC plugin (`experimentalCompilerOptions.type: 'swc'`) handles `<T>` only. It leaves tagged templates as they are, and the runtime hashes them.

  **`gt.config.json`:** `files.gt.parsingFlags.autoderive` takes `true` or `false`, and `files.gt.parsingFlags.devHotReload` takes `{ "jsx": true }` or `{ "jsx": false }`. The forms that only configured string messages are removed, and a config that uses one is invalid: the CLI and gt-next stop with a message such as `files.gt.parsingFlags.devHotReload.strings: Invalid key`, and the compiler warns and builds without the file.
  - `"autoderive": { "jsx": true }` or `{ "jsx": true, "strings": true }` → `"autoderive": true`. `{ "strings": true }` alone → remove the flag.
  - `"devHotReload": { "jsx": true, "strings": true }` → `"devHotReload": { "jsx": true }`.
  - `"devHotReload": true` or `{ "strings": true }` → remove the flag. It only translated new string messages during development, which tagged templates now do at runtime without it.
  - `resolveAutoderive` from `generaltranslation/config-schema` is removed: read `parsingFlags.autoderive`, a boolean.

  **`@generaltranslation/react-core-linter`:** `static-string` now checks only `msg()`, whose argument must be a single string literal, as in `msg('Save')`. It no longer checks the string passed to the function from `useGT()` or `getGT()`, no longer validates ICU syntax, and has no autofix.

  **If you used a `samsara` prerelease,** the experimental `/unstable` entries are removed. Everything they exported is on the main entry:
  - `gt-i18n/unstable` → `gt-i18n`, and `gt-i18n/unstable/internal` → `gt-i18n/internal`, without its `tx`: build one with `createTx`.
  - `gt-react/unstable` → `gt-react`. `t` and `m` are exported only under the `browser` condition; `gt-react/unstable` also exported them to Node and worker builds.
  - `gt-react-native/unstable` → `gt-react-native`.
  - `gt-next/unstable` → `gt-next`, and `gt-next/unstable/server` → `gt-next/server`.
  - `gt-tanstack-start/unstable` → `gt-tanstack-start`.
  - `gt-node/unstable` → `gt-node`.
  - `@generaltranslation/react-core/unstable` → `t` and `m` from `@generaltranslation/react-core/pure`, and `useGT` and `useMessages` from `@generaltranslation/react-core/hooks`.
  - `generaltranslation/internal`: `isUnstableGTImportSource` → `isGTMessageImportSource`, `isUnstableGTHelperName` → `isGTMessageHelperName`, `UNSTABLE_GT_HELPER_NAMES` → `GT_MESSAGE_HELPER_NAMES`, and the type `UnstableGTHelperName` → `GTMessageHelperName`.
  - The lint rule `@generaltranslation/react-core-linter/unstable-static-branch` → `@generaltranslation/react-core-linter/static-branch`.

### Patch Changes

- 7d841de: `<N />` is the count of the `<Plural>` it is in, formatted as a number, as `#` is in ICU.

  ```tsx
  <Plural n={count} one='One file'>
    <N /> files
  </Plural>
  ```

  Use it instead of `<Num>{count}</Num>` for the count. A translation can then show the count in any branch: English `one` only covers 1, so "One file" has none, but Russian uses `one` for 21 and 31 too and renders "21 файл". `<N />` takes no props. With no `<Plural>` to give it a count, it is an error in development and renders nothing in production.

  It is stored as a variable of the new type `#`, which the runtime fills from the plural's `n` wherever a translation puts it.

- Updated dependencies [622199e]
- Updated dependencies [7d841de]
- Updated dependencies [7d841de]
  - @generaltranslation/format@1.0.0-samsara.11
  - @generaltranslation/icu@1.0.0-samsara.9

## 10.0.0-samsara.10

### Major Changes

- 2c3f4f6: Batched writes (`uploadSourceFiles`, `uploadTranslations`, `moveFiles`, `overwriteTranslations`, `publishFiles`, `upsertAssets`) return `BatchWriteResponse<Response>`, where `Response` is the API's response type, such as `UploadSourceFilesResponse` from `@generaltranslation/api`, in place of `Response` itself. Each result is a `BatchWriteResult`: succeeded as the API describes it, or failed with an `error` and a `code` that may be any API `ErrorCode`, or `undefined` when its whole request failed without one, such as after a network error. Narrow on `status` before reading `error` or `code`; after `result.status === 'failed'`, `error` is a `string`. Code that annotated these results with the generated types moves to the new ones: `UploadSourceFilesResponse` → `BatchWriteResponse<UploadSourceFilesResponse>`, and `UploadSourceFilesResponse['results'][number]` → `BatchWriteResult<UploadSourceFilesResponse['results'][number]>`, both imported from `generaltranslation`. Runtime behavior is unchanged.
- 2c3f4f6: `uploadTranslations` takes each source as a `TranslationSourceUpload`, which has no `locale`, and no longer sends one: the API looks the source file up and keeps the locale it was uploaded with. Remove `locale` from the `source` you pass. It also sends and uploads only the fields the request takes, so a source or translation passed with other fields, such as `formatMetadata`, no longer has them sent or uploaded.
- cdee423: `GTIntl` formats in one locale: the `locale` of the call, else of the instance, else the default locale. It no longer puts the default locale and `en` behind it as fallbacks.
  - A locale `Intl` has no data for formats in the host's locale, as `Intl` does on its own, where it used to format in the default locale. To keep that fallback, pass the list: `intl.formatNum(value, { locales: [locale, defaultLocale] })`. A call's `locales` reach `Intl` as they are.
  - A custom alias is still replaced by its code before it reaches `Intl`.

  Formatting a message tree through `GTIntl` is 2.4 times faster for a catalog that is mostly plain text, and 25% faster for one where every message has structure.

- 5cb51b4: **Breaking:** `<Plural>` and `<Branch>` now choose a branch the way `plural()` and `select()` do, in React, Vue and Svelte.
  - **ICU plural selection.** `<Plural>` picks an exact branch first, then the locale's plural category for `n`, then its children. `zero`, `one` and `two` are plural categories, no longer the numbers 0, 1 and 2: in English `zero` never matches, and in Japanese neither does `one`. For an exact number write `_0`, `_1` and so on, the JSX spelling of ICU's `=0`: `<Plural n={count} _0="No items" one="1 item">Many items</Plural>`. Stored content and translations use the ICU key, `=0`.
  - **No aliases.** The `singular`, `plural` and `dual` branches are removed: write `one`, the children and `two`. `PluralType` from `generaltranslation` no longer includes them.
  - **The children are the fallback, and `other` is not a prop.** The children of a `<Plural>` or a `<Branch>` are what `other` is in `plural()` and `select()`: the content for a value with no branch of its own. In Vue that is the default slot. `<Plural other="...">` no longer works, and `<Branch other="...">`, which used to match only the value `"other"`, no longer does: write the content as the children. `gt`, the compiler and the Vue and Svelte extractors report an `other` prop, slot or snippet as an error. Stored content and translations hold the children under the ICU key `other`, with the other branches. `gt` and the compiler also warn about a `<Plural>` prop that looks like an exact number but is not one, such as `_01` or `_1e3`.
  - **Stricter props.** `<Plural>` requires children, takes `n` as a `number` or a `bigint`, and no longer has a `locales` prop, so in Vue a `locales` attribute is a branch like any other. `<Branch>` requires children unless its branches cover every value of `branch`, as in `<Branch branch={isAdmin} true="Admin" false="Member" />`. `_locale` and `_enableI18n` are no longer in the prop types of `<Plural>` and `<Branch>`. `gt-react` exports the `BranchProps` type beside `PluralProps`.
  - **The translation picks the branch.** In a translated locale, the branch is chosen among the translation's branches, and the source branch of the same name fills in its variables and elements; when the source has no branch of that name, its children do. A source `_0` branch no longer renders untranslated in a locale whose translation has no `=0` branch. A translation with no branch for the value renders the source: that element in React and Vue, the whole `<T>` in Svelte.
  - **Errors.** In React, an `n` that is not a number or a bigint, and a value with no branch and no children, throw in development. In production they log an error; a non-numeric `n` renders the children, and a missing branch renders nothing. Children that are empty, such as `{null}`, are a fallback that renders nothing. A `bigint` too large to have a plural category throws a `RangeError` unless an exact branch matches it, as in `plural()`. In Svelte, a branch passed as `undefined` counts as absent, as in React.
  - **Synchronous `<Branch>` in gt-next.** In a Server Component, gt-next's `<Branch>` is now gt-react's component and no longer an async wrapper around it: choosing a branch never needed the request's locale.

  A `<T>` with a `<Plural>` or a `<Branch>` has new source content, so its hash changes and it is translated again: the children are stored as the `other` branch, and the elements and unnamed variables after them are numbered from the component, not from its children. `gt`, the compiler, the gt-next SWC plugin and the Vue and Svelte extractors all read the new props, so update them together with the runtime packages.

  The `static-jsx` lint rule's fix writes `{x && "Active"}` as `<Branch branch={!!x} true="Active">{null}</Branch>`, since a `false` value needs a fallback, and a `null` alternative of a ternary the same way. A string that JSX text would not read back as written, such as `"&amp;"` or `"a < b"`, is written in braces.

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

### Minor Changes

- b078069: The variable components `<Num>`, `<Currency>`, `<DateTime>` and `<RelativeTime>` take the same values and format the same way as `number()`, `date()` and `time()` in a `` t`…` `` message. In gt-vue and gt-svelte the value is the `value` prop where gt-react takes children.
  - `<Currency>` requires `currency`; it no longer defaults to `USD`: `<Currency>{price}</Currency>` → `<Currency currency="USD">{price}</Currency>`.
  - `<Num>` and `<Currency>` take a `number` or a `bigint`, not a string: `<Num>1000</Num>` → `<Num>{1000}</Num>`, `<Num>{text}</Num>` → `<Num>{Number(text)}</Num>`. gt-vue no longer renders text that is not a number as it is.
  - `<DateTime>` takes a `Date` or a timestamp, not a string: in gt-vue, `<DateTime value="2024-01-01" />` → `<DateTime :value="new Date('2024-01-01')" />`.
  - `<DateTime>` without a style or a date or time field in `options` formats in the medium date style, like `date(value)`: `Mar 14, 2024`, not `3/14/2024`. For the old output, pass `options={{ year: 'numeric', month: 'numeric', day: 'numeric' }}`.
  - `<DateTime>` keeps the direction marks of the formatted date, which it removed. The Arabic `14‏/3‏/2024` holds two right-to-left marks that keep its parts in order inside left-to-right text.
  - `<RelativeTime>` takes the date as children, like `<DateTime>`, and no longer has the `date` prop: `<RelativeTime date={date} />` → `<RelativeTime>{date}</RelativeTime>`. A count still takes `value` and `unit`.
  - The `currency` prop of `<Currency>` wins over `options.currency`.
  - The `locales` prop is removed from `<Num>`, `<Currency>`, `<DateTime>`, `<RelativeTime>` and gt-react's `<Plural>`. They format in the current locale, then the default locale. To format in another locale, call a formatter: `<Num locales={['de']}>{n}</Num>` → `{formatNum(n, { locales: ['de'] })}` with `formatNum` from `generaltranslation`, wrapped in `<Var>` inside a `<T>`.
  - `useFormatLocales()` takes no argument and returns the current locale, then the default locale: `useFormatLocales(['de'])` → `useFormatLocales()`. `getFormatLocales()` from `@generaltranslation/react-core/pure` no longer takes `localesProp`.
  - The prop types `NumProps`, `CurrencyProps`, `DateTimeProps` and `RelativeTimeProps`, and the props of `<Var>`, no longer have the internal `_locale` and `_enableI18n`; the `Resolved…Props` types still do.

  `formatNum()` and `formatCurrency()` from `generaltranslation` and `@generaltranslation/format` accept a `bigint`, and `formatDateTime()` accepts a timestamp, as do the `GTIntl` methods.

### Patch Changes

- Updated dependencies [2c3f4f6]
- Updated dependencies [3b0eeea]
- Updated dependencies [cdee423]
- Updated dependencies [c30676f]
- Updated dependencies [7b5075a]
- Updated dependencies [2eec421]
- Updated dependencies [48db495]
- Updated dependencies [48db495]
- Updated dependencies [984147d]
- Updated dependencies [63851ee]
- Updated dependencies [550e8ca]
- Updated dependencies [5cb51b4]
- Updated dependencies [c0f8d3d]
- Updated dependencies [b078069]
  - @generaltranslation/api@0.7.0-samsara.3
  - @generaltranslation/format@1.0.0-samsara.10
  - @generaltranslation/icu@1.0.0-samsara.8

## 10.0.0-samsara.9

### Major Changes

- ba09ee2: `GT` is renamed to `GeneralTranslation`: `import { GT } from 'generaltranslation'` → `import { GeneralTranslation } from 'generaltranslation'`.

  `GeneralTranslation` calls only the canonical `2026-10-08.v1` API, with project IDs in paths rather than `gt-project-id`. Runtime translation uses `POST /v2/projects/{projectId}/translate` and splits entries across requests that stay under its 4MB body limit. Batched methods split requests at the server caps: 25 moves, 10 fonts, and 100 for the rest; move lists require disjoint file IDs, and publish lists may name each file version once. Batched writes return `summary` and per-item `results`; a failed item is reported there instead of thrown.

  Removed `GT` methods and their replacements on the project-scoped `GeneralTranslation` (below):
  - `getProjectInfo()`, `getProjectData()` → `get()`
  - `queryBranchData()` → `listBranches()`
  - `getOrphanedFiles()` → `listBranchFiles()`
  - `processFileMoves()` → `moveFiles()`
  - `setupProject()` → `generateProjectContext()`
  - `checkJobStatus()` → `queryJobs()` or `getJob()`
  - `enqueueFiles()` → `translateFiles()`
  - `createTag()` → `setTag()`, which returns the tag itself
  - `submitUserEditDiffs()` → `overwriteTranslations()`
  - `queryFileData()` → `queryFiles()`
  - `querySourceFile()` → `getFileStatus()`
  - `downloadFile()` → `getFileContent()`
  - `downloadFileBatch()` → `queryFilesContent()`
  - `uploadFonts()` → `account.org(orgId).upsertAssets()` on an account-scoped `GeneralTranslation`

  `update()`, `updateBranch()`, `createApiKey(body)`, `listApiKeys()`, `getApiKey(apiKeyId)` and `deleteApiKey(apiKeyId)` are new. `createApiKey(body)` creates a project API key with exactly the requested permissions and returns it with its `key`, which no later call returns. `syncDefaultLocale(locale)` sets the project's default locale unless it already is, and returns a missing `project:write` permission as `{ status: 'permission_missing', previousDefaultLocale, error }` instead of throwing it. `createOrReuseBranch({ name, isDefault })` creates a branch or returns the one the project already has with that name.

  Changed methods:
  - `createBranch()` takes `{ name, isDefault }` only, returns the branch itself rather than `{ branch }`, and sends only the create request: a name the project already has throws an `ApiError` with code `already_exists`. To reuse an existing branch, call `createOrReuseBranch()`.
  - `awaitJobs(jobIds, options)` takes job IDs only and returns jobs as `{ id, status, subject?, error? }`, with `error` a string. A job the project does not have is `not_found`; `unknown` means the job was not polled before the timeout. `options.onPoll` receives each poll's statuses.
  - `queryJobs(jobIds, { signal, timeout })` takes an optional `signal` that aborts in-flight requests.
  - `translate()` and `translateMany()` failures (`TranslationError`) carry the API's string error `code` (for example `plan_feature_unavailable`) instead of a number; a missing or invalid translation reads `internal_error`.
  - `uploadSourceFiles()` and `uploadTranslations()` return `{ summary, results }`, without `uploadedFiles`, `count`, or `message`.
  - `uploadSourceFiles(files, options?)` sends `options.sourceLocale`, else `localeConfig.defaultLocale`; with neither, the request has no `sourceLocale` and the project's default locale applies.
  - `uploadSourceFiles()` and `uploadTranslations()` send a file over 4MB through `createFileUploads` and reference it by hash, and send further files that way once a request's inline content nears the body limit. A source's `formatMetadata` goes with its content: inline as `{ content }`, or PUT as JSON and referenced as `{ upload }`. A translation upload's source no longer takes `formatMetadata`.
  - `FileUpload` follows the API's source file and accepts `metadata.previewUrl`; it no longer has `transformFormat`. Translations take `TranslationUpload` (`fileName`, `fileFormat`, `dataFormat`, `locale`, `content`), whose `fileFormat` is the format the translation is saved in, so `uploadTranslations()` no longer checks `transformFormat`.
  - `generaltranslation/internal` exports `credentialScope(credentials)`: `'project'` for a project API key, otherwise `'account'`.
  - `publishFiles()` returns one result per file version, with each translation's `locale` and `status` under `translations`, and no `success`. `PublishFileEntry` has no `fileName`.
  - Job results from `translateFiles()`, `queryJobs()`, `getJob()`, and `awaitJobs()` report `subject.locale` as the configured locale with that code, else its `customMapping` alias, like other results.
  - `queryFiles()` and `queryFilesContent()` send selectors that resolve to the same file, branch, version, and locale once, and return a result for every selector in order with its requested locale.

  `generaltranslation/types` removes `AwaitJobsOptions`, `AwaitJobsResult`, `BranchDataResult`, `BranchQuery`, `CheckJobStatusResult`, `CreateTagOptions`, `CreateTagResult`, `DownloadedFile`, `DownloadFileBatchResult`, `EnqueueFilesOptions`, `EnqueueFilesResult`, `FileDataQuery`, `FileDataResult`, `GetOrphanedFilesResult`, `JobResult`, `JobStatus`, `MoveResult`, `OrphanedFile`, `ProcessMovesResponse`, `SetupProjectFileReference`, `SubmitUserEditDiff`, and `SubmitUserEditDiffsPayload`; job types come from `generaltranslation/api`.

  `generaltranslation/api` re-exports `@generaltranslation/api`, whose canonical operations and types replace the old generated ones: `awaitJobs(client, projectId, jobIds, options)` polls `queryJobs`, and `ApiClientConfig` has no `projectId`. `generaltranslation/internal` no longer exports the API adapter (`createGtApiAdapter`, `GtApiAdapter`, `GtApiAdapterConfig`); use `GeneralTranslation`.

  `GeneralTranslation`, `GTRuntime`, and the new `GTIntl` split credentials, translation, and formatting. Each takes its locales as `localeConfig`, plain data (`{ defaultLocale, locales, customMapping, timeZone }`, type `LocaleConfig`). `GTIntl` from `generaltranslation` fills in the default locale and the host's time zone; the one in `@generaltranslation/format` takes both as given:
  - Project work: `new GT({ apiKey, projectId, sourceLocale, locales, customMapping })` → `new GeneralTranslation({ apiKey, projectId, localeConfig: { defaultLocale, locales, customMapping } })`. With `projectId`, `GeneralTranslation` is project-scoped (class `ProjectHandle`): every project and file method, plus `translate()` and `translateMany()`.
  - Account work: `new GeneralTranslation({ apiKey })` without `projectId` is account-scoped (class `GTAccount`): `listOrgs()` and `listProjects()` (new), `account.project(projectId)` (a `ProjectHandle`), and `account.org(orgId)` (an `OrgHandle` with `upsertAssets()` and the new `createProject()` and `createApiKey()`, which return the project and the key). `upsertAssets()` no longer looks up the project's organization; with only a project: `account.org((await project.get()).orgId)`. A project key (`gtx-api-…`) without `projectId` throws.
  - Runtime translation: `new GTRuntime({ apiKey, projectId, targetLocale: 'es' }).translate(source, 'es')` → `new GTRuntime({ apiKey, projectId, localeConfig }).translate(source, 'es')`. `GTRuntime` only translates, and `projectId` is required. The instance `targetLocale` is gone, so JavaScript calls that omitted the target and relied on it now throw; pass the target locale on each call.
  - Formatting and locale helpers: `new GT({ targetLocale: 'es', customMapping }).formatNum(n)` → `new GTIntl({ customMapping }, { locale: 'es' }).formatNum(n)`, and `gt.formatNum(n, { locales: ['fr'] })` keeps working as `intl.formatNum(n, { locales: ['fr'] })`. `GTIntl` takes no credentials; `options.locale` overrides its locale for one call. `GeneralTranslation` and `GTRuntime` no longer format or resolve locales, and `LocaleConfig` (from `@generaltranslation/format`) is a type, not a class.
  - `GTIntl` methods take the values they act on positionally and an options object last: `gt.requiresTranslation(source, target)` → `intl.requiresTranslation({ locale: target, sourceLocale: source })`, `gt.determineLocale(candidates, approved)` → `new GTIntl({ locales: approved, customMapping }).determineLocale(candidates)`, `gt.getRegionProperties(region)` → `intl.getRegionProperties(region, { locale })`. `getLocaleName`, `getLocaleProperties`, `getLocaleEmoji`, and `getLocaleDirection` describe the target locale when called without one, as before (`gt.getLocaleName()` → `intl.getLocaleName()`), and name locales in the target locale rather than the default locale; `{ locale }` overrides it per call. No method takes a per-call `customMapping`; `standardizeLocale` only normalizes spelling and does not resolve aliases.
  - Credentials: `GeneralTranslation` and `GTRuntime` require exactly one of `apiKey` or `userTokenProvider` (type `GTCredentials`) and no longer read `GT_API_KEY` or `GT_PROJECT_ID`: `new GT({ projectId })` → `new GeneralTranslation({ apiKey: process.env.GT_API_KEY!, projectId })`.
  - Configuration is fixed at construction: `setConfig()` is removed, and `GeneralTranslation`, `GTRuntime`, their handles, and `GTIntl` copy and freeze the `localeConfig` you pass, including its `locales` array and `customMapping` entries, so later changes to your objects have no effect and the exposed configuration is readonly. `GeneralTranslation`, `GTRuntime`, and handle instances are frozen. Locale codes are no longer validated at construction. A `userTokenProvider` is still asked for a token on each request.
  - Constructor types: `GTConstructorParams` is replaced by `GTProjectConfig` (credentials, a required `projectId`, optional `localeConfig` and `baseUrl`), which the project-scoped `GeneralTranslation` and `GTRuntime` take, and `GTAccountConfig` (the same without `projectId`), which the account-scoped `GeneralTranslation` takes. The `GeneralTranslation` type is `ProjectHandle | GTAccount`, and `instanceof GeneralTranslation` is true for both. A `projectId` typed `string | undefined` is a type error: check it, then construct the project-scoped or the account-scoped client. `generaltranslation` exports `ProjectHandle` and `GTAccount` for `instanceof` checks.
  - `projectId`, `project(id)`, and `org(id)` must be non-empty strings. The `ProjectHandle`, `OrgHandle`, `GTAccountConfig`, and `LocaleConfig` types are exported from `generaltranslation`; `generaltranslation/runtime` exports `GTRuntime` and the `GTProjectConfig` and `GTCredentials` types.

  API failures throw `ApiError` with the HTTP `status` and the API's error `code` (see `@generaltranslation/api`); local validation and misconfiguration (a missing ID, a project key without `projectId`, and invalid arguments such as repeated move or publish entries) throw a plain `Error` with a diagnostic message.

- 63b6748: Add the `generaltranslation/config-schema` entry point. It exports `GTConfigSchema`, a [valibot](https://valibot.dev) schema with a description for every `gt.config.json` key that more than one package reads, its `files.gt` subschema, `validateGTConfig()`, which checks a value against `GTConfigSchema` and returns the parsed config or the diagnostic fields of `describeConfigIssues()`, and `describeConfigIssues()`, which turns validation issues into the `whatHappened`, `fix` and `details` of one diagnostic message, naming the config that failed and the invalid key inside a union option, and never prints the values of `apiKey` or `devApiKey`. `describeConfigParseError()` does the same for a file that is not valid JSON and leaves out the part of the file that the JSON parser quotes, which can hold credentials. The entry point is Node-only and is the only one that loads valibot; browser bundles do not change.

  `GTConfig`, `GTFilesConfig`, `GTOutputFileConfig` and `GTParsingFlags` are now inferred from these schemas, so `valibot` is a dependency of `generaltranslation`. `GTConfig` now also lists `renderSettings`. Keys only one library reads stay in that library: gt-next's routing keys are in gt-next. The schema also describes the file's `dictionary` path, but `GTConfig` leaves it out so a `GTConfig` still passes to `initializeGT()`, whose `dictionary` is the loaded dictionary. `GTConfigSchema`, `files` and `parsingFlags` accept unknown keys so every reader accepts the whole file, but the inferred types list only the known ones.

  **Breaking:** `GTConfig.modelProvider` and gt-i18n's `I18nCacheConstructorParams.modelProvider` are typed as `ModelProvider` (the values of `ModelProvider` from `generaltranslation/api`) instead of `string`, and `GTConfig.renderSettings.method` as `'skeleton' | 'replace' | 'default'`. A `gt.config.json` imported in TypeScript widens these values to `string`, so cast it (`config as GTConfig`) or check it with `GTConfigSchema` where a `GTConfig` is expected; `satisfies GTConfig` only narrows object literals written in TypeScript. `I18nCacheConstructorParams` now picks the `GTConfig` keys it reads instead of omitting the ones it does not, so keys it does not read are not accepted there.

- ba09ee2: Remove the remaining backward compatibility:
  - `GeneralTranslation`/`GTRuntime` drop `devApiKey` and no longer read `GT_DEV_API_KEY`; pass `apiKey`. `GTRuntime.reverseCustomMapping` is removed.
  - `translate()`/`translateMany()` treat `timeout: 0` as a zero timeout; omit `timeout` for the default.
  - `TranslateOptions` no longer accepts arbitrary extra keys; `sourceLocale`, `targetLocale` and `modelProvider` remain. Only `modelProvider` is sent in request metadata.
  - `uploadTranslations(files, options)` takes only `{ timeout }`: no `sourceLocale` and no missing-source-locale error. Upload options drop `modelProvider`.
  - `hashSource` no longer reads `id`; IDs are metadata only.
  - `GTConfig` drops `devApiKey`, `files.gt.includeSourceCodeContext` (use `files.gt.parsingFlags.includeSourceCodeContext`), and `parsingFlags.legacyGtReactImportSource`.
  - `generaltranslation/internal` drops `createDiagnosticMessage`, `formatDiagnosticErrorDetails`, `DiagnosticMessageInput`, `DiagnosticSeverity` (use `generaltranslation/diagnostics`), `API_VERSION` (use `generaltranslation/api`), `derive`, `declareVar`, `decodeVars` (use `generaltranslation`), and `isErrorResult`.
  - `generaltranslation/types` drops `CheckFileTranslationsOptions`, `DownloadFileOptions`, `DownloadFileBatchOptions`, `ProcessMovesOptions`, `PublishFilesResult` (use `PublishFilesResponse` from `generaltranslation/api`), `TranslationResultReference`, and `CreateBranchQuery` (use `CreateBranchData['body']`).
  - The root entry no longer re-exports the standalone locale functions `determineLocale`, `getLocaleDirection`, `getLocaleEmoji`, `getLocaleName`, `getLocaleProperties`, `getRegionProperties`, `isSameDialect`, `isSameLanguage`, `isSupersetLocale`, `isValidLocale`, `requiresTranslation`, `resolveAliasLocale`, `resolveCanonicalLocale`, and `standardizeLocale`; use `GTIntl`, or import them from `@generaltranslation/format`. The formatters (`formatCurrency`, `formatCutoff`, `formatDateTime`, `formatList`, `formatListToParts`, `formatMessage`, `formatNum`, `formatRelativeTime`, `formatRelativeTimeFromDate`) stay on the root entry: these are the versions that fill in the locale, the time zone and the base date, while the ones in `@generaltranslation/format` take every argument.
  - The `generaltranslation/errors` entry is removed; import `ApiError` from `generaltranslation/api`.
  - `generaltranslation/types` drops `TranslateConfig`, `TranslationRequestConfig`, `BINARY_FILE_FORMATS` (use `isBinaryFileFormat`), and `Metadata`.
  - `generaltranslation/internal` drops `pluralForms`, `encodeFileContent`, `decodeFileContent`, `unwrapApiResult`, and the `JsxChildren`, `JsxChild`, `JsxElement`, and `LocaleProperties` types (use `generaltranslation`).
  - `generaltranslation/internal` drops `isModelProvider` and `supportedModelProviders`. To list the supported providers, use `Object.values(ModelProvider)` with `ModelProvider` from `generaltranslation/api`.
  - `generaltranslation/internal` drops `defaultDefaultLocale`. Import it from `@generaltranslation/format/internal`.
  - The core logger is removed: a missing target locale throws without also logging, and `_GT_LOG_LEVEL` has no effect. A runtime translation timeout rejects with `Request timed out after <ms>ms`.
  - `TranslateOptions.modelProvider` is typed as `ModelProvider` instead of `string`. The client no longer checks the value at runtime: `translate()`, `translateMany()` and `translateFiles()` send it as given, and an unsupported provider fails with the API's error.

- 943c094: Each name is now exported from one entry, and types are exported from the same entry as their values:
  - `generaltranslation/types` is removed. Import its public types, `HTML_CONTENT_PROPS` and `isBinaryFileFormat` from `generaltranslation`. Import `Transformation`, `TransformationPrefix`, `VariableTransformationSuffix` and `InjectionType` from `generaltranslation/internal`. Import `FileFormat`, `RuntimeFileFormat`, `JsonObject` and `JsonValue` from `generaltranslation/api`.
  - The unused `EntryActionType` alias is removed.
  - `GTRuntime`, `GTProjectConfig` and `GTCredentials` are no longer exported from `generaltranslation`. Use `import { GTRuntime } from 'generaltranslation/runtime'`.
  - `LocaleConfig` is no longer exported from `generaltranslation/runtime`. Import it from `generaltranslation`.
  - `ModelProvider` is no longer exported from `generaltranslation/internal`. Import it from `generaltranslation/api`.
  - `VAR_IDENTIFIER` is no longer exported from `generaltranslation/internal`. Import `RESERVED_NAME_PREFIX` from `@generaltranslation/icu/internal`.

### Minor Changes

- ba09ee2: `project.updateFiles(files)` updates source files, or their translations when a file names a locale, such as a version's `metadata.previewUrl`. It replaces the 2.x adapter's `updateFiles` (#2653), in batches of 100 that each write all or nothing. Each branch, file, version, and locale may appear once in the list; a repeated target throws before any request is sent.
- 3832c15: `determineLocale` now follows standard locale matching, selected by a new `localeMatcher` option (`'lookup' | 'best fit'`, default `'best fit'`) on `LocaleConfig`, `GTConfig`, gt-i18n's `I18nConfig` params, and gt-next's `withGTConfig` / `gt.config.json`. The `LocaleMatcher` type is exported next to `LocaleConfig` and limits the option to these values; gt-next, the gt CLI, the compiler and gt-react-native reject any other value when they load `gt.config.json` or `withGTConfig()` props.

  Requested and configured locales are canonicalized the same way (`customMapping` alias → code, invalid tags skipped, standardized; a requested tag only needs a valid language-script-region base, so extension and private-use subtags are allowed), and the result is always the configured spelling. `determineLocale` never applies `defaultLocale`; callers keep owning the fallback.
  - `'lookup'` (RFC 4647 §3.4 Lookup): for each requested locale in priority order, truncate it from the end (a single-letter subtag is removed with the subtag after it, so `zh-Hant-CN-x-private1-private2` → `zh-Hant-CN-x-private1` → `zh-Hant-CN` → `zh-Hant` → `zh`) and return the first configured locale equal to a truncation; `*` is skipped.
  - `'best fit'`: take the requested languages in order of first appearance. For each language, run Lookup over the requested locales of that language against the configured locales of that language, accepting only a match with the same likely script (`Intl.Locale.prototype.maximize`); if nothing matches, return the first configured locale of that language (configured order) whose likely script equals the script of a requested locale of that language, trying requested locales in order. If no configured locale of that language shares a script, plain Lookup applies, so `zh-TW` resolves to `zh-Hant` when it is configured and to a bare `zh` only when it is not. Then move to the next language. A region difference is acceptable; a script difference is not (no `sr-Latn` ↔ `sr-Cyrl` exception). Tags without a derivable script, such as `qaa`, compare as an empty script.

  The standalone `determineLocale(locales, approvedLocales, customMapping)` now delegates to `new GTIntl({ locales: approvedLocales, customMapping }).determineLocale(locales)`, so it resolves aliases and returns the configured spelling. It always uses `'best fit'`. gt-vue's `initializeGTSPA()` accepts `localeMatcher` too, so a `gt.config.json` object passed to it keeps its matcher.

  Behavior changes (before → after, default `'best fit'`):

  | Requested → configured                      | Before      | After       |
  | ------------------------------------------- | ----------- | ----------- |
  | ------------------------------------------- | ----------- | ----------- |
  | `en` → `en-GB, fr-FR`                       | `undefined` | `en-GB`     |
  | `['en', 'fr']` → `en-GB, fr-FR`             | `fr-FR`     | `en-GB`     |
  | `en-AU` → `en-GB`                           | `undefined` | `en-GB`     |
  | `['en-AU', 'en-GB']` → `en-US, en-GB`       | `en-US`     | `en-GB`     |
  | `zh-TW` → `zh-CN, en`                       | `zh-CN`     | `undefined` |
  | `sr-Latn` → `sr-Cyrl`                       | `sr-Cyrl`   | `undefined` |
  | `en` → `en-GB, en-US`                       | `en-US`     | `en-GB`     |
  | standalone, `brand-fr` aliased and approved | `brand-FR`  | `brand-fr`  |

- a191c9a: `gt download` saves translated media over 20MB, which the API returns as `data: null` and a signed `downloadUrl`, instead of reporting it as failed. It streams the file to disk through a temporary `.part` file, so a download that is cut off leaves the previous file in place, and requests the file again if the download broke off mid-stream; a download request the API client already retried fails the file. It asks for each file's URL when that file's turn comes, so a long queue of downloads does not outlive the 15-minute URLs: a file the API reports `pending` again is requested again, and any other status fails the file and is reported.

  `project.fetchFileDownload(downloadUrl)` in `generaltranslation` opens such a URL and returns the file as a stream, so it can be saved without holding it in memory. `getFileContent()` and `queryFilesContent()` return these results as the API sends them. `fetchFileDownload(downloadUrl)` in `@generaltranslation/api` is the underlying request, sent without API credentials. Reading the stream fails when the download sends nothing for the request timeout (60 seconds), so a stalled download does not hang.

### Patch Changes

- 96f428a: - `generaltranslation` no longer exports the `JsonPrimitive` type; use `string | number | boolean | null`.
  - `@generaltranslation/api`: `ApiClientConfig.timeoutMs` takes only a number; `timeoutMs: false` is removed. To let a custom `fetch` own timeouts, pass a `timeoutMs` longer than its own; any larger value works, `Infinity` included.
  - `@generaltranslation/api` no longer exports the `PresignedFileUpload` type; use `Parameters<typeof putFileUpload>[0]`.
- 2d7f9bd: Browsers now keep a leading byte order mark when decoding base64 file content, matching Node.js.
- ba09ee2: Batched writes (`uploadSourceFiles`, `uploadTranslations`, `moveFiles`, `publishFiles`, `overwriteTranslations`, `upsertAssets`) no longer drop the batches the API saved when another batch fails: each item of a failed batch is reported in `results` with `status: 'failed'` and the batch's `error` and `code`, including codes newer than the generated `ErrorCode` list. The error is still thrown when every batch fails, so calls of one batch behave as before.
- ea429a2: `generaltranslation/internal` exports `defaultDashboardUrl`, and `generaltranslation/config-schema` exports `gtConfigFilePaths` (the `gt.config.json` locations the CLI and gt-next search, in order) and `resolveAutoderive()`, so the CLI, the compiler and gt-next share one copy. The `vueCompilerOptions.whitespace` and `delimiters` options are now described in the `gt.config.json` schema. `GTConfig['customMapping']` is typed as `CustomMapping` again, so its objects name the locale properties.
- 82999f0: Internal modules import format and API symbols from `@generaltranslation/format` and `@generaltranslation/api` instead of through pass-through modules or the package's own entries. The public entries export the same names; no public API change.
- 2d7f9bd: Remove runtime checks that TypeScript already guarantees and duplicated locale resolution. gt-react's browser condition store now resolves the locale once on initialization and server updates, and gt-vue's `initializeGTSPA()` builds its locale matcher once instead of on every lookup. Translation hashes do not change.

  Two observable changes:
  - `generaltranslation`: runtime translation results from the General Translation API are no longer shape-checked on the client; their type comes from the generated API client. A successful result whose `translation` did not match its `dataFormat` used to become `{ success: false, error: 'Invalid translation returned', code: 500 }`; it is now returned as the service sent it. Failed requests, missing entries (`'No translation returned'`) and network errors behave as before.
  - `gt-tanstack-start`: request locales are now resolved against the configuration that `initializeGT()` already loaded, instead of a copy rebuilt on every request. That configuration always includes `defaultLocale` among the supported locales, so with `defaultLocale: 'en'`, `locales: ['fr']` and `Accept-Language: en, fr`, the request locale is now `en` (previously `fr`), matching path-based locale detection.

- 1a5e9ae: `GT_PROJECT_ID` and `GT_API_KEY` are read once, when GT is initialized, and never after. Each option wins over its variable, and an empty string counts as unset.
  - gt-i18n no longer reads `GT_API_KEY` when a runtime translation is requested. A variable set after initialization is not picked up: load your `.env` file before you call `initializeGT()`, or pass `apiKey`.
  - gt-node: `initializeGT()` reads both variables when it is called.
  - gt-payload: `gtPlugin()` reads both variables when it is called, not when the first translation runs. An empty-string `apiKey` or `projectId` option now falls back to the variable. A missing key still fails the run that needs it, not the Payload config.
  - gt-react: `initializeGT()` from the `react-server` entry reads both variables, like the server and client entries. Before, it read neither.
  - gt-next: a `projectId` in `gt.config.json` or `withGTConfig()` props now reaches the runtime, where it is used before `GT_PROJECT_ID`, as in every other package. Before, production read only `GT_PROJECT_ID`, so a project ID set only in `gt.config.json` loaded no translations. `withGTConfig()` accepts `projectId` again, and throws when the configured project ID and `GT_PROJECT_ID` differ. A project ID set only through `GT_PROJECT_ID` is not built into the app, so each deployment still reads its own. The API key is still read only from `GT_API_KEY`.
  - The CLI behaves as before.

- e29f6f9: Resolve option defaults once, where the options are accepted, and pass required values to the code below. No behaviour change for apps.
  - `@generaltranslation/api` exports `DEFAULT_TIMEOUT_MS`, the default request timeout.
  - `gt-i18n/internal`: `I18nConfig`'s `resolveSupportedLocale(candidates)` no longer takes a config override and uses the configuration GT was initialized with. `determineSupportedLocale(candidates)` is removed; use `determineLocale(candidates)`, which matches the same way. `LocaleResolverConfig` is no longer exported.
  - `gt-i18n/internal/compat`: `new DictionaryManager()` takes a config with `dictionary`, `loadDictionary` and `cacheExpiryTime` all set. `initializeDictionaryManager()` still accepts the optional params and fills in the defaults.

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
- Updated dependencies [ba09ee2]
- Updated dependencies [82999f0]
- Updated dependencies [96f428a]
- Updated dependencies [3832c15]
- Updated dependencies [943c094]
- Updated dependencies [06ccdfd]
- Updated dependencies [a191c9a]
- Updated dependencies [2d7f9bd]
- Updated dependencies [e29f6f9]
  - @generaltranslation/api@0.7.0-samsara.2
  - @generaltranslation/format@1.0.0-samsara.9
  - @generaltranslation/icu@0.2.0-samsara.7

## 10.0.0-samsara.8

### Patch Changes

- Updated dependencies [fe7b0cc]
- Updated dependencies [2a5fe85]
- Updated dependencies [2a5fe85]
  - @generaltranslation/icu@0.2.0-samsara.6
  - @generaltranslation/format@1.0.0-samsara.8

## 10.0.0-samsara.7

### Patch Changes

- Updated dependencies [b1b9d26]
- Updated dependencies [27c26cd]
- Updated dependencies [27c26cd]
  - @generaltranslation/icu@0.2.0-samsara.5
  - @generaltranslation/format@1.0.0-samsara.7

## 10.0.0-samsara.6

### Minor Changes

- 6440bd1: Remove the `IcuMessage`, `I18nextMessage` and `StringMessage` types from `@generaltranslation/format`, `@generaltranslation/format/types` and `generaltranslation/types`. Each was an alias of `string` and checked nothing; use `string`. `ContentByFormat`, `ContentFor`, `StringContent` and `Content` are unchanged.
- ada6894: Rename three names to match `GLOSSARY.md`. No behavior changes.
  - The `Message` type in `gt-i18n/types`, a string message with its metadata as passed to `getGT()` and `useGT()`, is now `RegisteredMessage`. `Message` is left to mean a message tree and its formats.
  - `hashMessage` in `gt-i18n/internal` is now `hashContent`: it hashes content in any data format, JSX included.
  - `LocaleConfig.formatMessageTree()` takes the data for its variables as `values`, not `variables`, as `formatMessageTree` does everywhere else. This also applies to `LocaleConfig` in `generaltranslation` and `I18nConfig` in `gt-i18n`.

### Patch Changes

- Updated dependencies [6440bd1]
- Updated dependencies [930e443]
- Updated dependencies [8dde4bb]
- Updated dependencies [84d0104]
- Updated dependencies [ada6894]
  - @generaltranslation/format@1.0.0-samsara.6
  - @generaltranslation/icu@0.2.0-samsara.4

## 10.0.0-samsara.5

### Minor Changes

- 886232a: The data format of a message tree is named `MESSAGE_TREE`. It was `ICU_TREE`, which reads as the ICU parser's syntax tree, the one tree it is not; everything else already calls it a message tree (`MessageTree`, `formatMessageTree`, `messageTreeToIcu`).

  The name is part of what `hashSource` hashes, so every tagged-template message gets a new hash: regenerate the translations of `/unstable` messages. A server that still expects `ICU_TREE` rejects the new name, and the other way round.

### Patch Changes

- Updated dependencies [886232a]
  - @generaltranslation/format@1.0.0-samsara.5
  - @generaltranslation/api@0.7.0-samsara.1

## 10.0.0-samsara.4

### Patch Changes

- 7ef8d91: ICU dates and times format as ICU does. The named styles, as in `{d, date, medium}` and `{t, time, short}`, use Intl's `dateStyle` and `timeStyle`, and a date or time without a style is the medium style: `{d, date}` is `May 6, 2020` in `en-US`, not `5/6/2020`. Skeletons read `S` as fractional seconds, `B` as the day period and `O` or `v` as the time zone name, and `::unit/` keeps a compound unit such as `kilometer-per-hour`.
- 7ef8d91: In the `/unstable` entries, `number()`, `date()` and the new `time()` split their options. Message options (`style`, `unit`, date and time fields) are part of the message and must be one literal. `date()` and `time()` name their style `style`, as `number()` does: `date({ due }, { style: 'medium' })` and `time({ start }, { style: 'short' })`, not Intl's `dateStyle` and `timeStyle`. Formatting context, such as `currency` or `timeZone`, may be any value and never changes the message's hash, so `currency: order.currency` is translated once; a `Msg` carries it in `formats`, which is `{}` when there is none. A `timeZone` in `gt.config.json`, `initializeGT()` or `withGTConfig()` sets the default time zone of every date and time formatted without one, in a message or in `<DateTime>`; the `GT` class takes the same `timeZone`. A message without placeholders is one string tree, so its hash changes once.
- 3c013b5: `@generaltranslation/icu` and `@generaltranslation/format` share one cache of Intl formatters, and take what they format with as arguments.
  - `formatMessage` and `formatMessageTree` cache the locale they resolve and the Intl formatters they build, instead of creating them on every call, and return a plain-text message tree as is. Messages that format a number, a plural or a date render about 20 times faster.
  - `@generaltranslation/icu` and `@generaltranslation/format` apply no defaults to their own parameters and read neither the host's time zone nor the clock. The `locales`, a message's `variables`, the `timeZone` of dates and times, and the `baseDate` of `formatRelativeTimeFromDate` are required, as are `LocaleConfig`'s `defaultLocale`, `locales` and `timeZone`.
  - `generaltranslation` is the only package that resolves what a caller leaves out: its formatting functions and `LocaleConfig` keep their optional arguments, and it reads the host's time zone, once for the process. gt-i18n formats through it and no longer fills in a default itself.
  - The cache holds at most 256 instances of each constructor. It had no limit.
  - gt-i18n cuts an ICU message with `$maxChars` using the terminator of its locale, as it does a plain string. It used the English one.

- Updated dependencies [7ef8d91]
- Updated dependencies [7ef8d91]
- Updated dependencies [3c013b5]
- Updated dependencies [c7ae5e3]
- Updated dependencies [7ef8d91]
- Updated dependencies [884e499]
- Updated dependencies [a186111]
- Updated dependencies [2eadfe1]
- Updated dependencies [b7fdac5]
  - @generaltranslation/icu@0.2.0-samsara.3
  - @generaltranslation/format@1.0.0-samsara.4

## 10.0.0-samsara.3

### Patch Changes

- cf23e00: From `main` (generaltranslation 9.5.10, `@generaltranslation/api` 0.5.7): the API client and adapter add `updateFiles` for updating source files and translations (#2653). `main`'s large-upload helpers (`createFileUploads`, `putFileUpload`, `uploadSourceFileReferences`, from #2661 in `@generaltranslation/api` 0.6.0) are not included.
- Updated dependencies [cf23e00]
  - @generaltranslation/api@0.7.0-samsara.0

## 10.0.0-samsara.2

### Patch Changes

- Updated dependencies [b2aaf5e]
  - @generaltranslation/icu@0.2.0-samsara.2
  - @generaltranslation/format@1.0.0-samsara.3

## 10.0.0-samsara.1

### Minor Changes

- 22b6915: The CLI extracts tagged-template messages written with the unstable API (`t`, `useGT()`, and `getGT()` imported from an `/unstable` entry such as `gt-react/unstable` or `gt-i18n/unstable`) as message trees. It supports `` t`...` `` and `` t({ context, maxChars, requiresReview })`...` ``, bare values as anonymous variables, `${{ name }}` variables, the `plural`, `selectordinal`, `select`, `number`, `date`, `part`, and `derive` helpers, and `n` for the plural count. It reads `derive()` variants and whether a bare value, or a helper value passed without a name, is a plain value from TypeScript types, using the project's `typescript` package (an optional peer dependency; TypeScript 6 and earlier, or 7.1 and later, since 7.0 has no compiler API) and the nearest tsconfig that includes the file; a `derive()` argument must be typed as a string literal or a union of them. A `Date` is a plain value only as a helper's value, as in `date(due)`; a bare `Date` is skipped, since it needs `date()` to be formatted. Without `strictNullChecks`, TypeScript hides `undefined`, which `derive()` renders as no text, so the empty variant is extracted too. A branch template literal with values that is not `part`...``skips the message, since the runtime would render the values as text. It hashes each tree with`hashSource`and uploads it as an`ICU_TREE` entry in the GTJSON file. A message that cannot be analyzed statically is skipped with a warning. Imports from the unstable entries no longer reach the legacy string and JSX extractors.

  `Updates`, now derived from `ContentByFormat`, and `GTJsonFormatMetadata` accept `ICU_TREE` message tree entries.

- 4b6ea22: Message trees are a data format: `DataFormat` adds `'ICU_TREE'`, and `ContentByFormat` and `ContentFor` in `@generaltranslation/format/types` map each data format to its content, and `Content` covers every data format, message trees included. `hashSource` in `generaltranslation/id` hashes a message tree passed with `dataFormat: 'ICU_TREE'` like any other source, with its `context`, `maxChars` and `requiresReview`; object key order is ignored, and the format in the hashed data keeps tree keys apart from string and JSX keys. The API contract and runtime translation accept `ICU_TREE`.
- cc73381: Add experimental `gt-i18n/unstable` and `gt-i18n/unstable/internal` entries. Their API may change in any minor release and is not covered by semver. `t` is a tagged template (`` t`Hello, ${{ name }}!` `` or `` t({ context })`Save` ``) that builds a message tree from the template, hashes it with `hashSource`, and formats loaded tree translations without the ICU string parser. Helpers `plural`, `selectordinal`, `select`, `number`, `date`, `part`, `derive`, and `n` are exported from `gt-i18n/unstable`; framework packages use `createGT` and `getGT` from `gt-i18n/unstable/internal`. Missing tree translations render the source message and, in dev hot reload, are sent for runtime translation like string and JSX messages. Template text is always literal, including ICU syntax such as `#`. A bare value (`` t`Hi ${name}` ``) is an anonymous variable and `${{ name }}` a named one; either renders like a template literal (`true` as `'true'`, `12n` as `'12'`, `null` and `undefined` as nothing), and a `Date` is a type error that points to `date()`; helpers take either form, as in `plural({ count }, ...)` or `plural(count, ...)`. Plural and select branches are strings, or `part` templates when they hold placeholders, and a plain template literal with values in a branch is a type error; `n` is the count of the nearest plural (`` part`${n} items` ``). `derive()` inlines static text chosen in code; its argument must be typed as a string literal or a union of them, so the CLI can read every variant from the type.

  `Content` from `@generaltranslation/format/types` and `generaltranslation/types` replaces the `Translation` type, which `gt-i18n/types` no longer exports. Loaded catalogs, translation loaders, and the translations passed to React Core providers, gt-react-native's `LocaleTranslations`, and gt-svelte's `loadTranslations()` and `<GTProvider>` can hold message trees alongside string and JSX entries. Translation lookups and runtime translation take message trees with `$format: 'ICU_TREE'`, like any other format.

- 726168a: Move the ICU string parser to `@generaltranslation/icu/parser`. The root entry no longer exports `parse`, `formatMessage`, `printAST`, the syntax-tree types, `TYPE`, or `SKELETON_TYPE`; import them from `@generaltranslation/icu/parser` instead. `formatMessage` now parses to a message tree and formats it exactly like `formatMessageTree`, with the same types. This changes how plain values render in ICU strings, including through `formatMessage` in `@generaltranslation/format` and `generaltranslation` and the string API built on them: they format like a template literal, so `true` is `'true'`, `false` is `'false'`, and bigints and Dates in a plain `{value}` are text (`null` and `undefined` stay empty). Previously intl-messageformat's rules kept `true`, bigints and Dates as parts, which the string API joined with commas, as in `'before ,true, after'`.

  The root entry now ships without the parser and works with message trees, a compact JSON form of a message where text is a string, `#` is `0`, and each placeholder is a tuple such as `['count', 'plural', { one: [0, ' file'], other: [0, ' files'] }]`. It adds `formatMessageTree` for formatting them (plain values, Dates included, format as text, like a template literal, so the result is typed `string` unless a value is rich, such as a React element or a tag formatter's result), and `validateMessageTree` and `isMessageTree` for checking untrusted trees against the `MessageTree` type. The new `@generaltranslation/icu/internal` entry, shared by General Translation packages and not a public API, holds `buildMessageTree` for building canonical trees from template parts (template text is always literal, including `#`; a `pound` hole is the plural count) and `findConflictingFormat` for finding a variable with two formats ICU spells the same way, which a translation cannot tell apart. The new `@generaltranslation/icu/convert` entry converts ICU strings to message trees with `icuToMessageTree` and prints trees as ICU with `messageTreeToIcu`; printing writes Intl options as an ICU skeleton such as `::currency/USD` (or the named `percent` style) that `icuToMessageTree` reads back as the same format, so every ICU string it reads prints back, leaves out tree-only options with no ICU spelling (such as `timeZone`), and `icuToMessageTree(icu, { source })` restores those from the tree the string was printed from.

### Patch Changes

- f3ed76d: Inject compile-time `$_hash` values into statically analyzable `/unstable` tagged templates (`t`, `useGT()`, `getGT()`), so the runtime skips hashing them. Templates using `derive()` or other non-static values are left for the runtime to hash. The list of unstable import sources now lives in `generaltranslation/internal`.
- 040ea63: From `main` (generaltranslation 9.5.9): the shared API adapter adds `createOrgApiKey` (#2604).
- Updated dependencies [4b6ea22]
- Updated dependencies [cc73381]
- Updated dependencies [726168a]
  - @generaltranslation/format@1.0.0-samsara.2
  - @generaltranslation/api@0.6.0-samsara.0
  - @generaltranslation/icu@0.2.0-samsara.1

## 10.0.0-samsara.0

### Major Changes

- bb107a8: Remove `typesVersions`. Subpath types such as `gt-next/server` now resolve only through `exports`, which needs `moduleResolution` `bundler` (TypeScript 5.0+) or `node16`/`nodenext` (TypeScript 4.7+). `moduleResolution` `node` (node10) is no longer supported, including its implicit use with `module: commonjs` in TypeScript 5.9 and earlier and in create-next-app projects from Next.js 13.4.10 and earlier.

### Patch Changes

- da7af80: Export `PluralType` from `generaltranslation/types`, the names of the plural forms that `<Plural>` components accept.
- 002f579: Export `GTCompilerOptions` from `generaltranslation/types`, the compiler options that framework integrations pass to `@generaltranslation/compiler`. The compiler's `PluginConfig`, gt-next's `experimentalCompilerOptions` and gt-tanstack-start's `experimentalCompilerOptions` now share it instead of repeating its fields.
- Updated dependencies [bb107a8]
  - @generaltranslation/format@1.0.0-samsara.1

## 9.5.15

### Patch Changes

- Updated dependencies [[`1629092`](https://github.com/generaltranslation/gt/commit/16290925bb73460be5c05cfb5a7ba79d9b6eb60f)]:
  - @generaltranslation/format@0.1.13

## 9.5.14

### Patch Changes

- [#3129](https://github.com/generaltranslation/gt/pull/3129) [`b7547d9`](https://github.com/generaltranslation/gt/commit/b7547d9b175143c0431fa575022d390827cb46db) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add PNG, JPEG, WebP, TIFF, BMP, AVIF and HEIC images as supported file types, uploaded as bytes and translated by the image translation agent

- Updated dependencies [[`a812817`](https://github.com/generaltranslation/gt/commit/a81281746b2624c95c685a40bfc0ec0297f2b0b7), [`b7547d9`](https://github.com/generaltranslation/gt/commit/b7547d9b175143c0431fa575022d390827cb46db)]:
  - @generaltranslation/format@0.1.12
  - @generaltranslation/api@0.6.1

## 9.5.13

### Patch Changes

- Updated dependencies [[`622199e`](https://github.com/generaltranslation/gt/commit/622199edeb5376a4667ef544f44dba1a7096ae0b)]:
  - @generaltranslation/format@0.1.11

## 9.5.12

### Patch Changes

- Updated dependencies [[`7aae545`](https://github.com/generaltranslation/gt/commit/7aae545bd9e65148b8cbf98a4df3ce750ab1cdbf)]:
  - @generaltranslation/format@0.1.10

## 9.5.11

### Patch Changes

- [#2661](https://github.com/generaltranslation/gt/pull/2661) [`b3c3647`](https://github.com/generaltranslation/gt/commit/b3c3647239a6c44c3549e722b7001b83624865f8) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Source files over the upload route's inline limit (20MB, or more than a request can carry with their `formatMetadata`) are uploaded straight to storage, content and `formatMetadata` both, and sent by reference, so `gt stage` and `gt translate` no longer fail with 413 on large files or large source-code context. `@generaltranslation/api` adds `createFileUploads`, `putFileUpload`, and `uploadSourceFileReferences`.

- Updated dependencies [[`b3c3647`](https://github.com/generaltranslation/gt/commit/b3c3647239a6c44c3549e722b7001b83624865f8)]:
  - @generaltranslation/api@0.6.0

## 9.5.10

### Patch Changes

- [#2653](https://github.com/generaltranslation/gt/pull/2653) [`e1c64a3`](https://github.com/generaltranslation/gt/commit/e1c64a3c27c7a05ffeb81eb2d04ace795d0c3ab5) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - `previewUrl` resolvers now get the Sanity language id of the page as a second argument, `resolve(doc, { language })`, so each locale links to its own page. Imported translations send their page as their preview URL, resolved from the document they were written to. Adds `updateFiles` to the API client and adapter for updating source files and translations.

- Updated dependencies [[`e1c64a3`](https://github.com/generaltranslation/gt/commit/e1c64a3c27c7a05ffeb81eb2d04ace795d0c3ab5)]:
  - @generaltranslation/api@0.5.7

## 9.5.9

### Patch Changes

- [#2604](https://github.com/generaltranslation/gt/pull/2604) [`c460193`](https://github.com/generaltranslation/gt/commit/c46019337dda8440a7174d783ad94a0f9b15f79a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `--org-id <orgId>` to `gt api-key create` to create an organization API key instead of a project key. It always uses your `gt login` session, even when an API key is configured, because API keys cannot create organization keys. `--permission` now also accepts organization permissions such as `org:context:read`, `org:projects:create`, and `project:api_keys:write`; passing one without `--org-id` fails before any request. Project keys are unchanged.

  The SDK adds `createOrgApiKey` and the `OrgApiKeyPermission` enum, and the shared API adapter adds `createOrgApiKey`.

- Updated dependencies [[`c460193`](https://github.com/generaltranslation/gt/commit/c46019337dda8440a7174d783ad94a0f9b15f79a)]:
  - @generaltranslation/api@0.5.6

## 9.5.8

### Patch Changes

- Updated dependencies [[`4f31fef`](https://github.com/generaltranslation/gt/commit/4f31fef6e125a84243980ed2ea9d48bd3561c77d)]:
  - @generaltranslation/api@0.5.5

## 9.5.8-samsara.0

### Patch Changes

- Updated dependencies [0604209]
  - @generaltranslation/icu@0.1.3-samsara.0
  - @generaltranslation/api@0.5.5-samsara.0
  - @generaltranslation/format@0.1.10-samsara.0

## 9.5.7

### Patch Changes

- [#2455](https://github.com/generaltranslation/gt/pull/2455) [`c220f39`](https://github.com/generaltranslation/gt/commit/c220f39182a61be3d8139bfe18c5bced0f2956dc) Thanks [@eoinest](https://github.com/eoinest)! - Fix `<RelativeTime>` inside `<T>`: rename its variable transformation suffix from `relative-time` to `relativetime` so `_gtt` parsing reads it in full, letting it render formatted time and hash like the extractors.

## 9.5.6

### Patch Changes

- [#2403](https://github.com/generaltranslation/gt/pull/2403) [`fe9f4b8`](https://github.com/generaltranslation/gt/commit/fe9f4b898548b94d7809be18f5e0dd9e80987428) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Runtime translation errors with an empty or non-standard body now report the response status text, or the HTTP status code when there is none, instead of "Unknown error".

- Updated dependencies [[`9764db8`](https://github.com/generaltranslation/gt/commit/9764db8ddb466d243bbb44c7c9fb031053d683fa), [`bd632a8`](https://github.com/generaltranslation/gt/commit/bd632a888ce27257efeed8512eb6261a16987bb2)]:
  - @generaltranslation/api@0.5.4

## 9.5.5

### Patch Changes

- Updated dependencies [[`1425b43`](https://github.com/generaltranslation/gt/commit/1425b43f885c73bfa2e5377061fbacc9dfe9e460)]:
  - @generaltranslation/api@0.5.3

## 9.5.4

### Patch Changes

- Updated dependencies [[`7fa27b2`](https://github.com/generaltranslation/gt/commit/7fa27b2f2e8d33d244b30622b25dcd5d3e5d1cfa)]:
  - @generaltranslation/api@0.5.2

## 9.5.3

### Patch Changes

- [#2349](https://github.com/generaltranslation/gt/pull/2349) [`24db902`](https://github.com/generaltranslation/gt/commit/24db9022171bb47160545d94691ba528d93a08f3) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add .NET resource files (`.resx`, and `.resw` with the same schema) as a supported file type, uploaded verbatim under the `RESX` format

- Updated dependencies [[`24db902`](https://github.com/generaltranslation/gt/commit/24db9022171bb47160545d94691ba528d93a08f3)]:
  - @generaltranslation/api@0.5.1

## 9.5.2

### Patch Changes

- [#2353](https://github.com/generaltranslation/gt/pull/2353) [`458398d`](https://github.com/generaltranslation/gt/commit/458398de6b89cb7124a838581cc5660aac25574b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Read listed projects and organizations from the `items` field that the API now returns, so `gt init` can list them again.

- Updated dependencies [[`ddb3e6d`](https://github.com/generaltranslation/gt/commit/ddb3e6dcef680f310ec7996d174c042dcd482706), [`3013bc2`](https://github.com/generaltranslation/gt/commit/3013bc22fef5b1297ed56395b80195c9198509fe), [`ab78709`](https://github.com/generaltranslation/gt/commit/ab78709c5b2f0334379588005ba792bbb95986ba)]:
  - @generaltranslation/api@0.5.0

## 9.5.1

### Patch Changes

- [#2340](https://github.com/generaltranslation/gt/pull/2340) [`5d75eb4`](https://github.com/generaltranslation/gt/commit/5d75eb475a9e36a61845f0368566a9d40466251c) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add SubRip (`.srt`) subtitle files as a supported file type, uploaded verbatim under the `SRT` format

- Updated dependencies [[`5d75eb4`](https://github.com/generaltranslation/gt/commit/5d75eb475a9e36a61845f0368566a9d40466251c)]:
  - @generaltranslation/api@0.4.1

## 9.5.0

### Minor Changes

- [#2205](https://github.com/generaltranslation/gt/pull/2205) [`78e3a57`](https://github.com/generaltranslation/gt/commit/78e3a57c19caffe8fbce2e9bc74e573071d662e8) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Expose diagnostics through the public `generaltranslation/diagnostics` subpath and fail fast with a diagnostic when an unsupported model provider would otherwise be forwarded and rejected by the server. Migrate the CLI to the diagnostics subpath and API version export, and report invalid model-provider settings with the validation diagnostic.

- [#2205](https://github.com/generaltranslation/gt/pull/2205) [`c734b08`](https://github.com/generaltranslation/gt/commit/c734b084f0a50d1b2787c86ec790403f88803650) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `gt login`, `gt logout`, and `gt whoami`. Login uses openid-client with the seeded public `gt-cli` client, S256 PKCE and a loopback callback against the General Translation dashboard. When `--no-browser` is set or the loopback listener cannot bind, login uses device authorization with a displayed verification code. Device polling and retries follow openid-client policy (not blanket network/all-5xx retries). Signed identity tokens are validated before saving per-server credentials in `$XDG_STATE_HOME/gt/credentials.json` (default `~/.local/state/gt/credentials.json`, 0600); refresh preserves the validated account identity. Obsolete pre-release logins require `gt login` again without resetting other servers' entries. Login requests a token for the project's configured `baseUrl` (`GT_API_URL` overrides), records that resource with the credentials, and the CLI refuses to send a login issued for a different API instead of letting the server reject it. The API client and core request path accept a refreshable user-token provider, used only when no API key is configured — an explicit API key always wins. The former development-key rejection is gone; every `gtx-` key is just a key with its own permissions.

- [#2205](https://github.com/generaltranslation/gt/pull/2205) [`322e927`](https://github.com/generaltranslation/gt/commit/322e9279b7efb17faf220e626a5a3696efc5d863) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Route the `GT` project and file methods through the generated OpenAPI SDK while preserving their published signatures. Requests now use the SDK's idempotency-aware retry policy, so POST requests are no longer retried automatically after network errors or server failures; rate-limit (429) responses are still retried for every method. Remove the stale `deduped` field from uploaded font results because the server has never returned it.

- [#2205](https://github.com/generaltranslation/gt/pull/2205) [`d5649a4`](https://github.com/generaltranslation/gt/commit/d5649a4d9711c3f752a1706348398935bf44e8e1) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Expose `translate` and `translateMany` on the shared tooling API adapter used by the CLI and Sanity, sharing the `GT`/`GTRuntime` preparation and wire path. Translation requests now honor a configured custom `fetch`, `apiVersion` and `timeoutMs` (`0` is a literal zero, `false` disables the runtime timer) instead of silently dropping them. Translation still performs no generic retries even when the adapter configures a management `retryPolicy`, and the positional class timeout keeps its existing behavior, where `0` selects the default. Cancellation from a caller signal or custom `fetch` now propagates its original `AbortError` across class and adapter translation instead of being reported as an SDK timeout; the timeout diagnostic is raised only when the runtime-owned timer caused the abort.

### Patch Changes

- [#2205](https://github.com/generaltranslation/gt/pull/2205) [`87fa5b1`](https://github.com/generaltranslation/gt/commit/87fa5b17cc2dcd265bc96ab77259e4bc4a6c987f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt auth` and the `gt init` wizard no longer ask for a key type; `-t/--key-type` is removed. There is one kind of project API key, and its permissions are checked by the server. The wizard now saves only the project ID and the framework-prefixed `GT_DEV_API_KEY` that enables hot reload and runtime translation in development; it no longer writes `GT_API_KEY`, which belongs in your hosting environment (production runtime translation) or CI secrets, and both commands print that guidance. `gt init` signs you in (`gt login`) first when no API key is configured, so the CLI translates as you. On the `GT` and `GTRuntime` constructors, `devApiKey` is deprecated in favor of `apiKey`.

- [#2205](https://github.com/generaltranslation/gt/pull/2205) [`0e87e42`](https://github.com/generaltranslation/gt/commit/0e87e42ac5d93a1c9ee1f5993d074d4c9a4ae387) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Mark logger and model-provider initializers as pure so downstream bundlers can remove them when unused, keeping constant-only imports such as `libraryDefaultLocale` small.

- [#2205](https://github.com/generaltranslation/gt/pull/2205) [`370c31f`](https://github.com/generaltranslation/gt/commit/370c31f975cd1d2bfa9609ea1827c2900f812665) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Adopt the enriched OpenAPI contract types for runtime translations, download metadata, and action types.

- [#2205](https://github.com/generaltranslation/gt/pull/2205) [`052d499`](https://github.com/generaltranslation/gt/commit/052d499556f3dcf7c6801d2ba91399783608e70b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt init` sets up development credentials without the dashboard wizard. After signing in (or with an explicit `GT_API_KEY`), it lists the projects you can access and lets you pick one, or creates a new project in an organization where you can create projects. It then mints a development key limited to `project:translations:generate` and saves the project ID and that key to `.env.local` under the names your framework expects (for example `NEXT_PUBLIC_`, `VITE_`, `GATSBY_`, `REACT_APP_`, `REDWOOD_ENV_`). Existing `.env.local` lines, comments, and any `GT_API_KEY` are preserved; rerunning replaces only those two variables. A project ID already in `gt.config.json` or the environment is used directly, and setup is skipped when a runtime key for it is already configured. `--config` and `--src` now reach the config written by `gt init`. The shared API adapter gains paginated `listProjects` and `listOrgs` plus `createProjectApiKey`.

- [#2205](https://github.com/generaltranslation/gt/pull/2205) [`abc7fea`](https://github.com/generaltranslation/gt/commit/abc7feaeb8be41709178d34db550d7af36c809af) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Consolidate CLI and Sanity request construction on the shared core API adapter, which now owns `createProject` and exposes raw project-info and job-status loaders for compatibility facades.

- Updated dependencies [[`c734b08`](https://github.com/generaltranslation/gt/commit/c734b084f0a50d1b2787c86ec790403f88803650), [`08e6d82`](https://github.com/generaltranslation/gt/commit/08e6d82df8f02045f43bfcc87b35e9a4ae4a9f69)]:
  - @generaltranslation/api@0.4.0

## 9.4.3

### Patch Changes

- Updated dependencies [[`fde2f0e`](https://github.com/generaltranslation/gt/commit/fde2f0efd4d875b502b1d0bbe5d672abc4babc69)]:
  - @generaltranslation/api@0.3.2

## 9.4.2

### Patch Changes

- Updated dependencies [[`a569f0d`](https://github.com/generaltranslation/gt/commit/a569f0d661ba6b28dc55375b56113a68403e2e8d)]:
  - @generaltranslation/api@0.3.1

## 9.4.1

### Patch Changes

- [#2288](https://github.com/generaltranslation/gt/pull/2288) [`90109bf`](https://github.com/generaltranslation/gt/commit/90109bf9ec4900819023176320629a5069fd7b51) Thanks [@eoinest](https://github.com/eoinest)! - Preserve configured locale identities across negotiation, routing, hooks, cookies, translation loaders, and caches, including when GT services are enabled. For example, configuring `en-gb` keeps that spelling in application-facing values while GT service requests and formatting use `en-GB`.

  Locale negotiation accepts equivalent spellings and returns a configured identity, preserving exact matches between distinct aliases for the same language. This also applies to request-header negotiation: an `Accept-Language` preference of `fr` can resolve to a configured `brand-french` alias. Preserve support for legacy tags such as `sh` and `cnr`, and retain existing custom mappings when validating partial `setConfig()` updates.

  Translation loaders and local filenames must use the configured identity: a loader for configured `en-gb` receives `en-gb`, not `en-GB`. Configure canonical spelling instead if the application requires it. Custom mapping `code` values must use canonical spelling, for example `'en-gb': { code: 'en-GB' }`. Canonicalize locales at GT service boundaries, including nested source-file locales in translation uploads and requests through the shared CLI/Sanity adapter. Require canonical locale codes or explicit custom mappings for CLI commands that use GT translation services. For example, using `en-us` with the API requires `customMapping: { "en-us": { "code": "en-US" } }`; otherwise the command exits with guidance before running the translation workflow. Local-only commands and dry runs retain their existing validation. Restore configured identities in service metadata; without a corresponding requested identity, use the first matching configured locale.

  Align server/browser locale values and expose the configured locale list through `useLocales()`. In Next.js, preserve configured identities in localized paths, route overrides, and locale availability. Resolve unsupported locale preferences before deciding whether to prefix the default locale, and cache locale resolution during middleware initialization.

  For Next.js App Router, read locale and region from server-provided conditions. Setters write request cookies and retain pending values for the refresh callback; hooks keep reading the current server conditions until a new snapshot arrives, including when a locale switch is rejected. Use `router.refresh()` on Next.js 16.1 and newer and a document reload on older versions to avoid stale layout/provider snapshots after middleware redirects. Detect this capability at build time, retain the existing document reload when returning to the default locale, and leave other React integrations' cookie-backed behavior unchanged. This adds no request-time cookie reads and does not change App Router's existing `enableI18n` behavior.

- Updated dependencies [[`90109bf`](https://github.com/generaltranslation/gt/commit/90109bf9ec4900819023176320629a5069fd7b51)]:
  - @generaltranslation/format@0.1.9

## 9.4.0

### Minor Changes

- [#2215](https://github.com/generaltranslation/gt/pull/2215) [`5f5843b`](https://github.com/generaltranslation/gt/commit/5f5843b94066d9ee9c0703722105a189d2a4e3d5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Consolidate base64, file-content, locale-mapping, and job-polling seams in `generaltranslation/internal`, remove the generated API package's workspace dependency surface, and reuse the core helpers in the CLI and Sanity integration. `encodeBase64`, `decodeBase64`, `encodeFileContent`, and `decodeFileContent` are removed from `@generaltranslation/api` (and therefore `generaltranslation/api`); import the `generaltranslation/internal` equivalents instead.

### Patch Changes

- [#2299](https://github.com/generaltranslation/gt/pull/2299) [`50098c6`](https://github.com/generaltranslation/gt/commit/50098c68e33b13585dde418e227cfca1cef3bf7e) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Accept whole markdown and MDX documents on the runtime translate endpoint via the new `fileFormat` entry metadata (`MD` or `MDX`).

- Updated dependencies [[`50098c6`](https://github.com/generaltranslation/gt/commit/50098c68e33b13585dde418e227cfca1cef3bf7e), [`01658bd`](https://github.com/generaltranslation/gt/commit/01658bd018a337a9f2fb8f058195c7ea3d6f534e), [`5f5843b`](https://github.com/generaltranslation/gt/commit/5f5843b94066d9ee9c0703722105a189d2a4e3d5)]:
  - @generaltranslation/api@0.3.0

## 9.3.1

### Patch Changes

- Updated dependencies [[`bf3ce1e`](https://github.com/generaltranslation/gt/commit/bf3ce1eb967e1798c95b78c04313de2c8362932c)]:
  - @generaltranslation/api@0.2.1

## 9.3.0

### Minor Changes

- [#2254](https://github.com/generaltranslation/gt/pull/2254) [`8e59be2`](https://github.com/generaltranslation/gt/commit/8e59be28c129b4b9509ce8897156de3282b2a295) Thanks [@eoinest](https://github.com/eoinest)! - Add Apple `.xcstrings` catalog upload support to the CLI. An `.xcstrings` catalog holds every locale in one file; on upload the CLI extracts a source-only slice (only the catalog's `sourceLanguage` localization per entry) and uploads that as the source document. The slice is serialized with a pinned byte layout and hashed into its `versionId`, so an unchanged catalog re-slices byte-identically and does not re-upload. Configure it under `files.xcstrings` in `gt.config.json`; patterns without `[locale]` are expected because the catalog is shared across locales.

### Patch Changes

- Updated dependencies [[`8e59be2`](https://github.com/generaltranslation/gt/commit/8e59be28c129b4b9509ce8897156de3282b2a295)]:
  - @generaltranslation/api@0.2.0

## 9.2.0

### Minor Changes

- [#2179](https://github.com/generaltranslation/gt/pull/2179) [`4496e16`](https://github.com/generaltranslation/gt/commit/4496e161d7885f329bdfd7f4d04a7a58ed12d9d1) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Expose the generated API SDK from the `generaltranslation/api` subpath.

### Patch Changes

- [#2233](https://github.com/generaltranslation/gt/pull/2233) [`8725a5c`](https://github.com/generaltranslation/gt/commit/8725a5c9235926cf1653a9306cca44045874c0dc) Thanks [@eoinest](https://github.com/eoinest)! - Fix UTF-16 `.strings` and `.stringsdict` files being corrupted or rejected on upload.

  Older Xcode wrote both formats as UTF-16, and legacy repositories still contain them. The CLI read every file as UTF-8 text, so a UTF-16 `.stringsdict` reached the API as mojibake and its XML parser rejected it outright — the file could not be uploaded at all. A UTF-16 `.strings` file did upload, but came back as byte-order-mark-less UTF-8, so every one of them showed as rewritten in `git diff`.

  Encoding is now handled entirely by the CLI, which is the only part of the pipeline that touches the filesystem, and within the CLI by a single module at the disk boundary. Reads decode by byte order mark, so the API only ever receives UTF-8 text. Writes re-encode to the source file's own encoding, which the CLI already knows because it just read that file, so a UTF-16 repository stays UTF-16 and a UTF-8 one gains no byte order mark. This also fixes re-downloading a UTF-16 `.stringsdict` source, which previously produced a file `plutil` rejected with `Unexpected character ã at line 1`.

  If the source file has been moved or deleted since it was uploaded, the translation already on disk is used as the record of the encoding instead, so those files keep their encoding rather than being rewritten as UTF-8.

  The content hash recorded for a downloaded translation is now taken from its decoded text as well, so a file stored in UTF-16 stops reading as edited on every run because its hash had been computed from bytes read as UTF-8.

  A file with no byte order mark is treated as UTF-8 even when its bytes are plainly UTF-16, matching Foundation: `plutil` rejects those files too, so guessing would translate content the platform itself cannot read.

  `DOT_STRINGS` leaves `BINARY_FILE_FORMATS`, which now contains only `LOTTIE`. Every `.strings` file's version id changes once, because it is now hashed from the decoded text rather than the base64 payload, so each one re-translates a single time.

- [#2240](https://github.com/generaltranslation/gt/pull/2240) [`0e5d7e0`](https://github.com/generaltranslation/gt/commit/0e5d7e0efd48f98659a8229f7e48273070981f5b) Thanks [@eoinest](https://github.com/eoinest)! - Send default API and runtime translation requests to `https://api.gtx.dev` while preserving their existing paths and custom URL overrides.

- [#2180](https://github.com/generaltranslation/gt/pull/2180) [`3c33a75`](https://github.com/generaltranslation/gt/commit/3c33a75c738c2f433cfdf4e19d75b189c0100f38) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Route runtime and Sanity API requests through the generated General Translation API SDK while preserving the existing public interfaces and caller-configured runtime timeouts.

- [#2202](https://github.com/generaltranslation/gt/pull/2202) [`6ac4ba3`](https://github.com/generaltranslation/gt/commit/6ac4ba33a0230fb8aecae7c7677cfd38c361bd9c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Expose `spec/openapi.json` through the API and core package exports.

- Updated dependencies [[`3c33a75`](https://github.com/generaltranslation/gt/commit/3c33a75c738c2f433cfdf4e19d75b189c0100f38), [`6ac4ba3`](https://github.com/generaltranslation/gt/commit/6ac4ba33a0230fb8aecae7c7677cfd38c361bd9c), [`33ea383`](https://github.com/generaltranslation/gt/commit/33ea383b5d1593793b0a704b35b8a750ea8c3274)]:
  - @generaltranslation/api@0.1.0

## 9.1.13

### Patch Changes

- [#2228](https://github.com/generaltranslation/gt/pull/2228) [`de66e5f`](https://github.com/generaltranslation/gt/commit/de66e5f41e05f22d51661faacae78b4fb3d86035) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add Android `strings.xml` support to the CLI. Configure an `androidStrings` entry under `files` in `gt.config.json` to upload Android string resources and download the translated per-locale files.

  Translations are written to the resource directory the platform expects, so `fr-CA` becomes `values-fr-rCA` and `zh-Hans` becomes `values-b+zh+Hans`. Android reads the locale out of the directory name and fails the build on one it cannot parse.

- Updated dependencies [[`de66e5f`](https://github.com/generaltranslation/gt/commit/de66e5f41e05f22d51661faacae78b4fb3d86035)]:
  - @generaltranslation/api@0.0.6

## 9.1.12

### Patch Changes

- [#2226](https://github.com/generaltranslation/gt/pull/2226) [`44aabc7`](https://github.com/generaltranslation/gt/commit/44aabc734d99fab4fcab7faedc84d20b5772bde3) Thanks [@eoinest](https://github.com/eoinest)! - Rename the `.strings` and `.stringsdict` file formats. The API format names become `DOT_STRINGS` and `DOT_STRINGSDICT`, and the `gt.config.json` keys under `files` become `dotStrings` and `dotStringsdict`.

  **This is a breaking configuration change.** A `gt.config.json` that still uses `files.strings` or `files.stringsdict` will silently stop matching those files, because the old keys are no longer recognised file types. Rename them to `files.dotStrings` and `files.dotStringsdict`. The file extensions on disk are unchanged, and translated output is still written as `.strings` and `.stringsdict`.

  The old names identified a vendor rather than a file. Apple ships four string formats — `.strings`, `.stringsdict`, `.xcstrings` and `.plist` — so `APPLE_STRINGS` never said which one it meant. The new names identify the extension itself, the way developers say it out loud.

- Updated dependencies [[`44aabc7`](https://github.com/generaltranslation/gt/commit/44aabc734d99fab4fcab7faedc84d20b5772bde3)]:
  - @generaltranslation/api@0.0.5

## 9.1.11

### Patch Changes

- [#2222](https://github.com/generaltranslation/gt/pull/2222) [`091c964`](https://github.com/generaltranslation/gt/commit/091c964b45eba191d6e35bc1cdb93cc3683a3f71) Thanks [@eoinest](https://github.com/eoinest)! - Add Apple `.strings` support to the CLI. Configure a `strings` entry under `files` in `gt.config.json` to upload `.strings` sources and download the translated per-locale files. `.strings` files written as UTF-16 by older versions of Xcode upload correctly: their bytes are sent unmodified so the API can read the byte order mark.

  Fix `save-local` for formats whose content travels base64. It compared the local file against the still-encoded server copy, so a Lottie translation reported an edit on every run. Unchanged files are now recognised, and an edited file whose bytes are not valid UTF-8 is reported by name rather than submitted as unreadable text.

- [#2222](https://github.com/generaltranslation/gt/pull/2222) [`b8a9679`](https://github.com/generaltranslation/gt/commit/b8a96797860f2bb7b12f3c307d47c9b1fead2096) Thanks [@eoinest](https://github.com/eoinest)! - Add Apple `.stringsdict` support to the CLI. Configure a `stringsdict` entry under `files` in `gt.config.json` to upload `.stringsdict` plural rule sources and download the translated per-locale files.

- Updated dependencies [[`091c964`](https://github.com/generaltranslation/gt/commit/091c964b45eba191d6e35bc1cdb93cc3683a3f71), [`b8a9679`](https://github.com/generaltranslation/gt/commit/b8a96797860f2bb7b12f3c307d47c9b1fead2096)]:
  - @generaltranslation/api@0.0.4

## 9.1.10

### Patch Changes

- Updated dependencies [[`0ce6acc`](https://github.com/generaltranslation/gt/commit/0ce6acc7ab27fb392c48b1dbd7cc24bd4c4b7755)]:
  - @generaltranslation/api@0.0.3

## 9.1.9

### Patch Changes

- Updated dependencies [[`ca08766`](https://github.com/generaltranslation/gt/commit/ca0876633182eb01d969d56dea21dd1e88612339)]:
  - @generaltranslation/api@0.0.2

## 9.1.8

### Patch Changes

- [#2178](https://github.com/generaltranslation/gt/pull/2178) [`34845f9`](https://github.com/generaltranslation/gt/commit/34845f92d64fd9c94a712e4710e8958022066b7b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add the generated TypeScript SDK for the General Translation API, derive the core `FileFormat` type from its OpenAPI-generated contract, and retry requests according to method safety and the configured backoff policy.

- Updated dependencies [[`34845f9`](https://github.com/generaltranslation/gt/commit/34845f92d64fd9c94a712e4710e8958022066b7b)]:
  - @generaltranslation/api@0.0.1

## 9.1.7

### Patch Changes

- [#2068](https://github.com/generaltranslation/gt/pull/2068) [`f2204b9`](https://github.com/generaltranslation/gt/commit/f2204b990278865c54d14d337392930ea1ec31bf) Thanks [@eoinest](https://github.com/eoinest)! - Represent React's persisted boolean and null rich-content values in the shared
  JSX wire types used by framework runtimes and translation catalogs.

- [#2070](https://github.com/generaltranslation/gt/pull/2070) [`b05b470`](https://github.com/generaltranslation/gt/commit/b05b4703fbbfd34a3cbee335c786e2e606346167) Thanks [@eoinest](https://github.com/eoinest)! - Accept Vue compiler settings in the shared GT configuration type.

- Updated dependencies [[`f2204b9`](https://github.com/generaltranslation/gt/commit/f2204b990278865c54d14d337392930ea1ec31bf)]:
  - @generaltranslation/format@0.1.8

## 9.1.3-iris.0

### Patch Changes

- f2204b9: Represent React's persisted boolean and null rich-content values in the shared
  JSX wire types used by framework runtimes and translation catalogs.
- b05b470: Accept Vue compiler settings in the shared GT configuration type.
- 5d8b78a: Migrate the package license from FSL-1.1-ALv2 to MIT.
- Updated dependencies [f2204b9]
- Updated dependencies [5d8b78a]
  - @generaltranslation/format@0.1.5-iris.0
  - @generaltranslation/icu@0.1.2-iris.0

## 9.1.6

### Patch Changes

- Updated dependencies [[`bb08d8c`](https://github.com/generaltranslation/gt/commit/bb08d8cc5df87c71dd2a31416087821dbae38aa8)]:
  - @generaltranslation/format@0.1.7

## 9.1.5

### Patch Changes

- Updated dependencies [[`d0ae632`](https://github.com/generaltranslation/gt/commit/d0ae632ac0cd53600f6b893c23754dde06fbe808)]:
  - @generaltranslation/format@0.1.6

## 9.1.4

### Patch Changes

- [#2059](https://github.com/generaltranslation/gt/pull/2059) [`6607925`](https://github.com/generaltranslation/gt/commit/660792523b15d2e43e9752ea599e5229c1b45bc7) Thanks [@rupaut98](https://github.com/rupaut98)! - Fall back to `plural` or `other` for the `zero` and `one` plural categories.

## 9.1.3

### Patch Changes

- [#2074](https://github.com/generaltranslation/gt/pull/2074) [`240a65e`](https://github.com/generaltranslation/gt/commit/240a65e9305a74cdfd4df07537fb4cfae8a2eac8) Thanks [@eoinest](https://github.com/eoinest)! - Migrate the package license from FSL-1.1-ALv2 to MIT.

- Updated dependencies [[`240a65e`](https://github.com/generaltranslation/gt/commit/240a65e9305a74cdfd4df07537fb4cfae8a2eac8)]:
  - @generaltranslation/format@0.1.5
  - @generaltranslation/icu@0.1.2

## 9.1.2

### Patch Changes

- [#2017](https://github.com/generaltranslation/gt/pull/2017) [`b00b93e`](https://github.com/generaltranslation/gt/commit/b00b93eb3b830b8528ef3dbd5f503ff76d1b338a) Thanks [@logflash](https://github.com/logflash)! - Add opt-in `<T>` id-tagging (`_tagIds`). When enabled via `withGTConfig(config, { _tagIds: true })`, each `<T>`/`<Tx>` exposes its published-translation hash as a `data-_gt-hash` attribute, so tooling (localized replay, in-context QA) can map a rendered DOM node back to its published translation. Off by default; apps not using it pay nothing. No effect on `gt()` strings, and DOM-only — skipped on React Native.

  Span injection is kept to the minimum necessary: when a `<T>` renders a single host element the attribute is placed directly on that element (no wrapper), so `<T>` keeps copying the source 1:1 and stays valid inside parents that reject a `<span>` (e.g. `<tr>`/`<select>`/`<ul>`). A layout-neutral `display:contents` span is injected only when there is no element to carry the attribute (bare text or a fragment).

## 9.1.1

### Patch Changes

- [#2018](https://github.com/generaltranslation/gt/pull/2018) [`9b3eb92`](https://github.com/generaltranslation/gt/commit/9b3eb92fb1a916b5f47d15f51a9f39f6c62840a9) Thanks [@eoinest](https://github.com/eoinest)! - Preserve proper-noun casing when diagnostic reasons are combined into user-facing messages.

## 9.1.0

### Minor Changes

- [#1994](https://github.com/generaltranslation/gt/pull/1994) [`bd961d1`](https://github.com/generaltranslation/gt/commit/bd961d1474547f7c6d470583c1b1190dce0112ca) Thanks [@logflash](https://github.com/logflash)! - Add Lottie file support and project font syncing.
  - Support `.lottie` files as a new `LOTTIE` file format. Lottie bundles are binary (zip), so their content is carried base64-encoded end-to-end — including existing translated `.lottie` targets on `gt upload` — and skips the UTF-8 encode/decode and text merge paths (new `isBinaryFileFormat` / `BINARY_FILE_FORMATS` exports). Lottie translations are processed asynchronously and require the `gt stage` + `gt download` flow, so `gt translate` now exits with an error pointing users there when a project has Lottie files and staging isn't enabled. (As before, enabling staging makes `gt translate` download staged results rather than translating inline.)
  - Reject `.lottie` files that use After Effects expressions (executable code): the upload fails and names every offending file, since expression-driven text can't be translated safely.
  - Add `GT.uploadFonts` and a `fonts` config option (include/exclude globs) so project fonts are synced to the API before translating formats that need them (including during `gt stage`, so async Lottie jobs get the real fonts). Globs resolve from the project root. Font sync is idempotent and non-fatal on failure.
  - Keep staged lock entries staged until every configured locale has downloaded, and only require `_versionId` for `gt download` when an inline GTJSON template is part of the download and config IDs aren't omitted (staged downloads resolve versions from `gt-lock.json`, file-only projects never have a `_versionId`, and `omitConfigIds` projects use the GTJSON's own content-derived version).

## 9.0.5

### Patch Changes

- [#1889](https://github.com/generaltranslation/gt/pull/1889) [`29cd6b8`](https://github.com/generaltranslation/gt/commit/29cd6b89f3587d3253cfadde6bec925d8697324b) Thanks [@bgub](https://github.com/bgub)! - Allow `awaitJobs()` to poll job IDs directly and reuse that shared polling implementation for CLI and Sanity project setup.

- Updated dependencies [[`e55aaa9`](https://github.com/generaltranslation/gt/commit/e55aaa9cfdf6dfe3ab96d0eea927f255b66cd20d)]:
  - @generaltranslation/icu@0.1.1
  - @generaltranslation/format@0.1.4

## 9.0.4

### Patch Changes

- [#1974](https://github.com/generaltranslation/gt/pull/1974) [`bbf4eb0`](https://github.com/generaltranslation/gt/commit/bbf4eb0cf77160baa615776619acd7afe35697ba) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Add opt-in locale routing for TanStack Start. Setting `localeRouting` in `gt.config.json` makes `gtMiddleware` prioritize locale path prefixes and updates client locale changes to keep the pathname in sync while leaving the default locale unprefixed.

- [#1929](https://github.com/generaltranslation/gt/pull/1929) [`f53bb5e`](https://github.com/generaltranslation/gt/commit/f53bb5ea4b4989a2a4ad3aebf464011f01e029ad) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Replace the FormatJS ICU parser and runtime formatter dependencies with the new dependency-free `@generaltranslation/icu` package.

- Updated dependencies [[`f53bb5e`](https://github.com/generaltranslation/gt/commit/f53bb5ea4b4989a2a4ad3aebf464011f01e029ad)]:
  - @generaltranslation/icu@0.1.0
  - @generaltranslation/format@0.1.3

## 9.0.3

### Patch Changes

- [#1916](https://github.com/generaltranslation/gt/pull/1916) [`c658e7e`](https://github.com/generaltranslation/gt/commit/c658e7e1f6929965e3752a6828e3658dd8c527a8) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Unify `gt.config.json` types so complete config objects can be spread into compiler plugins and runtime initializers while file settings remain optional.

## 9.0.2

### Patch Changes

- [#1895](https://github.com/generaltranslation/gt/pull/1895) [`5d93858`](https://github.com/generaltranslation/gt/commit/5d9385872eb041af0991fc273d5eddd7a032e584) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Resolve custom source-locale aliases before uploading translation files.

- [#1897](https://github.com/generaltranslation/gt/pull/1897) [`5721267`](https://github.com/generaltranslation/gt/commit/57212672a595c8c8578366636767bcbfe8ab6e57) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Allow `setupProject` callers to pass only the branch, file, and version IDs that the API request uses.

- [#1896](https://github.com/generaltranslation/gt/pull/1896) [`8b9b440`](https://github.com/generaltranslation/gt/commit/8b9b4404b703b552b9aa327dc0ae85fce584c97c) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Correct the shipped `checkJobStatus` example to pass the timeout as a number.

## 9.0.1

### Patch Changes

- [#1880](https://github.com/generaltranslation/gt/pull/1880) [`3ad93f8`](https://github.com/generaltranslation/gt/commit/3ad93f89da099ef345b707bf37db425662d87e2a) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Deprecate the `id` option in `hashSource` ahead of its removal in the next major version.

## 9.0.0

### Major Changes

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`e12fb17`](https://github.com/generaltranslation/gt/commit/e12fb17d41cfa5fa231e64fe70423434739ea985) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Prepare Odysseus major releases for core runtime packages.

### Patch Changes

- [#1818](https://github.com/generaltranslation/gt/pull/1818) [`b72c30b`](https://github.com/generaltranslation/gt/commit/b72c30bc603562310a51b656fb003f1486315a8a) Thanks [@bgub](https://github.com/bgub)! - Clean up the `generaltranslation` public API surface for the next major.

  Removes the unused `generaltranslation/core` subpath, stale endpoint types, duplicate `ApiError` accessors, and dead `/internal` exports. Moves `API_VERSION` to `generaltranslation/internal`, exports the derivation helpers from the public root, and points `gt-i18n` at that public entry.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`72e9e16`](https://github.com/generaltranslation/gt/commit/72e9e1643797be8e4ae1453897fd0b023fce2674) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Split the runtime surface of the GT class (locale management, formatting, runtime translation) into a GTRuntime base class exported from the new `generaltranslation/runtime` entry point. The SDK runtime (gt-i18n's I18nConfig, gt-next middleware) now constructs GTRuntime, so production browser bundles no longer ship the project/file management API client (enqueueFiles, uploads, downloads, etc.). The GT class extends GTRuntime and keeps its full API for the CLI and other tooling. Also import getLocaleProperties from @generaltranslation/format directly in react-core so client bundles don't reach the full core entry.

- [#1809](https://github.com/generaltranslation/gt/pull/1809) [`5adeede`](https://github.com/generaltranslation/gt/commit/5adeede157922d547a33a078d0f527f572c9a8b4) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Trigger an odysseus prerelease patch for generaltranslation.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`d48604e`](https://github.com/generaltranslation/gt/commit/d48604e2171aa84c76873cacb6eb8d43c2f17546) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Trigger an odysseus prerelease patch for all publishable packages.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`5752fe8`](https://github.com/generaltranslation/gt/commit/5752fe81bf5b5deaae878638e0de99959bf719be) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Organize package entrypoint exports and replace re-export-only imports with direct export declarations.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`97dc7f4`](https://github.com/generaltranslation/gt/commit/97dc7f4818476a319a54b1519e994a62d5a9a3a5) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Remove default exports from package entrypoints and internal source modules.

  Use named imports for affected public entrypoints, including `import { plugin } from 'gt-react-native/plugin'`. The `gt-next/link` entrypoint keeps its default export to match `next/link`.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`693288d`](https://github.com/generaltranslation/gt/commit/693288d632c42b923920a2fdd9ae2babc1bc28f5) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Remove internal source barrel exports and update imports to reference defining files directly.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`2e85ebd`](https://github.com/generaltranslation/gt/commit/2e85ebd1528a4f99a8e36e1d8d6714a639040596) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Import the FormatJS `TYPE` runtime enum from the parser entrypoint so Vite dev does not request the CommonJS `types.js` subpath as a browser ESM module.

- [#1814](https://github.com/generaltranslation/gt/pull/1814) [`d5cf2d3`](https://github.com/generaltranslation/gt/commit/d5cf2d34f412ad49e8b2818fe788b870a5964d65) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Vendor the FormatJS ICU AST printer so the ESM internal build no longer imports the CommonJS `printer.js` subpath, which Vite-based dev servers (e.g. TanStack Start) cannot load. Serialized output is byte-identical, so hashes are unchanged.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`4986567`](https://github.com/generaltranslation/gt/commit/498656728741898a56ae348a536107bd92f95c04) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Remove the v8-era backwards-compatibility shim from `generaltranslation`.

  Deletes `src/backwards-compatability/` (`dataConversion`, `oldTypes`, `typeChecking`, `oldHashJsxChildren`) and its 26 re-exports from `generaltranslation/internal` — the old↔new JSX/variable-format converters, legacy type guards, and the legacy hashers. These had no consumers anywhere in the libraries; the old format they bridged is no longer produced. Safe to drop in the next major. ~477 LOC removed from the `/internal` entry.

- [#1439](https://github.com/generaltranslation/gt/pull/1439) [`795edc8`](https://github.com/generaltranslation/gt/commit/795edc8a2b3e91fc9801d726f4b5cd6fbbc98fb0) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Remove the unused `hashTemplate` export from `generaltranslation/id`. It had no consumers anywhere in the libraries. `hashSource`/`hashString` are unchanged.

- Updated dependencies [[`d48604e`](https://github.com/generaltranslation/gt/commit/d48604e2171aa84c76873cacb6eb8d43c2f17546), [`88f3a2e`](https://github.com/generaltranslation/gt/commit/88f3a2e0f304fdd19891afac0b41954edc9497c6), [`5752fe8`](https://github.com/generaltranslation/gt/commit/5752fe81bf5b5deaae878638e0de99959bf719be)]:
  - @generaltranslation/format@0.1.2

## 9.0.0-odysseus.6

### Patch Changes

- b72c30b: Clean up the `generaltranslation` public API surface for the next major.

  Removes the unused `generaltranslation/core` subpath, stale endpoint types, duplicate `ApiError` accessors, and dead `/internal` exports. Moves `API_VERSION` to `generaltranslation/internal`, exports the derivation helpers from the public root, and points `gt-i18n` at that public entry.

- d5cf2d3: Vendor the FormatJS ICU AST printer so the ESM internal build no longer imports the CommonJS `printer.js` subpath, which Vite-based dev servers (e.g. TanStack Start) cannot load. Serialized output is byte-identical, so hashes are unchanged.

## 9.0.0-odysseus.5

### Patch Changes

- 72e9e16: Split the runtime surface of the GT class (locale management, formatting, runtime translation) into a GTRuntime base class exported from the new `generaltranslation/runtime` entry point. The SDK runtime (gt-i18n's I18nConfig, gt-next middleware) now constructs GTRuntime, so production browser bundles no longer ship the project/file management API client (enqueueFiles, uploads, downloads, etc.). The GT class extends GTRuntime and keeps its full API for the CLI and other tooling. Also import getLocaleProperties from @generaltranslation/format directly in react-core so client bundles don't reach the full core entry.
- 5adeede: Trigger an odysseus prerelease patch for generaltranslation.
- 2e85ebd: Import the FormatJS `TYPE` runtime enum from the parser entrypoint so Vite dev does not request the CommonJS `types.js` subpath as a browser ESM module.

## 9.0.0-odysseus.4

### Patch Changes

- 26faa87: Remove the unused `hashTemplate` export from `generaltranslation/id`. It had no consumers anywhere in the libraries. `hashSource`/`hashString` are unchanged.

## 9.0.0-odysseus.3

### Patch Changes

- b1eef00: Remove the v8-era backwards-compatibility shim from `generaltranslation`.

  Deletes `src/backwards-compatability/` (`dataConversion`, `oldTypes`, `typeChecking`, `oldHashJsxChildren`) and its 26 re-exports from `generaltranslation/internal` — the old↔new JSX/variable-format converters, legacy type guards, and the legacy hashers. These had no consumers anywhere in the libraries; the old format they bridged is no longer produced. Safe to drop in the next major. ~477 LOC removed from the `/internal` entry.

## 9.0.0-odysseus.2

### Patch Changes

- [#1678](https://github.com/generaltranslation/gt/pull/1678) [`4b97bc3`](https://github.com/generaltranslation/gt/commit/4b97bc360b2869bbb6e5f214589ef84f6d58a660) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Organize package entrypoint exports and replace re-export-only imports with direct export declarations.

- [#1676](https://github.com/generaltranslation/gt/pull/1676) [`020c6bd`](https://github.com/generaltranslation/gt/commit/020c6bdd8c604bc07d80d75e8ea2ace1e70d7447) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Remove default exports from package entrypoints and internal source modules.

  Use named imports for affected public entrypoints, including `import { plugin } from 'gt-react-native/plugin'`. The `gt-next/link` entrypoint keeps its default export to match `next/link`.

- Updated dependencies [[`4b97bc3`](https://github.com/generaltranslation/gt/commit/4b97bc360b2869bbb6e5f214589ef84f6d58a660)]:
  - @generaltranslation/format@0.1.2-odysseus.1

## 9.0.0-odysseus.1

### Patch Changes

- [#1677](https://github.com/generaltranslation/gt/pull/1677) [`87d6320`](https://github.com/generaltranslation/gt/commit/87d6320d271a1bf455f4e283dc1bb23893c7ba64) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Remove internal source barrel exports and update imports to reference defining files directly.

## 9.0.0-odysseus.0

### Major Changes

- [#1627](https://github.com/generaltranslation/gt/pull/1627) [`bd0d788`](https://github.com/generaltranslation/gt/commit/bd0d7883601a183a31b47b36ea4ea2dca69c62d0) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Prepare Odysseus major releases for core runtime packages.

### Patch Changes

- [#1508](https://github.com/generaltranslation/gt/pull/1508) [`cc1499d`](https://github.com/generaltranslation/gt/commit/cc1499d12789ffd7ee3c6ca20d2eec734a1c9575) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Trigger an odysseus prerelease patch for all publishable packages.

- Updated dependencies [[`cc1499d`](https://github.com/generaltranslation/gt/commit/cc1499d12789ffd7ee3c6ca20d2eec734a1c9575), [`620621a`](https://github.com/generaltranslation/gt/commit/620621aceeafedbb958884cacc5495736191b065)]:
  - @generaltranslation/format@0.1.2-odysseus.0

## 8.2.18

### Patch Changes

- [#1648](https://github.com/generaltranslation/gt/pull/1648) [`9709a2f`](https://github.com/generaltranslation/gt/commit/9709a2f2b97b9d8239298e39bb31e57692bbffd8) Thanks [@brian-lou](https://github.com/brian-lou)! - Use `gt-project-id` instead of `x-gt-project-id` for API request headers. Update the API key header to use standard `Authorization: Bearer <api-key>` prefix.

## 8.2.17

### Patch Changes

- [#1635](https://github.com/generaltranslation/gt/pull/1635) [`3197028`](https://github.com/generaltranslation/gt/commit/319702855a7b129f95217d41be9f2402680a2f01) Thanks [@brian-lou](https://github.com/brian-lou)! - Add retry mechanism for rate limits

## 8.2.16

### Patch Changes

- [#1460](https://github.com/generaltranslation/gt/pull/1460) [`e041312`](https://github.com/generaltranslation/gt/commit/e04131263dd61e469db977bcc196dc1283e773d0) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: escape characters in declareVar() for source locale consumed by condenseVars()

## 8.2.19

### Patch Changes

- [#1786](https://github.com/generaltranslation/gt/pull/1786) [`6945a98`](https://github.com/generaltranslation/gt/commit/6945a9871ea260dd999dcb2246c48b21134721f6) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add `requiresReview`

## 8.2.18

### Patch Changes

- [#1648](https://github.com/generaltranslation/gt/pull/1648) [`9709a2f`](https://github.com/generaltranslation/gt/commit/9709a2f2b97b9d8239298e39bb31e57692bbffd8) Thanks [@brian-lou](https://github.com/brian-lou)! - Use `gt-project-id` instead of `x-gt-project-id` for API request headers. Update the API key header to use standard `Authorization: Bearer <api-key>` prefix.

## 8.2.17

### Patch Changes

- [#1635](https://github.com/generaltranslation/gt/pull/1635) [`3197028`](https://github.com/generaltranslation/gt/commit/319702855a7b129f95217d41be9f2402680a2f01) Thanks [@brian-lou](https://github.com/brian-lou)! - Add retry mechanism for rate limits

## 8.2.16

### Patch Changes

- [#1460](https://github.com/generaltranslation/gt/pull/1460) [`e041312`](https://github.com/generaltranslation/gt/commit/e04131263dd61e469db977bcc196dc1283e773d0) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: escape characters in declareVar() for source locale consumed by condenseVars()

## 8.2.15

### Patch Changes

- [#1416](https://github.com/generaltranslation/gt/pull/1416) [`bb3624e`](https://github.com/generaltranslation/gt/commit/bb3624e58546c334c04370a1f5a262238bd040fa) Thanks [@bgub](https://github.com/bgub)! - Honor custom locale region display-name overrides and simplify shared locale formatting helpers.

- [#1419](https://github.com/generaltranslation/gt/pull/1419) [`a877a2a`](https://github.com/generaltranslation/gt/commit/a877a2a5bd5ca47b199c6caf53a6d60d96e3a300) Thanks [@bgub](https://github.com/bgub)! - Improve diagnostic messages and package-local diagnostic formatting.

- Updated dependencies [[`bb3624e`](https://github.com/generaltranslation/gt/commit/bb3624e58546c334c04370a1f5a262238bd040fa)]:
  - @generaltranslation/format@0.1.1

## 8.2.14

### Patch Changes

- [#1397](https://github.com/generaltranslation/gt/pull/1397) [`73f3ac1`](https://github.com/generaltranslation/gt/commit/73f3ac1308df11c1e6230c13c1999bfc5f6afc99) Thanks [@bgub](https://github.com/bgub)! - Extract locale and formatting primitives into the new `@generaltranslation/format` package and update `generaltranslation/core` to re-export the shared helpers.

- [#1408](https://github.com/generaltranslation/gt/pull/1408) [`425d3e4`](https://github.com/generaltranslation/gt/commit/425d3e4e6c61afd108c65c27f7693ba2470b33c6) Thanks [@bgub](https://github.com/bgub)! - Use @generaltranslation/format directly for shared formatting and locale helpers.

- Updated dependencies [[`73f3ac1`](https://github.com/generaltranslation/gt/commit/73f3ac1308df11c1e6230c13c1999bfc5f6afc99)]:
  - @generaltranslation/format@0.1.0

## 8.2.13

### Patch Changes

- [#1379](https://github.com/generaltranslation/gt/pull/1379) [`e88fd39`](https://github.com/generaltranslation/gt/commit/e88fd399683868d5af1fe2b0ba2974fe5b17d7a7) Thanks [@bgub](https://github.com/bgub)! - Tighten public and API metadata types, and handle metadata entries without hashes in the CLI.

- [#1387](https://github.com/generaltranslation/gt/pull/1387) [`95f852a`](https://github.com/generaltranslation/gt/commit/95f852ae086ac79d2c446f4d3072d8fd18688796) Thanks [@bgub](https://github.com/bgub)! - Reduce explicit any usage in core and Next.js types.

## 8.2.12

### Patch Changes

- [#1364](https://github.com/generaltranslation/gt/pull/1364) [`9eae4d9`](https://github.com/generaltranslation/gt/commit/9eae4d93476688b621c739683c8bac64cbf50bf0) Thanks [@pie575](https://github.com/pie575)! - Update Derive docs comments

## 8.2.11

### Patch Changes

- [#1308](https://github.com/generaltranslation/gt/pull/1308) [`fecaf93`](https://github.com/generaltranslation/gt/commit/fecaf93d1dcae65598b3f81b8eeabaeb35be13c6) Thanks [@bgub](https://github.com/bgub)! - Add shared cache expiry, batching, and runtime translation configuration to I18nManager.

## 8.2.10

### Patch Changes

- [#1276](https://github.com/generaltranslation/gt/pull/1276) [`20276d0`](https://github.com/generaltranslation/gt/commit/20276d03cc1494e79d93d9dc131eee2815a4fae6) Thanks [@bgub](https://github.com/bgub)! - Fix locale emoji fallback handling for language exception locales and document supported flag regions.

## 8.2.9

### Patch Changes

- [#1278](https://github.com/generaltranslation/gt/pull/1278) [`ce0933a`](https://github.com/generaltranslation/gt/commit/ce0933ab102d34a0c38634f7c2b0d634c9a620a8) Thanks [@bgub](https://github.com/bgub)! - Add a `generaltranslation/core` entrypoint for locale and formatting helpers, and update `gt-i18n` to consume it where possible.

## 8.2.8

### Patch Changes

- [#1248](https://github.com/generaltranslation/gt/pull/1248) [`b12d57d`](https://github.com/generaltranslation/gt/commit/b12d57dab1d5cb1f602c5ac24a702b48cda7f11e) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Add PO/POT file format support and transformFormat plumbing for API uploads and CLI file downloads.

## 8.2.7

### Patch Changes

- [#1246](https://github.com/generaltranslation/gt/pull/1246) [`e3a8008`](https://github.com/generaltranslation/gt/commit/e3a8008ed0a3ab82d053f549265f9de7829e94c5) Thanks [@bgub](https://github.com/bgub)! - Migrate build tooling from Rollup to tsdown (Rolldown). No public API changes. Output filenames simplified (e.g. `index.cjs.min.cjs` → `index.cjs`), minification removed (consumers bundle with their own minifier).

- [#1251](https://github.com/generaltranslation/gt/pull/1251) [`fc3c699`](https://github.com/generaltranslation/gt/commit/fc3c699d2c952710cc975e26629ac309063dcbc7) Thanks [@bgub](https://github.com/bgub)! - Declare `sideEffects` in each package's `package.json` to enable tree-shaking in consumer bundlers (webpack, esbuild, Rollup). Packages with no module-scope side effects are marked `"sideEffects": false`. Packages with intentional side-effect entry points (`gt-react/browser`, `gt-react/macros`, `gt-next` server entries, `gt-react-native` TurboModule spec) list those files explicitly so they are preserved.

## 8.2.6

### Patch Changes

- [#1240](https://github.com/generaltranslation/gt/pull/1240) [`8b75420`](https://github.com/generaltranslation/gt/commit/8b7542091233fb2c87284a365cc9ab8ce70371d3) Thanks [@bgub](https://github.com/bgub)! - Replace crypto-js with @noble/hashes for SHA-256 hashing

## 8.2.5

### Patch Changes

- [#1218](https://github.com/generaltranslation/gt/pull/1218) [`02ef6fc`](https://github.com/generaltranslation/gt/commit/02ef6fcbd979247b9157e768e5a07b3285aaa6ec) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat(react/browser): dev hot reload

## 8.2.4

### Patch Changes

- [#1214](https://github.com/generaltranslation/gt/pull/1214) [`151f516`](https://github.com/generaltranslation/gt/commit/151f51686e52e70176f659a5d297a074a17fe20f) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: bundle deps to support gt-tanstack-start

## 8.2.3

### Patch Changes

- [#1207](https://github.com/generaltranslation/gt/pull/1207) [`792f96d`](https://github.com/generaltranslation/gt/commit/792f96d92386985f424bd40f678564b2371b8b47) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: runtime translation

## 8.2.2

### Patch Changes

- [#1158](https://github.com/generaltranslation/gt/pull/1158) [`5b85ccd`](https://github.com/generaltranslation/gt/commit/5b85ccd80b93b91eae9c873b258a13b6a57443c8) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - add auto injection for jsx translation

## 8.2.1

### Patch Changes

- [#1161](https://github.com/generaltranslation/gt/pull/1161) [`eca3d8d`](https://github.com/generaltranslation/gt/commit/eca3d8d8298969258bb4ab576b698c48cfbc318f) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Update logo blocks in READMEs

## 8.2.0

### Minor Changes

- [#1153](https://github.com/generaltranslation/gt/pull/1153) [`df6bea8`](https://github.com/generaltranslation/gt/commit/df6bea819a4274018d6d99c7d3e00e7c5372ccbc) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Add `<RelativeTime>` component for localized relative time formatting
  - New `<RelativeTime>` component with two usage modes:
    - Auto-select unit from a Date: `<RelativeTime>{someDate}</RelativeTime>` → "2 hours ago"
    - Explicit value + unit: `<RelativeTime value={-1} unit="day" />` → "yesterday"
  - Core: `_selectRelativeTimeUnit()` auto-selects the best unit (seconds → minutes → hours → days → weeks → months → years)
  - Core: `formatRelativeTimeFromDate()` standalone function and `GT.formatRelativeTimeFromDate()` class method
  - Week unit included in auto-selection thresholds (7-27 days)
  - CLI, compiler, and SWC plugin updated to recognize `RelativeTime` as a variable component

### Patch Changes

- [#1160](https://github.com/generaltranslation/gt/pull/1160) [`9d2349c`](https://github.com/generaltranslation/gt/commit/9d2349cfc41862d9e3d8364659b678055b9fa290) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Adding translation tagging

## 8.1.23

### Patch Changes

- [#1147](https://github.com/generaltranslation/gt/pull/1147) [`d7d9b99`](https://github.com/generaltranslation/gt/commit/d7d9b9952f3a96dde2b89f206d47c491d503727f) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - chore: add support for multiple format types

## 8.1.22

### Patch Changes

- [#1145](https://github.com/generaltranslation/gt/pull/1145) [`16521f8`](https://github.com/generaltranslation/gt/commit/16521f83be814ca75be7956b00fc644e60f72e8e) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: add string datatype formatting

## 8.1.21

### Patch Changes

- [#1142](https://github.com/generaltranslation/gt/pull/1142) [`d688831`](https://github.com/generaltranslation/gt/commit/d688831d124f9719357100a93e5a7c37729e751e) Thanks [@brian-lou](https://github.com/brian-lou)! - Add new helper awaitJobs() function

- [#1140](https://github.com/generaltranslation/gt/pull/1140) [`46e089c`](https://github.com/generaltranslation/gt/commit/46e089c63725acc2c478a4c1965bebd6f2d2cc0e) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Adding staged status to `gt-lock.json`, adding `useLatestAvailableVersion` flag to core download

## 8.1.20

### Patch Changes

- [#1125](https://github.com/generaltranslation/gt/pull/1125) [`c3f8a78`](https://github.com/generaltranslation/gt/commit/c3f8a782f692fd69998a44b8116a3adfab6ea7c8) Thanks [@moss-bryophyta](https://github.com/moss-bryophyta)! - Fix logo URLs in README files (updated to `/brand/gt-logo-*.svg`)

## 8.1.19

### Patch Changes

- [#1129](https://github.com/generaltranslation/gt/pull/1129) [`aabe764`](https://github.com/generaltranslation/gt/commit/aabe76422bfbba80ed3453667f82f01b1a195281) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: derivation support for the t macro

## 8.1.18

### Patch Changes

- [#1122](https://github.com/generaltranslation/gt/pull/1122) [`6d516a7`](https://github.com/generaltranslation/gt/commit/6d516a784f1192f7758689fcf4557e8a19de740a) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Adding CDN publishing for all file types

## 8.1.17

### Patch Changes

- [#1062](https://github.com/generaltranslation/gt/pull/1062) [`2274e23`](https://github.com/generaltranslation/gt/commit/2274e23d448c8a96d661d30e5c7fc737814c1fb0) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - refactor: rename static to derive, and deprecate static

## 8.1.16

### Patch Changes

- [#1099](https://github.com/generaltranslation/gt/pull/1099) [`e364093`](https://github.com/generaltranslation/gt/commit/e3640931cf0ca2df08dcadbae30b1668e14a3ed8) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add twilio json support for cli

## 8.1.15

### Patch Changes

- [#1096](https://github.com/generaltranslation/gt/pull/1096) [`1793010`](https://github.com/generaltranslation/gt/commit/1793010ea33ceceba307832195433ff3b7f1143e) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: remove required branchId field for enqueue

## 8.1.14

### Patch Changes

- [#1085](https://github.com/generaltranslation/gt/pull/1085) [`dad7824`](https://github.com/generaltranslation/gt/commit/dad78246d164b201d4fc14c89213cc04f21c8b76) Thanks [@brian-lou](https://github.com/brian-lou)! - feat: Auth wizard supports both types of key creation

## 8.1.13

### Patch Changes

- [#1061](https://github.com/generaltranslation/gt/pull/1061) [`21b3304`](https://github.com/generaltranslation/gt/commit/21b33040774f9638fdf7edcfcf7170246a36fbec) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: language direction browser compatibility

## 8.1.12

### Patch Changes

- [#1046](https://github.com/generaltranslation/gt/pull/1046) [`47918b7`](https://github.com/generaltranslation/gt/commit/47918b7a4c38967fe2148d972f0a3c740e0bc25d) Thanks [@brian-lou](https://github.com/brian-lou)! - Update /translate endpoint

## 8.1.11

### Patch Changes

- [#1034](https://github.com/generaltranslation/gt/pull/1034) [`7cd02ba`](https://github.com/generaltranslation/gt/commit/7cd02ba200c8645de01527a88f7cf32346e67d12) Thanks [@brian-lou](https://github.com/brian-lou)! - Modularize API logic; add retry for 5XX errors

## 8.1.10

### Patch Changes

- [#1024](https://github.com/generaltranslation/gt/pull/1024) [`9e99e94`](https://github.com/generaltranslation/gt/commit/9e99e945cbf9e31990930e3428468f64d7240da5) Thanks [@archie-mckenzie](https://github.com/archie-mckenzie)! - added custom emoji for 419 region code

## 8.1.9

### Patch Changes

- [#989](https://github.com/generaltranslation/gt/pull/989) [`4a66903`](https://github.com/generaltranslation/gt/commit/4a669031f74a0b20783709752ab7fc0ab40869df) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - chore: set up i18n base

## 8.1.8

### Patch Changes

- [#981](https://github.com/generaltranslation/gt/pull/981) [`fca3a25`](https://github.com/generaltranslation/gt/commit/fca3a2583eb7f21bc3ef13516351d479f7bef882) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Handling source file movement to persist existing translations instead of retranslating

## 8.1.7

### Patch Changes

- [#960](https://github.com/generaltranslation/gt/pull/960) [`eb07e8c`](https://github.com/generaltranslation/gt/commit/eb07e8ce1b610551437b40f96c72ac76d0af7b67) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - chore: upload shared id for static content

## 8.1.6

### Patch Changes

- [#950](https://github.com/generaltranslation/gt/pull/950) [`feada39`](https://github.com/generaltranslation/gt/commit/feada3918ad78a1584f07245ac158c2d994a38da) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - chore: datefns format support base

## 8.1.5

### Patch Changes

- [#908](https://github.com/generaltranslation/gt/pull/908) [`1e7e52f`](https://github.com/generaltranslation/gt/commit/1e7e52f3a77835887ff187ffeb99d6e3dc2a9e6c) Thanks [@brian-lou](https://github.com/brian-lou)! - Fix timeout logic; Refactor upload command

## 8.1.4

### Patch Changes

- [#806](https://github.com/generaltranslation/gt/pull/806) [`d59dd40`](https://github.com/generaltranslation/gt/commit/d59dd40e7b042e2bb4e718f17f3b2e764165151f) Thanks [@archie-mckenzie](https://github.com/archie-mckenzie)! - feat: declareStatic()

## 8.1.3

### Patch Changes

- [#883](https://github.com/generaltranslation/gt/pull/883) [`e113d8d`](https://github.com/generaltranslation/gt/commit/e113d8d8fb5e37f45a4aa77544e8f4666519bfe8) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Send file paths in translation metadata

## 8.1.2

### Patch Changes

- [#880](https://github.com/generaltranslation/gt/pull/880) [`3dc7b64`](https://github.com/generaltranslation/gt/commit/3dc7b6460cd05ddcb656a247602f4f50b06312fd) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Hotfix: sending format metadata to the API during build time translation

## 8.1.1

### Patch Changes

- [#860](https://github.com/generaltranslation/gt/pull/860) [`37bac4c`](https://github.com/generaltranslation/gt/commit/37bac4ce11689a2f729efbcb2e052205447a7f71) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - chore: support for max char

## 8.1.0

### Minor Changes

- [#872](https://github.com/generaltranslation/gt/pull/872) [`3e8ceb4`](https://github.com/generaltranslation/gt/commit/3e8ceb4526530d38eae469b05e8bf273d5ca05ac) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: formatCutoff()

## 8.0.6

### Patch Changes

- [#857](https://github.com/generaltranslation/gt/pull/857) [`997a5df`](https://github.com/generaltranslation/gt/commit/997a5df6ac355b49a77e768935f9017af689de21) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - chore: compatibility for maxChars

## 8.0.5

### Patch Changes

- [#833](https://github.com/generaltranslation/gt/pull/833) [`30a04f9`](https://github.com/generaltranslation/gt/commit/30a04f955c64013daf2a32480fb33b3d4e08d678) Thanks [@brian-lou](https://github.com/brian-lou)! - Add txt file translation support

## 8.0.4

### Patch Changes

- [#816](https://github.com/generaltranslation/gt/pull/816) [`e42a442`](https://github.com/generaltranslation/gt/commit/e42a44280442e588b82b3fe1aff52f1e53aa8605) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add gt-i18n, a pure js library for translation

## 8.0.3

### Patch Changes

- [#823](https://github.com/generaltranslation/gt/pull/823) [`afbd29a`](https://github.com/generaltranslation/gt/commit/afbd29a34b051c76fce387269c4eb4a2e00a5831) Thanks [@brian-lou](https://github.com/brian-lou)! - Deprecate old 'setup' command -> Use 'init' instead. New 'setup' command runs project setup

## 8.0.2

### Patch Changes

- [#815](https://github.com/generaltranslation/gt/pull/815) [`e7d25b0`](https://github.com/generaltranslation/gt/commit/e7d25b06a3e1d7ca404d64257570b88e7b0d1915) Thanks [@brian-lou](https://github.com/brian-lou)! - Batch enqueue jobs

## 8.0.1

### Patch Changes

- [#801](https://github.com/generaltranslation/gt/pull/801) [`f98c504`](https://github.com/generaltranslation/gt/commit/f98c504f1e025024b3e1e5e16a0271e86ed095fa) Thanks [@SamEggert](https://github.com/SamEggert)! - make getRegionProperties not internal

## 8.0.0

### Major Changes

- [#791](https://github.com/generaltranslation/gt/pull/791) [`fee5d4a`](https://github.com/generaltranslation/gt/commit/fee5d4a3d0fd20e0928eebb83201a87289265719) Thanks [@brian-lou](https://github.com/brian-lou)! - Update Notes:
  https://generaltranslation.com/blog/generaltranslation_v8

  Please update the following packages to the latest version:
  - generaltranslation: `7.9.1` or later
  - gtx-cli: `2.4.15` or later
  - gt-sanity: `1.0.11` or later

  Older versions of these packages may not be compatible with the latest version of the General Translation API and may require updating.

## 7.9.1

### Patch Changes

- [#786](https://github.com/generaltranslation/gt/pull/786) [`3da05a1`](https://github.com/generaltranslation/gt/commit/3da05a12a37a62ace3c7e321aa2fed5a4af52ad9) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: remove static

## 7.9.0

### Minor Changes

- [#784](https://github.com/generaltranslation/gt/pull/784) [`93881f1`](https://github.com/generaltranslation/gt/commit/93881f159455a9bbc13d14e7fec9befa60998ba3) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: support for <Static> component in core

## 7.8.0

### Minor Changes

- [#771](https://github.com/generaltranslation/gt/pull/771) [`7434c15`](https://github.com/generaltranslation/gt/commit/7434c1503c2a62bdb90d4058f903a56331276365) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add list formatting

## 7.7.3

### Patch Changes

- [#757](https://github.com/generaltranslation/gt/pull/757) [`7ba2e84`](https://github.com/generaltranslation/gt/commit/7ba2e8412b608aa3415f4865dc26adbbd3daa236) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Resolving canonical locales in setup job

## 7.7.2

### Patch Changes

- [#755](https://github.com/generaltranslation/gt/pull/755) [`20ec920`](https://github.com/generaltranslation/gt/commit/20ec920ecf3fb04e464f281400429c68f3c1a701) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Passing project locales as part of translation setup process

## 7.7.1

### Patch Changes

- [#751](https://github.com/generaltranslation/gt/pull/751) [`7114780`](https://github.com/generaltranslation/gt/commit/71147803bf3e4cf21556ffb9b5f77756e283a32a) Thanks [@SamEggert](https://github.com/SamEggert)! - transform for yaml files -- retrieve file format in downloadFileBatch

## 7.7.0

### Minor Changes

- [#745](https://github.com/generaltranslation/gt/pull/745) [`5208937`](https://github.com/generaltranslation/gt/commit/520893719480b40774ccd749fe73727cf490f46c) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Adding local translation editing. Local user edits to translation will now be saved and used to inform future translations of the same file.

## 7.6.5

### Patch Changes

- [#737](https://github.com/generaltranslation/gt/pull/737) [`ed93e41`](https://github.com/generaltranslation/gt/commit/ed93e419e9547e6f2353d99f896702016f8ba751) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: buffer not available on browser for react

## 7.6.4

### Patch Changes

- [#698](https://github.com/generaltranslation/gt/pull/698) [`9eefc14`](https://github.com/generaltranslation/gt/commit/9eefc14577013fcfa699344c4a950c12d3b3350b) Thanks [@brian-lou](https://github.com/brian-lou)! - Switch monorepo package manager to pnpm (no new features or bugs fixed). Please report issues to https://github.com/generaltranslation/gt

## 7.6.3

### Patch Changes

- [#677](https://github.com/generaltranslation/gt/pull/677) [`73fb32f`](https://github.com/generaltranslation/gt/commit/73fb32fecc936530691c0f8ad3624a4c63852575) Thanks [@brian-lou](https://github.com/brian-lou)! - Fix locale aliasing on some API functions

## 7.6.2

### Patch Changes

- [#660](https://github.com/generaltranslation/gt/pull/660) [`2ddff43`](https://github.com/generaltranslation/gt/commit/2ddff430817ad61e996b516c539b6b7b944e618e) Thanks [@brian-lou](https://github.com/brian-lou)! - Update API utility functions

## 7.6.1

### Patch Changes

- [#653](https://github.com/generaltranslation/gt/pull/653) [`55d3619`](https://github.com/generaltranslation/gt/commit/55d36190b8f61fff7ddcb3d9aecf1cd3474c420b) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Adding return type to file uploads

## 7.6.0

### Minor Changes

- [#651](https://github.com/generaltranslation/gt/pull/651) [`3e5705b`](https://github.com/generaltranslation/gt/commit/3e5705bc96005441798619fec97574fa15a5a2bd) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Split up file upload into source/translation specific uploads; added project setup visibility

## 7.5.0

### Minor Changes

- [#638](https://github.com/generaltranslation/gt/pull/638) [`16bf30d`](https://github.com/generaltranslation/gt/commit/16bf30d70a0599ec863305f4f7a5a0852dd07e5d) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add locale aliasing

## 7.4.3

### Patch Changes

- [#626](https://github.com/generaltranslation/gt/pull/626) [`de93e08`](https://github.com/generaltranslation/gt/commit/de93e0824ebab1b9483739462027510498abfcfe) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: add force flag

## 7.4.2

### Patch Changes

- [#623](https://github.com/generaltranslation/gt/pull/623) [`288d2c6`](https://github.com/generaltranslation/gt/commit/288d2c657ff46eb5f4a5cdbc76ecc3f9be85228f) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add --force flag for overwriting cached translations

## 7.4.1

### Patch Changes

- [#580](https://github.com/generaltranslation/gt/pull/580) [`9b05fda`](https://github.com/generaltranslation/gt/commit/9b05fda9959f9e24491c02f357bc2a2c49ba0276) Thanks [@brian-lou](https://github.com/brian-lou)! - Update API schema, combine files and JSX translation endpoints

## 7.4.0

### Minor Changes

- [#536](https://github.com/generaltranslation/gt/pull/536) [`468b0b7`](https://github.com/generaltranslation/gt/commit/468b0b7c660fd1ab9e8c2611a26ade63ba268e80) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Added locale selection based on region
  Added compile time hashing
  Added es lint plugin for gt-next (in alpha)
  Fix CLI validation (used to error for {<JSX/>} inside <T>)

## 7.3.0

### Minor Changes

- [#556](https://github.com/generaltranslation/gt/pull/556) [`c52d896`](https://github.com/generaltranslation/gt/commit/c52d896f83fb4f6e58921286320a524885c8a52d) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Adding modelProvider field to gt.config

## 7.2.0

### Minor Changes

- [#547](https://github.com/generaltranslation/gt/pull/547) [`4806575`](https://github.com/generaltranslation/gt/commit/4806575a7b01184ea35a55fb07fe241144205e4a) Thanks [@archie-mckenzie](https://github.com/archie-mckenzie)! - Added locale selection based on region

## 7.1.6

### Patch Changes

- [#544](https://github.com/generaltranslation/gt/pull/544) [`ca7d1ac`](https://github.com/generaltranslation/gt/commit/ca7d1ac0d424f9804031020e3a36bae27bdcc049) Thanks [@archie-mckenzie](https://github.com/archie-mckenzie)! - corrected nameWithRegionCode and nativeNameWithRegion code

## 7.1.5

### Patch Changes

- [#531](https://github.com/generaltranslation/gt/pull/531) [`46fb40d`](https://github.com/generaltranslation/gt/commit/46fb40d5e76898c7cbf7dc02d7b62de5ad64a95f) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: deprecate \_translate for translate in core

## 7.1.4

### Patch Changes

- [#495](https://github.com/generaltranslation/gt/pull/495) [`a7eca74`](https://github.com/generaltranslation/gt/commit/a7eca74677356b392c7c1a431f664c8e28adbf0c) Thanks [@brian-lou](https://github.com/brian-lou)! - Add support for translating arbitrary JSON files (all strings). Add support for partially translating JSON files via jsonSchema config setting. Add support for composite JSON files (where there is a single JSON containing data for all translated languages). Add support for preset jsonSchemas.

## 7.1.3

### Patch Changes

- [#493](https://github.com/generaltranslation/gt/pull/493) [`b922f0f`](https://github.com/generaltranslation/gt/commit/b922f0f955e616d53d0964b420191a0f8c07a343) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: backwards compatability

## 7.1.2

### Patch Changes

- [#490](https://github.com/generaltranslation/gt/pull/490) [`03b3367`](https://github.com/generaltranslation/gt/commit/03b3367e98b155a21a723f0a645999f3efb40d18) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: add internal header when necessary

## 7.1.1

### Patch Changes

- [#487](https://github.com/generaltranslation/gt/pull/487) [`984cf09`](https://github.com/generaltranslation/gt/commit/984cf098fea9d42f5619e95b78ad289c32e3b4d2) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fix: metadata field

## 7.1.0

### Minor Changes

- [#444](https://github.com/generaltranslation/gt/pull/444) [`c206a11`](https://github.com/generaltranslation/gt/commit/c206a1158516a0d815b1570d77e6dd62acdcedc4) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - feat: add translation interface for generaltranslation

## 7.0.1

### Patch Changes

- [#440](https://github.com/generaltranslation/gt/pull/440) [`e6fdedf`](https://github.com/generaltranslation/gt/commit/e6fdedffcdfbac5d257ea35140cbb81de6aa2729) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - fixes to breaking changes

## 7.0.0

### Major Changes

- [#436](https://github.com/generaltranslation/gt/pull/436) [`08377f3`](https://github.com/generaltranslation/gt/commit/08377f3b5b3b600efb1e232a7b9361e8c85ea4ae) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Breaking changes

## 6.3.2

### Patch Changes

- [#346](https://github.com/generaltranslation/gt/pull/346) [`28b78a6`](https://github.com/generaltranslation/gt/commit/28b78a62de117cc8e4370cab79280495de37f28f) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - refactor: switch to GT object

## 6.3.1

### Patch Changes

- [#340](https://github.com/generaltranslation/gt/pull/340) [`df5d5db`](https://github.com/generaltranslation/gt/commit/df5d5dbb25e2031891fc425e1e04f9022e935f00) Thanks [@archie-mckenzie](https://github.com/archie-mckenzie)! - Exported LocaleProperties type in generaltranslation/types

## 6.3.0

### Minor Changes

- [#334](https://github.com/generaltranslation/gt/pull/334) [`f08ebb9`](https://github.com/generaltranslation/gt/commit/f08ebb92680c6158dd75ea1089924e74a8731774) Thanks [@archie-mckenzie](https://github.com/archie-mckenzie)! - Added custom mapping in the GT driver

### Patch Changes

- [#334](https://github.com/generaltranslation/gt/pull/334) [`f08ebb9`](https://github.com/generaltranslation/gt/commit/f08ebb92680c6158dd75ea1089924e74a8731774) Thanks [@archie-mckenzie](https://github.com/archie-mckenzie)! - fix error that was introduced during testing

## 6.2.10

### Patch Changes

- [#316](https://github.com/generaltranslation/gt/pull/316) [`274a88e`](https://github.com/generaltranslation/gt/commit/274a88e2ac2e4d60360bf950f56c4ee2850804fe) Thanks [@michellee-wang](https://github.com/michellee-wang)! - updated localeselector

## 6.2.9

### Patch Changes

- [#311](https://github.com/generaltranslation/gt/pull/311) [`d2bb9f5`](https://github.com/generaltranslation/gt/commit/d2bb9f5caa5b7366af3d3f8110a9f1586c9f58e7) Thanks [@michellee-wang](https://github.com/michellee-wang)! - added qbr and emojis + bumped verison

## 6.2.8

### Patch Changes

- [#305](https://github.com/generaltranslation/gt/pull/305) [`5991569`](https://github.com/generaltranslation/gt/commit/59915699154fa0b442c4460c7c8d586fdc8020f9) Thanks [@ErnestM1234](https://github.com/ErnestM1234)! - Bump downstream

## 6.2.7

### Patch Changes

- [#300](https://github.com/generaltranslation/gt/pull/300) [`6d98de0`](https://github.com/generaltranslation/gt/commit/6d98de0b0b0b56e58bf69dac96380eac2f1122b1) Thanks [@brian-lou](https://github.com/brian-lou)! - Re-release core package

## 6.2.6

### Patch Changes

- [#296](https://github.com/generaltranslation/gt/pull/296) [`a558260`](https://github.com/generaltranslation/gt/commit/a55826006f69c0e9869f687c065de7ad1e2828a6) Thanks [@brian-lou](https://github.com/brian-lou)! - Test with new package.json

## 6.2.5

### Patch Changes

- [#294](https://github.com/generaltranslation/gt/pull/294) [`a3303d7`](https://github.com/generaltranslation/gt/commit/a3303d7a7ccfc39ddbdd7edd51a2689da1c6ded0) Thanks [@brian-lou](https://github.com/brian-lou)! - Modify core to support custom locales
