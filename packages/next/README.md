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

## Experimental translation segments

Reserve `HOISTED` for translations shared across the app. When you disable provider streaming, include this explicit Server Component around the app so it can also send fallback translations.

```tsx
import { GTProvider, GTSegment } from 'gt-next';

<GTProvider disableProviderStreaming>
  <GTSegment _experimentalSegmentId='HOISTED'>{children}</GTSegment>
</GTProvider>;
```

A bare `<GTSegment>{children}</GTSegment>` keeps the current locale and renders its children with an empty table, without looking up translations. Only Server Components look up translations by ID. In a Client Component, an ID alone adds an empty table, so children keep their inherited translations. Explicit `translations` always take precedence, including an empty object. Server lookups skip loading when the locale doesn't require translation.

Start the Next.js Node server from the app directory. The first ID lookup for a locale reads `<distDir>/server/segments.<locale>.json` relative to that working directory. The file reader accepts locale names containing only ASCII letters, digits, hyphens and underscores. For example, `.next/server/segments.fr.json` could contain the following tables keyed by translation hash.

```json
{
  "HOISTED": { "a": "Bienvenue" },
  "cart": { "b": "Aide", "c": "Panier" },
  "orders": { "b": "Aide" }
}
```

The server caches the file per locale and sends only the requested table. A valid file is authoritative, even `{}` or `{ "HOISTED": {} }`. A missing ID returns an empty table, including when the missing ID is `HOISTED`.

If the file is missing, unreadable, malformed or unavailable on the runtime (such as Edge), the explicit `HOISTED` segment sends the full locale from the normal translation loader. Other IDs return empty tables and inherit those translations. This requires a working translation loader and can increase the response size. It cannot recover translations assigned to the wrong segment in a valid file.

With `experimentalCompilerOptions: { type: 'swc' }` in `withGTConfig`, the compiler adds an ID to a single handwritten `GTSegment` imported from `gt-next` when it wraps the entire return value of a server App Router page or layout. Here is a layout in `app/dashboard/layout.tsx`.

```tsx
import { GTSegment } from 'gt-next';

export default function Layout({ children }: { children: React.ReactNode }) {
  return <GTSegment>{children}</GTSegment>;
}
```

The compiler adds `_experimentalSegmentId="app/dashboard/layout"`. The ID is the project-relative source path without its extension, with forward slashes. It keeps `src/app`, route groups, slots and dynamic parameters. The compiler never inserts a wrapper or assigns `HOISTED`. Keep that ID explicit inside the root provider.

Use a direct return or a concise arrow. Client files, multiple segments, conditional or partial returns, spreads, explicit IDs and manual translations are left alone. Setting `compileTimeHash: false` disables injection.

To generate these files from the CLI's local catalogs, set `files.gt.output` in `gt.config.json` to a path such as `translations/[locale].json`. Enable SWC hash injection and `generateHashManifest` as shown below. Before the app's production compile hook, GT reads each configured non-default locale's existing JSON file relative to the Next.js project directory. Use a top-level object keyed by translation hash. Each resulting `<distDir>/server/segments.<locale>.json` contains `HOISTED` plus any delegated tables. If ownership is unavailable the whole catalog stays in `HOISTED`.

Without a `[locale]` path or a local file for a locale, GT skips generation for it. GT does not run custom translation loaders or download catalogs during this step. Deploy the generated files alongside the matching build and restart the server to pick up changes.

## Client chunk hash manifest

To see which translations survived tree shaking, enable the manifest in `next.config.mjs` on a Next.js version that supports `compiler.runAfterProductionCompile`.

```js
import { withGTConfig } from 'gt-next/config';

export default withGTConfig(
  {},
  {
    experimentalCompilerOptions: { type: 'swc', generateHashManifest: true },
  }
);
```

During `next build`, GT reads the hashes already injected into client JavaScript and writes `.next/server/gt-chunk-hashes.json` before calling your existing hook. The option defaults to off. If you set `distDir`, that directory replaces `.next`.

With `generateHashManifest: true` and SWC compile-time hashing enabled, SWC appends `$_t: 1` after each `$_hash` it injects into a static `useGT()` template. This lets the manifest recognize the tag after minification. Without the opt-in, those templates receive only the hash. Setting `compileTimeHash: false` disables both injections.

Each key is a path relative to the build directory. Each array contains the unique hash and type pairs in that chunk, sorted by hash and then type. Chunks with no injected hashes have an empty array.

```json
{
  "static/chunks/page.js": [
    { "hash": "1234567890abcdef", "type": "T_COMPONENT" },
    { "hash": "234567890abcdef0", "type": "T_FUNCTION" },
    { "hash": "34567890abcdef01", "type": "MSG_FUNCTION" }
  ],
  "static/chunks/vendor.js": []
}
```

GT identifies `<T>`, `t`, and `msg` from the emitted code. If minification turns `msg` into a local call indistinguishable from `t`, as can happen in a lazy CommonJS chunk, GT keeps the hash and reports `T_FUNCTION`.

### Experimental segment ownership

With SWC hash injection and `generateHashManifest` enabled, production builds also write `<distDir>/server/gt-segment-hashes.json` before your own production compile hook runs. Each key is a compiler-generated segment ID and each value is a sorted list of client translation hashes. A hash can belong to several segments. Keep every unlisted translation in `HOISTED`.

The first supported output is Next.js 16.5.1 Turbopack with its default server source maps. GT checks that the emitted ID maps to the opening JSX element in the corresponding source file and reads Next's compressed client references without running the manifest. Handwritten IDs, including `HOISTED`, don't establish ownership. Missing evidence or an unsupported format can leave the map empty. GT does not enable source maps.

Only simple chunks of direct client modules qualify. Every entry listing a file must be covered, including descendants whose file lists repeat a layout's files. GT excludes loadable files, chunk paths referenced by client code, and factories whose numeric IDs appear again, even for ordinary imports or coincidental numbers. This trades savings for safety when an async loader reuses a static module. An excluded chunk, `msg` call or ambiguous tag carrying the same hash vetoes delegation everywhere.

**Known limitation of split catalogs.** A marked `useGT()` template can share a key with a call that emits no hash, such as a tagged or plain `msg`, a helper in another file or a `derive()` template. The map can then assign that translation only to the marked route. Other routes can display the source language even when the full catalog contains the translation. Keep provider streaming enabled until these uses can be accounted for.

See the [full documentation](https://generaltranslation.com/docs/next) for guides and API reference.
