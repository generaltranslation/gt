---
'gt-svelte': major
---

**Breaking:** `gt-svelte` uses tagged messages instead of ICU strings. Regenerate translations after migrating; message trees have new hashes.

- `const t = useGT(); t('Hello, {name}!', { name })` → `` const t = useGT(); t`Hello, ${{ name }}!` ``. Write metadata as `` t({ context: 'button' })`Save` `` instead of `t('Save', { $context: 'button' })`. For a different locale use `const t = await getGT(locale)`.
- Keep `msg('Saved')` for a literal or use `` msg`Saved` ``. Use tagged templates for variables or metadata and an array of messages instead of `msg([...])`. `useMessages()` and `getMessages(locale)` render these messages; a plain string passed to `m` is literal text, not ICU syntax.
- Replace the `GTFunctionType`, `MFunctionType` and `GTTranslationOptions` imports from `gt-svelte` with `GT`, `M` and `GTOptions`, respectively. Use `Msg` for the objects `msg` returns.

In tests, alias `gt-svelte` and `gt-svelte/spa` to `gt-svelte/testing` and call `initializeGT({ defaultLocale })` to render without a loader. Add `locale` and `translations` (by locale and then hash) to test a fixed catalog.

Use `parseLocale(request)` with `loadTranslations()` for SSR. The root browser provider syncs the locale cookie and the document's language and direction after a successful switch. `onLocaleChange` subscribes to changes. Browser-only apps can import `initializeGTSPA`, `t` and `m` from `gt-svelte/spa`. Locale changes reload an SPA so module-level text updates; a regular `<GTProvider>` switches in place.

`initializeGT` reads `GT_PROJECT_ID` and `GT_API_KEY`. Use `gtSvelte()` from `gt-svelte/vite` for live development translations; only the dev server passes the key to browser code. Server code can translate at runtime with `` await tx({ locale })`Saved` ``.
