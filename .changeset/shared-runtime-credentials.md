---
'@generaltranslation/web': minor
'gt-i18n': major
'gt-next': patch
'gt-node': patch
'gt-tanstack-start': patch
'gt-vue': patch
'@generaltranslation/compiler': patch
'gt-react': patch
'@generaltranslation/react-core': patch
'generaltranslation': patch
---

The web SDKs share credential resolution, request negotiation, browser cookies and Vite integration through `@generaltranslation/web`. `gtReact()` still exposes `GT_PROJECT_ID` to client code, and `GT_API_KEY` only while the dev server runs, and production browser code still drops an API key with a warning. Vite preview no longer receives development credentials.

Each Vite dev server uses its own `.env` credentials for SSR. When only one server is running, it also copies `GT_PROJECT_ID` and `GT_API_KEY` into `process.env` for code Vite does not transform, without overriding shell values. It refreshes those copies on restart and removes them on shutdown. With multiple servers in one process, code that Vite does not transform needs explicit credentials or shell variables.

Vite SSR builds using the framework plugin retain the build's `GT_PROJECT_ID` without embedding `GT_API_KEY`.

For internal integrations, replace imports from `gt-i18n/internal/cookies` and `gt-i18n/internal/request` with `@generaltranslation/web/request`. Application imports from the framework SDKs are unchanged.
