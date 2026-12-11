# Tests

This directory contains E2E test apps for the gt-libraries monorepo.

## Development apps

The apps directly under `tests/apps/` exercise local workspace builds of the GT
packages across supported frameworks and bundlers. They use `workspace:*`
dependencies, so no manual linking or per-app install is required.

| App                                        | Stack                           | GT package          |
| ------------------------------------------ | ------------------------------- | ------------------- |
| `next-app-router`                          | Next.js App Router              | `gt-next`           |
| `next-app-router-dictionary`               | Next.js App Router dictionaries | `gt-next`           |
| `next-app-router-locale-routing`           | Next.js locale routes           | `gt-next`           |
| `next-app-router-locale-routing-ssg`       | Next.js locale routes with SSG  | `gt-next`           |
| `next-app-router-locale-routing-use-cache` | Next.js Cache Components        | `gt-next`           |
| `next-latest-locale-switch-no-routing`     | Latest Next.js without routing  | `gt-next`           |
| `next-latest-locale-switch-routing`        | Latest Next.js locale routing   | `gt-next`           |
| `next-pages-router`                        | Next.js Pages Router            | `gt-next`           |
| `tanstack-start`                           | TanStack Start                  | `gt-tanstack-start` |
| `gt-node-express`                          | Express                         | `gt-node`           |
| `react-native`                             | Expo + React Native             | `gt-react-native`   |
| `vite-react`                               | Vite + React                    | `gt-react`          |
| `vite-chunk-translations`                  | Vite + React, files per chunk   | `gt-react`          |
| `webpack-react`                            | webpack + React                 | `gt-react`          |
| `rollup-react`                             | Rollup + React                  | `gt-react`          |
| `rolldown-react`                           | Rolldown + React                | `gt-react`          |
| `esbuild-react`                            | esbuild + React                 | `gt-react`          |

Run an app from the repository root with its workspace name:

```bash
pnpm --filter gt-test-next-app-router dev
pnpm --filter gt-test-vite-react build
pnpm --filter gt-test-node-express typecheck
```

All apps use bundled empty or local translations and build without credentials.
`gt-node-express` optionally reads `PORT` (default `3001`) and `GT_PROJECT_ID`.
No environment files are committed.

The two `next-latest-locale-switch-*` apps are dedicated scheduled compatibility
fixtures. Their workflow installs `next@latest` at runtime and separately checks
a proxy-free app plus locale routing with both default-prefix settings; see each
app's README for details.

`vite-chunk-translations` checks the compiler's experimental
`experimentalSplitTranslations` option with its own scripts, which build the
app with and without the option and drive the builds in headless Chromium:
split by chunk in each naming (`scripts/check.mjs`), and split by module
(`scripts/check-module.mjs`) in builds that run a module when it is first
imported and builds that run every module of a chunk as it loads:

```bash
pnpm --filter gt-test-vite-chunk-translations check:install
pnpm --filter gt-test-vite-chunk-translations check
```

`check:minify-hashes` runs the same checks on builds with hash minification
(`minifyHashes` of `experimentalSplitTranslations`), and checks the ids and the
translation files the build wrote.

`check` ends with `check:source-maps` (`scripts/check-source-maps.mjs`), which
needs no browser: it builds the app with `--sourcemap`, without the split and
with each way of splitting, with and without hash minification, and checks
that the bundler reports no broken source map and that positions in the
emitted chunks map back to their file, line and column.

`next-app-router` checks gt-next's experimental `experimentalSplitTranslations`
option with its own script (`scripts/check.mjs`), which needs no browser: it
builds the app with the SWC compiler without the option under Turbopack, and
with it under Turbopack (also with the `force-static` route of
`static-route/` copied into the app) and under webpack,
starts each build and requests `/`, `/orders` (and `/slot` when copied) in
French, and `/orders` as a `<Link>` on `/` navigates to it. It checks that every
`<T>` and `useGT()` message of both pages renders in French, that no payload
carries a second locale, that the RSC payload carries every translation without
the option and every one but those only server components render with it, and
that the navigation leaves the root layout's translations out. Under Turbopack
with the option, it checks that the translations a page's client components use
travel with that page, in its render and in the navigation, that those both
pages use travel with each of them, that the one the layout of `/orders` uses
travels with that layout in its own seed, that a message the orders page
renders on the server that a `t` passed to a client component in another file
also builds stays with the root layout, and that with the `force-static` route
copied in, `/` and `/orders` still send theirs while the client `<T>` of its
parallel route comes from the root layout:

```bash
pnpm --filter gt-test-next-app-router check
```

Run the browser automation for every browser-capable development app, or select
a comma-separated subset. The React Native app remains a manual native test:

```bash
pnpm --filter gt-test-apps-e2e test:e2e:install
pnpm --filter gt-test-apps-e2e test:e2e
GT_TEST_APPS=vite-react,next-app-router pnpm --filter gt-test-apps-e2e test:e2e
```

### Migration provenance

These apps were imported as a sanitized working-tree snapshot from
`generaltranslation/gt-test-apps` at commit
`4c0d32961c6d2841e4ec2b5060d7bd1b6f17e128`. The source checkout contained
uncommitted app work, so its Git history was not merged into this repository.
This also avoids importing obsolete per-app lockfiles, linking machinery, local
environment files, and generated artifacts through historical commits.
The React Native app was added from the local `origin/main` ref at commit
`7b0c71d` because the source working branch was eight commits behind.

## Benchmarks

Runtime performance benchmarks live in [`benchmarks/runtime/`](../benchmarks/runtime/README.md).
