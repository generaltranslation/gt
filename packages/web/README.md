# @generaltranslation/web

Shared by the General Translation web SDKs. Applications use their framework's setup functions and Vite plugin rather than importing this package directly.

- The main entry resolves runtime credentials and stores the configured cookie name per framework, never a request's locale.
- `/request` reads locale preferences and cookies without importing the translation runtime or Vite. Middleware can use it on its own.
- `/vite` exposes the project ID to client and server builds. Only the development server exposes a runtime API key to the browser. Use a development-only key restricted to runtime translation.
