# Contributing to gt-blood

The [Blood workspace](workspace.blood) includes the SDK, the [inbox app](fixtures/inbox), and the [platform checks](fixtures/platforms). Extraction, validation, and generation live in the [CLI](../cli/src/blood). Change the SDK and generator together. Follow the [repository conventions](../../CONTRIBUTING.md).

## Build the standalone CLI

Use this preview if the released CLI doesn't list `--allow-ffi` in `gt init --help` beside a fresh `package.blood`. Building the CLI requires Git, Node.js 24, pnpm 10.20.0, and Bun 1. The executable doesn't need Node.js or Bun.

Start in an empty directory. These commands build for Apple Silicon. For an Intel Mac or Linux, replace `darwin-arm64` with `darwin-x64`, `linux-arm64`, or `linux-x64`. For Windows x64, use Git Bash, set `target=windows-x64`, and replace the copy command with `cp packages/cli/binaries/gt-win32-x64.exe packages/cli/binaries/gt.exe`.

```bash
git init -q gt-src
cd gt-src
git fetch --depth 1 https://github.com/generaltranslation/gt.git f437076b7513dc15b4920d13c6c913ef2cc1dee6
git checkout --detach FETCH_HEAD
pnpm --filter gt-libraries --filter 'gt...' install --frozen-lockfile
pnpm exec turbo build --filter='gt^...'
target=darwin-arm64
pnpm --filter gt run "build:bin:$target"
cp "packages/cli/binaries/gt-$target" packages/cli/binaries/gt
export PATH="$PWD/packages/cli/binaries:$PATH"
cd ..
gt --version
```

Keep this shell open for the [quickstart](../../docs/en-US/blood/quickstart.mdx). A Git build of `gt init` installs the SDK from the commit used to build the CLI. To test unpublished SDK changes, add a local path dependency named `gt` before running `gt init`.

## Local checks

[mise](../../mise.toml) installs Blood 0.0.25 on Linux x64 and ARM64, Apple Silicon, and Windows x64. On macOS, install the Xcode command line tools. On Ubuntu, install `clang` and `libicu-dev`. On Windows, install LLVM and the Visual Studio C++ build tools. After [setting up the repository](../../CONTRIBUTING.md#your-first-code-contribution), run the checks at the repository root:

```sh
pnpm exec lefthook install
pnpm exec turbo run lint test test:e2e --filter=gt-blood --concurrency=1
```

Run the tasks one at a time because `blood lint` and `blood check` can compete for the same workspace. Each task fetches the native dependencies in `packages/blood/package.lock` before it runs. For direct `blood` commands, run `blood pkg fetch` in `packages/blood` first.

- `lint` checks the scripts, C bridges, and Blood workspace. Use `pnpm --filter gt-blood lint:fix` to apply available fixes. The repository formatter skips generated translation JSON.
- `test` also runs as part of `pnpm test`. It checks the frozen workspace, runs release tests, and runs the platform check. Commit `packages/blood/package.lock` when native dependencies change. Keep `src` in `package.blood` pointed at the SDK sources because Blood rejects symbolic links under the source root, including pnpm links.
- `test:e2e` builds the CLI and runs it in a temporary native workspace. It checks extraction, metadata, diagnostics, typed calls, rich text, and embedded and packed translations. On macOS it also renders both languages headlessly. Set `GT_RENDER_DIR` to an existing directory to keep the PNGs. To test another CLI, run `GT_CLI=/absolute/path/to/cli node packages/blood/scripts/test-e2e.mjs`.

After changing inbox messages, update the Spanish catalog and regenerate the checked-in files from `packages/blood/fixtures/inbox` with `node ../../../cli/dist/main.js generate --source-only --metadata` and `node ../../../cli/dist/main.js blood --strict`.

[Blood CI](../../.github/workflows/ci-blood.yml) checks `native/icu.c` on desktop and Apple targets, `native/android.c` through JNI, and `native/wasm.c` with [the JavaScript host](host/intl.mjs). Linux also installs the reviewed Git revision in a standalone app.

## Local translation service

Use **a disposable local project** configured for English to Spanish. Set `GT_API_URL` to a loopback URL such as `http://127.0.0.1:3000`, and set `GT_PROJECT_ID` and `GT_API_KEY`. Run `node packages/blood/scripts/test-e2e.mjs --cloud`. This forces translation, deletes the scratch downloads, and fetches them again. It exercises the inbox and a second set of messages with nested branches, formats, derived choices, and links.

## Benchmarks

```sh
pnpm --filter gt-blood bench
pnpm --filter gt-blood bench:packs --tagged
pnpm --filter gt-blood bench:packs
```

The inbox measures labels, greetings, plurals, and rich text without layout or painting. Pass a locale after `bench` to change the default (`es`). The entry point provides `t.Intl`: Blood 0.0.25 does not allow a `bench_*` function to request services or provide this FFI service directly.

Build the CLI first for the [pack benchmark](../../benchmarks/blood/bench-packs.mjs). It verifies lookup results for 512 labels across eight target locales and four features, then reports executable size, resource bytes, setup cost, and warm lookup time. Disk reads may be cached.
