# Runtime benchmarks

Compares the runtime cost of GT's translation APIs between two commits and
reports one number per benchmark: the head's change against the base, with a
95% confidence interval. CI runs it on every pull request (the
`Runtime benchmarks` workflow) against the merge base of the PR's base branch,
posts the table as one PR comment that each push updates, and writes it to the
job summary. It never fails the job.

```sh
pnpm install
pnpm bench:runtime --base origin/samsara
```

The base is the merge base of `--base` and `HEAD`. The head is the working
tree, uncommitted changes included. The report is printed and written to
`<work dir>/results/report.md` with `results.json` next to it.

## How it measures

1. **Two refs, one harness.** The base is checked out as a git worktree in the
   work dir. Each ref installs, builds the packages the benchmark app needs
   (gt-next without its SWC plugin, gt-i18n, the compiler, the CLI) and packs
   them. The harness, scenarios and app template always come from the head.
2. **One app per ref.** Each ref gets a copy of `app-template/` with every
   scenario's files, its own tarballs (pnpm overrides pin the whole workspace
   closure) and the same pinned third-party versions. The ref's own CLI runs
   `gt generate`, the `fr` catalog is pseudo-translated (`‹fr›` before each
   message's first text), and
   `next build --webpack` compiles the app through the ref's Babel compiler
   (`experimentalCompilerOptions: { type: 'babel' }`), so `<T>` hashes and
   `t` messages are precomputed as each ref would ship them. Node programs
   are bundled with esbuild and the ref's compiler plugin.
3. **Interleaved rounds.** Each round starts fresh `next start` servers for both
   refs, checks that each page's rendered text (scripts left out, since they
   can carry the catalog) shows the marker exactly once per expected message,
   warms up, then requests
   every page from base and head in pairs (random order within a pair) with
   `Accept-Language: fr`. A page that logs a GT diagnostic (for example a
   translation that fails to format and falls back to the source) fails its
   row. Node programs run in fresh processes, base and head alternating which
   goes first.
4. **Statistics.** A measure's change is the ratio of the pooled 10% trimmed
   mean of the head's samples to the base's. Request times are bimodal (some
   requests pay for a garbage collection), which makes a median jump between
   modes. The interval comes from a two-level bootstrap
   (rounds, then samples within each round; a page's base and head requests
   are drawn as the pairs they were measured in). A benchmark with several
   measures reports their geometric mean as its headline. Changes under 3% are
   reported as noise; a row is flagged when the change is over the threshold
   and the interval excludes zero.

## Options

| Flag                    | Default                    | Meaning                                                                                                                                 |
| ----------------------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `--base <ref>`          | `origin/samsara`           | Compare against the merge base of this ref and `HEAD`                                                                                   |
| `--rounds <n>`          | `5`                        | Rounds of fresh processes                                                                                                               |
| `--pairs <n>`           | `30`                       | Base/head request pairs per page per round                                                                                              |
| `--warmup <n>`          | `20`                       | Unmeasured requests per page per server per round                                                                                       |
| `--node-samples <n>`    | `25`                       | Timed batches per node process                                                                                                          |
| `--threshold <percent>` | `10`                       | Flag slowdowns above this                                                                                                               |
| `--only <id,...>`       | all                        | Run only these benchmarks                                                                                                               |
| `--work-dir <dir>`      | `$TMPDIR/gt-runtime-bench` | Where worktrees, tarballs, apps and results go                                                                                          |
| `--out <dir>`           | `<work dir>/results`       | Where the report goes                                                                                                                   |
| `--install-head`        | off                        | Run `pnpm install` in the head checkout first                                                                                           |
| `--keep-base`           | off                        | Keep the base worktree for the next run                                                                                                 |
| `--refs-from <dir>`     | none                       | Reuse the packed refs of an earlier run (restoring a removed base checkout; the head checkout must be unchanged); rebuild only the apps |
| `--skip-build`          | off                        | Measure the apps an earlier run built                                                                                                   |
| `--port <n>`            | `3901`                     | Base server port; the head uses the next one                                                                                            |

## Benchmarks

| #   | Id           | What one sample is                                                                                             |
| --- | ------------ | -------------------------------------------------------------------------------------------------------------- |
| 1   | `t-rsc`      | A server component page with 300 distinct `<T>`, each with a `<Var>`                                           |
| 2   | `t-client`   | The same in a `'use client'` component, rendered on the server                                                 |
| 3   | `gt`         | Pages calling the `t` from `await getGT()` (server) and `useGT()` (client): 300 messages × 20 rows             |
| 4   | `messages`   | Pages calling `m` from `await getMessages()` and `useMessages()` on a 300-message `msg` tree × 20 rows         |
| 5   | `t-m`        | gt-i18n's `t` (300 templates) and `m` (300 `msg` messages) after `initializeGT()`, in Node                     |
| 6   | `middleware` | `createNextMiddleware()` over 8 requests, with default routing and with `pathConfig`, using real `next/server` |

## Adding a benchmark

A benchmark is a `Benchmark` (`harness/types.ts`) exported as `benchmark` from
`scenarios/<id>.ts`; the runner imports every file there.

- `files()` returns app-relative paths and contents, written into both apps.
  Pages go under `app/<id>/`, node programs under `node/<id>/`. `gt generate`
  scans only `app/`, `components/`, `pages/` and `src/`, so messages a node
  program uses go under `components/<id>/`.
- `measures` lists what to time. An `http` measure names a page path and the
  number of translated messages the page renders (`messages`); any other count
  of rendered markers fails the row, which catches messages that fall back to
  source text. A
  `node` measure names an entry that calls `runNodeBench(operation)` from
  `bench-kit/node` once; `operations` and `operation` say how many of what one
  call of `operation` performs (for example 8 requests), so the report shows
  the cost of one, and `env` sets environment variables for its process.
  The program is bundled with external packages, so it imports
  `next/server.js` rather than `next/server`. It should check its output once
  (translated, or the expected response) and throw otherwise.

Use the `fr` locale (`Accept-Language: fr` for pages) so translations are
looked up and rendered, and make a page heavy enough that GT's work dominates
the request.
