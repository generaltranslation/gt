# @generaltranslation/api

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

- [#3272](https://github.com/generaltranslation/gt/pull/3272) [`d933cfb`](https://github.com/generaltranslation/gt/commit/d933cfb58cdd949f6cee0ac7f47317b627610209) Thanks [@eoinest](https://github.com/eoinest)! - Every General Translation package now releases under one shared version number, starting at 12.0.0. A package whose number jumps, such as `gt` from 3 to 12, has no extra changes because of the jump.

### Minor Changes

- [#2833](https://github.com/generaltranslation/gt/pull/2833) [`2c3f4f6`](https://github.com/generaltranslation/gt/commit/2c3f4f63d93b5427ee39c007f12add558597ffd5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Batch results are typed as one of two exact shapes. In the results of `uploadSourceFiles`, `uploadTranslations`, `moveFiles`, `overwriteTranslations`, `publishFiles`, `upsertAssets` and `translateContent`, a result is `{ status: 'succeeded', … }` or `{ status: 'failed', error, code, … }`, replacing one object with an optional `error` and `code`. Narrow on `status` before reading `error` or `code`: a failed result always has both, and `code` lists only the codes that operation puts on an item (for example `'invalid_request' | 'file_too_large' | 'branch_not_found' | 'internal_error'` for `uploadSourceFiles`). Response bodies are unchanged.

  The bundled spec also syncs other API changes: `pluginDownload` reports `translation_not_ready` as a `425` instead of a `404`; `uploadSourceFiles` and `uploadTranslations` fail a file whose content does not decode or parse on its own, with `invalid_request`, instead of rejecting the request with a `400`; `uploadTranslations` fails a translation whose source file does not exist with `source_file_not_found` instead of rejecting the request with a `404`; `uploadSourceFiles` fails a file that names a branch that does not exist, in `branchId`, `checkedOutBranchId` or `incomingBranchId`, with `branch_not_found`, instead of rejecting the request with a `404` or ignoring the branch; and the `source` of an `uploadTranslations` item no longer has `locale`, `checkedOutBranchId` or `incomingBranchId`, which the API never read there.

- [#2483](https://github.com/generaltranslation/gt/pull/2483) [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Move to `2026-10-08.v1` and replace legacy generated operations with canonical ones. `createApiClient` no longer accepts `projectId` or sends `gt-project-id`; project-scoped operations use `path.projectId`. It takes no `apiVersion`: the client always sends `API_VERSION` by default, and per-call headers override it.

  `awaitJobs(client, projectId, jobIds, options)` polls `queryJobs` in batches of 100 with the pinned `API_VERSION`. Results use `{ id, status, subject?, error? }`; `not_found` is terminal and `unknown` means no status was received before the deadline. `queryJobsInBatches` is also available for batched status reads.

  Wait for translation jobs before reading files: unstored translations return `not_found` (404 for single reads); stored but incomplete translations return `pending` and should be read again later.

  `pollJobs` and `GetJobStatuses` are removed; use `awaitJobs`.

- [#2948](https://github.com/generaltranslation/gt/pull/2948) [`8f82244`](https://github.com/generaltranslation/gt/commit/8f822443ec1e91fa3fddde0e9ddca92178a13ecf) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Sync the `2026-10-08.v1` contract: every route that carries file content takes exactly one of base64 `content` or `upload: { sha256 }`. `overwriteTranslations` takes `translations` entries with `content` or `upload`, in place of `diffs` with `localContent` and `diff`. `createAssetUploads` returns presigned URLs to PUT fonts of up to 20MB to, answering as `createFileUploads` does, and `upsertAssets` then takes `upload` in place of `content`. `createFileUploads` needs `fileFormat` only for PNG, JPEG and MP4. Content that is empty or not base64 fails its own font or translation. `putFileUpload` takes `timeoutMs`, which ends the PUT when it is sooner than the URL's expiry.

- [#2483](https://github.com/generaltranslation/gt/pull/2483) [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `ApiError` carries the API's error code. `status` is the HTTP status (previously `code`), and `code` is the API's machine-readable cause, such as `permission_missing`, or `undefined` when the response has none (for example a gateway error page). The constructor is `new ApiError(message, status, code?)`, replacing `new ApiError(error, code, message)`. Match on `code`, never on `message`, and fall back to `status` for codes you do not recognize; `ErrorCode` lists the known codes.

  `isTransientApiError(error)` reports whether a failure may clear on a later read. It goes by the HTTP status the API chose (423, 425, 429 and 5xx, plus a gateway's 408 or 504), not by a list of error codes. It does not make a write safe to repeat.

  `awaitJobs` keeps polling through transient failures until its deadline; their jobs stay pending and the next polls back off. A rate limit the transport could not wait out within one poll waits its `Retry-After` before the next poll. Permanent failures still throw, unless they arrive after the deadline. A 429 `ApiError` carries `retryAfterMs`, the wait the API asked for. Retry waits end as soon as the request's signal aborts, and the transport then returns the last 429 or 5xx response instead of the abort reason. The transport retries `queryFiles` and `queryFilesContent`, POST operations that only read, like idempotent requests: after a network error, a 429 or a 5xx, within the same retry budget.

  The bundled spec now includes error codes: `ErrorResponse` is `{ error, code }`, each operation's `<Operation>Error` narrows `code` to the codes it declares, failed batch results and `translateContent` entries carry `code`, and the workspace plugin's translate result lists `failures`. `FileFormat` adds `PNG`, `JPEG` and `MP4`; `ModelProvider` no longer includes `HYPERCLOVA`.

- [#2483](https://github.com/generaltranslation/gt/pull/2483) [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Source and translation uploads type a file's `dataFormat` as `FileDataFormat`, which is `DataFormat` without `MESSAGE_TREE`: a message tree's format is set per key, in a GTJSON file's `formatMetadata`. Context Management operations document the `project:context:read` and `project:context:write` scopes, which work on a project the group is assigned to.

- [#2483](https://github.com/generaltranslation/gt/pull/2483) [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Sync the `2026-10-08.v1` contract's file changes. `createFileUploads` returns presigned URLs to PUT files to; an upload then sends `upload: { sha256 }` in place of `content`, which is required when the request body would be over 4MB. Source uploads accept `metadata.previewUrl`, the page that shows that version of the file. Translation uploads no longer take `transformFormat`: a translation's `fileFormat` is the format it is saved in, the source's format or a supported conversion (POT to PO). File content reads return `downloadUrl` when `data` is `null` because the file is too large to return inline, and for media files. `createOrgApiKey` creates organization API keys.

- [#2483](https://github.com/generaltranslation/gt/pull/2483) [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Sync the 2026-10-08.v1 contract: a source upload's `formatMetadata` is `{ content }` with the metadata, or `{ upload: { sha256 } }` for metadata PUT through `createFileUploads`; translation uploads no longer take the source's `formatMetadata`. Adds `updateFiles` for updating source files and translations, and raises the uploaded non-media file limit to 150MB.

- [#2646](https://github.com/generaltranslation/gt/pull/2646) [`8ba23e5`](https://github.com/generaltranslation/gt/commit/8ba23e52c746727c4213253198833e3e555adbee) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `createApiClient` gzips request bodies of 32 KiB or more and sends `Content-Encoding: gzip`, so the server must accept gzip-encoded bodies. If the server rejects the encoding (415, or 400 `invalid_content_encoding`), the client resends the request uncompressed once. Set `compression: false` when a custom `fetch` or proxy must read plain request bodies. `putFileUpload` and `fetchFileDownload` are never compressed.

- [#3174](https://github.com/generaltranslation/gt/pull/3174) [`0a1d1aa`](https://github.com/generaltranslation/gt/commit/0a1d1aa169049e6e5a5f08a7fd9ce6476df239b4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The published OpenAPI specification now holds only the public API: internal operations and the `UserBearerAuth` and `GoogleIdentityToken` security schemes are left out.

  - `@generaltranslation/api/spec/openapi.json` is now the public specification. The SDK is still generated from the full contract, so its functions are unchanged. The file on disk moved to `spec/openapi.public.json`: a tool that takes a filename and was given `node_modules/@generaltranslation/api/spec/openapi.json` should be given `require.resolve('@generaltranslation/api/spec/openapi.json')` instead.
  - `generaltranslation/api/openapi.json` is now the public specification.
  - `gt api --list` and `gt api --spec` show only public operations, so `gt api --spec createOrgApiKey` now reports that no operation matches. A raw request such as `gt api /v2/orgs/<orgId>/api-keys --method POST` still works; internal endpoints are only gone from `--list`, `--spec` and the exported JSON.

- [#2484](https://github.com/generaltranslation/gt/pull/2484) [`ba09ee2`](https://github.com/generaltranslation/gt/commit/ba09ee21fcdf45c161e9896052113f061d47c37b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `putFileUpload(upload, bytes, options?)` PUTs a file's bytes to a presigned URL from `createFileUploads`, with no API credentials. It takes the client's `fetch` and `retryPolicy`, and the whole PUT, retries included, times out when the URL expires.

- [#2946](https://github.com/generaltranslation/gt/pull/2946) [`fcf06f1`](https://github.com/generaltranslation/gt/commit/fcf06f1fa1ca79e5e28b464fa1824dee124b701d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Follow the API's one request body limit: every `2026-10-08.v1` request body is at most 4MB. `MAX_REQUEST_BODY_BYTES` is that limit and `jsonByteLength()` measures a value against it. `processBatches()` now closes a batch before its JSON passes the limit; `maxBytes` sets another size, and `byteLength` measures items the request sends in another form. `createBatches()` is exported. In the contract, upload routes no longer have a 4MB limit per inline file and `upsertAssets` results no longer fail with `file_too_large`: a request over the limit is rejected whole with 413.

- [#2483](https://github.com/generaltranslation/gt/pull/2483) [`ac29d18`](https://github.com/generaltranslation/gt/commit/ac29d1831d4676e47d9d569fe081faf96627c752) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Sync the 2026-10-08.v1 contract: writes return data instead of acknowledgement flags.

  - `listProjectApiKeys`, `getProjectApiKey` and `deleteProjectApiKey` are new. A `ProjectApiKey` is `{ id, name, permissions, createdAt, lastUsedAt }`.
  - `createProject`, `createBranch`, `createProjectApiKey`, `createOrgApiKey` and `setTag` return the resource itself: `response.project.id` → `response.id`, and likewise for `branch`, `apiKey` and `tag`. A new key is the `ProjectApiKey` fields plus `key`, without `projectId`, `type` or `orgId`.
  - `setTag`, `assignContextGroup` and `setContextGlossaryTranslation` no longer return `created` or `outcome`. The status code says it: `201` when the request created the resource, `200` otherwise.
  - `translateContent` takes `requests` as an array and returns `{ summary, results }`, with one result per request in request order. A result has `status: 'succeeded'` or `status: 'failed'`, replacing `success`. `generated` is removed with no replacement. `RuntimeTranslationRequest` and `RuntimeTranslationResponse` are now `TranslateContentRequest` and `TranslateContentResponse`.
  - Context Management writes no longer return `committed`. Creates and updates return the resource (`createContextGroup().groupId` → `.id`), deletes and unassign return `{ deleted: true }`, and the Glossary and Custom Prompt upserts return `counts` with `items` (`id` and `outcome` per item).

- [#2545](https://github.com/generaltranslation/gt/pull/2545) [`4b6ea22`](https://github.com/generaltranslation/gt/commit/4b6ea2280aa54d1b9008c71eed664ab1bcead635) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Message trees are a data format: `DataFormat` adds `'MESSAGE_TREE'`, and `ContentByFormat` and `ContentFor` in `@generaltranslation/format` and `generaltranslation` map each data format to its content, and `Content` covers every data format, message trees included. `hashSource` in `generaltranslation/id` hashes a message tree passed with `dataFormat: 'MESSAGE_TREE'` like any other source, with its `context`, `maxChars` and `requiresReview`; object key order is ignored, and the format in the hashed data keeps tree keys apart from string and JSX keys. The API contract and runtime translation accept `MESSAGE_TREE`.

- [#2625](https://github.com/generaltranslation/gt/pull/2625) [`a191c9a`](https://github.com/generaltranslation/gt/commit/a191c9a9793f4f402b23bc3be4920af8c734f6d1) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `gt download` saves translated media over 20MB, which the API returns as `data: null` and a signed `downloadUrl`, instead of reporting it as failed. It streams the file to disk through a temporary `.part` file, so a download that is cut off leaves the previous file in place, and requests the file again if the download broke off mid-stream; a download request the API client already retried fails the file. It asks for each file's URL when that file's turn comes, so a long queue of downloads does not outlive the 15-minute URLs: a file the API reports `pending` again is requested again, and any other status fails the file and is reported.

  `project.fetchFileDownload(downloadUrl)` in `generaltranslation` opens such a URL and returns the file as a stream, so it can be saved without holding it in memory. `getFileContent()` and `queryFilesContent()` return these results as the API sends them. `fetchFileDownload(downloadUrl)` in `@generaltranslation/api` is the underlying request, sent without API credentials. Reading the stream fails when the download sends nothing for the request timeout (60 seconds), so a stalled download does not hang.

- [#2716](https://github.com/generaltranslation/gt/pull/2716) [`886232a`](https://github.com/generaltranslation/gt/commit/886232a680c8d384ff4c293743080e3c31c996aa) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The data format of a message tree is named `MESSAGE_TREE`. It was `ICU_TREE`, which reads as the ICU parser's syntax tree, the one tree it is not; everything else already calls it a message tree (`MessageTree`, `formatMessageTree`, `messageTreeToIcu`).

  The name is part of what `hashSource` hashes, so every tagged-template message gets a new hash: regenerate the translations of tagged-template messages. A server that still expects `ICU_TREE` rejects the new name, and the other way round.

- [#2668](https://github.com/generaltranslation/gt/pull/2668) [`cf23e00`](https://github.com/generaltranslation/gt/commit/cf23e0084160dbe3a98f0f7dc91b0224b8a5dc08) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - From `main` (generaltranslation 9.5.10, `@generaltranslation/api` 0.5.7): the API client and adapter add `updateFiles` for updating source files and translations ([#2653](https://github.com/generaltranslation/gt/issues/2653)). `main`'s large-upload helpers (`createFileUploads`, `putFileUpload`, `uploadSourceFileReferences`, from [#2661](https://github.com/generaltranslation/gt/issues/2661) in `@generaltranslation/api` 0.6.0) are not included.

### Patch Changes

- [#2570](https://github.com/generaltranslation/gt/pull/2570) [`82999f0`](https://github.com/generaltranslation/gt/commit/82999f0033da6aed87e8f1ea907f82fc5e9f531b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Import `ApiVersion` from its generated definition instead of through the client wrapper module. `ApiVersion` stays a type-only export; no public API change.

- [#2912](https://github.com/generaltranslation/gt/pull/2912) [`3b0eeea`](https://github.com/generaltranslation/gt/commit/3b0eeeadf2bd3edd99161c5a9dc486750f2c481a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Sync the OpenAPI contract with the GT API. The per-item batch routes' descriptions are shorter, and the workspace plugin's translate request gains the optional `saveLocalEdits` field. No other type changes.

- [#3297](https://github.com/generaltranslation/gt/pull/3297) [`8525f79`](https://github.com/generaltranslation/gt/commit/8525f79a1cced1f57ab7a1e6e383d56a9f1f96df) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `PDF` to the SDK’s `FileFormat`. The client preserves base64-encoded PDF bytes on upload and download, and the CLI maps the API’s `PDF` format to `.pdf`. This does not add PDF to the file types you can configure in `gt.config.json`.

- [#3261](https://github.com/generaltranslation/gt/pull/3261) [`8de189a`](https://github.com/generaltranslation/gt/commit/8de189a8b4f4cc54af63fb412ef26b39deb389d7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Sync the SDK with the current GT API contract, so it matches the published OpenAPI specification.

  - `FileFormat` gains `GIF`, `MP3` and `WEBM`. `isBinaryFileFormat()` is true for them, and the CLI writes them as `.gif`, `.mp3` and `.webm`. They are not file types that `gt.config.json` translates.
  - The config schema's `transformationFormat` now lists only the formats that a supported file type can be written as. It no longer offers `GTJSON`, `SVG` and `MP4`, which the CLI rejected for every file type.
  - Each translation in a file status response has `reviews`, its review tasks; a translation found by a file query has it too.
  - Adds the internal Webflow panel operations. Their 401 and 404 error types carry the `linked`, `linkUrl` and `connected` fields those responses send.

- [#2708](https://github.com/generaltranslation/gt/pull/2708) [`96f428a`](https://github.com/generaltranslation/gt/commit/96f428a194a915560cef68d1d25169e061e87372) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - - `generaltranslation` no longer exports the `JsonPrimitive` type; use `string | number | boolean | null`.
  - `@generaltranslation/api`: `ApiClientConfig.timeoutMs` takes only a number; `timeoutMs: false` is removed. To let a custom `fetch` own timeouts, pass a `timeoutMs` longer than its own; any larger value works, `Infinity` included.
  - `@generaltranslation/api` no longer exports the `PresignedFileUpload` type; use `Parameters<typeof putFileUpload>[0]`.

- [#3321](https://github.com/generaltranslation/gt/pull/3321) [`124bbf0`](https://github.com/generaltranslation/gt/commit/124bbf0261fdf7213f56137439de6339deb4634f) Thanks [@internal-gt-public-api-sync](https://github.com/apps/internal-gt-public-api-sync)! - Sync the GT API OpenAPI contract and regenerate the SDK.

- [#2701](https://github.com/generaltranslation/gt/pull/2701) [`e29f6f9`](https://github.com/generaltranslation/gt/commit/e29f6f991145fb02691ecdd98514844f131e212c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Resolve option defaults once, where the options are accepted, and pass required values to the code below. No behaviour change for apps.

  - `@generaltranslation/api` exports `DEFAULT_TIMEOUT_MS`, the default request timeout.
  - `gt-i18n/internal`: `I18nConfig`'s `resolveSupportedLocale(candidates)` no longer takes a config override and uses the configuration GT was initialized with. `determineSupportedLocale(candidates)` is removed; use `determineLocale(candidates)`, which matches the same way. `LocaleResolverConfig` is no longer exported.
  - `gt-i18n/internal/compat`: `new DictionaryManager()` takes a config with `dictionary`, `loadDictionary` and `cacheExpiryTime` all set. `initializeDictionaryManager()` still accepts the optional params and fills in the defaults.

- [#2501](https://github.com/generaltranslation/gt/pull/2501) [`0604209`](https://github.com/generaltranslation/gt/commit/0604209bed808215a4f2489bd05af0e1973f69d8) Thanks [@eoinest](https://github.com/eoinest)! - Seed the Samsara prerelease channel.

- [#3332](https://github.com/generaltranslation/gt/pull/3332) [`20222d5`](https://github.com/generaltranslation/gt/commit/20222d5ca9e6f5a196fa17a1cdd9cb1e5264d808) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Clarify parameter, option and component prop descriptions and defaults in IntelliSense and the v12 SDK reference. Runtime behavior is unchanged.

- [#3199](https://github.com/generaltranslation/gt/pull/3199) [`1754055`](https://github.com/generaltranslation/gt/commit/17540550bcc88a0c8fd563085ca35350da8728c0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - From `main` (gt 2.28.7): add PNG, JPEG, WebP, TIFF, BMP, AVIF and HEIC images as supported file types, uploaded as bytes and translated by the image translation agent. `FileFormat` gains `WEBP`, `TIFF`, `BMP`, `AVIF` and `HEIC` ([#3129](https://github.com/generaltranslation/gt/issues/3129)).

## 12.0.0-samsara.23

### Patch Changes

- 268d9d4: Sync the GT API OpenAPI contract and regenerate the SDK.

## 12.0.0-samsara.22

### Patch Changes

- 20222d5: Clarify parameter, option and component prop descriptions and defaults in IntelliSense and the v12 SDK reference. Runtime behavior is unchanged.

## 12.0.0-samsara.21

No changes in this release.

## 12.0.0-samsara.20

### Patch Changes

- 124bbf0: Sync the GT API OpenAPI contract and regenerate the SDK.

## 12.0.0-samsara.19

No changes in this release.

## 12.0.0-samsara.18

### Patch Changes

- 8525f79: Add `PDF` to the SDK’s `FileFormat`. The client preserves base64-encoded PDF bytes on upload and download, and the CLI maps the API’s `PDF` format to `.pdf`. This does not add PDF to the file types you can configure in `gt.config.json`.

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

- d933cfb: Every General Translation package now releases under one shared version number, starting at 12.0.0. A package whose number jumps, such as `gt` from 3 to 12, has no extra changes because of the jump.

### Minor Changes

- 0a1d1aa: The published OpenAPI specification now holds only the public API: internal operations and the `UserBearerAuth` and `GoogleIdentityToken` security schemes are left out.

  - `@generaltranslation/api/spec/openapi.json` is now the public specification. The SDK is still generated from the full contract, so its functions are unchanged. The file on disk moved to `spec/openapi.public.json`: a tool that takes a filename and was given `node_modules/@generaltranslation/api/spec/openapi.json` should be given `require.resolve('@generaltranslation/api/spec/openapi.json')` instead.
  - `generaltranslation/api/openapi.json` is now the public specification.
  - `gt api --list` and `gt api --spec` show only public operations, so `gt api --spec createOrgApiKey` now reports that no operation matches. A raw request such as `gt api /v2/orgs/<orgId>/api-keys --method POST` still works; internal endpoints are only gone from `--list`, `--spec` and the exported JSON.

### Patch Changes

- 8de189a: Sync the SDK with the current GT API contract, so it matches the published OpenAPI specification.

  - `FileFormat` gains `GIF`, `MP3` and `WEBM`. `isBinaryFileFormat()` is true for them, and the CLI writes them as `.gif`, `.mp3` and `.webm`. They are not file types that `gt.config.json` translates.
  - The config schema's `transformationFormat` now lists only the formats that a supported file type can be written as. It no longer offers `GTJSON`, `SVG` and `MP4`, which the CLI rejected for every file type.
  - Each translation in a file status response has `reviews`, its review tasks; a translation found by a file query has it too.
  - Adds the internal Webflow panel operations. Their 401 and 404 error types carry the `linked`, `linkUrl` and `connected` fields those responses send.

- 1754055: From `main` (gt 2.28.7): add PNG, JPEG, WebP, TIFF, BMP, AVIF and HEIC images as supported file types, uploaded as bytes and translated by the image translation agent. `FileFormat` gains `WEBP`, `TIFF`, `BMP`, `AVIF` and `HEIC` (#3129).

## 0.7.0-samsara.4

### Minor Changes

- 8f82244: Sync the `2026-10-08.v1` contract: every route that carries file content takes exactly one of base64 `content` or `upload: { sha256 }`. `overwriteTranslations` takes `translations` entries with `content` or `upload`, in place of `diffs` with `localContent` and `diff`. `createAssetUploads` returns presigned URLs to PUT fonts of up to 20MB to, answering as `createFileUploads` does, and `upsertAssets` then takes `upload` in place of `content`. `createFileUploads` needs `fileFormat` only for PNG, JPEG and MP4. Content that is empty or not base64 fails its own font or translation. `putFileUpload` takes `timeoutMs`, which ends the PUT when it is sooner than the URL's expiry.
- fcf06f1: Follow the API's one request body limit: every `2026-10-08.v1` request body is at most 4MB. `MAX_REQUEST_BODY_BYTES` is that limit and `jsonByteLength()` measures a value against it. `processBatches()` now closes a batch before its JSON passes the limit; `maxBytes` sets another size, and `byteLength` measures items the request sends in another form. `createBatches()` is exported. In the contract, upload routes no longer have a 4MB limit per inline file and `upsertAssets` results no longer fail with `file_too_large`: a request over the limit is rejected whole with 413.

## 0.7.0-samsara.3

### Minor Changes

- 2c3f4f6: Batch results are typed as one of two exact shapes. In the results of `uploadSourceFiles`, `uploadTranslations`, `moveFiles`, `overwriteTranslations`, `publishFiles`, `upsertAssets` and `translateContent`, a result is `{ status: 'succeeded', … }` or `{ status: 'failed', error, code, … }`, replacing one object with an optional `error` and `code`. Narrow on `status` before reading `error` or `code`: a failed result always has both, and `code` lists only the codes that operation puts on an item (for example `'invalid_request' | 'file_too_large' | 'branch_not_found' | 'internal_error'` for `uploadSourceFiles`). Response bodies are unchanged.

  The bundled spec also syncs other API changes: `pluginDownload` reports `translation_not_ready` as a `425` instead of a `404`; `uploadSourceFiles` and `uploadTranslations` fail a file whose content does not decode or parse on its own, with `invalid_request`, instead of rejecting the request with a `400`; `uploadTranslations` fails a translation whose source file does not exist with `source_file_not_found` instead of rejecting the request with a `404`; `uploadSourceFiles` fails a file that names a branch that does not exist, in `branchId`, `checkedOutBranchId` or `incomingBranchId`, with `branch_not_found`, instead of rejecting the request with a `404` or ignoring the branch; and the `source` of an `uploadTranslations` item no longer has `locale`, `checkedOutBranchId` or `incomingBranchId`, which the API never read there.

### Patch Changes

- 3b0eeea: Sync the OpenAPI contract with the GT API. The per-item batch routes' descriptions are shorter, and the workspace plugin's translate request gains the optional `saveLocalEdits` field. No other type changes.

## 0.7.0-samsara.2

### Minor Changes

- ac29d18: Move to `2026-10-08.v1` and replace legacy generated operations with canonical ones. `createApiClient` no longer accepts `projectId` or sends `gt-project-id`; project-scoped operations use `path.projectId`. It takes no `apiVersion`: the client always sends `API_VERSION` by default, and per-call headers override it.

  `awaitJobs(client, projectId, jobIds, options)` polls `queryJobs` in batches of 100 with the pinned `API_VERSION`. Results use `{ id, status, subject?, error? }`; `not_found` is terminal and `unknown` means no status was received before the deadline. `queryJobsInBatches` is also available for batched status reads.

  Wait for translation jobs before reading files: unstored translations return `not_found` (404 for single reads); stored but incomplete translations return `pending` and should be read again later.

  `pollJobs` and `GetJobStatuses` are removed; use `awaitJobs`.

- ac29d18: `ApiError` carries the API's error code. `status` is the HTTP status (previously `code`), and `code` is the API's machine-readable cause, such as `permission_missing`, or `undefined` when the response has none (for example a gateway error page). The constructor is `new ApiError(message, status, code?)`, replacing `new ApiError(error, code, message)`. Match on `code`, never on `message`, and fall back to `status` for codes you do not recognize; `ErrorCode` lists the known codes.

  `isTransientApiError(error)` reports whether a failure may clear on a later read. It goes by the HTTP status the API chose (423, 425, 429 and 5xx, plus a gateway's 408 or 504), not by a list of error codes. It does not make a write safe to repeat.

  `awaitJobs` keeps polling through transient failures until its deadline; their jobs stay pending and the next polls back off. A rate limit the transport could not wait out within one poll waits its `Retry-After` before the next poll. Permanent failures still throw, unless they arrive after the deadline. A 429 `ApiError` carries `retryAfterMs`, the wait the API asked for. Retry waits end as soon as the request's signal aborts, and the transport then returns the last 429 or 5xx response instead of the abort reason. The transport retries `queryFiles` and `queryFilesContent`, POST operations that only read, like idempotent requests: after a network error, a 429 or a 5xx, within the same retry budget.

  The bundled spec now includes error codes: `ErrorResponse` is `{ error, code }`, each operation's `<Operation>Error` narrows `code` to the codes it declares, failed batch results and `translateContent` entries carry `code`, and the workspace plugin's translate result lists `failures`. `FileFormat` adds `PNG`, `JPEG` and `MP4`; `ModelProvider` no longer includes `HYPERCLOVA`.

- ac29d18: Source and translation uploads type a file's `dataFormat` as `FileDataFormat`, which is `DataFormat` without `MESSAGE_TREE`: a message tree's format is set per key, in a GTJSON file's `formatMetadata`. Context Management operations document the `project:context:read` and `project:context:write` scopes, which work on a project the group is assigned to.
- ac29d18: Sync the `2026-10-08.v1` contract's file changes. `createFileUploads` returns presigned URLs to PUT files to; an upload then sends `upload: { sha256 }` in place of `content`, which is required for files over 4MB. Source uploads accept `metadata.previewUrl`, the page that shows that version of the file. Translation uploads no longer take `transformFormat`: a translation's `fileFormat` is the format it is saved in, the source's format or a supported conversion (POT to PO). File content reads return `downloadUrl` when `data` is `null` because the file is too large to return inline, and for media files. `createOrgApiKey` creates organization API keys.
- ac29d18: Sync the 2026-10-08.v1 contract: a source upload's `formatMetadata` is `{ content }` with the metadata, or `{ upload: { sha256 } }` for metadata PUT through `createFileUploads`; translation uploads no longer take the source's `formatMetadata`. Adds `updateFiles` for updating source files and translations, and raises the uploaded non-media file limit to 150MB.
- 8ba23e5: `createApiClient` gzips request bodies of 32 KiB or more and sends `Content-Encoding: gzip`, so the server must accept gzip-encoded bodies. If the server rejects the encoding (415, or 400 `invalid_content_encoding`), the client resends the request uncompressed once. Set `compression: false` when a custom `fetch` or proxy must read plain request bodies. `putFileUpload` and `fetchFileDownload` are never compressed.
- ba09ee2: `putFileUpload(upload, bytes, options?)` PUTs a file's bytes to a presigned URL from `createFileUploads`, with no API credentials. It takes the client's `fetch` and `retryPolicy`, and the whole PUT, retries included, times out when the URL expires.
- ac29d18: Sync the 2026-10-08.v1 contract: writes return data instead of acknowledgement flags.
  - `listProjectApiKeys`, `getProjectApiKey` and `deleteProjectApiKey` are new. A `ProjectApiKey` is `{ id, name, permissions, createdAt, lastUsedAt }`.
  - `createProject`, `createBranch`, `createProjectApiKey`, `createOrgApiKey` and `setTag` return the resource itself: `response.project.id` → `response.id`, and likewise for `branch`, `apiKey` and `tag`. A new key is the `ProjectApiKey` fields plus `key`, without `projectId`, `type` or `orgId`.
  - `setTag`, `assignContextGroup` and `setContextGlossaryTranslation` no longer return `created` or `outcome`. The status code says it: `201` when the request created the resource, `200` otherwise.
  - `translateContent` takes `requests` as an array and returns `{ summary, results }`, with one result per request in request order. A result has `status: 'succeeded'` or `status: 'failed'`, replacing `success`. `generated` is removed with no replacement. `RuntimeTranslationRequest` and `RuntimeTranslationResponse` are now `TranslateContentRequest` and `TranslateContentResponse`.
  - Context Management writes no longer return `committed`. Creates and updates return the resource (`createContextGroup().groupId` → `.id`), deletes and unassign return `{ deleted: true }`, and the Glossary and Custom Prompt upserts return `counts` with `items` (`id` and `outcome` per item).

- a191c9a: `gt download` saves translated media over 20MB, which the API returns as `data: null` and a signed `downloadUrl`, instead of reporting it as failed. It streams the file to disk through a temporary `.part` file, so a download that is cut off leaves the previous file in place, and requests the file again if the download broke off mid-stream; a download request the API client already retried fails the file. It asks for each file's URL when that file's turn comes, so a long queue of downloads does not outlive the 15-minute URLs: a file the API reports `pending` again is requested again, and any other status fails the file and is reported.

  `project.fetchFileDownload(downloadUrl)` in `generaltranslation` opens such a URL and returns the file as a stream, so it can be saved without holding it in memory. `getFileContent()` and `queryFilesContent()` return these results as the API sends them. `fetchFileDownload(downloadUrl)` in `@generaltranslation/api` is the underlying request, sent without API credentials. Reading the stream fails when the download sends nothing for the request timeout (60 seconds), so a stalled download does not hang.

### Patch Changes

- 82999f0: Import `ApiVersion` from its generated definition instead of through the client wrapper module. `ApiVersion` stays a type-only export; no public API change.
- 96f428a: - `generaltranslation` no longer exports the `JsonPrimitive` type; use `string | number | boolean | null`.
  - `@generaltranslation/api`: `ApiClientConfig.timeoutMs` takes only a number; `timeoutMs: false` is removed. To let a custom `fetch` own timeouts, pass a `timeoutMs` longer than its own; any larger value works, `Infinity` included.
  - `@generaltranslation/api` no longer exports the `PresignedFileUpload` type; use `Parameters<typeof putFileUpload>[0]`.
- e29f6f9: Resolve option defaults once, where the options are accepted, and pass required values to the code below. No behaviour change for apps.
  - `@generaltranslation/api` exports `DEFAULT_TIMEOUT_MS`, the default request timeout.
  - `gt-i18n/internal`: `I18nConfig`'s `resolveSupportedLocale(candidates)` no longer takes a config override and uses the configuration GT was initialized with. `determineSupportedLocale(candidates)` is removed; use `determineLocale(candidates)`, which matches the same way. `LocaleResolverConfig` is no longer exported.
  - `gt-i18n/internal/compat`: `new DictionaryManager()` takes a config with `dictionary`, `loadDictionary` and `cacheExpiryTime` all set. `initializeDictionaryManager()` still accepts the optional params and fills in the defaults.

## 0.7.0-samsara.1

### Minor Changes

- 886232a: The data format of a message tree is named `MESSAGE_TREE`. It was `ICU_TREE`, which reads as the ICU parser's syntax tree, the one tree it is not; everything else already calls it a message tree (`MessageTree`, `formatMessageTree`, `messageTreeToIcu`).

  The name is part of what `hashSource` hashes, so every tagged-template message gets a new hash: regenerate the translations of `/unstable` messages. A server that still expects `ICU_TREE` rejects the new name, and the other way round.

## 0.7.0-samsara.0

### Minor Changes

- cf23e00: From `main` (generaltranslation 9.5.10, `@generaltranslation/api` 0.5.7): the API client and adapter add `updateFiles` for updating source files and translations (#2653). `main`'s large-upload helpers (`createFileUploads`, `putFileUpload`, `uploadSourceFileReferences`, from #2661 in `@generaltranslation/api` 0.6.0) are not included.

## 0.6.1

### Patch Changes

- [#3129](https://github.com/generaltranslation/gt/pull/3129) [`b7547d9`](https://github.com/generaltranslation/gt/commit/b7547d9b175143c0431fa575022d390827cb46db) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add PNG, JPEG, WebP, TIFF, BMP, AVIF and HEIC images as supported file types, uploaded as bytes and translated by the image translation agent

## 0.6.0

### Minor Changes

- [#2661](https://github.com/generaltranslation/gt/pull/2661) [`b3c3647`](https://github.com/generaltranslation/gt/commit/b3c3647239a6c44c3549e722b7001b83624865f8) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Source files over the upload route's inline limit (20MB, or more than a request can carry with their `formatMetadata`) are uploaded straight to storage, content and `formatMetadata` both, and sent by reference, so `gt stage` and `gt translate` no longer fail with 413 on large files or large source-code context. `@generaltranslation/api` adds `createFileUploads`, `putFileUpload`, and `uploadSourceFileReferences`.

## 0.6.0-samsara.0

### Minor Changes

- 4b6ea22: Message trees are a data format: `DataFormat` adds `'ICU_TREE'`, and `ContentByFormat` and `ContentFor` in `@generaltranslation/format/types` map each data format to its content, and `Content` covers every data format, message trees included. `hashSource` in `generaltranslation/id` hashes a message tree passed with `dataFormat: 'ICU_TREE'` like any other source, with its `context`, `maxChars` and `requiresReview`; object key order is ignored, and the format in the hashed data keeps tree keys apart from string and JSX keys. The API contract and runtime translation accept `ICU_TREE`.

## 0.5.7

### Patch Changes

- [#2653](https://github.com/generaltranslation/gt/pull/2653) [`e1c64a3`](https://github.com/generaltranslation/gt/commit/e1c64a3c27c7a05ffeb81eb2d04ace795d0c3ab5) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - `previewUrl` resolvers now get the Sanity language id of the page as a second argument, `resolve(doc, { language })`, so each locale links to its own page. Imported translations send their page as their preview URL, resolved from the document they were written to. Adds `updateFiles` to the API client and adapter for updating source files and translations.

## 0.5.6

### Patch Changes

- [#2604](https://github.com/generaltranslation/gt/pull/2604) [`c460193`](https://github.com/generaltranslation/gt/commit/c46019337dda8440a7174d783ad94a0f9b15f79a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `--org-id <orgId>` to `gt api-key create` to create an organization API key instead of a project key. It always uses your `gt login` session, even when an API key is configured, because API keys cannot create organization keys. `--permission` now also accepts organization permissions such as `org:context:read`, `org:projects:create`, and `project:api_keys:write`; passing one without `--org-id` fails before any request. Project keys are unchanged.

  The SDK adds `createOrgApiKey` and the `OrgApiKeyPermission` enum, and the shared API adapter adds `createOrgApiKey`.

## 0.5.5

### Patch Changes

- [#2520](https://github.com/generaltranslation/gt/pull/2520) [`4f31fef`](https://github.com/generaltranslation/gt/commit/4f31fef6e125a84243980ed2ea9d48bd3561c77d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Abort timed-out requests reliably. `createTimeoutFetch` now passes its abort signal to `fetch` in the request init as well as on the copied `Request`, so the `timeoutMs` timeout fires in Node even if garbage collection runs while the request is pending, and custom `fetch` implementations that read only `request.signal` still see it. The timeout aborts with its own `Request timed out after <ms>ms` error, so a custom `fetch` that rejects with its own error after the timeout keeps that error.

## 0.5.5-samsara.0

### Patch Changes

- 0604209: Seed the Samsara prerelease channel.

## 0.5.4

### Patch Changes

- [#2402](https://github.com/generaltranslation/gt/pull/2402) [`9764db8`](https://github.com/generaltranslation/gt/commit/9764db8ddb466d243bbb44c7c9fb031053d683fa) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `ApiError` no longer uses an HTML error page as its message; it falls back to the response status text, or to the HTTP status code when there is none.

- [#2417](https://github.com/generaltranslation/gt/pull/2417) [`bd632a8`](https://github.com/generaltranslation/gt/commit/bd632a888ce27257efeed8512eb6261a16987bb2) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Derive `API_VERSION` and the `ApiVersion` type from the spec's `ApiVersion` schema instead of a single endpoint's header type. The default version stays `2026-03-06.v1`.

## 0.5.3

### Patch Changes

- [#2386](https://github.com/generaltranslation/gt/pull/2386) [`1425b43`](https://github.com/generaltranslation/gt/commit/1425b43f885c73bfa2e5377061fbacc9dfe9e460) Thanks [@internal-gt-public-api-sync](https://github.com/apps/internal-gt-public-api-sync)! - Sync the GT API OpenAPI contract and regenerate the SDK.

## 0.5.2

### Patch Changes

- [#2359](https://github.com/generaltranslation/gt/pull/2359) [`7fa27b2`](https://github.com/generaltranslation/gt/commit/7fa27b2f2e8d33d244b30622b25dcd5d3e5d1cfa) Thanks [@internal-gt-public-api-sync](https://github.com/apps/internal-gt-public-api-sync)! - Sync the GT API OpenAPI contract and regenerate the SDK.

## 0.5.1

### Patch Changes

- [#2349](https://github.com/generaltranslation/gt/pull/2349) [`24db902`](https://github.com/generaltranslation/gt/commit/24db9022171bb47160545d94691ba528d93a08f3) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add .NET resource files (`.resx`, and `.resw` with the same schema) as a supported file type, uploaded verbatim under the `RESX` format

## 0.5.0

### Minor Changes

- [#2356](https://github.com/generaltranslation/gt/pull/2356) [`ddb3e6d`](https://github.com/generaltranslation/gt/commit/ddb3e6dcef680f310ec7996d174c042dcd482706) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Clients from `createApiClient` now throw an `ApiError` carrying the HTTP status in `code` for failed `throwOnError` calls, including those made by `awaitJobs`, instead of the decoded response body. Non-throwing calls still return the decoded body in `error`. `ApiError` moves to this package; `generaltranslation/errors` re-exports it.

- [#2357](https://github.com/generaltranslation/gt/pull/2357) [`3013bc2`](https://github.com/generaltranslation/gt/commit/3013bc22fef5b1297ed56395b80195c9198509fe) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `paginate` to iterate every item of a list operation without handling cursors: `for await (const project of paginate(listProjects, { client })) {}`. The item type is inferred from the operation, `query.cursor` resumes from a saved position, the next page is requested only when iteration reaches it, and a failed page throws an `ApiError`.

### Patch Changes

- [#2328](https://github.com/generaltranslation/gt/pull/2328) [`ab78709`](https://github.com/generaltranslation/gt/commit/ab78709c5b2f0334379588005ba792bbb95986ba) Thanks [@internal-gt-public-api-sync](https://github.com/apps/internal-gt-public-api-sync)! - Sync the GT API OpenAPI contract and regenerate the SDK.

## 0.4.1

### Patch Changes

- [#2340](https://github.com/generaltranslation/gt/pull/2340) [`5d75eb4`](https://github.com/generaltranslation/gt/commit/5d75eb475a9e36a61845f0368566a9d40466251c) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add SubRip (`.srt`) subtitle files as a supported file type, uploaded verbatim under the `SRT` format

## 0.4.0

### Minor Changes

- [#2205](https://github.com/generaltranslation/gt/pull/2205) [`c734b08`](https://github.com/generaltranslation/gt/commit/c734b084f0a50d1b2787c86ec790403f88803650) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `gt login`, `gt logout`, and `gt whoami`. Login uses openid-client with the seeded public `gt-cli` client, S256 PKCE and a loopback callback against the General Translation dashboard. When `--no-browser` is set or the loopback listener cannot bind, login uses device authorization with a displayed verification code. Device polling and retries follow openid-client policy (not blanket network/all-5xx retries). Signed identity tokens are validated before saving per-server credentials in `$XDG_STATE_HOME/gt/credentials.json` (default `~/.local/state/gt/credentials.json`, 0600); refresh preserves the validated account identity. Obsolete pre-release logins require `gt login` again without resetting other servers' entries. Login requests a token for the project's configured `baseUrl` (`GT_API_URL` overrides), records that resource with the credentials, and the CLI refuses to send a login issued for a different API instead of letting the server reject it. The API client and core request path accept a refreshable user-token provider, used only when no API key is configured — an explicit API key always wins. The former development-key rejection is gone; every `gtx-` key is just a key with its own permissions.

- [#2205](https://github.com/generaltranslation/gt/pull/2205) [`08e6d82`](https://github.com/generaltranslation/gt/commit/08e6d82df8f02045f43bfcc87b35e9a4ae4a9f69) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Expose successful job-poll responses through an `onPoll` hook. Route CLI font and wizard requests through the generated SDK, use the shared sequential job poller, and remove the retired hand-written HTTP client implementations.

## 0.3.2

### Patch Changes

- [#2317](https://github.com/generaltranslation/gt/pull/2317) [`fde2f0e`](https://github.com/generaltranslation/gt/commit/fde2f0efd4d875b502b1d0bbe5d672abc4babc69) Thanks [@internal-gt-public-api-sync](https://github.com/apps/internal-gt-public-api-sync)! - Sync the GT API OpenAPI contract and regenerate the SDK.

## 0.3.1

### Patch Changes

- [#2293](https://github.com/generaltranslation/gt/pull/2293) [`a569f0d`](https://github.com/generaltranslation/gt/commit/a569f0d661ba6b28dc55375b56113a68403e2e8d) Thanks [@internal-gt-public-api-sync](https://github.com/apps/internal-gt-public-api-sync)! - Sync the GT API OpenAPI contract and regenerate the SDK.

## 0.3.0

### Minor Changes

- [#2215](https://github.com/generaltranslation/gt/pull/2215) [`5f5843b`](https://github.com/generaltranslation/gt/commit/5f5843b94066d9ee9c0703722105a189d2a4e3d5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Consolidate base64, file-content, locale-mapping, and job-polling seams in `generaltranslation/internal`, remove the generated API package's workspace dependency surface, and reuse the core helpers in the CLI and Sanity integration. `encodeBase64`, `decodeBase64`, `encodeFileContent`, and `decodeFileContent` are removed from `@generaltranslation/api` (and therefore `generaltranslation/api`); import the `generaltranslation/internal` equivalents instead.

### Patch Changes

- [#2299](https://github.com/generaltranslation/gt/pull/2299) [`50098c6`](https://github.com/generaltranslation/gt/commit/50098c68e33b13585dde418e227cfca1cef3bf7e) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Accept whole markdown and MDX documents on the runtime translate endpoint via the new `fileFormat` entry metadata (`MD` or `MDX`).

- [#2287](https://github.com/generaltranslation/gt/pull/2287) [`01658bd`](https://github.com/generaltranslation/gt/commit/01658bd018a337a9f2fb8f058195c7ea3d6f534e) Thanks [@internal-gt-public-api-sync](https://github.com/apps/internal-gt-public-api-sync)! - Sync the GT API OpenAPI contract and regenerate the SDK.

## 0.2.1

### Patch Changes

- [#2217](https://github.com/generaltranslation/gt/pull/2217) [`bf3ce1e`](https://github.com/generaltranslation/gt/commit/bf3ce1eb967e1798c95b78c04313de2c8362932c) Thanks [@internal-gt-public-api-sync](https://github.com/apps/internal-gt-public-api-sync)! - Sync the GT API OpenAPI contract and regenerate the SDK.

## 0.2.0

### Minor Changes

- [#2254](https://github.com/generaltranslation/gt/pull/2254) [`8e59be2`](https://github.com/generaltranslation/gt/commit/8e59be28c129b4b9509ce8897156de3282b2a295) Thanks [@eoinest](https://github.com/eoinest)! - Add Apple `.xcstrings` catalog upload support to the CLI. An `.xcstrings` catalog holds every locale in one file; on upload the CLI extracts a source-only slice (only the catalog's `sourceLanguage` localization per entry) and uploads that as the source document. The slice is serialized with a pinned byte layout and hashed into its `versionId`, so an unchanged catalog re-slices byte-identically and does not re-upload. Configure it under `files.xcstrings` in `gt.config.json`; patterns without `[locale]` are expected because the catalog is shared across locales.

## 0.1.0

### Minor Changes

- [#2179](https://github.com/generaltranslation/gt/pull/2179) [`33ea383`](https://github.com/generaltranslation/gt/commit/33ea383b5d1593793b0a704b35b8a750ea8c3274) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `gt project create` and `gt project status` commands, and migrate CLI API requests to the generated SDK through `generaltranslation/api`.

### Patch Changes

- [#2180](https://github.com/generaltranslation/gt/pull/2180) [`3c33a75`](https://github.com/generaltranslation/gt/commit/3c33a75c738c2f433cfdf4e19d75b189c0100f38) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Route runtime and Sanity API requests through the generated General Translation API SDK while preserving the existing public interfaces and caller-configured runtime timeouts.

- [#2202](https://github.com/generaltranslation/gt/pull/2202) [`6ac4ba3`](https://github.com/generaltranslation/gt/commit/6ac4ba33a0230fb8aecae7c7677cfd38c361bd9c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Expose `spec/openapi.json` through the API and core package exports.

## 0.0.6

### Patch Changes

- [#2228](https://github.com/generaltranslation/gt/pull/2228) [`de66e5f`](https://github.com/generaltranslation/gt/commit/de66e5f41e05f22d51661faacae78b4fb3d86035) Thanks [@fernando-aviles](https://github.com/fernando-aviles)! - Add Android `strings.xml` support to the CLI. Configure an `androidStrings` entry under `files` in `gt.config.json` to upload Android string resources and download the translated per-locale files.

  Translations are written to the resource directory the platform expects, so `fr-CA` becomes `values-fr-rCA` and `zh-Hans` becomes `values-b+zh+Hans`. Android reads the locale out of the directory name and fails the build on one it cannot parse.

## 0.0.5

### Patch Changes

- [#2226](https://github.com/generaltranslation/gt/pull/2226) [`44aabc7`](https://github.com/generaltranslation/gt/commit/44aabc734d99fab4fcab7faedc84d20b5772bde3) Thanks [@eoinest](https://github.com/eoinest)! - Rename the `.strings` and `.stringsdict` file formats. The API format names become `DOT_STRINGS` and `DOT_STRINGSDICT`, and the `gt.config.json` keys under `files` become `dotStrings` and `dotStringsdict`.

  **This is a breaking configuration change.** A `gt.config.json` that still uses `files.strings` or `files.stringsdict` will silently stop matching those files, because the old keys are no longer recognised file types. Rename them to `files.dotStrings` and `files.dotStringsdict`. The file extensions on disk are unchanged, and translated output is still written as `.strings` and `.stringsdict`.

  The old names identified a vendor rather than a file. Apple ships four string formats — `.strings`, `.stringsdict`, `.xcstrings` and `.plist` — so `APPLE_STRINGS` never said which one it meant. The new names identify the extension itself, the way developers say it out loud.

## 0.0.4

### Patch Changes

- [#2222](https://github.com/generaltranslation/gt/pull/2222) [`091c964`](https://github.com/generaltranslation/gt/commit/091c964b45eba191d6e35bc1cdb93cc3683a3f71) Thanks [@eoinest](https://github.com/eoinest)! - Add Apple `.strings` support to the CLI. Configure a `strings` entry under `files` in `gt.config.json` to upload `.strings` sources and download the translated per-locale files. `.strings` files written as UTF-16 by older versions of Xcode upload correctly: their bytes are sent unmodified so the API can read the byte order mark.

  Fix `save-local` for formats whose content travels base64. It compared the local file against the still-encoded server copy, so a Lottie translation reported an edit on every run. Unchanged files are now recognised, and an edited file whose bytes are not valid UTF-8 is reported by name rather than submitted as unreadable text.

- [#2222](https://github.com/generaltranslation/gt/pull/2222) [`b8a9679`](https://github.com/generaltranslation/gt/commit/b8a96797860f2bb7b12f3c307d47c9b1fead2096) Thanks [@eoinest](https://github.com/eoinest)! - Add Apple `.stringsdict` support to the CLI. Configure a `stringsdict` entry under `files` in `gt.config.json` to upload `.stringsdict` plural rule sources and download the translated per-locale files.

## 0.0.3

### Patch Changes

- [#2208](https://github.com/generaltranslation/gt/pull/2208) [`0ce6acc`](https://github.com/generaltranslation/gt/commit/0ce6acc7ab27fb392c48b1dbd7cc24bd4c4b7755) Thanks [@internal-gt-public-api-sync](https://github.com/apps/internal-gt-public-api-sync)! - Sync the GT API OpenAPI contract and regenerate the SDK.

## 0.0.2

### Patch Changes

- [#2195](https://github.com/generaltranslation/gt/pull/2195) [`ca08766`](https://github.com/generaltranslation/gt/commit/ca0876633182eb01d969d56dea21dd1e88612339) Thanks [@internal-gt-public-api-sync](https://github.com/apps/internal-gt-public-api-sync)! - Sync the GT API OpenAPI contract and regenerate the SDK.

## 0.0.1

### Patch Changes

- [#2178](https://github.com/generaltranslation/gt/pull/2178) [`34845f9`](https://github.com/generaltranslation/gt/commit/34845f92d64fd9c94a712e4710e8958022066b7b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add the generated TypeScript SDK for the General Translation API, derive the core `FileFormat` type from its OpenAPI-generated contract, and retry requests according to method safety and the configured backoff policy.
