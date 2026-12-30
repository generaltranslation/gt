<p align="center">
  <a href="../../docs/en-US/blood/quickstart.mdx">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://generaltranslation.com/brand/gt-logo-dark.svg">
      <img alt="General Translation" src="https://generaltranslation.com/brand/gt-logo-light.svg" width="100" height="100">
    </picture>
  </a>
</p>

<p align="center">
  <a href="../../docs/en-US/blood/quickstart.mdx"><strong>Documentation</strong></a> · <a href="examples/inbox/main.blood">Inbox example</a> · <a href="CONTRIBUTING.md">Contributing</a> · <a href="docs/testing.md">Tests and benchmarks</a>
</p>

# gt-blood

Compile translated messages into native Blood functions and switch languages offline.

## Installation

This developer preview uses [Blood 0.0.25](https://github.com/anomalyco/blood/releases/tag/v0.0.25) and each platform's own formatter: ICU on macOS, Linux, Windows and Apple devices, `android.icu` on Android, and `Intl` in WebAssembly. See [Building for each platform](../../docs/en-US/blood/guides/building-for-platforms.mdx). Follow the [quickstart](../../docs/en-US/blood/quickstart.mdx) to build the preview CLI with Node.js 24 and pnpm 10.20.0. From the root of that checkout, save the CLI path and matching SDK revision.

```bash
export GT_CLI="$PWD/packages/cli/dist/main.js"
export GT_REV="$(git rev-parse HEAD)"
```

In the directory containing your app's `package.blood`, install the SDK and configure your locales. The `--allow-ffi` flag permits native ICU calls. The CLI keeps your configured locales and prompts for any missing ones in an interactive terminal.

```bash
blood pkg add "github:generaltranslation/gt@$GT_REV" --path packages/blood --name gt --allow-ffi
node "$GT_CLI" configure
```

After adding your first message, generate the `t` namespace before checking the app.

```bash
node "$GT_CLI" blood
blood check --frozen
```
