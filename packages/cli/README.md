<p align="center">
  <a href="https://generaltranslation.com/docs/cli">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://generaltranslation.com/brand/gt-logo-dark.svg">
      <img alt="General Translation" src="https://generaltranslation.com/brand/gt-logo-light.svg" width="100" height="100">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://generaltranslation.com/docs/cli"><strong>Documentation</strong></a> · <a href="https://github.com/generaltranslation/gt/issues">Report Bug</a>
</p>

# gt

The General Translation CLI for internationalizing and translating your application.

## Installation

```bash
npm install gt --save-dev
```

## Quick Start

In Vue or Svelte projects, install the matching `gt-vue` or `gt-svelte` SDK first. Then set up your project:

```bash
npx gt init
```

In Vue and Svelte Vite projects, `gt init` and `gt configure` leave application source unchanged. To pass development credentials to your app, add `gtVue()` from `gt-vue/vite` or `gtSvelte()` from `gt-svelte/vite` to Vite's plugins.

Pass a local `loadTranslations` function to `initializeGT()` from the main package or `initializeGTSPA()` from its `/spa` entry. For CDN storage, run `npx gt configure --storage cdn`, supply a project ID and remove that option. Check that `cacheUrl` is not `null`. Run `npx gt translate` without `--publish` to avoid opting standalone files into CDN delivery. In Vue, install the plugin with `app.use(createGT({ locale }))`. Import standalone `t` and `m` only from `/spa` in an app initialized with `initializeGTSPA()`.

Generate translations:

```bash
npx gt translate
```

See the [full documentation](https://generaltranslation.com/docs/cli) for guides and API reference.

## Inspect translation hashes (experimental)

Run `gt extract` from the project root or a workspace root to find the JavaScript and TypeScript expressions that read translations. The command works offline without a default locale or API key. It leaves your GT configuration, lockfile and translations untouched.

The default output format is `manifest`. Use the manifest when a build tool needs to locate each occurrence of a message, including repeated uses of the same hash. Use `gt generate` to produce locale files. The manifest provides source locations and lookup hashes and omits message text for translators. Keep it private because paths and diagnostics can reveal details of your source code.

```sh
gt extract -o .gt/manifest.json
gt extract -c apps/web/gt.config.json -o apps/web/.gt/manifest.json
gt extract --format manifest app packages/ui -o .gt/readers.json
gt extract --config configs/site.json 'src/**/*.tsx' '!src/**/*.test.tsx'
```

Run from the app directory to use `src` in `gt.config.json`. With `-c`, source patterns are relative to the config directory. GT's hidden config locations still use the enclosing project. Prefix exclusions with `!`. Config globs may match nothing as long as at least one source is selected.

Positional files, directories or quoted globs replace the config's `src` and use the working directory, as does the output path. With neither, the command uses the same default patterns as `gt generate` for React. A directory includes JS, JSX, TS, TSX, MJS, CJS, MTS and CTS files. Discovery skips declarations, hidden directories and nested symlinks. Name a library explicitly to include it under `node_modules`. Include both sides of re-exports and all possible callers of a shared helper. The command reads `files.gt.parsingFlags` and `parsingOptions.conditionNames` from the selected config.

`gt extract` does not support `files.gt.parsingFlags.autoderive: true`. It exits before writing a manifest when that option is enabled. Other CLI commands still support autoderive.

JSON goes to stdout by default. `-o` or `--output` writes a dedicated file and refuses to replace other data. Use `-` for stdout. A failed read, parse or unresolved reader can yield partial evidence. The command emits those diagnostics in the manifest, sets `incomplete` and exits with status 1. An invalid config, unmatched explicit source or I/O failure can fail before producing a new manifest. Always check the exit status before consuming output.

### Manifest version 1

- `format` is `gt-extract-manifest`. `files` includes selected files with zero sites, sorted by their paths relative to the scan root, with forward slashes. A file with `followed: true` contains only evidence reached by following a helper outside the selection.
- `scope.project` locates the app within the scan root. It is `.` for self-contained sources. For cross-package globs, the nearest ancestor with a workspace declaration (`package.json` workspaces or `pnpm-workspace.yaml`) or Git root anchors all paths. Sources must stay inside this root.
- `scope.include` and `scope.exclude` are root-relative fast-glob patterns. Exclusions have no leading `!` and take precedence. The CLI only scans installed packages through patterns explicitly naming `node_modules`. When a scan mixes project and installed sources, replay `scope.installed.include` with `scope.installed.exclude` separately and take the union. The project globs still exclude all dependencies.
- Each file contains `path`, `digest` (SHA-256 in hex of the exact UTF-8 source text, or `null` for an unreadable source), `sites` and `diagnostics`. A diagnostic contains a code, message and optional offsets.
- Each site has a half-open `[start, end)` in UTF-16 code units. Use `source.slice(start, end)` on the original file, preserving line endings and any leading byte order mark. `jsxChild: true` indicates that wrapping this JSX expression requires braces. The site `id` is the first 16 hex digits of SHA-256 over `JSON.stringify([path, start, end])`. It identifies the location in this snapshot and can change after edits. It is independent of authored translation IDs.
- `hashes` contains sorted distinct GT lookup hashes. A helper called with several known contexts records their union at the expression in the helper. Duplicate expressions keep separate spans. `resolution` is `exact` for a singleton, `finite` for several known variants, or `unknown` when candidates may be incomplete. `kind` is `direct`, `deferred` for a `msg` declaration, or `unknown`. Keep deferred entries available across rendering boundaries.

The scanner recognizes explicit GT JSX, tagged templates, selected named and namespace imports, verified npm aliases, certain literal React factory calls and bounded helper projections. A computed module path is followed only for a simple one-variable pattern in a flat directory with one selected match. Some constructs, including automatic JSX insertion, opaque wrappers, dynamic metadata and unbounded values, cannot be verified. Dictionary evaluation and non-JavaScript templates are outside this command's scope.

The command treats unresolved locally bound tags, computed CommonJS loads and JSX derivations that rely on object properties conservatively. For example, reading a property through a `const` alias cannot establish that the object was never mutated. A diagnostic may therefore describe an unrelated tag or a property that happens to be unchanged. When a site has `resolution: "unknown"`, any hashes on it are only candidates. Keep full coverage if a reader is unbounded. Independently derived values can produce extra combinations when they depend on the same condition.

A clean scan describes recognized source expressions within the supplied scope. It cannot prove that every runtime reader was discovered, identify code removed by the optimizer, or assign hashes to emitted chunks. Regenerate the manifest for each build and verify the source digests before using its offsets. Never drop translations on the strength of missing source evidence.
