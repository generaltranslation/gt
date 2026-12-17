# @generaltranslation/web

Shared by the General Translation web SDKs. Applications use their framework's setup functions and Vite plugin rather than importing this package directly.

- The main entry resolves runtime credentials and stores the configured cookie name per framework, never a request's locale.
- `/client` reads and writes browser cookies through `document.cookie`.
- `/server` negotiates locale candidates from request cookies and `Accept-Language` headers. Middleware can use it without loading browser code, the translation runtime or Vite.
- `/cookies` provides shared cookie names and decodes cookie strings without accessing browser or server globals.
- `/vite` exposes the project ID to client and server builds. Only the development server exposes a runtime API key to the browser. Use a development-only key restricted to runtime translation.
