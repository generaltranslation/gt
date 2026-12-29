# Verify and measure

Build the [workspace CLI](../README.md#1-build-the-cli), then run these commands from `packages/blood` after `blood pkg fetch`. The scripts use `packages/javascript/cli/dist/main.js` by default. Set `GT_CLI` to an absolute path to test a different build.

```sh
node scripts/test-e2e.mjs
node scripts/bench-packs.mjs --tagged
node scripts/bench-packs.mjs
blood build desk.speed.main --release -o /tmp/gt-blood-speed
/tmp/gt-blood-speed
```

The Node.js test uses a temporary workspace. The test checks extraction, hashes, typed calls, mixed literal and interpolated branches, nested plurals, exact selectors, error locations, formatted values, escaping, nested tags, UI interactions and invalid inputs. On macOS it also renders both languages headlessly. Set `GT_RENDER_DIR` to an existing folder to keep those PNGs.

To exercise cloud integration, set `GT_API_URL` to a loopback API such as `http://127.0.0.1:3000`. Set `GT_PROJECT_ID` and `GT_API_KEY` for **a disposable local test project** configured for English to Spanish. Run `node scripts/test-e2e.mjs --cloud`. This forces translation, deletes the scratch downloads and fetches them again. The test covers the six inbox messages and a separate set of 16 messages with nested branches, number and date formatting, derived choices and links. A deterministic German fixture also checks reordered values.

The inbox benchmark reports median warm nanoseconds per operation over seven measured passes with a checksum. Pass a locale to the executable to select the scope. The run benchmarks measure callbacks and exclude window layout and painting. The CLI precomputes signatures, locale metadata and static tag paths. The native formatter keeps at most 16 ICU configurations per thread and releases handles on eviction and thread exit.

The pack benchmark builds 512 synthetic labels across eight target locales and four features. Pass `--tagged` for string tags or omit it for named functions. It verifies the bytes returned by every generated method, then measures executable size, resource bytes, setup cost and warm lookup time. Disk reads may be cached. The application controls when to load packs.

## Example measurements

One release build on an Apple M4 Pro with Blood 0.0.25 and the [CLI used for these measurements](https://github.com/generaltranslation/gt/commit/5e4738810c6544826404c8ee90d6c64f2a1e3d3f) gave the following medians. The label benchmark uses all four features. Byte counts include file contents and exclude filesystem allocation overhead.

| 512 tagged labels, eight target locales   |    Embedded |       Packs |
| ----------------------------------------- | ----------: | ----------: |
| Warm lookup                               |    12.77 ns |    27.83 ns |
| Setup per locale                          |      3.3 µs |    171.8 µs |
| Executable                                | 1,096,320 B |   436,080 B |
| Executable plus one target locale, median | 1,096,320 B |   509,264 B |
| Executable plus all target locales        | 1,096,320 B | 1,022,512 B |

The Spanish inbox measured 9.5 ns for a static label, 23.8 ns for a greeting, 310 ns for a plural with a sender, and 43.2 ns to walk typed link runs. These are warm microbenchmarks. Measure your own messages and include I/O and UI work when budgeting for a frame.
