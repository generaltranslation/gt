<p align="center">
  <a href="https://generaltranslation.com/docs/next">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://generaltranslation.com/brand/gt-logo-dark.svg">
      <img alt="General Translation" src="https://generaltranslation.com/brand/gt-logo-light.svg" width="100" height="100">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://generaltranslation.com/docs/next"><strong>Documentation</strong></a> · <a href="https://github.com/generaltranslation/gt/issues">Report Bug</a>
</p>

# gt-next

Automatic i18n for Next.js.

## Installation

```bash
npm install gt-next
npm install gt --save-dev
```

## Quick Start

```bash
npx gt init
```

```jsx
import { T } from 'gt-next';

export default function Page() {
  return (
    <T>
      <p>This gets translated automatically.</p>
    </T>
  );
}
```

## Translating outside components

In components, use `<T>` and the hooks, and in async Server Components `await getGT()` from `gt-next/server`. In browser code outside components, such as an event handler or a store, take what a hook returned: write the message with `msg()` where it is defined, and render it with `m` from `useMessages()` in the component that shows it. This package has no exported `t` or `m`: the locale belongs to the request on the server and to the provider in the browser.

See the [full documentation](https://generaltranslation.com/docs/next) for guides and API reference.

## Experimental translation evidence

To inspect which translation expressions survive a Next.js 16.5.1 Turbopack production build, supply a fresh [v1 extraction manifest](../../tests/apps/test-apps-e2e/translation-evidence/fixture/manifest.json). With a compatible experimental CLI, run `gt extract -o .gt/manifest.json` in the app directory before each build. This package does not ship the manifest producer. The regular `gt-next/config` entry leaves the build unchanged.

```js
// next.config.mjs
import { PHASE_PRODUCTION_BUILD } from 'next/constants.js';
import { withTranslationEvidence } from 'gt-next/experimental/evidence';

export default function nextConfig(phase) {
  const config = {}; // Use your existing Next config here.
  if (phase !== PHASE_PRODUCTION_BUILD) return config;
  return withTranslationEvidence(config, {
    manifestPath: '.gt/manifest.json',
    onReport({ client, server, fallback }) {
      for (const [file, readers] of client) console.log(file, readers);
      console.log(server.size, 'server files with evidence', fallback);
    },
  });
}
```

Set `src` in the app's `gt.config.json` to include all readers, for example `["src", "../../packages/ui/src", "!src/**/*.test.tsx"]`. The manifest records the app's path in `scope.project` and the resolved fast-glob patterns in `scope.include` and `scope.exclude`. All patterns and files use forward slashes relative to the same root. That root is the app for self-contained scans. For cross-package scans, the plugin verifies the app's location against the nearest workspace declaration or Git root.

A relative `manifestPath` resolves from the working directory. For `next build apps/web` from a parent directory, use an absolute app-local path such as `join(import.meta.dirname, '.gt/manifest.json')` with `join` from `node:path`.

The plugin checks every selected JavaScript and TypeScript file, including files with no sites. It also handles listed helpers outside the selection. Exclusions allow files to stay on disk, but compiling an excluded source that matches an include pattern fails the build. Foreign packages, symlinks, compiled JSX and automatic JSX insertion are outside the supported scope. Apply the wrapper last so its production rule runs before other source transforms.

Literal `msg('Save')` calls support named and namespace imports, stable aliases and explicit re-exports through unambiguous relative modules listed in the manifest. Import directly from a GT package when an intermediary uses a path alias or a wildcard export.

The build checks the manifest, file digests and UTF-16 spans against the original tags, literal `msg('text')` calls and JSX elements. It rejects incomplete extraction, unexpected files in scope, shadowed `globalThis`, stale sources and unrecognized markers. Each expression becomes `(globalThis.GTE1_<token>, expression)` before compilation. Reserve the `GTE1_` prefix and avoid global getters or proxies that could make reads observable. Emitted assets are only read. With browser source maps enabled on Next.js 16.5.1, columns after an inserted read can refer to the instrumented line. Account for that shift when matching production traces to the original source.

After the existing production compile hook, `onReport(report, { projectDir, distDir, sourceFiles })` receives the report, Next.js build paths and validated source paths relative to the app. It may return a promise.

- `client` and `server` map paths relative to the build directory to distinct `{ hash, kind }` readers per JavaScript file. Each finite variant counts. A site present in several files contributes to each.
- Keep every `fallback` reader available. It includes all deferred messages and an `unknown` reader for each direct hash missing browser evidence at any site, except a surviving server read bound to `const t = await getGT()` from `gt-next/server`. Server rendering can include copies of browser code.

Use trusted inputs and clean build outputs. Optimizers can remove a marker or keep it after removing an expression. If only one copy survives, this text scan cannot detect a lost duplicate. Generated text can imitate a read, and the 64-bit tokens can collide across builds. Extraction may miss readers outside its scope. Keep full translation coverage wherever the report is uncertain.

Run `pnpm --filter gt-next build` and `node tests/apps/test-apps-e2e/translation-evidence/run.mjs` from the built workspace to exercise the [fixture](../../tests/apps/test-apps-e2e/translation-evidence/fixture) without a CLI installation.

## Experimental translation delivery

For a Next.js 16.5.1 Node App Router app with local translations, wrap the production build last. The wrapper uses translation evidence internally. Run the build from the app directory with a fresh v1 manifest.

```js
import { PHASE_PRODUCTION_BUILD } from 'next/constants.js';
import { withGTConfig } from 'gt-next/config';
import { withTranslationChunks } from 'gt-next/experimental/config';

export default function nextConfig(phase) {
  const config = withGTConfig({});
  if (phase !== PHASE_PRODUCTION_BUILD) return config;
  return withTranslationChunks(config, { manifestPath: '.gt/manifest.json' });
}
```

Set `files.gt.output` in `gt.config.json` to the same public JSON files your local `loadTranslations` reads, for example `translations/[locale].json`. The build reads each locale requiring translation. Keep these files immutable during compilation.

Write the boundaries in the app. Import `GTProvider` from `gt-next` and `GTSegment` from `gt-next/experimental/chunks`. In the root layout, put `<GTSegment id="HOISTED">{children}</GTSegment>` inside `<GTProvider disableProviderStreaming>`. For finer delivery, return a segment wrapping the page or layout content with its literal project-relative entry ID, such as `app/shop/page`. Unwrapped pages inherit the nearest verified layout or the root. Ambiguous wrappers fail the build.

To add boundaries automatically, pass `autoInject: true` alongside `manifestPath` in the second argument to `withTranslationChunks`. Keep the root provider and `HOISTED` segment. Extract the original sources as usual. During a production Turbopack build, the loader wraps return values of directly default-exported server functions and arrows in pages and nested layouts. It leaves your files unchanged. Existing experimental segment imports keep their manual behavior.

Client entries, re-exports, indirect default exports and cached components inherit the nearest eligible layout or the root. Keep custom translation overrides out of automatically segmented subtrees. An injected segment can shadow a regular `GTSegment translations={...}` supplied by an ancestor, including one in an imported shell. For custom overrides, use manual placement instead.

Next renders `loading` and `error` inside the layout and outside the page. Their client translations inherit the closest verified layout segment, including one in the same directory. With no such segment they stay in `HOISTED`.

For a nested `not-found` outside named slots, the closest verified layout below the root supplies the client translations. For example, `app/shop/not-found` can use `app/shop/layout` even when `app/shop/page` has its own segment. Without a verified layout below the root, the translations stay in `HOISTED`.

The build also keeps client translations in `HOISTED` for root `not-found`, `not-found` inside a named slot, intercepted routes and other unsupported paths. The same rule applies to `global-not-found`, which Next.js renders outside the layout tree. That page cannot rely on the root provider.

For a parallel route such as `shop/@cart/page`, include the slot entries and `shop/layout` in extraction. The closest verified segment inside the slot takes precedence. The host layout can supply translations when it destructures `cart` by name and renders `{cart}` once directly inside its segment alongside `{children}`. Otherwise the build looks above the host for a verified layout. Missing hosts, nested slots, intercepted routes and `default` stay in `HOISTED`.

Uncertain and deferred reads stay at the root. Supported literal imports load a locale pack before their promise resolves. See the [production fixture and limits](../../tests/apps/test-apps-e2e/translation-chunks/README.md).
