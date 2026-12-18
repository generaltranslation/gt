---
'gt-vue': major
---

Vue now shares gt-i18n's configuration, translation cache and native tagged templates. Configure `projectId` to load from the GT CDN without a custom loader. Add `gtVue()` from `gt-vue/vite` for development translations.

`<RelativeTime :value="-3" unit="day" />` formats relative times. Pass an optional `name` to a variable component to label it for translators. `<DateTime>` uses the configured time zone unless overridden.

Tests can alias `gt-vue` and `gt-vue/spa` to `gt-vue/testing` and pass a fixed locale and catalog to `initializeGT()` instead of installing a plugin. In tests, `locales` and `localeMatcher` also apply to request parsing and snapshot lookups.

- Replace `createGT({ defaultLocale, customMapping, loadTranslations, localeCookieName, locale })` with `initializeGT({ defaultLocale, locales, customMapping, loadTranslations, localeCookieName })` at module scope and `createGT({ locale })` per Vue app. List every supported target in `locales`; omitted targets now fall back to the source. A failed locale switch rejects and keeps the previous locale.
- For SSR, pass the same `createGT({ locale, translations })` options on both sides, using `await getTranslationsSnapshot(locale)` on the server.
- Replace `t('Save')` with `` t`Save` `` and `t('Save', { $context: 'button' })` with `` t({ context: 'button' })`Save` ``. Regenerate STRING catalogs as message trees.
- Keep `msg('Save')` for a literal or use `` msg`Save` ``. Use tagged templates for variables or metadata. Replace `msg(['Save', 'Cancel'])` with `` [msg`Save`, msg`Cancel`] ``. Replace `m('Save', { $context: 'button' })` with `` m(msg({ context: 'button' })`Save`) ``. The second argument to `m` now overrides values.
- Import `initializeGTSPA`, `InitializeGTSPAOptions` and `t` from `gt-vue/spa` instead of `gt-vue`. This browser-only entry also exports `m`. Elsewhere use `useGT()` and `useMessages()` or the async getters.
- Replace the `GTFunction`, `GTStringOptions` and `MessagesFunction` type imports from `gt-vue` with `GT`, `GTOptions` and `M`, respectively.
