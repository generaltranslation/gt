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

## `t` and `m` outside components

The exported `t` and `m` render the current locale. They are for code outside components in a program that serves one user at a time, such as an event handler, a store, a toast, a document title or a native menu. `gt-i18n` owns them (`readCurrentRenderers()` in `packages/i18n/src/translation-functions/gt.ts`), and they read, in order:

1. What a mounted provider publishes: its locale and the translations it holds, then the cache.
2. The condition store they were told to follow, in a program that keeps its one locale there: an app set up with `initializeGTSPA()`, or with gt-i18n's `initializeGT()` and `setLocale()`.
3. Nothing, while a provider is expected and has not mounted yet: they render the source. A call at the top level of a module runs then and keeps the source, so under a provider a module writes the message with `msg()` and a function renders it with `m`.
4. No setup, or a setup that neither follows a condition store nor expects a provider, as on a server: they throw in development, and log and render the source in production.

- In a component, a hook, or anything a render calls, use `useGT()` and `useMessages()`. A provider publishes at commit, so in the render that changes locale the exported `t` and `m` still answer in the old one, and React Compiler memoizes `m(x)` by its arguments.
- On a server, use `getGT()` and `getMessages()` in a request, and the hooks in components.
- `onLocaleChange()` runs its listeners when what `t` and `m` render may have changed, for text that was already produced.
- Exports: every main entry of gt-react, gt-react-native, gt-next and gt-tanstack-start re-exports `t`, `m` and `onLocaleChange` from `gt-i18n`, the server and `react-server` entries included, so a module shared with browser code imports them anywhere. On a server a call is the reported misuse, and no listener is told. gt-react's `react-server` entry has its own `onLocaleChange()`, which keeps no listener: a shared module can register there before GT is set up. No package sets a global `t`.
- Providers: `PublishConditions` in `packages/react-core/src/context/InternalGTProvider.tsx` publishes through gt-i18n's `publishConditions()`. A provider inside another does not publish, and the provider that rendered last answers. gt-i18n checks nothing about its host, so each setup says which it is. `initializeGTSPA()` and the `/testing` entries call `followConditionStore()`. The browser and app initializers (gt-react's browser `initializeGT()`, gt-react-native's, gt-next's `initializeGTClient()`) call `expectPublisher()`; gt-tanstack-start's browser setup goes through gt-react's. A server initializer calls neither, and gt-tanstack-start's browser condition store is not followed, so its browser code renders the source until the provider mounts, which is what its server rendered.

The function that `useGT()` and `getGT()` return is also named `t` (`const t = useGT()`), but it is a local binding, not the exported `t`.

## Feature Parity: gt-react ↔ gt-react-native

`gt-react` and `gt-react-native` are fixed-version siblings (see `.changeset/config.json`). Both re-export most of their API from `@generaltranslation/react-core`, with platform-specific wrappers (e.g., GTProvider, locale detection, storage). Names that `gt-i18n` or `generaltranslation` own are re-exported straight from that owner, because `react-core` does not re-export them. Plumbing that only sibling packages use (render pipeline, React i18n cache, format-locale helpers) is not re-exported; siblings import it from `@generaltranslation/react-core/pure`.

These re-exports follow "Imports and re-exports" in `AGENTS.md`; `pnpm check:reexports` checks which files re-export and which packages they re-export from.

**When reviewing or implementing changes:**

- If a new component, hook, or function is added to `gt-react`, check whether an equivalent should be added to `gt-react-native` (and vice versa). Most exports from `react-core` should be re-exported from both packages.
- Platform-specific features (e.g., `LocaleSelector`/`RegionSelector` are DOM-only) are exempt from parity.
- Compare `packages/react/src/index.*.ts` and `packages/react-native/src/index.tsx` exports to spot gaps.
- If a change intentionally breaks parity, the PR description should explain why.
