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

The size job compares the PR merge commit with its first parent (the target branch, including the preceding PR in a stack). Both captures run the merge's installed examples, bundlers and analyzer. Only the GT workspace packages switch to the base worktree. If a chunk declares a source map that cannot be loaded, the comparison is unavailable. The existing size-limit budgets still decide the check. A failed comparison gets an unavailable notice, not a zero-byte result. Same-repository PRs get a diagram and download link in the existing size comment. Forks get the Actions summary and artifact only.

Open the artifact's `index.html` offline. Select Browser or Server, choose an example, then select a package to filter the file changes. Green means fewer bytes; red means more. The treemap includes unchanged files. Switch to Before to find files that disappeared. Totals include lazy chunks, not just the initial route. Gzip is for the entire JS bundle, not the GT subset.

To reproduce locally, run `pnpm install --frozen-lockfile` and `pnpm build` in each checkout first. Use absolute paths outside the checkouts:

```sh
# On the base, then the head, with the same tools/bundle-analysis directory:
pnpm --filter gt-bundle-analysis run snapshot /tmp/base.json
pnpm --filter gt-bundle-analysis run snapshot /tmp/head.json
# In the head checkout, pass the base's packages directory if package names differ:
pnpm --filter gt-bundle-analysis run report /tmp/comparison /tmp/base.json /tmp/head.json /path/to/base/packages
pnpm --filter gt-bundle-analysis exec playwright-core install chromium-headless-shell
pnpm --filter gt-bundle-analysis run report:png /tmp/comparison
```

### Rollout for one-click previews

1. **Start offline.** Leave `BUNDLE_REPORTS_ENABLED` unset. Check the diagram and artifact on a real PR. The PR artifact is built by PR code; only open downloads from trusted contributors.
2. **Deploy the viewer.** Use a dedicated public-read R2 bucket and custom HTTPS domain for reports, not the release bucket. Allow CORS `GET` from the viewer origin, bypass caching for `latest.json`, and set a lifecycle rule (suggested: 30 days). On a trusted checkout run `BUNDLE_DATA_ORIGIN=https://<data-host> pnpm --filter gt-bundle-analysis run report /tmp/bundle-site` with a fresh directory. Deploy just that directory to Cloudflare Pages with SPA fallback to `/index.html`. No PR builds or credentials on Pages.
3. **Gate publication.** The publisher and analyzer must be on the **default branch** before `workflow_run` works. Restrict the `bundle-reports` GitHub environment to that branch. Set `BUNDLE_VIEWER_ORIGIN` and `BUNDLE_DATA_ORIGIN` (HTTPS, no trailing slash), `BUNDLE_R2_ACCOUNT_ID` and `BUNDLE_R2_BUCKET` as variables. Store `BUNDLE_R2_ACCESS_KEY_ID` and `BUNDLE_R2_SECRET_ACCESS_KEY` as environment secrets scoped to this bucket only. The publisher never checks out the PR. It checks the current test merge and both parents with GitHub, validates both snapshots against the default branch’s package names and regenerates a PNG offline. New package names not yet on that branch are available offline only. Pinned objects are create-only; retries require identical bytes. Only `latest.json` can change. No JS bundles, raw maps, HTML or source contents go to R2.
4. **Canary and rollback.** Set the repository variable `BUNDLE_REPORTS_ENABLED=true` for a staging PR. Check `/pr/<number>` and `/pr/<number>/<merge-sha>`, push again and confirm the old link still opens the original report. Confirm forks cannot publish. Unset the variable to return to the offline report without changing budgets. Existing public objects expire under the bucket rule.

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
