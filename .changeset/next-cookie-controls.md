---
'gt-next': minor
'gt-react': patch
---

Prevent unwanted cookie access in Next.js. Set `withGTConfig(nextConfig, { cookies: false })` to disable General Translation cookies throughout the app. For runtime control, wrap `<GTProvider>` in `<GTCookies enabled={allowed}>` in the browser and pass `cookies: (request) => boolean` to `createNextMiddleware` separately. Disabling access leaves saved cookies intact. Existing apps keep their current behavior.
