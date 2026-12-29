# Message format benchmark

How large is a translated message, and how fast does it format, in the format each i18n library ships? One synthetic catalog is written in eight formats, each by that library's own compiler, and measured for download size, first load in a browser and warm formatting in the browser and on a server.

The results are in [`results/bench-grid.json`](./results/bench-grid.json). The tables below are written from that file by `src/report.ts`.

| id                 | format                                                | made from the ICU string by                         |
| ------------------ | ----------------------------------------------------- | --------------------------------------------------- |
| `icu`              | ICU string, parsed at runtime by gt `formatIcu`       | nothing, it is the string                           |
| `icu-fjs`          | ICU string, parsed at runtime by `intl-messageformat` | nothing                                             |
| `fjs-ast`          | FormatJS precompiled AST                              | `formatjs compile --ast`                            |
| `lingui`           | Lingui compiled message                               | `compileMessageOrThrow` of `@lingui/message-utils`  |
| `minify`           | next-intl minified AST                                | `icu-minify/compile`                                |
| `tree`             | gt message tree                                       | `icuToMessage` of `@generaltranslation/icu`         |
| `paraglide`        | Paraglide JS: one JavaScript function per message     | `@inlang/plugin-icu1`, then `paraglideVitePlugin`   |
| `paraglide-static` | the same, built for one locale                        | the same, with `experimentalPerLocaleBuild`         |
| `intlayer`         | Intlayer dictionary with every locale in it           | `syncJSON({ format: 'icu' })`, then `vite-intlayer` |
| `intlayer-dynamic` | Intlayer dictionary of one locale                     | the same, with `importMode: 'dynamic'`              |

gt is `packages/javascript/icu` of this repository, built at the commit in `meta.gtCommit`. Every other package is pinned to an exact version in `package.json`; `meta.versions` lists what was installed.

## What the numbers stand for

- **Catalog bytes** (`bytes`): the messages of one locale as the format stores them, which is what a user downloads to see the app in their language. Raw, gzip and brotli. `valuesGzip` is the same without the keys.
- **Runtime bytes** (`runtimeBytes`): the library code that formats a message, bundled and minified. A user downloads it once, whatever the catalog size.
- **First load in a browser** (`scenarios.firstLoad`): a visitor opens a page. The browser loads the messages (`JSON.parse`, or evaluating the JavaScript for Paraglide) and formats the 100 messages that the page shows, for the first time, with nothing compiled yet. A page shows about 100 messages however large the catalog is.
- **Warm browser render** (`scenarios.clientRender`): messages formatted per millisecond when the same page renders again with its catalog, formatter and caches already loaded. This measures formatting only, not React, hydration or DOM updates.
- **Server render in Node** (`scenarios.serverRender`): a server that has been running for a while formats messages for each request. Messages formatted per millisecond after warm-up.
- **Locales**: an app has 1, 5 or 20 locales. A format that keeps one file per locale ships the same bytes whatever that number is. Paraglide and Intlayer ship every locale together in their default setup, so they are measured at each locale count, and again in their per-locale setup.
- `ms.parse`, `ms.firstRender` and `ms.reRender` are the whole catalog loaded and formatted twice in a fresh Node process. Few apps format a whole catalog at once; they are kept because they show where each format spends its time.

## Results

<!-- tables:start (written by src/report.ts) -->

Run of 2026-12-15 on Apple M5 Max, 18 cores, 128 GB, Darwin 25.6.0 arm64 (macOS 26.6.2); Node v24.22.1 (V8 13.6.233.17-node.58, ICU 78.3); Chromium 156.0.8078.4 (headless, Playwright 1.64.1), CPU throttled 4x; gt at `ec4a6c5dd`. Each time is the median [min-max] of 21 fresh processes. A/A control (the tree against itself), largest difference of medians over all cells: first load 40.2%, client render 1.8%, server render 1.7%.

### `app` mix, 1,000 messages, one locale

| format             | catalog raw |   gzip | brotli | values gzip | runtime gzip | first load, browser (ms) | warm browser (messages/ms) | server render (messages/ms) |          parse (ms) |   first render (ms) |      re-render (ms) |
| ------------------ | ----------: | -----: | -----: | ----------: | -----------: | -----------------------: | -------------------------: | --------------------------: | ------------------: | ------------------: | ------------------: |
| `icu`              |      51,391 | 22,541 | 20,103 |      10,747 |        9,771 |         3.58 [2.85-4.05] |        4,516 [4,219-4,677] |      13,760 [13,210-14,180] | 0.147 [0.140-0.159] |    1.36 [1.29-1.49] | 0.311 [0.284-0.344] |
| `icu-fjs`          |      51,391 | 22,541 | 20,103 |      10,747 |       10,053 |         5.50 [4.87-7.30] |        7,645 [7,219-7,918] |      17,750 [14,550-18,230] | 0.146 [0.138-0.179] |    4.56 [4.47-6.06] | 0.186 [0.178-0.230] |
| `fjs-ast`          |      77,163 | 24,215 | 20,722 |      11,771 |        2,632 |         3.34 [2.79-3.85] |        8,678 [8,276-8,925] |      22,510 [21,570-23,120] | 0.263 [0.252-0.286] |    2.59 [2.48-2.87] | 0.179 [0.170-0.220] |
| `lingui`           |      54,059 | 22,909 | 20,309 |      10,962 |        2,399 |         2.71 [2.17-3.27] |        3,705 [3,520-3,809] |      10,950 [10,400-11,180] | 0.179 [0.171-0.239] |  0.974 [0.891-1.17] | 0.359 [0.324-0.404] |
| `minify`           |      52,118 | 22,811 | 20,431 |      11,022 |          798 |         1.84 [1.10-2.42] |     20,160 [19,250-20,810] |      57,720 [54,990-60,330] | 0.160 [0.155-0.200] | 0.496 [0.457-0.586] | 0.078 [0.074-0.094] |
| `tree`             |      52,195 | 22,822 | 20,435 |      11,027 |        2,761 |         2.08 [1.66-2.77] |     18,350 [17,350-19,040] |      50,440 [44,670-52,150] | 0.162 [0.157-0.171] | 0.613 [0.562-0.705] | 0.087 [0.084-0.095] |
| `paraglide`        |      64,235 | 12,077 | 10,806 |      12,077 |        1,916 |         10.1 [8.76-12.2] |     11,670 [11,120-12,520] |      28,880 [27,360-29,550] |    1.87 [1.81-2.72] | 0.545 [0.521-0.933] | 0.127 [0.120-0.213] |
| `paraglide-static` |      61,033 | 16,861 | 14,409 |      16,861 |          644 |         9.10 [8.28-11.9] |     20,630 [18,660-22,600] |      44,850 [37,500-46,910] |    2.07 [1.97-2.42] |    1.64 [1.58-1.89] | 0.064 [0.059-0.067] |
| `intlayer`         |      56,925 | 23,331 | 20,807 |      11,338 |        6,282 |         5.41 [4.89-5.92] |        1,616 [1,560-1,677] |         4,746 [4,599-4,813] | 0.191 [0.185-0.210] |    1.98 [1.89-2.17] | 0.366 [0.341-0.414] |
| `intlayer-dynamic` |      56,891 | 23,317 | 20,808 |      11,335 |        6,282 |         5.44 [4.78-6.00] |        1,612 [1,512-1,673] |         4,762 [4,329-4,858] | 0.188 [0.181-0.237] |    1.95 [1.89-2.17] | 0.357 [0.312-0.405] |

### `rich` mix, 1,000 messages, one locale

| format             | catalog raw |   gzip | brotli | values gzip | runtime gzip | first load, browser (ms) | warm browser (messages/ms) | server render (messages/ms) |          parse (ms) | first render (ms) |      re-render (ms) |
| ------------------ | ----------: | -----: | -----: | ----------: | -----------: | -----------------------: | -------------------------: | --------------------------: | ------------------: | ----------------: | ------------------: |
| `icu`              |      93,426 | 31,224 | 27,201 |      18,779 |        9,771 |         7.71 [6.89-8.97] |              205 [195-213] |               629 [576-639] | 0.152 [0.146-0.171] |  5.60 [5.43-6.66] |    2.36 [2.22-2.45] |
| `icu-fjs`          |      93,426 | 31,224 | 27,201 |      18,779 |       10,053 |         10.1 [9.24-11.2] |              508 [476-519] |         1,520 [1,409-1,559] | 0.157 [0.149-0.181] |  10.6 [10.2-11.3] |  0.960 [0.894-1.15] |
| `fjs-ast`          |     231,231 | 36,552 | 29,546 |      23,498 |        2,632 |         6.63 [6.01-7.08] |              517 [489-533] |         1,703 [1,602-1,733] | 0.833 [0.787-0.967] |  4.34 [4.13-4.91] |    1.13 [1.07-1.42] |
| `lingui`           |     111,492 | 32,470 | 27,768 |      19,914 |        2,399 |         5.13 [4.57-6.19] |              474 [449-492] |         1,368 [1,334-1,401] | 0.406 [0.386-0.461] |  2.73 [2.61-2.94] |    1.27 [1.19-1.34] |
| `minify`           |     102,909 | 32,184 | 27,682 |      19,661 |          798 |         3.61 [3.32-4.35] |              954 [916-994] |         2,911 [2,438-2,955] | 0.394 [0.378-0.435] |  1.46 [1.40-1.58] | 0.827 [0.780-0.917] |
| `tree`             |     108,709 | 32,415 | 27,844 |      19,918 |        2,761 |         4.15 [3.81-4.91] |              878 [828-900] |         2,564 [1,304-2,615] | 0.399 [0.386-0.467] |  1.68 [1.63-2.12] |  0.938 [0.876-1.04] |
| `paraglide`        |     149,293 | 23,623 | 20,163 |      23,623 |        1,967 |         16.6 [15.1-18.5] |              169 [159-174] |               571 [427-599] |    3.40 [3.22-5.70] |  2.68 [2.58-3.74] |    1.98 [1.90-2.75] |
| `paraglide-static` |     145,212 | 27,822 | 23,758 |      27,822 |          693 |         14.6 [13.3-17.0] |              171 [159-176] |               570 [499-593] |    2.82 [2.69-4.85] |  5.87 [5.67-8.95] |    2.01 [1.89-2.65] |
| `intlayer`         |     157,881 | 35,578 | 29,669 |      22,757 |        6,404 |         13.8 [13.0-15.1] |              514 [494-529] |         1,559 [1,477-1,589] | 0.454 [0.437-0.668] |  4.78 [4.41-7.09] |  0.929 [0.896-1.71] |
| `intlayer-dynamic` |     157,847 | 35,568 | 29,684 |      22,754 |        6,404 |         13.9 [12.2-16.1] |              514 [478-530] |         1,562 [1,307-1,595] | 0.457 [0.439-0.654] |  4.24 [4.09-5.74] |    1.26 [1.20-1.87] |

### `app` mix, 1,000 messages, by locale count

| format             | download gzip, 1 locales | download gzip, 5 locales | download gzip, 20 locales | first load (ms), 1 locales | first load (ms), 5 locales | first load (ms), 20 locales |
| ------------------ | -----------------------: | -----------------------: | ------------------------: | -------------------------: | -------------------------: | --------------------------: |
| `tree`             |                   25,583 |                   25,583 |                    25,583 |                       2.08 |                       2.08 |                        2.08 |
| `paraglide`        |                   13,993 |                   71,354 |                   329,849 |                       10.1 |                       18.5 |                        51.4 |
| `paraglide-static` |                   17,505 |                   17,505 |                    17,505 |                       9.10 |                       9.10 |                        9.10 |
| `intlayer`         |                   29,613 |                  121,934 |                   467,675 |                       5.41 |                       6.98 |                        14.2 |
| `intlayer-dynamic` |                   29,599 |                   29,568 |                    29,675 |                       5.44 |                       5.49 |                        5.34 |

### `rich` mix, 1,000 messages, by locale count

| format             | download gzip, 1 locales | download gzip, 5 locales | download gzip, 20 locales | first load (ms), 1 locales | first load (ms), 5 locales | first load (ms), 20 locales |
| ------------------ | -----------------------: | -----------------------: | ------------------------: | -------------------------: | -------------------------: | --------------------------: |
| `tree`             |                   35,176 |                   35,176 |                    35,176 |                       4.15 |                       4.15 |                        4.15 |
| `paraglide`        |                   25,590 |                  136,151 |                   616,158 |                       16.6 |                       49.4 |                         180 |
| `paraglide-static` |                   28,515 |                   28,515 |                    28,515 |                       14.6 |                       14.6 |                        14.6 |
| `intlayer`         |                   41,982 |                  183,125 |                   711,317 |                       13.8 |                       18.5 |                        37.9 |
| `intlayer-dynamic` |                   41,972 |                   41,953 |                    42,055 |                       13.9 |                       13.7 |                        13.9 |

### `app` mix, how each format scales with catalog size

| format             | locales | download gzip: fixed (B) | per message (B) | worst error | first load: fixed (ms) | per 1,000 messages (ms) | worst error |
| ------------------ | ------: | -----------------------: | --------------: | ----------: | ---------------------: | ----------------------: | ----------: |
| `icu`              |     any |                   10,230 |            21.6 |        3.1% |                   3.01 |                   0.501 |        7.6% |
| `icu-fjs`          |     any |                   10,510 |            21.6 |          3% |                   5.06 |                   0.494 |        3.7% |
| `fjs-ast`          |     any |                    2,983 |            23.7 |        6.6% |                   2.56 |                   0.868 |        3.3% |
| `lingui`           |     any |                    2,726 |            22.4 |        6.9% |                   2.18 |                   0.587 |        6.7% |
| `minify`           |     any |                    1,067 |            22.6 |       11.5% |                   1.17 |                   0.548 |       12.9% |
| `tree`             |     any |                    3,118 |            22.2 |        6.9% |                   1.50 |                   0.535 |        7.3% |
| `paraglide`        |       1 |                    1,940 |            11.9 |       20.1% |                   3.10 |                    7.31 |       10.3% |
| `paraglide`        |       5 |                    2,180 |            69.9 |       19.7% |                   3.02 |                    16.8 |        7.4% |
| `paraglide`        |      20 |                    2,542 |             331 |       15.5% |                   2.37 |                    50.8 |        8.1% |
| `paraglide-static` |     any |                      313 |            17.9 |       42.3% |                   1.20 |                    8.67 |       16.7% |
| `intlayer`         |       1 |                    6,750 |            22.4 |        6.2% |                   3.15 |                    2.17 |       12.5% |
| `intlayer`         |       5 |                    6,304 |             104 |       21.5% |                   2.93 |                    4.30 |       10.4% |
| `intlayer`         |      20 |                    6,353 |             389 |       27.2% |                   2.42 |                    11.5 |       10.7% |
| `intlayer-dynamic` |       1 |                    6,738 |            22.4 |        6.2% |                   3.06 |                    2.15 |       13.4% |
| `intlayer-dynamic` |       5 |                    6,725 |            22.4 |        6.2% |                   3.01 |                    2.20 |       14.7% |
| `intlayer-dynamic` |      20 |                    6,826 |            22.4 |        6.2% |                   3.07 |                    2.14 |       15.7% |

### `rich` mix, how each format scales with catalog size

| format             | locales | download gzip: fixed (B) | per message (B) | worst error | first load: fixed (ms) | per 1,000 messages (ms) | worst error |
| ------------------ | ------: | -----------------------: | --------------: | ----------: | ---------------------: | ----------------------: | ----------: |
| `icu`              |     any |                   10,220 |            30.4 |        3.1% |                   7.02 |                   0.558 |       10.4% |
| `icu-fjs`          |     any |                   10,510 |            30.4 |          3% |                   9.35 |                   0.705 |        6.1% |
| `fjs-ast`          |     any |                    2,955 |            36.3 |        4.2% |                   3.79 |                    3.04 |        7.7% |
| `lingui`           |     any |                    2,708 |            32.2 |        5.6% |                   3.63 |                    1.66 |        7.5% |
| `minify`           |     any |                    1,035 |            32.4 |          8% |                   2.45 |                    1.51 |       12.9% |
| `tree`             |     any |                    3,090 |            32.1 |        5.5% |                   2.88 |                    1.53 |       10.5% |
| `paraglide`        |       1 |                    2,358 |            23.1 |        6.1% |                   4.39 |                    13.2 |        5.7% |
| `paraglide`        |       5 |                    2,180 |             135 |        7.1% |                   3.96 |                    47.4 |        6.2% |
| `paraglide`        |      20 |                      697 |             617 |        7.2% |                   2.34 |                     178 |        3.3% |
| `paraglide-static` |     any |                      975 |            28.1 |        6.6% |                   3.14 |                    12.7 |       14.7% |
| `intlayer`         |       1 |                    6,947 |            34.8 |        3.7% |                   5.78 |                    6.12 |       15.9% |
| `intlayer`         |       5 |                    5,803 |             170 |       14.2% |                   5.62 |                    12.0 |       15.8% |
| `intlayer`         |      20 |                    3,391 |             649 |       20.9% |                   5.17 |                    32.0 |       17.7% |
| `intlayer-dynamic` |       1 |                    6,935 |            34.8 |        3.7% |                   5.75 |                    5.96 |       17.5% |
| `intlayer-dynamic` |       5 |                    6,926 |            34.8 |        3.7% |                   5.76 |                    6.05 |       17.9% |
| `intlayer-dynamic` |      20 |                    7,023 |            34.8 |        3.7% |                   5.71 |                    6.03 |       15.8% |

<!-- tables:end -->

Timings depend on the machine and will differ on yours. Byte sizes do not: the corpus is seeded, so a rerun with the same Node version gives the same bytes. gzip sizes can differ by a few percent between Node versions, because zlib differs; between Node 24.22 and 26.13, gzip sizes of the catalogs differed by 2.6% and raw and brotli sizes not at all.

## Reading the results

Unless noted, these comparisons use 1,000 messages and one locale. Running the tree against itself (A/A) gave a median difference of 0.4% for warm formatting in both Chromium and Node. The worst differences were 1.8% and 1.7%, respectively.

First load was noisier: the median difference was 4.3%. The largest was 40.2% for 10 `app` messages (0.715 vs 0.510 ms). For catalogs with at least 100 messages, the largest was 10.3%. Treat small first-load differences cautiously.

### The format itself

This is what the benchmark is for: what one message costs to store and to format, whatever an app does around it.

- **The ICU string is the smallest way to store a message.** Every precompiled format is larger after gzip: `minify` and `tree` by 1.2% in `app`, and by 3.1% and 3.8% in `rich`; `lingui` by 1.6% and 4.0%; `fjs-ast` by 7.4% and 17%. Without the keys the gap is wider: the tree's values are 2.6% (`app`) and 6.1% (`rich`) larger than the strings.
- **The tree saves 7,010 B of runtime after gzip.** The tree formatter is 2,761 B against 9,771 B for gt's `formatIcu`. With the catalog included, the tree is the smaller download at every measured `app` size through 10,000 messages. In `rich` it is still smaller at 5,000 messages, but the ICU string wins at 7,000.
- **First load measures loading the catalog and formatting 100 messages**, not downloading the page. The tree took 2.075 ms against 3.58 ms for gt's ICU strings in `app` (42% less), and 4.15 ms against 7.705 ms in `rich` (46% less).
- **In a warm browser**, the tree formatted 18,350 messages/ms against 4,516 for gt's ICU strings in `app` (4.1 times as many), and 878 against 205 in `rich` (4.3 times as many). The tree formatted 9% fewer messages per millisecond than `minify` in `app` and 8% fewer in `rich`. These rates are for repeated formatting of the same page, not React renders or DOM updates.
- **On a warm server**, the tree formatted 3.7 times as many messages per millisecond as gt's ICU strings in `app` and 4.1 times as many in `rich`. `minify` led the tree in both mixes: 57,720 against 50,440 messages/ms in `app`, and 2,911 against 2,564 in `rich`.
- **The two ICU string formatters cache different things.** gt's `formatIcu` skips parsing plain text in this corpus, but parses structured messages on every call. The `intl-messageformat` adapter keeps one parsed message per key. On a warm server it formatted 17,750 messages/ms against gt's 13,760 in `app` and 1,520 against 629 in `rich`.
- **Paraglide's compiled functions** formatted 28,880 messages/ms on a warm server in `app` and 44,850 in the per-locale build. The default build's message code takes 12,077 B after gzip in `app` and 23,623 B in `rich`. Compare that with the catalog values alone, not the keyed catalog.
- **Intlayer prints different text** for 21 of the 10,000 `app` messages and 2,241 of the 10,000 `rich` messages. Its timings are not a like-for-like comparison.

### Packaging, which is not the format

These depend on how an app is put together, not on how a message is stored. They are measured because a reader will ask, and they should not be read as a property of a format.

- **Keys.** Replacing the keyed ICU string catalog with an array of its values cuts gzip bytes by 52% in `app` and 40% in `rich`. Paraglide's bundle has no keys.
- **Locale count.** At 1, 5 and 20 locales, Paraglide's default `app` download totals 13,993, 71,354 and 329,849 B after gzip. Intlayer's totals 29,613, 121,934 and 467,675 B. Paraglide's per-locale build stays at 17,505 B. Intlayer's dynamic build stays near 29.6 kB but still lists the source files for other locales.
- **The whole catalog in one file.** Each format loads the entire catalog even when the page needs only 100 messages. In `app`, the fitted first-load cost per additional 1,000 messages is 7.31 ms for Paraglide and 0.53 ms for the tree. The benchmark evaluates Paraglide's script on the main thread. An app that splits messages by route may load fewer of them.

## Reproduce

Use Node 24.22.1 and pnpm 10.20.0 on macOS or Linux to match the benchmark toolchain. The pinned Playwright version selects the Chromium build.

```sh
pnpm install
pnpm --dir tools/message-format-bench install
pnpm --dir tools/message-format-bench exec playwright-core install chromium
pnpm bench:message-formats
```

The benchmark is a pnpm workspace of its own, with its own lockfile, so the libraries it installs do not change what the rest of the repository resolves. It links `packages/javascript/icu`.

`pnpm bench:message-formats` installs from the benchmark's lockfile, builds `@generaltranslation/icu`, then runs `src/build.ts` (every catalog in every format, the equality check, byte sizes; about 9 minutes) and `src/run.ts` (the timings; allow about 3 hours for 21 processes per cell), and rewrites `results/bench-grid.json` and the tables above. After the install, nothing uses the network.

For a quick check after installing dependencies, use a disposable checkout: building clears `tmp/`, including any saved rounds, and measuring replaces the results file and README tables. Include 1,000 messages for the headline tables and at least three sizes of 100 or more for both fits.

```sh
pnpm --filter @generaltranslation/icu build
cd tools/message-format-bench
BENCH_SIZES=100,500,1000 node src/build.ts
BENCH_SIZES=100,500,1000 node src/run.ts 3
```

To resume an interrupted full run, leave the build, dependencies and machine unchanged. From `tools/message-format-bench`, run `node src/run.ts --resume` without rebuilding. The checkpoint contains only complete rounds.

Close other programs first. The Mac was on AC power, not isolated from other work. The one-minute load average just after building the catalogs was 3.9 and the 15-minute average at the end was 3.0. The 21 rounds took 455 to 482 seconds each, with no browser retries.

## The results file

```
meta       date, machine, os, node, browser, cpuThrottle, gtCommit, versions, seed,
           processesPerCell, controlSpreadPct, controlSpread, loadAverageAtStart,
           loadAverageAtEnd, notes
formats    id, label, runtime, parserAtRuntime, localeInvariant, variantOf, runtimeBytes, note
mixes      id, label, shares, meanValueBytes
sizes      the 19 catalog sizes, 10 to 10,000
locales    1, 5, 20
check      per mix: which printers agree, and the messages on which Intlayer differs
fits       metric, format, mix, locales, fixed, perMessage, maxErrorPct
examples   eight messages of rising complexity as each format stores them
cells      one per (format, mix, n, locales):
             bytes         raw, gzip, brotli, valuesGzip
             runtimeBytes  min, gzip, brotli
             ms            parse, firstRender, reRender: {med, min, max}, Node, whole catalog
             scenarios.firstLoad     messagesRendered, ms: total, load, render, evalRuntime
             scenarios.clientRender  messagesPerMs
             scenarios.serverRender  messagesPerMs
```

A format with `localeInvariant: true` has cells at `locales: 1` only; they hold for any locale count. `runtimeBytes` of a format is that of its largest `rich` cell; for Paraglide and Intlayer it varies a little by cell, so read it from the cell.

## Corpus

Synthetic and seeded (`SEED` in `src/corpus.ts`). One abstract model of each message is printed as an ICU string, and every format is produced from that string by its own tool. Keys are the first 16 hex characters of a SHA-256. The catalog of size n is the first n messages of the 10,000, and kinds are dealt by quota, so every size has the mix's shares to within one message.

**`app` mix.** The shares of a real dashboard catalog of 1,522 English messages: 91% plain text, 7.1% one variable, 0.8% two or three variables, 1.1% plural (`one` and `other`). That catalog has no select, number, date, time, tag or selectordinal. Only aggregates of it are in this repository (`data/model.json`): the shares, the words-per-message histograms and a few length statistics. No message text.

**`rich` mix.** A choice, not a measurement: every message has structure. One variable 25%, plural 25% (a third with an `=0` branch), select 15%, two or three variables 10%, plural inside select 10%, number 7.5% (plain or `percent`), date 7.5% (`medium`, `long` or `full`).

**Text.** Words are drawn from `data/words.txt` with a Zipf distribution, and with probability 0.4 a word is followed by its one fixed successor, which gives the repeated phrases that UI text has. The three parameters were fitted so that the `app` mix has the real catalog's mean message length (28.8 bytes against 28.2) and gzip ratio (0.323 against 0.322). `data/words.txt` is 3,000 words of web2, the word list of Webster's Second International Dictionary (1934), which BSD and macOS ship as `/usr/share/dict/web2`; its README says the copyright has lapsed. `node src/words.ts` checks the file against a local copy of web2.

**Locales.** Every other locale is the English message with each letter of its text replaced by a fixed other letter. Keys, variables and branches stay, as in a translation, and every locale has the same size. Real translations differ in length and in plural categories; that is not modelled. Only `en` is formatted.

**Values.** One of 15 fixed objects by message index, the same for every format: `count` in 0, 1, 2, 5, 1234; `role` in admin, member, guest (guest takes `other`); `amount` 1234.5; `ratio` 0.42; `due` 2026-01-15T09:30Z; six strings. Locale `en`, time zone UTC.

**Equality.** `src/build.ts` formats all 10,000 messages of both mixes with every format and throws on the first string that differs from the tree's. `src/run.ts` checks again that every timed process printed the expected number of characters. Intlayer is the one exception; see "Not like-for-like".

**Left out.** Message classes on which the libraries do not print the same text: `{n, number, integer}` and number skeletons (Lingui throws; gt keeps the digits in `formats` beside the tree), `{d, date}` without a style and `{d, date, short}` (FormatJS, icu-minify and Lingui disagree with each other). Also not in the corpus: tags, plural `offset`, currency, `selectordinal`, `time`, non-ASCII text and apostrophes, so no ICU quoting is exercised.

## Method

- **One fresh process per measurement.** A Node process (`src/node-cell.ts`) or a headless Chromium process (`src/page.ts`). Loading two formatter builds in one process once produced a false 14 to 17% difference.
- **Rotating order.** The order of the formats rotates by round and by cell.
- **A/A control.** The tree is measured a second time under the name `control`. `meta.controlSpread` has the difference between the two medians for each metric. Treat two formats closer than about twice the largest as the same.
- **Medians.** Each cell holds the median, minimum and maximum of the processes.
- **Bytes.** `JSON.stringify` of `{key: value}`; gzip level 6; brotli quality 11.
- **Runtime bytes.** The one import that formats, bundled and minified for the browser with esbuild. Paraglide and Intlayer are bundled by Vite with their own plugins: Paraglide's per-locale build and the tree-shaking of Intlayer's interpreter need them.
- **First load.** Chromium, CPU throttled 4 times (`Emulation.setCPUThrottlingRate`). The page fetches the files, warms `Intl` and collects garbage, untimed. Then it times, in order: evaluating the library's script (`evalRuntime`), loading the messages (`load`), and setting the library up and formatting the first 100 messages (`render`). `total` is `load + render`. The page is cross-origin isolated, so its clock has 5 microsecond steps.
- **Warm rendering.** After first load, the same throttled Chromium page repeatedly formats the same first 100 messages (or all if fewer), with the same values. Node repeats the whole catalog after the first render and re-render. Each warms up for 100 ms, then measures messages per millisecond for another 100 ms. Both finish the current batch before stopping. The browser and server rates describe different workloads and CPU settings.
- **Intl floor.** The first `Intl.NumberFormat` of a process loads the engine's ICU data, whichever library asks for it. Both environments warm `Intl` before timing, so the numbers are the library's own work. `meta.notes` has the measured floor for Node and for Chromium.
- **Scaling.** `fits` has, for each format, `fixed + perMessage * n` for the gzipped download (catalog and runtime) and for the first load, fitted by least squares on the relative error. The first-load line starts at 100 messages, because below that the page formats fewer.

## How each library is set up

Each is set up the way its own framework sets it up (`src/runtimes/`).

| format               | set-up                                                                                                                                                                                                                                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `icu`                | `formatIcu(string, 'en', values, { timeZone })` on every call. It returns plain text without parsing it and parses any other message each time: gt keeps no parsed-message cache. `Intl` objects are cached inside the library. This row measures the parser entry directly, not gt's tagged templates. |
| `icu-fjs`, `fjs-ast` | One `createFormatters(createIntlCache())` of `@formatjs/intl` for all messages and one `IntlMessageFormat` per key, as react-intl does.                                                                                                                                                                 |
| `lingui`             | `setupI18n({ locale, messages })`, then `i18n._(key, values)`, with `NODE_ENV=production`, where no message compiler is registered.                                                                                                                                                                     |
| `minify`             | `format(message, 'en', values, { formatters, formats, timeZone })` with use-intl's formatter cache and next-intl's named-style table. The build checks it against use-intl's wrapper.                                                                                                                   |
| `tree`               | `formatMessageTree(tree, 'en', values, { formats: {}, timeZone })`, the formatter alone. An app reaches it through gt-i18n, which looks the message up by its hash and resolves the locale first; that is not measured.                                                                                 |
| `paraglide`          | `paraglideVitePlugin` with its defaults. The page calls each compiled function with the values and no locale option, so the function asks the runtime for the locale.                                                                                                                                   |
| `intlayer`           | `getDictionary(dictionary, 'en')` once, then the ICU resolver for each message: the two calls that `formatMessage` of `@intlayer/react-intl` makes. The build checks it against that adapter.                                                                                                           |

Three notes on the bundles:

- `fjs-ast` needs an alias to be small. `runtimeBytes` is with `@formatjs/icu-messageformat-parser` aliased to its `no-parser.js`. Without the alias the parser stays in the bundle, and the runtime is as large as `icu-fjs`; the size is in the format's `note`.
- `minify` is `icu-minify/format` alone. It needs the caller's formatter cache and named-style table. The separate bundle in the format's `note` includes next-intl's wrapper and cache. With the current `use-intl/core` pin, esbuild also pulls React into that bundle; a React app would already have it.
- Paraglide has no catalog. An app imports each message function by name, and its bundler drops the names, so the bundle holds no keys. The benchmark keeps every function in a list, in catalog order, which is what an app that used every message would bundle.

## Not like-for-like

- **Paraglide's bytes hold no keys.** Every catalog here pays for a 16-character key per message, which is about half of its gzipped size in the `app` mix. Compare Paraglide's `bytes.gzip` with the `valuesGzip` of a catalog, not with its `gzip`. A catalog app also writes each key at its call site, which no format here is charged for.
- **Paraglide loads all n messages.** A Paraglide app that splits its code by route loads only the functions each route imports. This benchmark puts the whole catalog in one bundle, as it does for the catalogs.
- **Paraglide's load includes its runtime.** Its script is the message functions and the small runtime chunk they import, evaluated together. For the other formats the library's script is `evalRuntime` and is not in `total`.
- **Evaluating a script is counted on the main thread.** A browser can compile a script while it downloads, off the main thread. The page here evaluates the text it already has, so all of it is counted. `JSON.parse` always runs where it is called.
- **Paraglide and Intlayer are bundled by Vite (Rolldown), the others by esbuild.** Paraglide's per-locale build needs Rolldown to remove the other locales. Intlayer's plugin removes unused node types.
- **The per-locale Paraglide build is the `en` environment of `experimentalPerLocaleBuild`**, built alone, because building all 20 locales of the largest catalog takes 13 minutes. The build checks that it is the same file as the plugin's own `en` output.
- **Intlayer does not print what ICU prints for two kinds.** `#` in a plural prints `1234` where ICU prints `1,234`. A select on a variable that is not named `value` takes its fallback branch when it is read from a built dictionary. So in the `rich` mix about 22% of its messages print other text than the other formats (`check` has the counts), and it does the work of the fallback branch for those. Plain text, variables, plural categories, `=0`, numbers, percents and dates print the same.
- **Intlayer is measured without React.** Its ICU support is in its react-intl, next-intl and Lingui adapters, which are React packages. The benchmark calls the two functions of `@intlayer/core` that the react-intl adapter calls, so React is not counted against it. Its `runtimeBytes` is built by `vite-intlayer`, which removes the node types a project does not use.
- **Intlayer is one dictionary of n messages.** Intlayer is designed for one small dictionary per component, loaded with that component. One JSON file per locale becomes one dictionary, which its interpreter prepares in full before the first message.
- **Every format uses `Intl`, but not equally often.** Paraglide builds a new `Intl.DateTimeFormat` for each date when the message sets no time zone. Both gt formatters cache the plural category of a count for each set of plural rules. The five counts in this benchmark recur, so a warm server can reuse those categories. A workload with many distinct counts may see less reuse.

## What favours or hurts a format

- **Favours `icu-fjs` and `fjs-ast`.** react-intl does not keep a `Map` by key: its `getMessageFormat` is memoized on `JSON.stringify` of its arguments, so it serializes the message (the whole AST, for `fjs-ast`) on every call. The `Map` here skips that.
- **Hurts `icu` on a re-render.** No parsed-message cache, as shipped: a message with a variable is parsed again each time. An app that memoizes the rendered string above the formatter would not see this.
- **Favours `minify`.** The named-style table is built once here; next-intl's wrapper merges formats on each structured message. `icu-minify` has no plural `offset`, and the corpus has none.
- **Favours `tree`.** The corpus has no formatting context (a currency, a time zone) and no number skeleton, so `formats` is empty and not stored. With such messages gt's catalog holds `formats` beside the tree, which is not counted here. The tree's kinds are words (`"plural"`) where `icu-minify` uses digits, which costs raw bytes and little after gzip.
- **Hurts `lingui` in `app`.** Its compiler wraps plain text in a one-element array.
- **Favours every precompiled format in the server scenario.** Importing the library is not timed there. In the browser it is `evalRuntime`.
- **Keys dominate the compressed catalog.** Differences between catalog formats are measured on the whole catalog, so they look smaller than on the values alone (`valuesGzip`). The keys here are 16 hex characters, which is what gt's compiler writes by default. Its experimental `experimentalSplitTranslations: { minifyHashes: true }` replaces them with small numbers; that is not measured.
- **Favours the catalog formats over Paraglide.** See "Not like-for-like": the whole catalog in one bundle, and compilation counted on the main thread.

## What not to read into it

- One engine family (V8, in Node and in Chromium), one CPU, one locale formatted (`en`). No Firefox or Safari.
- A single cold call is sensitive to the order of the phases in the process, beyond what the A/A control shows. Treat differences under about 1.3 times in `ms.firstRender` and `ms.reRender` as not established.
- The text is word salad fitted to three aggregates of one English catalog of one product.
- Download time is not modelled; only bytes are. Memory and build time were not measured.
- The fitted lines are summaries. gzip does not grow exactly linearly, and `maxErrorPct` says how far the line is from the worst point.

## Files

| File                      | What                                                                       |
| ------------------------- | -------------------------------------------------------------------------- |
| `results/bench-grid.json` | The results.                                                               |
| `data/model.json`         | Aggregates of the real catalog and the fitted text model. No message text. |
| `data/words.txt`          | The vocabulary.                                                            |
| `src/corpus.ts`           | The seeded generator, the mixes, the sizes, the locales.                   |
| `src/values.ts`           | The values every message is formatted with.                                |
| `src/formats.ts`          | The formats and where the files of each cell are.                          |
| `src/runtimes/`           | How each library is set up and called.                                     |
| `src/projects.ts`         | The Paraglide and Intlayer projects that are built for each cell.          |
| `src/build.ts`            | Compiles every format, checks equal output, measures bytes. Writes `tmp/`. |
| `src/node-cell.ts`        | One server-render measurement in one fresh Node process.                   |
| `src/page.ts`             | First load and warm browser formatting in one fresh Chromium process.      |
| `src/throughput.ts`       | Shared warm-up, measurement and output length check for Chromium and Node. |
| `src/run.ts`              | Rounds, rotation, A/A control, medians, fits. Writes the results.          |
| `src/report.ts`           | Writes the tables of this README from the results.                         |
| `src/words.ts`            | Checks `data/words.txt` against web2.                                      |
