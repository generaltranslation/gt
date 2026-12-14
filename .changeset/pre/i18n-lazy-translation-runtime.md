---
'gt-i18n': minor
'gt-react': patch
'gt-react-native': patch
'gt-next': patch
'gt-tanstack-start': patch
'gt-node': patch
---

The API client for runtime translation is loaded by the first runtime translation request instead of with the app. A production browser never holds an API key, so it never sends one, and its app did not need the client, about 18 kB minified. A bundler that splits code, such as Vite, webpack or Turbopack, now writes the client to a chunk of its own, which an app on gt-react, gt-next or gt-tanstack-start no longer loads up front. Metro keeps it in the one bundle and runs it on first use. A server loads it on the first request that translates at runtime.

A request without a project ID or an API key rejects before loading the runtime client.
