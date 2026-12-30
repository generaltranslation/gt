# Contributing to gt-blood

The native SDK, example app and Blood tests live in `packages/blood`. Extraction, validation and code generation live in the [GT CLI](../cli/src/blood). Make changes to both in the same pull request. See the [GT contributor guide](../../CONTRIBUTING.md) for repository conventions.

## Local setup

Use [Blood 0.0.25](https://github.com/anomalyco/blood/releases/tag/v0.0.25), Clang, [Node.js from the repository's .nvmrc](../../.nvmrc) and pnpm 10.20.0. On macOS install the Xcode command line tools. On Ubuntu install `clang` and `libicu-dev`. Run these commands from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm exec lefthook install
(cd packages/blood && blood pkg fetch)
pnpm lint:blood
pnpm test:blood
pnpm exec turbo run build --filter=gt
pnpm test:blood:e2e
```

The SDK and the checked-in example run without Node.js. Keep JavaScript dependencies outside the native package because Blood rejects symlinks in its source tree.

## Checks

- `pnpm lint:blood` checks the scripts and documentation with Oxlint and Oxfmt, checks the ICU bridge with Clang and runs Blood lint. Use `pnpm lint:blood:fix` to apply available fixes.
- `pnpm test:blood` checks the frozen Blood workspace and runs the release tests. Commit `packages/blood/package.lock` when changing native dependencies.
- `pnpm test:blood:e2e` exercises the built CLI against the native SDK and checks the inbox catalogs for drift. Rebuild the CLI after changing the generator. When the example changes, regenerate its catalogs in `packages/blood/examples/inbox` and commit the outputs.
- [Lefthook](../../lefthook.yml) checks staged files. The generated translation JSON stays outside the formatter.

`icu.c` serves macOS, Linux, Windows and Apple devices. `android.c` calls `android.icu` through JNI, and `wasm.c` imports [host/intl.mjs](host/intl.mjs). When you change one, keep `examples/platforms` passing on the others.

[CI](../../.github/workflows/ci.yml) runs that check on each platform, tests native builds on Linux, macOS and Windows, and runs the offline CLI round trip on macOS and Windows without GT credentials. The [test guide](docs/testing.md) covers the local GT Cloud round trip and benchmarks.
