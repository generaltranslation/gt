---
'@generaltranslation/api': patch
'generaltranslation': patch
---

`generaltranslation/runtime` no longer loads the generated API client. It sends its one request through `fetchTranslateContent`, from the new `@generaltranslation/api/internal` entry, which sends the same request and throws the same `ApiError`. The bundles that translate at run time (`gt-i18n`, `gt-react`, `gt-next`, `gt-node` and the other frameworks) leave the generated client out, its server-sent-events client included.
