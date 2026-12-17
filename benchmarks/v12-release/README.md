# GT v11 vs v12 Release Benchmarks

Reproducible cross-major benchmark suite comparing published **v11** (`latest`) against **v12** (`samsara`) across the runtime, bundle-size, and CLI metrics that are not covered by the single-dialect PR regression suites (`benchmarks/runtime`, `benchmarks/scale`, and `tools/bundle-analysis`).

For Next.js App Router payloads, [run the v12 segment benchmark](../scale/segments.md). It compares three delivery strategies on the same release fixtures using the current checkout.

## Why a separate suite?

- `benchmarks/runtime/` and `benchmarks/scale/` run in CI against the `samsara` merge base using v12 syntax only, and do not measure browser re-renders, plain-literal controls, or CLI memory/caching.
- `tools/bundle-analysis/` compares a `samsara` PR against its parent commit.
- `benchmarks/v12-release/` generates **dialect-matched synthetic apps** for both v11 (`t('...')`, `<Branch>`, `<Plural other=...>`) and v12 (`` t`...` ``, `<Select>`, `<Plural>fallback</Plural>`), verifies exact pseudo-localized `fr` canary rendering on every run, and reports interleaved medians + p90s.

## Tracks

| Track (`--only`) | What it measures                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `usegt-t`        | Standalone `useGT()` `t` cost (1,000 strings, 10 sections): server `renderToString` (compiler ON & OFF, `fr` & `en`) and browser Vite SPA re-render (1× & 4× CPU), both paired with a plain-literal control so React's own cost can be inspected separately.                                                                                                                                                     |
| `t-component`    | Standalone `<T>` component render cost (500 plain `<T>` and 500 rich `<T>` with `<Var>`/`<Num>`/`<Plural>`): server `renderToString` and browser Vite re-render **under `<GTProvider>`** (isolating pure `<T>` render cost without v11's `initializeGTSPA` `document.cookie` overhead), paired with a plain-JSX control.                                                                                         |
| `ssr-mixed`      | Mixed 1,000-entry React `renderToString` page (400 plain `<T>`, 100 rich `<T>`, 500 `useGT`): warm render, first render with catalog load, and one-time `import('gt-react')` server-entry cost.                                                                                                                                                                                                                  |
| `split-spa`      | [Cold Vite SPA visits](split-spa.md) with 1k, 10k and 50k messages. Compares v11, v12, per-chunk translations and minified hashes, including first-load bytes, request counts and time to translated text over an emulated network.                                                                                                                                                                              |
| `client-spa`     | Browser Vite SPA (1,000 rows, 2,200 unique catalog keys across 1,000 plain `<T>`, 200 unique rich `<T>`, and 1,000 `useGT` calls): cold navigation to first translated frame, Total Blocking Time (1× & 4× CPU), and JS heap after forced GC.                                                                                                                                                                    |
| `bundles`        | Deterministic production bundles: real-app GT share of first-load JS (Next.js App Router + Vite React SPA vs no-GT controls), `gt-next/middleware` ESM size, Vite & esbuild browser import shapes (`useLocale`, `msg`, `GTProvider + useGT`, `initializeGTSPA + useGT`, typical SPA, `import *`), Vite contributing-module checks (eager first-load vs any emitted chunk), and Next.js first-load string probes. |
| `cli`            | Offline `gt validate` timings on generated 1,500- and 6,000-file TSX codebases (peak RSS, macOS peak memory footprint, CPU time, wall time; default vs `--extraction-cache` unchanged, 1 file edited, and first run), plus a warm cached vs full uncached `gt generate` byte-identical `en.json` parity check across an edited heading.                                                                          |

## Usage

```sh
# Run all tracks comparing npm `latest` vs `samsara`
pnpm bench:v12

# Run specific tracks
node benchmarks/v12-release/run.mjs --only usegt-t,t-component,bundles

# Pin exact versions (floating dist-tags are resolved to concrete versions on every run)
node benchmarks/v12-release/run.mjs --stable 11.4.27 --stable-compiler 1.3.72 --stable-cli 2.29.1 --v12 12.0.0-samsara.23

# Reproduce the first-visit SPA split benchmark (requires OpenSSL)
node benchmarks/v12-release/run.mjs --only split-spa --browser-rounds 9

# Skip Playwright browser measurements
node benchmarks/v12-release/run.mjs --no-browser
```

Outputs are written to `benchmarks/v12-release/results/results.json` and `report.md` (gitignored). Working installs live in `benchmarks/v12-release/.work/` (gitignored).

## Methodology notes

- **Zero network translation:** each side runs its own `gt generate`. The [split SPA fixture](split-spa.md) accents vowels to preserve the release workload. Other tracks use `lib/pseudo.mjs`, which writes a deterministic `fr.json` with a `«fr» ` marker on every entry's first text leaf (preserving `{placeholder}` tokens).
- **Canary & parity checks:** the split SPA checks exact text in all four regions. Each other SSR and browser sample asserts the exact expected marker count and canary string; the CLI track verifies cached `gt generate` produces byte-identical `en.json` to an uncached run.
- **Interleaving:** rounds alternate `stable → v12` and `v12 → stable` (and reverse config/CPU-rate order on odd rounds) to spread background contention evenly.

## Maintaining the suite

The standalone release benchmark uses `.mjs` for its runners and helpers so Node can run them without compiling the workspace first. Keep its Vitest tests in `lib/__tests__/**/*.test.mjs` to match the [suite's test configuration](vitest.config.ts). This convention applies only to this benchmark suite.
