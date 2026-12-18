# First-visit translation splitting in a Vite SPA

Run this track to compare how much a new visitor downloads on one lazy route and when its translated text appears. The release claim about a roughly 13× difference compares **total Brotli-compressed response bodies** on v11 with v12 using both chunk splitting and hash minification.

## Reproduce the comparison

Use Node.js 24, npm, and the `openssl` executable. Run from the repository root. The runner installs the published packages and Playwright's Chromium headless shell in its local benchmark environment. The benchmark serves only generated assets on loopback over HTTP/2 using a temporary, self-signed certificate. It needs no GT credentials.

```sh
node benchmarks/v12-release/run.mjs --only split-spa --browser-rounds 9 \
  --stable 11.4.27 --stable-compiler 1.3.72 --stable-cli 2.29.2 \
  --v12 12.0.0-samsara.23
```

Omit the version flags to follow the suite's npm tags. For a smoke test, set `--browser-rounds 1`. The track skips all measurements with `--no-browser`. Allow several minutes for the production builds, compression and throttled visits.

Read `benchmarks/v12-release/results/report.md` for the comparison and `split-spa.json` in the same directory for individual asset paths, sizes, requests and timing samples. Both are generated locally. The track pins React 19.3.1, Vite 8.4.2 and the React plugin 6.3.1 to match the original SPA workload, independently of the suite's other tracks.

## Four builds per size

| Column   | Library        | Compiler settings                                       |
| -------- | -------------- | ------------------------------------------------------- |
| v11      | `gt-react` v11 | Full catalog                                            |
| v12      | `gt-react` v12 | Full catalog                                            |
| split    | v12            | `experimentalSplitTranslations: {}` (per chunk)         |
| minified | v12            | `experimentalSplitTranslations: { minifyHashes: true }` |

The generator uses seed `20261119` for 1,000 messages across 24 routes, 10,000 across 40, and 50,000 across 150. Each page has navigation, a header, a footer, common content, shared groups and three route-specific sections. Messages include short labels, sentences, variables, plurals and rich text. Each major version runs its own `gt generate`. The benchmark accents vowels in text nodes to create pseudo-French, and all three v12 builds use the same catalog.

## Reading the results

- **Bytes.** Chromium opens `/r1` in English and French with an empty cache. The runner sums the files requested on that visit, including HTML, scripts and translation assets. It reports raw, gzip level 9 and Brotli quality 11 bytes, compressing each file separately. HTTP headers and TLS overhead are excluded. The full-catalog JavaScript module and the split JSON files, including the entry import map, count as translations. A request for the same file twice counts twice.
- **Timing.** Each French trial opens a fresh browser context with 150 ms latency, 1.6 Mbit/s download, 750 kbit/s upload and no CPU throttling. The test records the first animation frame after the route, header labels, navigation and footer all contain the expected text. Visit order reverses each round. The report shows median and p90 times.
- **Checks.** A mismatch in the expected text or delivery mode, a browser error, or a failed request invalidates the run. English must load zero translation assets. The measured French visit must agree with the throttled visits on response sizes.
- **Scope.** Compare v12 with split to isolate chunking and split with minified to isolate hash minification. The result depends on how much of the catalog the first route uses. This app has no deferred message catalog or dictionary, and the test covers initial loads only.
