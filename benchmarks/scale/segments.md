# Next.js translation payloads in v12

How much translation data reaches a browser on its first visit? This benchmark builds three copies of the same app with the **same local v12 packages and catalog**. It isolates the effect of translation delivery. The original release comparison used v11 as the baseline and manually supplied route tables for v12.

## Run it

Use a fresh checkout with Node.js 24, pnpm 10.20.0 and Rust. Run these commands from the repository root. The install keeps packages inside the workspace so Turbopack can resolve them. No API key or translation service is needed.

```sh
rustup target add wasm32-wasip1
pnpm --config.enable-global-virtual-store=false --filter 'gt...' --filter 'gt-test-next-app-router...' --filter 'gt-scale-benchmarks...' --filter gt-libraries install --frozen-lockfile
pnpm exec turbo run build --filter=gt --filter=gt-next
node benchmarks/scale/segments.mjs --profile 15k
```

For the additional browser navigation check and server timings, install Chromium once and run with both options. Each option also works independently.

```sh
pnpm --filter gt-scale-benchmarks exec playwright install chromium --only-shell
node benchmarks/scale/segments.mjs --profile 15k --browser --requests 300
```

The runner prints a summary and saves per-route bytes and optional timing samples to `benchmarks/scale/results/segments-15k.json`. Each run replaces that profile's report and removes its temporary apps. Change `--profile` to `1k` or `5k` for the smaller release fixtures.

| Profile | Catalog keys | Pages | Components | Reference route               |
| ------- | -----------: | ----: | ---------: | ----------------------------- |
| 1k      |        1,043 |    30 |         60 | `/fr/projects/project-rules`  |
| 5k      |        4,897 |    40 |        340 | `/fr/billing/coupon-drafts`   |
| 15k     |       14,813 |    40 |      1,170 | `/fr/reports/snapshot-trends` |

## What changes between builds

The [scale generator](README.md) uses seed 1, 60% client components and a mix of static and dynamic pages. The runner invokes `gt generate` once and produces deterministic pseudo-French text. The apps use the dependencies pinned by `tests/apps/next-app-router` and run with Turbopack. All three move the provider to `app/layout.tsx` and fix the locale to French, keeping the generated shell and `/fr` URLs. These changes accommodate the experimental plugin's root layout requirement.

- **Full** uses the default `GTProvider` with the entire French catalog.
- **Auto** runs `gt extract` and `withTranslationChunks`, disables provider streaming and places experimental `GTSegment` boundaries at the root and each page. Shared, deferred and uncertain lookups can stay in `HOISTED`.
- **Manual** supplies explicit translation maps to the regular `GTSegment`. This best-case control uses knowledge specific to the generator. It follows static imports, matches direct client lookups to source hashes, and knows exactly which catalog properties each client reads. It writes a shared table and a table for each page. This shortcut would be unsafe for arbitrary apps with dynamically selected messages.

The original release fixture selected the middle dynamic leaf by manual segment size after excluding the heaviest leaf. The reference routes are fixed above so a change in automatic placement cannot change the sample. Use the full distribution to describe the app.

## Read the numbers

- `keys` counts distinct translation hashes found in the rendered response. `translations.raw` counts UTF-8 bytes of the escaped `translations` values embedded in the HTML, including duplicate copies. `translations.gzip` compresses those values together in isolation at gzip level 9. This estimates their size independently of the rest of the response.
- `html.raw` and `html.gzip` measure the entire document, including markup and inline React data. Compression shares a dictionary across the document, so the HTML difference can differ from the translation estimate. Neither measure includes external scripts, styles, headers or later requests. For the reference route, `scripts` separately sums the document's unique initial JavaScript files, compressed individually, excluding `nomodule`. All sizes are bytes. Divide by 1,000 for kB.
- `saved` subtracts each split build from the full provider on the same route. `translationGzipBytesSaved` summarizes the automatic savings across all routes, weighted equally.
- `--browser` compares hydrated text on the reference route and after a client navigation to a second, unprefetched route. `navigation` measures the React Server Component response alone. Per-page translations can increase this cost when the shared layout stays mounted.
- `--requests N` measures time to the last byte of the reference page on local, warmed servers, requesting gzip over keep-alive connections. Each build gets 30 warm-ups and N samples in alternating batches of ten. These milliseconds measure server response time, not browser paint time.

The runner checks the strict manifest against the catalog and rejects a nonempty lazy import index. Every page must match the full provider’s rendered text and ordered search input labels, including the translated `aria-label` attributes. The browser check repeats both comparisons after hydration and navigation. These fixtures use static component imports. They do not measure lazy pack downloads. The payload reader depends on the pinned Next.js Flight representation, so check it again when upgrading Next.js.
