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

To inspect which translation expressions survive a Next.js 16.5.1 Turbopack production build, supply a fresh [v1 extraction manifest](../../tests/apps/test-apps-e2e/translation-evidence/fixture/manifest.json). This experiment requires a separate manifest producer. The regular `gt-next/config` entry leaves the build unchanged.

```js
// next.config.mjs
import { PHASE_PRODUCTION_BUILD } from 'next/constants.js';
import { withTranslationEvidence } from 'gt-next/experimental/evidence';

export default function nextConfig(phase) {
  const config = {}; // Use your existing Next config here.
  if (phase !== PHASE_PRODUCTION_BUILD) return config;
  return withTranslationEvidence(config, {
    manifestPath: '.gt/manifest.json',
    sourceDirs: ['src/app', 'shared'],
    onReport({ client, server, fallback }) {
      for (const [file, readers] of client) console.log(file, readers);
      console.log(server.size, 'server files with evidence', fallback);
    },
  });
}
```

Use the same project `root` as extraction (defaults to the working directory). List every directory scanned in full in `sourceDirs`. Paths use project-relative forward slashes. Include all JS and TS sources, even files with no sites. The loader also handles listed helpers outside these directories. Foreign packages, symlinks, compiled JSX and automatic JSX insertion are outside the supported scope. Apply the wrapper last so its production rule runs before other source transforms.

The build checks the manifest, file digests and UTF-16 spans against the original tags and JSX elements. It rejects incomplete extraction, unexpected files in scope, shadowed `globalThis`, stale sources and unrecognized markers. Each expression becomes `(globalThis.GTE1_<token>, expression)` before compilation. Reserve the `GTE1_` prefix and avoid global getters or proxies that could make reads observable. Emitted assets are only read.

After the existing production compile hook, `onReport(report, { projectDir, distDir })` receives the report and Next.js build paths. It may return a promise.

- `client` and `server` map paths relative to the build directory to distinct `{ hash, kind }` readers per JavaScript file. Each finite variant counts. A site present in several files contributes to each.
- Keep every `fallback` reader available. It includes all deferred messages and an `unknown` reader for each direct hash missing browser evidence at any site, except a surviving server read bound to `const t = await getGT()` from `gt-next/server`. Server rendering can include copies of browser code.

Use trusted inputs and clean build outputs. Optimizers can remove a marker or keep it after removing an expression. If only one copy survives, this text scan cannot detect a lost duplicate. Generated text can imitate a read, and the 64-bit tokens can collide across builds. Extraction may miss readers outside its scope. Keep full translation coverage wherever the report is uncertain.

Run `pnpm --filter gt-next build` and `node tests/apps/test-apps-e2e/translation-evidence/run.mjs` from the built workspace to exercise the [fixture](../../tests/apps/test-apps-e2e/translation-evidence/fixture) without a CLI installation.

## Experimental translation delivery

For a Next.js 16.5.1 Node App Router build, wrap your GT config last with `withTranslationChunks` from `gt-next/experimental/config`. It installs the evidence loader above and uses its report internally. Use the same manifest and source coverage as for evidence. Supply the complete immutable locale catalogs used by your server loader and the project-relative IDs of the pages and layouts where you render a segment.

```js
return withTranslationChunks(config, {
  manifestPath: '.gt/manifest.json',
  sourceDirs: ['app'],
  catalogs,
  segments: ['app/layout', 'app/page'],
});
```

Under `<GTProvider disableProviderStreaming>`, render `<GTSegment id="HOISTED">` around the segment tree. Import `GTSegment` from `gt-next/experimental/chunks` and use the configured IDs at their matching boundaries. Keep catalogs safe for public delivery. Uncertain and deferred reads stay at the root. Supported literal imports load a locale pack before their promise resolves. See the [production fixture and limits](../../tests/apps/test-apps-e2e/translation-chunks/README.md).
