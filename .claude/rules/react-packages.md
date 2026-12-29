---
paths:
  - 'packages/javascript/react/**'
  - 'packages/javascript/react-core/**'
  - 'packages/javascript/react-native/**'
  - 'packages/javascript/next/**'
  - 'packages/javascript/tanstack-start/**'
---

# React Package Rules

- These packages provide i18n components and hooks for React-based frameworks.
- `react-core` is the foundation. `react` and `react-native` extend it. `next` and `tanstack-start` extend `react`.
- Exports are split by entry point and export condition (e.g., gt-next's `/server`, `/link`, `/compat`, and its `react-server`/`browser` conditions). Check `package.json` `exports` field before adding new public API.
- Compatibility APIs (the dictionary API) go under `/compat`, following "Compatibility APIs" in `AGENTS.md`. Keep `gt-react/compat` and `gt-react-native/compat` at parity like the main entries.
- Never import from framework-specific packages (like `next`) in `react-core` or `react` — they must stay framework-agnostic.
- Use React Server Components patterns in `gt-next`: separate `index.client.ts`, `index.server.ts` and `index.rsc.ts` entry points.
- Run tests with `pnpm --filter <package-name> test`.

## The condition store keeps the locale

One thing keeps the locale: the condition store. On a server there is one per request. In the browser and in a native app there is one for the program, which `initializeGT()` of gt-react's browser entry and of gt-react-native creates from what the visitor saved (a `StoredConditionStore`, in `packages/javascript/react-core/src/condition-store/StoredConditionStore.ts`, which gt-react extends over cookies and gt-react-native over native storage), and `initializeGTSPA()` creates as a `BrowserConditionStore`.

- `<GTProvider>` follows the store. `SelfLoadingGTProvider` subscribes to it with `useSyncExternalStore`, and its setter calls gt-i18n's `setLocale()`. A `locale` prop is a scoped override for the components below it: the store, and the code outside components, are left as they are. Do not give a provider state of its own for a condition, and do not copy what a provider renders with to a global.
- A provider that a server gave its `translations` renders the server's conditions, and the page asks the server again to change them. It registers those conditions as the store (`useProvidedConditionStore()`), so `getLocale()` outside components is the locale on the page and `setLocale()` saves the choice and reloads. A store whose change is made elsewhere, by a page reload or by the server rendering again, sets `changesExternally`, and gt-i18n's `setLocale()` then loads nothing and tells nobody.
- Outside components, in the browser or a native app, `getLocale()`, `setLocale()` and `onLocaleChange()` read and change the store, and `getGT()` and `getMessages()` render its locale. `setLocale()` changes it once the locale's translations have loaded, so nothing renders a locale that is still loading.
- `t` and `m` are for an `initializeGTSPA()` app only, and `gt-react/spa` is the one entry that exports the three. Such an app reloads the page to change locale, so what `t` rendered is never out of date, module level included. Anywhere else a string that `t` returned goes stale when the locale changes in place, so there is no `t` or `m` to import: components use `useGT()` and `useMessages()`, and code outside them uses `await getGT()`, `await getMessages()`, or `msg()` for a message that a component renders. Do not export `t` or `m` from another entry or package. The guarded ones in `@generaltranslation/react-core/pure` throw outside an SPA in development and log in production (`reportServerRenderedUse()` in `packages/javascript/react-core/src/functions/translation/spaOnly.ts`).
- A store is given a `ConfiguredLocale` (from `gt-i18n/internal`), which only an `I18nConfig` makes (`resolveSupportedLocale()`, `determineLocale()`, `getDefaultLocale()`), so handing a store input that was never matched does not compile. A store never matches a locale itself. What an app passes in or reads back stays a plain `string`: give a public function that returns one an explicit `string` return type.
- On a server the locale belongs to a request: components use the hooks, and loaders and server functions use `getGT()` and `getMessages()`.
- Exports: gt-react's browser entry (`index.client.ts`) and gt-react-native export `getLocale`, `setLocale` and `onLocaleChange`. gt-react's server and `react-server` entries, gt-tanstack-start and gt-next do not: a function that is not for a server is not exported to one. No package sets a global `t`. An entry exports a function only where it can run. A placeholder that throws is kept only where first-party code imports the name under that condition and has to link: `Tx` in gt-react's browser and server entries, which gt-next's runtime `<Tx>` imports, and `GTProvider` and `LocaleSelector` in gt-react's `react-server` entries, which gt-next's client boundary imports. The function that `useGT()` and `getGT()` return is also named `t` (`const t = useGT()`), but it is a local binding, not the exported `t`.

## Feature Parity: gt-react ↔ gt-react-native

`gt-react` and `gt-react-native` are fixed-version siblings (see `.changeset/config.json`). Both re-export most of their API from `@generaltranslation/react-core`, with platform-specific wrappers (e.g., GTProvider, locale detection, storage). Names that `gt-i18n` or `generaltranslation` own are re-exported straight from that owner, because `react-core` does not re-export them. Plumbing that only sibling packages use (render pipeline, React i18n cache, format-locale helpers) is not re-exported; siblings import it from `@generaltranslation/react-core/pure`.

These re-exports follow "Imports and re-exports" in `AGENTS.md`; `pnpm check:reexports` checks which files re-export and which packages they re-export from.

**When reviewing or implementing changes:**

- If a new component, hook, or function is added to `gt-react`, check whether an equivalent should be added to `gt-react-native` (and vice versa). Most exports from `react-core` should be re-exported from both packages.
- Platform-specific features (e.g., `LocaleSelector` is DOM-only) are exempt from parity.
- Compare `packages/javascript/react/src/index.*.ts` and `packages/javascript/react-native/src/index.tsx` exports to spot gaps.
- If a change intentionally breaks parity, the PR description should explain why.
