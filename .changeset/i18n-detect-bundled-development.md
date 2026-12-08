---
'gt-i18n': patch
---

A development build is recognized in a browser bundle made by webpack, Rollup or esbuild. These bundlers write the mode in place of `process.env.NODE_ENV` and give the browser no `process` object, which the check looked for first, so the build was taken for a production one. In a `gt-react` app that meant the development API key was dropped with the warning "An API key reached production browser code", translations did not hot-reload, and errors that throw in development were only logged. Vite builds were not affected.
