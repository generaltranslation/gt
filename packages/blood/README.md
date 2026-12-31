<p align="center">
  <a href="../../docs/en-US/blood/quickstart.mdx">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://generaltranslation.com/brand/gt-logo-dark.svg">
      <img alt="General Translation" src="https://generaltranslation.com/brand/gt-logo-light.svg" width="100" height="100">
    </picture>
  </a>
</p>

<p align="center">
  <a href="../../docs/en-US/blood/quickstart.mdx"><strong>Documentation</strong></a> · <a href="fixtures/inbox/main.blood">Inbox example</a> · <a href="CONTRIBUTING.md">Contributing</a>
</p>

# gt-blood

Compile translated messages into native Blood functions and switch languages offline.

## Installation

Install [Blood 0.0.25](https://github.com/anomalyco/blood/releases/tag/v0.0.25) and Git, then check the [build requirements for your platform](../../docs/en-US/blood/guides/building-for-platforms.mdx).

With Node.js 20.19.0 or later, install the CLI with npm:

```bash
npm install --global gt
```

If you have an older version or don't use Node.js, [download the standalone binary](../../docs/en-US/blood/quickstart.mdx) instead.

Run this command beside your app's `package.blood`:

```bash
gt init
```

The CLI asks before installing the matching SDK with permission to call native ICU functions. It keeps your configured locales and prompts for missing ones. After adding your first message, generate the `t` namespace before checking the app.

```bash
gt blood
blood check --frozen
```
