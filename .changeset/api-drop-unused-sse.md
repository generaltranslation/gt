---
'@generaltranslation/api': major
'generaltranslation': major
---

**Breaking:** removes the unused server-sent events client (`client.sse`, `createSseClient`, and `ServerSentEvents*` types) from `@generaltranslation/api`. No General Translation API endpoint streams `text/event-stream`, and the generated SSE client previously shipped inside `generaltranslation/runtime` and every runtime-translation consumer bundle.

Adds `@generaltranslation/api/internal` with a lean `postTranslateContent` helper and switches `generaltranslation/runtime` to call it directly instead of instantiating the full generated OpenAPI client, reducing `generaltranslation/runtime` and lazy runtime-translation chunks significantly.
