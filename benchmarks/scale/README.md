# Scale benchmarks

Manually triggered benchmarks of gt-next on generated Next.js App Router apps that are much larger than the test apps in `tests/apps`. A seeded generator writes a synthetic app of a given profile, and a runner compares two refs of this repo on it: build time, client JS, HTML size, server render latency, middleware latency and server memory.

Everything here is generated: copy, component names and translations are invented. Generated apps, worktrees and results are gitignored (`.generated/`, `.work/`, `results/`).

[Measure Next.js translation payloads](segments.md) to compare the full v12 provider, automatic route splitting and manually supplied segments on the release fixtures.

## Profiles

| Parameter              | small | medium | large  | Meaning                                                     |
| ---------------------- | ----- | ------ | ------ | ----------------------------------------------------------- |
| `locales`              | 3     | 10     | 30     | Locales, including the default `en`                         |
| `sections`             | 2     | 6      | 16     | Top-level route sections                                    |
| `routes`               | 6     | 40     | 220    | Pages, including the home page and section index pages      |
| `components`           | 16    | 150    | 850    | Shared and section components                               |
| `clientComponentRatio` | 0.6   | 0.6    | 0.65   | Share of `'use client'` components                          |
| `entriesPerComponent`  | 3–6   | 5–12   | 6–14   | Translatable entries per component                          |
| `entriesPerPage`       | 3–6   | 6–12   | 8–16   | Translatable entries per page                               |
| `catalogEntries`       | 40    | 900    | 6000   | `msg` entries in message catalogs                           |
| `catalogSize`          | 20    | 100    | 200    | Entries per catalog module                                  |
| `componentsPerPage`    | 3–6   | 6–12   | 8–16   | Components a page renders                                   |
| `dynamicRouteRatio`    | 0.5   | 0.5    | 0.95   | Share of leaf pages with `dynamic = 'force-dynamic'`        |
| `layoutEntries`        | 12    | 40     | 120    | Entries in the shared root layout (header, sidebar, footer) |
| **Entries (seed 1)**   | 148   | 2,400  | 15,971 | Keys in the CLI's `en.json`                                 |

Override any parameter with `--set key=value` (ranges as `--set entriesPerComponent=4,8`). Values are validated, and a profile must leave at least one dynamic and one static leaf page.

Each prerendered page in a non-default locale stores that locale's whole catalog in its HTML, its `.rsc` file and its segment files, about 14 MB per page in `large`. So `large` makes 95% of leaf pages dynamic: 27 of its 220 routes prerender (home, 16 section pages, 10 leaf pages), which is 11 GB of `.next` per side. At the earlier ratio of 0.3 it was 62 GB per side.

The generated app has a root `[locale]` layout with `<GTProvider>` and a large shared shell, client components using `useGT()`, `useMessages()` and `<T>`, server components using `getGT()`, `getMessages()` and `<T>`, `<T>` content with `Var`, `Num`, `Currency`, `DateTime`, `Plural` and `Select`, `msg` catalogs, `createNextMiddleware()` routing in `proxy.ts`, and local translations in `public/_gt/[locale].json` loaded by `loadTranslations.ts` (no network). `getLocale.ts` reads `next/root-params` so static pages prerender.

## Generating an app

```sh
pnpm build   # the generator runs this checkout's gt CLI
node benchmarks/scale/generate.mjs --profile medium
```

Flags: `--seed`, `--out` (default `benchmarks/scale/.generated/<profile>`), `--set key=value`, `--cli` (gt CLI `main.js`), `--gt-next` (dependency spec), `--no-translations`, `--force-out`. The same seed and profile give byte-identical output.

Translations come from the repo's own tooling: `gt generate` extracts and hashes every entry into `en.json`, then each other locale gets a deterministic pseudo-localization of the same message trees (accented letters, ~30% longer, a `⟦fr⟧` marker), so a translated page is easy to recognize. `bench-manifest.json` records counts, representative routes and the expected rendered canary text per locale.

## Comparing two refs

`run.mjs` compares two refs of this repo on one generated app. It needs git, pnpm, Node and cargo (the gt-next build compiles the SWC plugin to `wasm32-wasip1`), and a `pnpm install` at the repo root plus a built `generaltranslation` (`pnpm exec turbo run build --filter=generaltranslation`), which the runner imports.

```sh
node benchmarks/scale/run.mjs --profile small --base origin/samsara --head HEAD
node benchmarks/scale/run.mjs --profile medium --head .   # current checkout as-is
```

| Flag                                   | Default                    | Meaning                                                                                                           |
| -------------------------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `--profile`                            | `medium`                   | `small`, `medium` or `large` (`lib/profiles.mjs`)                                                                 |
| `--base`, `--head`                     | `origin/samsara`, `HEAD`   | Any git ref. `.` or `WORKTREE` means the current checkout as-is (no worktree, no install; still built and packed) |
| `--seed`                               | `1`                        | Generator seed                                                                                                    |
| `--set k=v`                            |                            | Profile override, repeatable                                                                                      |
| `--work-dir`                           | `benchmarks/scale/.work`   | Worktrees, tarballs, apps and logs                                                                                |
| `--out`                                | `benchmarks/scale/results` | Result files                                                                                                      |
| `--requests`, `--warmup`               | `200`, `30`                | Requests per latency scenario and side                                                                            |
| `--build-runs`                         | `1`                        | `next build` runs per side; the median is reported                                                                |
| `--routes`                             | from the manifest          | Routes to measure, `heavyDynamic=/a/b,heavyStatic=/a/c,light=/a`; the canary check keeps the manifest's route     |
| `--exact-base`                         | off                        | Compare `--base` itself instead of its merge base with `--head`                                                   |
| `--base-gt-config`, `--head-gt-config` |                            | `withGTConfig()` options for that side's app, as a JSON object (e.g. `'{"prefixDefaultLocale":true}'`)            |
| `--skip-build-packages`                | off                        | Pack the existing `dist/` without running turbo                                                                   |
| `--cleanup`                            | off                        | Remove the git worktrees afterwards                                                                               |

### What it does

1. **Sources.** Each ref resolves to a SHA. The base is the merge base of `--base` and `--head`, so changes that landed on the base after the head forked do not count as the head's (`--exact-base` compares `--base` itself). Each distinct SHA gets a detached worktree at `<work-dir>/src/<sha12>` (reused when it is already at that SHA), `pnpm install --frozen-lockfile`, and `turbo run build --filter=gt-next... --filter=gt...`. The SWC plugin's cargo `target/` is seeded from the current checkout or the previous worktree, so `swc_core` compiles once. The plugin package itself is then cleaned so it rebuilds from that worktree's sources, and when their `packages/javascript/next/swc-plugin` sources differ, the report warns if both pack the same plugin `.wasm` (a change outside the compiled code, such as tests or Cargo metadata, also does that) and notes a side whose plugin was not built. gt-next and its `workspace:` dependency closure, read from that worktree's `packages/javascript/*/package.json`, are packed into `<work-dir>/tarballs/<sha12>/` on every run. When both refs are the same SHA, both sides use the same tarballs.
2. **Apps.** `generateApp()` writes `<work-dir>/apps/<profile>-template`, which is copied to `-base` and `-head`. Each copy pins `gt-next` and every closure package (via `pnpm.overrides`) to its side's tarballs, copied into the app as `.tarballs/` so both sides install from the same path (Turbopack writes package paths into client chunks), and installs with `pnpm install --ignore-workspace --config.enable-global-virtual-store=false --no-frozen-lockfile`. The head install starts from the base lockfile, so third-party versions match unless the gt packages' own dependencies differ. `generateTranslations()` then runs each side's own gt CLI, so translation keys come from that ref's hashing.
3. **Measurements**, below.
4. **Output.** `<out>/<profile>-<timestamp>.json` (raw samples, summaries, environment, refs, manifests) and `.md` (the table, also printed and appended to `$GITHUB_STEP_SUMMARY`). Subprocess logs go to `<work-dir>/logs/<timestamp>/`.

### Methodology

- **Build.** `next build` (Turbopack) after deleting `.next`, with `NEXT_TELEMETRY_DISABLED=1`. Wall time is measured around the process. Peak RSS is the largest sum of RSS over the build's process tree, sampled every 250 ms with `ps -A -o pid=,ppid=,rss=`. Phase times come from Next 16.2's output lines `✓ Compiled successfully in 1202ms` (or `Compiled with warnings in …`), `Finished TypeScript in 1026ms ...` and `✓ Generating static pages using 9 workers (20/20) in 247ms` (values in `ms`, `s` or `min`; `Collecting page data … in <t>` and `Finalizing page optimization … in <t>` are parsed too, but 16.2 prints them without a duration). With `--build-runs N` the order alternates (base, head; head, base; …).
- **Client JS.** Every `.next/static/**/*.js` file, raw, gzip (level 9) and brotli (quality 11). First-load JS for a route sums the `<script src="/_next/static/…">` files in its server-rendered HTML (default locale), read from disk, leaving out `nomodule` scripts, which modern browsers skip. A referenced script missing from disk fails that side, and its first-load rows show `n/a`.
- **HTML.** Document bytes (raw, gzip) of each route in the default locale and the first non-default locale. The RSC payload inlined in the HTML is where translations sent to the client show up.
- **Latency.** Both apps run under `next start` at the same time on different ports. Each scenario sends `--warmup` then `--requests` sequential requests per side over one keep-alive connection, in batches of 10 that alternate which side goes first. Requests send `Accept-Language` and `Cache-Control: no-cache`, no cookies. Time is from sending the request to the last body byte. Before measuring, each side's page paths follow same-origin redirects (up to 5, each `Location` resolved against the request URL) to the document they end at, so a side whose routing redirects them (for example `prefixDefaultLocale` sending `/a` to `/en/a`) is measured on the page it serves; the results record these, with each served page's `lang` and rendered route, as `meta.pagePaths`. Scenarios: heavy dynamic page in the default locale (unprefixed), the first and last non-default locales (`/<locale>/…`); heavy static page in the default locale; light page in the first non-default locale; `/` with `Accept-Language: <first locale>`, which the proxy answers itself with a redirect; and a `/_next/static` chunk, which the proxy matcher skips. Each side's answer to that `/` request is checked once: following same-origin redirects, it must end at the expected locale's home page (its `<html lang>`, layout canary and `data-bench-page` route `/`), whatever path that has. The expected locale follows gt-next's precedence for a cookie-free first request, modelled for the routing options `ignoreBrowserLocales`, `pathConfig`, `prefixDefaultLocale`, `enableSmartRouting` and `localeRoutes` (`ROUTING_OPTIONS` in `lib/runner/correctness.mjs`): it is the default locale for a side that sets `ignoreBrowserLocales`, whose `pathConfig` maps the default locale to `/` while smart routing is on and `prefixDefaultLocale` is off, or whose `localeRoutes` entry for the requested locale (keys matched the way gt-next resolves them) leaves out `/`; otherwise the requested one. For a side that sets any other option gt-next's middleware reads (`localeRouting`, `routeOverrides`, `customMapping`, `localeMatcher`, `headersAndCookies`, `defaultLocale`, `locales`, `pathRegex`) or uses an optional catch-all path, the landing locale is not checked: the answer must still end at a configured locale's home page, and the report notes that its locale was not checked. A side that serves that home page directly passes, and its redirect timing is not compared. "heavyStatic p50 minus static asset p50" is a rough proxy for middleware plus page-serving cost. Before the latency run the runner also records, per side, the status, `Location` and the document the redirects end at (path, status, `lang`, route, whether the expected locale's layout canary rendered) of `/` with that `Accept-Language` and of `/` with `Accept-Language: en` plus a `generaltranslation.locale=<first locale>` cookie (both 307 to `/<locale>/` today), and each document's `x-nextjs-cache` / `x-nextjs-prerender` headers, which show whether a "static" route was actually prerendered.
- **Server memory.** RSS of each `next start` process tree one second after the port accepts connections, its peak during the latency run (sampled every 100 ms), and after it.
- **Correctness gate.** The manifest's heavy dynamic page must contain the source canaries in the default locale and the pseudo-localized canaries recorded in the manifest (server, client, page) in the first and last non-default locales. The document is parsed with `parse5`, and only the rendered text of each `data-bench-canary` element counts: text in scripts, such as the RSC payload or a translations data block, and in comments does not. Every measured document must answer 2xx, with `<html lang>` equal to its locale, the layout's server canary rendered in that locale, and the page's `data-bench-page` attribute (each generated page writes its route there) equal to the requested route; one that does not fails its side and gets no size rows. Every latency request must also get its scenario's expected status; a scenario that does not, or whose page is served with another `<html lang>` or `data-bench-page` route, is reported as failed, with no timings for that side. If either check fails, the run still writes its results and exits non-zero.

### Reading results

Byte counts are deterministic (the generated app pins its Next.js build ID, so two builds of the same commit produce byte-identical pages). Times are not: treat build and latency deltas under ~5% (p95 under ~10%) as noise unless they repeat, and run both sides on the same idle machine. Comparing a ref with itself shows the noise floor.

### CI

`.github/workflows/scale-benchmark.yml` runs on `workflow_dispatch` with `profile`, `base_ref` (default `samsara`), `head_ref` (default: the dispatched commit), `exact_refs` (default false), `requests`, `build_runs` (default 3) and `runner` (default `ubuntu-latest`). Branch names resolve to `origin/<name>`. GitHub offers dispatch only for workflows on the default branch, so until this file reaches `main`, run it by adding the `scale-benchmark` label to a pull request: it compares the PR's base and head commits with the `medium` profile on `ubuntu-latest`, 200 requests and 3 builds per side. Remove and re-add the label to run it again. Both triggers compare the head against its merge base with the base, so changes that landed on the base after the head forked do not count as the head's; a dispatch with `exact_refs` compares `base_ref` itself. `large` needs a larger runner: an 8-core / 32 GB label with at least 60 GB of free disk (a full comparison peaked at about 30 GB of disk, and `next build` at 20.6 GB of RSS with 15 static-generation workers; Next starts one worker per core minus one). Its timeout is 240 minutes, the others 120. Results and logs are uploaded as an artifact. GitHub sets `CI=true`, which makes pnpm skip its global virtual store: worktree installs then use their own virtual store, which works but uses more disk.

### Known gaps

- Server RSS is noisy: comparing a ref with itself has shown peak-RSS differences of over 40% (V8 heap growth depends on GC timing). Treat it as a signal only when it repeats across runs.
- One build per side is noisy on a busy machine. Use `--build-runs 3` (the workflow default) for build-time conclusions.
- The generated app keeps gt-next's default `compilerOptions` (`type: 'none'`), so its builds run neither the SWC plugin nor the compiler.
- The compat dictionary API (`useTranslations`) is not generated.
- Middleware cost is measured on the redirect the proxy answers itself and as a page-minus-asset difference, not isolated on a rendered page.

## Maintaining the suite

The benchmark runners and their helpers use `.mjs` so Node can run them directly. Keep tests beside the existing `lib/__tests__/*.test.mjs` files so the [Vitest configuration](vitest.config.ts) discovers them. The generated Next.js app uses TypeScript.
