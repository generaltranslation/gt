# Translation chunks experiment

Run from the repository root on Node 24 with pnpm dependencies installed.

```sh
pnpm exec turbo run build --filter=gt-next
pnpm --filter gt-test-apps-e2e test:e2e:install
node tests/apps/test-apps-e2e/translation-chunks/run.mjs
```

The runner uses the Next App Router test app's dependencies in a temporary directory. It runs a clean and a warm production build, starts a loopback Next server, then checks French, Japanese and English in parallel in Chromium. The first projected helper request deliberately receives an empty pack. Fetch integrity must reject it and a second click must succeed. The browser may log this expected failure. The runner also starts Next from the parent directory with flags before the app path and verifies a clean French static build from that directory.

## Contract

The [fixture](fixture/next.config.mjs) includes a complete [v1 manifest](fixture/.gt/manifest.json) and [catalogs](fixture/translations). CI needs no manifest generator. After editing the sources, format them first, then regenerate from the fixture directory with a manifest-capable CLI using `gt extract -o .gt/manifest.json`. Keep the catalog hashes in sync. The extra Cactus entry covers a catalog hash absent from extraction.

For production builds call `withTranslationChunks(withGTConfig(nextConfig), { manifestPath: '.gt/manifest.json' })`. The fixture uses an absolute manifest path when Next launches from the parent directory. The wrapper installs `withTranslationEvidence` and consumes the production report after existing compiler hooks. A separate browser loader joins dynamic imports to packs. App Router client reference manifests and Turbopack import loaders determine which segments and packs need each hash. Deferred messages, missing evidence and uncovered consumers go to `HOISTED`. A direct server read alone can be omitted when evidence rules out client use.

The build reads the configured `files.gt.output` paths relative to the Next app, replacing each `[locale]` with the configured locale name. The local `loadTranslations` function must return the same immutable, publicly deliverable tables. Missing and malformed files fail the build. Development serves the full catalog at the root.

Include the App Router entries in extraction. Use a single root `app/layout` or `src/app/layout` and the default Next page extensions. Import `GTProvider` from `gt-next` and `GTSegment` from `gt-next/experimental/chunks` directly. The root layout must render `GTProvider disableProviderStreaming` with one `GTSegment id="HOISTED"` child. The layout's own segment, if present, goes immediately inside that root. Destructure `children` and render it directly inside the innermost segment.

To enroll a page or layout, return a single `GTSegment` from its default function export with a literal project-relative ID matching the file without its extension. Use an unconditional return and avoid spread props. The build rejects unsupported wrappers. The [plain page](fixture/app/plain/page.jsx) has no segment and gets its translations from the closest verified layout. With no enrolled ancestor, those translations go to `HOISTED`.

The fixture enables `autoInject` on the unwrapped server home page. It checks that the page gets a translation table on clean and warm builds, the source stays unchanged, the Client Component page inherits its layout, and explicit segments still work.

The fixture covers tagged templates, finite variants, JSX, a server-only message, mixed and computed imports, and an unused tag. It checks translated SSR, hydration, navigation, module-scope preloading and a nested click import from a second installation of `gt-next`. It also rejects stale source digests and checks that lazy and server-only translations stay out of the initial browser catalog.

Navigating from `/plain` to `/other/missing` calls `notFound()`. The fixture checks the translated fallback on navigation and reload and verifies that its translation ships with `app/other/layout`, alongside the loading, error and summary slot translations.

The build writes a locale index to `.next/server/gt-chunks.json`, one content-addressed table per locale under `.next/server/gt-chunks/` and public packs under `.next/static/gt/`. Each translated server render reads the index once and shares the active locale’s table across segments. Reads are synchronous so a warm lookup does not introduce a new suspension. The server module keeps the four most recently used tables by file path, checks each file against its digest on a cache miss, and caches only successful reads. The browser receives the active locale's import index with the root. The SSR client tree gets the complete local table in memory. The browser adds each verified pack to its snapshot before the associated import resolves. Segment overrides still take precedence.

## Limits

This is a Node App Router prototype for Next 16.5.1 with the default output and URL paths. It depends on private minified loader syntax and resolves the server index relative to Turbopack’s emitted `server/chunks/ssr` directory. It assumes a single fixed locale and public catalog per document, translation within the declared boundaries, and wrapped imports used after root initialization. Direct module-scope imports, including top-level awaits, stay unwrapped so their translations are available at the root. Calls through functions that run before registration can still miss a pack. No translation during module evaluation, language switching, separate browser catalogs, Edge runtime or standalone output tracing. Public catalogs and deferred messages must be safe to send to the browser. Grouping is by physical chunk and can duplicate entries. A failed import rejects, so React lazy boundaries need normal application error handling.
