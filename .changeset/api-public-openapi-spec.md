---
'@generaltranslation/api': minor
'generaltranslation': patch
'gt': patch
---

- `@generaltranslation/api` ships the public OpenAPI specification as `@generaltranslation/api/spec/openapi.public.json`. `@generaltranslation/api/spec/openapi.json` stays the full contract the SDK is generated from.
- `generaltranslation/api/openapi.json` and `gt api --list` and `gt api --spec` now hold only the public API: internal operations and the `UserBearerAuth` and `GoogleIdentityToken` security schemes are no longer listed. `gt api <endpoint>` still sends a request to any endpoint.
