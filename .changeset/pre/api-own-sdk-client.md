---
'@generaltranslation/api': major
'generaltranslation': major
---

**Breaking:** the SDK functions of `@generaltranslation/api` (also exported from `generaltranslation/api`) run on a small client written for this API, not on the fetch client that `@hey-api/openapi-ts` generates. `createApiClient()` returns it. Calling an SDK function with it is unchanged: `listProjects({ client })`, the `{ data, error, response }` result and `throwOnError` work as before. What the old client had beyond that is gone:

- `client.sse`, `client.interceptors`, `client.getConfig()`, `client.setConfig()`, `client.buildUrl()`, and the `connect`, `head`, `options` and `trace` methods. For a method without a helper, call `client.request({ method: 'HEAD', url })`. In place of an interceptor, wrap the `fetch` you pass to `createApiClient({ fetch })`.
- A client-wide `throwOnError`. Pass `throwOnError: true` to the call.
- The per-call `baseUrl`, `fetch` and `auth` options, which are now ignored: a call uses its client's. For another API URL, transport or key, create a second client with `createApiClient()`; for one call's credentials, pass the `Authorization` header in `headers`.
- The request options `bodySerializer`, `querySerializer`, `responseStyle`, `responseTransformer`, `requestValidator`, `responseValidator`, `security`, and the `RequestInit` fields other than `signal`. A body that is a string or bytes is sent as it is, so `bodySerializer: () => body` becomes `body`. Any other value is sent as JSON, a `Blob` or a stream included: pass `await blob.arrayBuffer()`.
- `parseAs`. A call returns the decoded JSON body. For the response as it arrived, body unread whatever its status, call `client.send({ method, url, headers, body })`; it replaces `parseAs: 'stream'`, which read the body of a failed response.
- With `throwOnError: true`, a successful response whose body is not JSON throws an `ApiError` with the response's status. It threw the `SyntaxError`.

`generaltranslation/runtime` sends its translation requests through the same client without the retry code, so the bundles that translate at run time (`gt-i18n`, `gt-react`, `gt-next`, `gt-node` and the other frameworks) no longer contain the generated client or its server-sent-events code.
