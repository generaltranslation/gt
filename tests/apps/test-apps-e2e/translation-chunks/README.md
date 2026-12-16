# Translation chunks experiment

Run from the repository root on Node 24 with pnpm dependencies installed.

```sh
pnpm exec turbo run build --filter=gt-next
pnpm --filter gt-test-apps-e2e test:e2e:install
node tests/apps/test-apps-e2e/translation-chunks/run.mjs
```

The runner uses the Next App Router test app's dependencies in a temporary directory. It runs a clean and a warm production build, starts a loopback Next server, then checks French, Japanese and English in parallel in Chromium. The first projected helper request deliberately receives an empty pack. Fetch integrity must reject it and a second click must succeed. The browser may log this expected failure. The runner also starts Next from the parent directory with flags before the app path and verifies a clean French static build from that directory.

## Contract

The [fixture](fixture/next.config.mjs) includes a complete [v1 manifest](fixture/manifest.json) and [catalogs](fixture/catalogs.json). CI needs no manifest generator. After editing the sources, format them first, then regenerate from the fixture directory with a manifest-capable CLI using `gt extract-manifest app cards/src -o manifest.json`. Keep the catalog hashes in sync. The extra Cactus entry covers a catalog hash absent from extraction.

Wrap `withGTConfig` last with `withTranslationChunks` and supply the extraction root, manifest path and source directories. The wrapper installs `withTranslationEvidence` and consumes the production report after existing compiler hooks. A separate browser loader joins dynamic imports to packs. App Router client reference manifests and Turbopack import loaders determine which segments and packs need each hash. Deferred messages, missing evidence and uncovered consumers go to `HOISTED`. A direct server read alone can be omitted when evidence rules out client use.

Use the same immutable JSON catalogs as the local server loader. List authored page and layout IDs relative to the project without extensions. Render the experimental server `GTSegment` with those same IDs and an explicit `HOISTED` segment under `GTProvider disableProviderStreaming`. Development serves the full catalog at the root.

The fixture covers tagged templates, finite variants, JSX, a server-only message, mixed and computed imports, and an unused tag. It checks translated SSR, hydration, navigation, module-scope preloading and a nested click import from a second installation of `gt-next`. It also rejects stale source digests and checks that lazy and server-only translations stay out of the initial browser catalog.

The build writes a locale index to `.next/server/gt-chunks.json`, one content-addressed table per locale under `.next/server/gt-chunks/` and public packs under `.next/static/gt/`. Each server render reads only the active locale’s table and shares it across segments. The browser receives the active locale's import index with the root. The SSR client tree gets the complete local table in memory. The browser adds each verified pack to its snapshot before the associated import resolves. Segment overrides still take precedence.

## Limits

This is a Node App Router prototype for Next 16.5.1 with the default output and URL paths. It depends on private minified loader syntax and resolves the server index relative to Turbopack’s emitted `server/chunks/ssr` directory. It assumes a single fixed locale and public catalog per document, translation within the declared boundaries, and wrapped imports used after root initialization. Direct module-scope imports, including top-level awaits, stay unwrapped so their translations are available at the root. Calls through functions that run before registration can still miss a pack. No translation during module evaluation, language switching, separate browser catalogs, Edge runtime or standalone output tracing. Public catalogs and deferred messages must be safe to send to the browser. Grouping is by physical chunk and can duplicate entries. A failed import rejects, so React lazy boundaries need normal application error handling.
