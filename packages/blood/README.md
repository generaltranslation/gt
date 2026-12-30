<p align="center">
  <a href="../../docs/en-US/blood/quickstart.mdx">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://generaltranslation.com/brand/gt-logo-dark.svg">
      <img alt="General Translation" src="https://generaltranslation.com/brand/gt-logo-light.svg" width="100" height="100">
    </picture>
  </a>
</p>

<p align="center">
  <a href="../../docs/en-US/blood/quickstart.mdx"><strong>Documentation</strong></a> · <a href="../../tests/apps/blood/inbox/main.blood">Inbox example</a> · <a href="CONTRIBUTING.md">Contributing</a>
</p>

# gt-blood

Compile translated messages into native Blood functions and switch languages offline.

## Installation

This developer preview uses [Blood 0.0.25](https://github.com/anomalyco/blood/releases/tag/v0.0.25) and each platform's own formatter: ICU on macOS, Linux, Windows and Apple devices, `android.icu` on Android, and `Intl` in WebAssembly. (See [Building for each platform](../../docs/en-US/blood/guides/building-for-platforms.mdx)).

[Install the standalone CLI](../../docs/en-US/blood/quickstart.mdx) and run the following command beside your app's `package.blood`:

```bash
gt init
```

The CLI asks before installing the matching SDK with permission to call native ICU functions. It keeps your configured locales and prompts for missing ones. After adding your first message, generate the `t` namespace before checking the app.

```bash
gt blood
blood check --frozen
```
