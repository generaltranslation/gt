---
paths:
  - 'packages/react/**'
  - 'packages/react-core/**'
  - 'packages/react-native/**'
  - 'packages/next/**'
  - 'packages/tanstack-start/**'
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

One thing keeps the locale, the region and whether translation is on: the condition store. On a server there is one per request. In the browser and in a native app there is one for the program, which `initializeGT()` of gt-react's browser entry and of gt-react-native creates from what the visitor saved (`createStoredConditionStore()` in `packages/react-core/src/condition-store/conditionStorage.ts`), and `initializeGTSPA()` creates as a `BrowserConditionStore`.

- `<GTProvider>` follows the store. `SelfLoadingGTProvider` subscribes to it with `useSyncExternalStore`, and its setters call gt-i18n's `setLocale()`, `setRegion()` and `setEnableI18n()`. A `locale`, `region` or `enableI18n` prop is a scoped override for the components below it: the store, and the code outside components, are left as they are. Do not give a provider state of its own for a condition, and do not copy what a provider renders with to a global.
- A provider that a server gave its `translations` renders the server's conditions, and the page asks the server again to change them. It registers those conditions as the store (`useProvidedConditionStore()`), so `getLocale()` outside components is the locale on the page and `setLocale()` saves the choice and reloads. `t` and `m` are not available there. A store that changes by loading the program again sets `reloadsToChange`, and gt-i18n's `setLocale()` then loads nothing and tells nobody.
- Outside components, in the browser or a native app, `t`, `m`, `getLocale()`, `setLocale()` and `onLocaleChange()` read and change the store. `setLocale()` changes it once the locale's translations have loaded, so nothing renders a locale that is still loading.
- In a component, a hook, or anything a render calls, use `useGT()` and `useMessages()`: the exported `t` and `m` do not render the component again when the store changes, and React Compiler memoizes `m(x)` by its arguments. At module level, write the message with `msg()` and render it where it is shown.
- On a server the locale belongs to a request: components use the hooks, and loaders and server functions use `getGT()` and `getMessages()`. The exported `t` and `m` throw there in development and log in production (`reportServerRenderedUse()` in `packages/react-core/src/functions/translation/spaOnly.ts`), as they do in the browser side of gt-next, which has no store.
- An app set up with `initializeGTSPA()` has no provider, so nothing renders it again: it reloads the page to change locale, which is also why `t` is valid at module level there.
- Exports: gt-react's browser entry (`index.client.ts`) and gt-react-native export `t` and `m`, re-exporting the guarded ones from `@generaltranslation/react-core/pure`, and `getLocale`, `setLocale` and `onLocaleChange`. gt-react's server and `react-server` entries, gt-tanstack-start and gt-next do not: a function that is not for a server is not exported to one. No package sets a global `t`. An entry exports a function only where it can run. A placeholder that throws is kept only where first-party code imports the name under that condition and has to link: `Tx` in gt-react's browser and server entries, which gt-next's runtime `<Tx>` imports, and `GTProvider`, `LocaleSelector` and `RegionSelector` in gt-react's `react-server` entries, which gt-next's client boundary imports. The function that `useGT()` and `getGT()` return is also named `t` (`const t = useGT()`), but it is a local binding, not the exported `t`.

## Feature Parity: gt-react ↔ gt-react-native

`gt-react` and `gt-react-native` are fixed-version siblings (see `.changeset/config.json`). Both re-export most of their API from `@generaltranslation/react-core`, with platform-specific wrappers (e.g., GTProvider, locale detection, storage). Names that `gt-i18n` or `generaltranslation` own are re-exported straight from that owner, because `react-core` does not re-export them. Plumbing that only sibling packages use (render pipeline, React i18n cache, format-locale helpers) is not re-exported; siblings import it from `@generaltranslation/react-core/pure`.

These re-exports follow "Imports and re-exports" in `AGENTS.md`; `pnpm check:reexports` checks which files re-export and which packages they re-export from.

**When reviewing or implementing changes:**

- If a new component, hook, or function is added to `gt-react`, check whether an equivalent should be added to `gt-react-native` (and vice versa). Most exports from `react-core` should be re-exported from both packages.
- Platform-specific features (e.g., `LocaleSelector`/`RegionSelector` are DOM-only) are exempt from parity.
- Compare `packages/react/src/index.*.ts` and `packages/react-native/src/index.tsx` exports to spot gaps.
- If a change intentionally breaks parity, the PR description should explain why.
