# Translation chunks experiment

Run from the repository root on Node 24 with pnpm dependencies installed.

```sh
pnpm exec turbo run build --filter=gt-next
pnpm --filter gt-test-apps-e2e test:e2e:install
node tests/apps/test-apps-e2e/translation-chunks/run.mjs
```

The runner uses the Next App Router test app's dependencies in a temporary directory. It runs a clean and a warm production build, starts a loopback Next server, then checks French, Japanese and English in parallel in Chromium. The first projected helper request deliberately receives an empty pack. Fetch integrity must reject it and a second click must succeed. The browser may log this expected failure. The runner also starts Next from the parent directory with flags before the app path and verifies a clean French static build from that directory.

## Contract

The extraction input is synthetic. The runner hashes the fixture messages, including both possible derived variants. Its client inventory finds unique literals in **emitted** chunks. Its server inventory lists the direct and deferred messages in the two server pages. The extra catalog entry tests unknown retention. Supply catalogs as plain objects with JSON values. The plugin rejects lossy inputs such as maps and function-valued translations at config load. Supplying complete inventories is essential. A missed client use can make a shared hash look server-only.

The fixture opts in with `withTranslationChunks` around `withGTConfig`. Give it the same immutable catalogs as the local server loader, the inventory and a list of authored page and layout IDs relative to the project without extensions. Render the experimental server `GTSegment` with those same IDs and an explicit `HOISTED` segment under `GTProvider disableProviderStreaming`. Production uses the App Router client reference manifests and Turbopack import loaders to assign groups. Development serves the full catalog at the root.

The build writes a locale index to `.next/server/gt-chunks.json`, one content-addressed table per locale under `.next/server/gt-chunks/` and public packs under `.next/static/gt/`. Each server render reads only the active locale’s table and shares it across segments. The browser receives the active locale's import index with the root. The SSR client tree gets the complete local table in memory. The browser adds each verified pack to its snapshot before the associated import resolves. Segment overrides still take precedence.

## Limits

This is a Node App Router prototype for Next 16.5.1 with the default output and URL paths. It depends on private minified loader syntax and resolves the server index relative to Turbopack’s emitted `server/chunks/ssr` directory. It assumes a single fixed locale and public catalog per document, translation within the declared boundaries, and imports used after root initialization. No translation during module evaluation, language switching, separate browser catalogs, Edge runtime or standalone output tracing. Public catalogs and deferred messages must be safe to send to the browser. Grouping is by physical chunk and can duplicate entries. A failed import rejects, so React lazy boundaries need normal application error handling.
