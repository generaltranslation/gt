---
'@generaltranslation/api': minor
'generaltranslation': major
'gt': major
---

The published OpenAPI specification now holds only the public API: internal operations and the `UserBearerAuth` and `GoogleIdentityToken` security schemes are left out.

- `@generaltranslation/api/spec/openapi.json` is now the public specification. The SDK is still generated from the full contract, so its functions are unchanged. The file on disk moved to `spec/openapi.public.json`: a tool that takes a filename and was given `node_modules/@generaltranslation/api/spec/openapi.json` should be given `require.resolve('@generaltranslation/api/spec/openapi.json')` instead.
- `generaltranslation/api/openapi.json` is now the public specification.
- `gt api --list` and `gt api --spec` show only public operations, so `gt api --spec createOrgApiKey` now reports that no operation matches. A raw request such as `gt api /v2/orgs/<orgId>/api-keys --method POST` still works; internal endpoints are only gone from `--list`, `--spec` and the exported JSON.
