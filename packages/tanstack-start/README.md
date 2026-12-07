<p align="center">
  <a href="https://generaltranslation.com/docs/tanstack-start">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://generaltranslation.com/brand/gt-logo-dark.svg">
      <img alt="General Translation" src="https://generaltranslation.com/brand/gt-logo-light.svg" width="100" height="100">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://generaltranslation.com/docs/tanstack-start"><strong>Documentation</strong></a> · <a href="https://github.com/generaltranslation/gt/issues">Report Bug</a>
</p>

# gt-tanstack-start

Automatic i18n for TanStack Start.

**EXPERIMENTAL**

This package is experimental and may be subject to breaking changes.

It is not yet recommended for production use.

## Installation

```bash
npm install gt-tanstack-start
npm install gt --save-dev
```

## Quick Start

```bash
npx gt init
```

`gt init` adds the Vite plugin and router integration for you, and sets the root route's `<html lang>` to the resolved locale. To set them up by hand:

```ts
// vite.config.ts
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import react from '@vitejs/plugin-react';
import { gtTanstackStart } from 'gt-tanstack-start/plugin/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [tanstackStart(), react(), gtTanstackStart()],
});
```

```ts
// src/router.tsx
import { createRouter } from '@tanstack/react-router';
import { setupRouterGTIntegration } from 'gt-tanstack-start';
import { routeTree } from './routeTree.gen';

export function getRouter() {
  const router = createRouter({ routeTree });
  setupRouterGTIntegration({ router });
  return router;
}
```

The integration wraps the root route in `GTProvider`, so the root shell can use GT hooks, for example to set the document language:

```tsx
// src/routes/__root.tsx
import type { ReactNode } from 'react';
import {
  HeadContent,
  Outlet,
  Scripts,
  createRootRoute,
} from '@tanstack/react-router';
import { useLocale } from 'gt-tanstack-start';

export const Route = createRootRoute({
  component: () => (
    <RootDocument>
      <Outlet />
    </RootDocument>
  ),
});

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang={useLocale()}>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}
```

The plugin reads `gt.config.json` (resolved from the current working directory; pass `gtTanstackStart({ config: 'path/to/gt.config.json' })` to change it) and loads translations from `files.gt.output` (also resolved from the working directory, as the `gt` CLI does). The router integration loads translations during SSR, hydrates them on the client, and renders `GTProvider`, so no root-route loader or `<GTProvider>` is needed. The browser loads the same config, so the plugin leaves `apiKey` out of it. Set `GT_PROJECT_ID` and `GT_API_KEY` in the environment or a `.env` file instead. The plugin exposes `GT_PROJECT_ID` to client code, and `GT_API_KEY` only during `vite dev` so translations hot-reload; `vite build` output never contains the key. Server code reads both from `process.env`. TanStack Start loads `.env` into `process.env` only while Vite runs, so set them in the production server's environment.

Settings that `gt.config.json` cannot hold are plugin options, which override the file:

```ts
gtTanstackStart({
  // Cookie names, translation caching and batching, and runtime translation
  localeCookieName: 'app.locale',
  cacheExpiryTime: null,
  batchConfig: { maxBatchSize: 10 },
  runtimeTranslation: { timeout: 5000 },
  // Files, relative to the working directory. By default the plugin uses
  // dictionary.(ts|js|json) and loadDictionary.(ts|js) in the app root or
  // src/ (bundled only when you import gt-tanstack-start/compat), and
  // src/loadTranslations.* before files.gt.output.
  dictionary: 'src/i18n/dictionary.ts',
  loadDictionaryPath: 'src/i18n/loadDictionary.ts',
  loadTranslationsPath: 'src/i18n/loadTranslations.ts',
});
```

`cacheExpiryTime` applies on the server; translations in the browser never expire. Changes to `gt.config.json` or these options apply after the dev server restarts.

To run the experimental GT compiler, which adds build-time hashes and build checks, pass `gtTanstackStart({ experimentalCompilerOptions: { type: 'babel' } })`. It is off by default, as in gt-next.

When `localeRouting` is enabled, the integration also rewrites URLs so non-default locales are prefixed (`/fr/about`) while your routes and links stay locale-free. Pass `setupRouterGTIntegration({ router, localeRewrite: false })` if your app handles locale prefixes itself. With the rewrite, don't start a route with a locale code: in the default locale, a link to `/fr/about` reads back as the `fr` locale and `/about`.

The integration stores its state under a `gt` key in the router's dehydrated data, so your router's own `dehydrate()` must not return a `gt` key.

Then translate:

```jsx
import { T } from 'gt-tanstack-start';

export default function Page() {
  return (
    <T>
      <p>This gets translated automatically.</p>
    </T>
  );
}
```

## Translating outside components

In components, use `<T>` and hooks such as `useGT()`. In route loaders, `head` data and server functions, use `getGT()`, `getMessages()` and `getLocale()`. Loaders run on the server for the first request and in the browser on client navigation, so these functions work on both sides:

```tsx
import { createFileRoute } from '@tanstack/react-router';
import { getGT } from 'gt-tanstack-start';

export const Route = createFileRoute('/pricing')({
  loader: async () => {
    const t = await getGT();
    return { title: t`Pricing` };
  },
  head: ({ loaderData }) => ({ meta: [{ title: loaderData?.title }] }),
});
```

Don't call them in components, which should use hooks, or at module scope, where the server would reuse one visitor's locale for every later request. The `translation-function-placement` rule in [`@generaltranslation/react-core-linter`](https://www.npmjs.com/package/@generaltranslation/react-core-linter) reports both.

This package has no exported `t` or `m`: a route's files load on the server too, where the locale belongs to a request. Browser code outside components, such as an event handler or a store, calls `await getGT()` or `await getMessages()` when it runs. A message written with `msg()` can also be rendered with `m` from `useMessages()` in the component that shows it.

## Dictionaries

The dictionary (key-based) API lives in `gt-tanstack-start/compat`. Import `setupRouterGTIntegration()` from there instead of `gt-tanstack-start`, then use `useTranslations()` in components and `getTranslations()` in loaders, `head` data and server functions:

```tsx
// src/router.tsx
import { setupRouterGTIntegration } from 'gt-tanstack-start/compat';

export function getRouter() {
  const router = createRouter({ routeTree });
  setupRouterGTIntegration({ router });
  return router;
}
```

```tsx
import { useTranslations } from 'gt-tanstack-start/compat';

function Greeting() {
  const t = useTranslations('page');
  return <p>{t('greeting')}</p>;
}
```

It also loads the request locale's dictionary during SSR and hydrates it on the client, with the translations.

## SPA mode

With `tanstackStart({ spa: { enabled: true } })`, TanStack Start prerenders one shell at build time and serves it to every visitor. Since the shell can't know the visitor's locale, the integration loads the visitor's translations before hydrating.

The shell only renders the root route, so keep the root route to the document (like `RootDocument` above) and put all visible UI, including translated layout such as navigation, in a pathless layout route:

```tsx
// src/routes/_app.tsx; pages go in src/routes/_app/
import { Outlet, createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/_app')({
  component: () => (
    <>
      <Nav />
      <Outlet />
    </>
  ),
});
```

Visitors then see a blank page until their translations load, then the app in their locale, as in a Vite SPA. Translated content in the root route is prerendered in the build-time locale and switches to the visitor's locale after load. Pending components also render in the shell: the `pendingComponent` of routes under the root, or the router's `defaultPendingComponent`. `npx gt init` reports a root route that renders more than the document in SPA mode.

See the [full documentation](https://generaltranslation.com/docs/tanstack-start) for guides and API reference.
