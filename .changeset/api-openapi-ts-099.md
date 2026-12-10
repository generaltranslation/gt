---
'@generaltranslation/api': major
'generaltranslation': major
---

**Breaking:** the API client is regenerated with `@hey-api/openapi-ts` 0.99.

- Permission enum keys no longer contain colons. For example, `ProjectApiKeyPermission['PROJECT:WRITE']` is now `ProjectApiKeyPermission.PROJECT_WRITE`, and `OrgApiKeyPermission` changes the same way. The string values are unchanged.
- Without `throwOnError`, a successful response whose body can't be decoded now resolves to `{ error }` instead of rejecting.
- Request `Options` take an optional third type parameter for the response type.
- A direct `client.sse.get<T>()` call, and the other `client.sse` methods, no longer type `event.data` in `onSseEvent` as `T`: it is `never`. No General Translation endpoint streams events, so only code that calls `client.sse` on its own URL is affected.

To migrate, replace bracket access on permission enums with the underscore keys. In an `onSseEvent` callback, give the payload its type yourself: `const data = event.data as T`.
