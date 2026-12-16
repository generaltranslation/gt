# Bundle analysis

A live view of how much JavaScript the GT packages add to a real app. The tool
runs the production build of an example app, attributes every emitted byte to
the package that contributed it (from source maps), and redraws the treemap
whenever a package's `dist` output changes.

![The Next.js example's client bundle as a treemap, with GT packages tinted blue and per-bundle sizes and GT share in the sidebar](./screenshot.png)

```sh
pnpm watch            # terminal 1: rebuild packages on save
pnpm analyze:bundle   # terminal 2: opens http://localhost:4600
```

Choose an example on the home page. Opening one runs its production build; after
that, every package rebuild from `pnpm watch` and every edit in the example's
own source triggers a new build. The sidebar shows each bundle's size, the
bytes and share that come from GT packages, and the change since the previous
build. Files that changed are marked in the treemap.

## PR bundle explorer

Same-repository PRs targeting `samsara` directly or through a stack of open PRs are eligible. Each report compares the PR merge with its immediate base, not the whole stack with `samsara`. Both capture and publication follow up to ten parent PRs and skip missing, ambiguous, or cyclic chains. After retargeting a PR, push a commit or reopen it to measure the new base.

The size-limit comment keeps its original budget results. A clickable package preview and **Explore bundle breakdown** open the hosted comparison for that exact PR merge. If the image is unavailable, the link still works. Forks, disabled publishing and failed captures leave the size-limit check and comment unchanged.

Choose Browser or Server, then an example. Hatched bars show the base; blue bars show the PR merge. The numbers count minified GT JavaScript across all chunks, not the initial download. Select a flow band or package to see its files ranked by size, including unchanged files. Choose **Changed** to rank changes by magnitude, or **All packages** to search the entire GT bundle. Select a file to highlight it on both maps. Zoom into a folder on either map to narrow both maps and the file list. Each map fills its own area; use the numbers for absolute sizes. Whole-bundle totals include non-GT code.

<details>
<summary>Example: comparing the runtime optimization stack</summary>

![Before and after sizes across four example apps, with the TanStack Start package breakdown](./comparison.png)

![Side-by-side bundle maps for the TanStack Start browser build](./comparison-maps.png)

</details>

### Hosting the viewer

1. Create a dedicated public-read R2 bucket with a custom HTTPS domain, not the release bucket. Allow CORS `GET` from the viewer origin. Set an object expiration rule (suggested: 30 days).
2. In a trusted checkout with dependencies installed and packages built, run `BUNDLE_DATA_ORIGIN=https://data.example.com pnpm --filter gt-bundle-analysis run report /tmp/bundle-site` with a fresh output directory. Deploy only that directory to Cloudflare Pages. Keep the SPA fallback to `/index.html` for `/pr/<number>/<merge-sha>`. No PR builds or credentials belong on Pages. Redeploy the viewer when its code or data origin changes.
3. Install `scripts/bundle-report-target.mjs` on both branches, alongside the publisher on `main` (the default branch) and the capture job on `samsara`. Restrict the `bundle-reports` GitHub environment to `main` only. Set `BUNDLE_VIEWER_ORIGIN`, `BUNDLE_DATA_ORIGIN` (same data host as the viewer build), `BUNDLE_R2_ACCOUNT_ID` and `BUNDLE_R2_BUCKET` as repository variables. Both origins must use HTTPS with no trailing slash. Store `BUNDLE_R2_ACCESS_KEY_ID` and `BUNDLE_R2_SECRET_ACCESS_KEY` as environment secrets scoped to object read/write on that bucket only.
4. Set the repository variable `BUNDLE_REPORTS_ENABLED=true`. Test a same-repository PR that changes a package. Check the link, push another commit and confirm the new link opens a new report and the old link still shows its original comparison. Unset the variable to stop new reports.

The size job builds the PR merge and its first parent with the same example apps, bundlers and analyzer. It hands two JSON snapshots to the trusted publisher via a short-lived Actions artifact. The publisher checks the PR target, head and merge parents against GitHub. It runs a pinned verifier, not the triggering PR's code. Packages absent from that revision require a reviewed pin update before publication. The publisher uses the trusted viewer in offline Chromium to capture the package flow and the selected package’s before/after maps. It opens the browser example and package with the largest absolute GT size changes. Only the validated JSON and this image go to R2, without source maps or source contents. Writes are create-only; retries require identical bytes.

## Agents

The server is also a JSON API, so coding agents can measure bundle size
without the UI. `GET /llms.txt` explains it; `GET /api` lists the endpoints.

```sh
curl -s 'http://localhost:4600/api/examples/next-app?fresh=1'          # sizes, GT bytes and share, change
curl -s 'http://localhost:4600/api/examples/next-app/bundles/client?package=gt-i18n'
curl -s 'http://localhost:4600/api/examples/vite-react/diff/client'    # files that changed since the last build
curl -s -X POST 'http://localhost:4600/api/examples/vite-react/build?wait=1'
```

`fresh=1` rebuilds first when sources changed and waits for the result.

## Layout

| Path                      | Contents                                                        |
| ------------------------- | --------------------------------------------------------------- |
| `analysis-app/server`     | Node server: builds, source-map attribution, watchers, SSE      |
| `analysis-app/src`        | React UI (home page and analysis page)                          |
| `analysis-app/shared`     | Types shared by the server and the UI                           |
| `examples/next-app`       | `gt-next`, Next.js App Router quickstart (client, server)       |
| `examples/tanstack-start` | `gt-tanstack-start`, TanStack Start quickstart (client, server) |
| `examples/vite-react`     | `gt-react`, React SPA quickstart (client)                       |
| `examples/vite-vue`       | `gt-vue`, Vue quickstart (client)                               |
| `brand`                   | GT brand tokens and mark shared by the UI and the examples      |

Each example follows its framework's quickstart at
generaltranslation.com/docs, except that the translation files are committed
(there is no API key to run `gt translate`) and the bundler config honors the
variables below. A framework only shows the bundles its build emits; the Next.js
quickstart has no middleware, so there is no edge bundle.

The examples are workspace packages, so they use the `dist` output of
`packages/*` directly through `workspace:*` links. Nothing is copied or packed.

## How a build is measured

The server runs `pnpm run build` in the example with these variables, which
every example's bundler config reads:

| Variable                 | Effect                                      |
| ------------------------ | ------------------------------------------- |
| `GT_ANALYZE=1`           | Emit client and server source maps          |
| `GT_ANALYZE_MINIFY=0`    | Disable minification (Minification setting) |
| `GT_ANALYZE_TREESHAKE=0` | Disable tree shaking (Tree shaking setting) |

Each emitted JS file's bytes are charged to the original source of the nearest
preceding source-map segment, then grouped by package. Sizes are uncompressed
bytes on disk; the API also reports the gzip total (`gzipBytes`). CSS is not
counted.

GT bytes are attributed to the packages' published `dist/` files in every
example. The Next.js example sets `turbopackInputSourceMaps: false` in analyze
mode so Turbopack does not follow the packages' own source maps back to `src/`.

## Adding an example

1. Create `examples/<name>` as a workspace package that depends on the GT
   package with `workspace:*`, and make its bundler config honor the variables
   above.
2. Register it in `analysis-app/server/examples.ts` with the globs for each
   bundle it emits.
3. Optionally add a 1280x800 `preview.png` for the home page card.

## Tests

```sh
pnpm --filter gt-bundle-analysis test              # unit tests
pnpm --filter gt-bundle-analysis test:integration  # builds every example
pnpm --filter gt-bundle-analysis test:e2e          # headless Chromium, live loop
```
