# GT SWC Plugin

SWC plugin for GT translation components in Next.js.

## Manual Setup

**Install Rust:**

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
```

**Basic build (WASM only):**

```bash
rustup target add wasm32-wasip1
cargo build --release --target wasm32-wasip1
```

### Next.js compatibility

A wasm plugin only loads in a host built against a compatible `swc_core`, and
Next.js changed its plugin ABI (`swc_plugin_runner` 33 to 34) in
16.4.0-canary.15. gt-next ships two builds of this crate and picks one from the
installed Next.js version:

| Build                       | Cargo feature           | `swc_core` | Next.js                   |
| --------------------------- | ----------------------- | ---------- | ------------------------- |
| `gt_swc_plugin.wasm`        | `swc-current` (default) | 79         | 16.4.0-canary.15 and up   |
| `gt_swc_plugin_legacy.wasm` | `swc-legacy`            | 49         | 16.1.0 - 16.4.0-canary.14 |

The legacy build is verified on runners 23, 24, 30 and 33 (Next.js 16.1 to
16.4.0-canary.14) and the current build on runners 34 (16.4), 35 (16.5) and 36
(16.6 canary). Below Next.js 16.1.0
gt-next disables the SWC plugin and logs a warning. Build both with
`pnpm run build:swc-plugin`, and test the legacy build with
`cargo test --no-default-features --features swc-legacy`.

When Next.js bumps its `swc_plugin_runner` again, check the compatible range at
https://plugins.swc.rs, add or move a build, and update
`SWC_PLUGIN_CURRENT_ABI_SUPPORT` in `src/plugin/constants.ts`.

### Segment IDs and Turbopack

In Next.js 16.5.1 a project at `apps/shop` under the Turbopack root gives
SWC the filename `apps/shop/src/app/cart/page.tsx`. The client-reference
manifest uses `[project]/apps/shop/src/app/cart/page` in `entryJSFiles`.
The injected ID is `src/app/cart/page`. To compare them, remove exactly
`[project]/` and the slash-normalized directory from the Turbopack root to
the Next project, including its trailing slash when nonempty. Never search
for an arbitrary `app` directory. Matching a source path alone does not
establish which translations belong to a segment.

### Testing

```bash
# Run Rust tests (both builds)
cargo test
cargo test --no-default-features --features swc-legacy

# Run all tests (JS + Rust)
npm test
```

### Development Workflow

```bash
# Format code
make format

# Run linter
make lint

# Fix issues automatically
make fix
```

## Configuration

To enable the plug in, configure in your `next.config.js`:

```javascript
import { withGTConfig } from 'gt-next/config';

const nextConfig = {};

export default withGTConfig(nextConfig, {
  experimentalCompilerOptions: {
    type: 'swc',
    logLevel: 'silent', // 'silent' | 'error' | 'warn' | 'info' | 'debug'
    compileTimeHash: true, // Enable compile-time hash generation
  },
});
```

## Options

- `logLevel`: Control warning output level (default: `'warn'`)
- `compileTimeHash`: Compute hashes for static `<T>` content and tagged templates from `useGT()` (enabled by default with the SWC plugin in `withGTConfig`).

## Tagged templates

Write the translation as usual. For a static message, SWC adds the same `$_hash` as `@generaltranslation/compiler` and leaves the template and its expressions in place.

```tsx
const t = useGT();
t`Save`; // becomes t({ $_hash: 'ab72d114d0d156a9' })`Save`
```

The plugin follows aliases and local helpers when it can verify that the tag comes from `useGT()` in the same file. If you pass `t` to a component in another file, that component still hashes its messages at runtime. Dynamic messages and helpers that also receive unrelated tags keep their runtime behavior.

For build tools that need to recognize a minified tag, the SWC plugin can append `$_t: 1` beside a newly injected `$_hash`. Only `experimentalCompilerOptions.generateHashManifest: true` in `withGTConfig` enables this marker, and it still requires compile-time hashing. It identifies a single `useGT()` call site. Other code can still use the same translation without emitting a hash, so the marker alone cannot establish which routes need that translation.

## Example

```tsx
import { T, Var } from 'gt-next';

// ❌ Will trigger warning (if logLevel allows)
<T>Hello {userName}!</T>

// ✅ Correct usage
<T>Hello <Var>{userName}</Var>!</T>
```

## Static readers and runtime fallback

SWC follows same-file `const` aliases, namespace destructuring and simple zero-argument wrappers of `useGT()`. It recognizes TypeScript's detached calls through a top-level `const` bound to a single unshadowed CommonJS import when the namespace only has static member reads.

For JSX placeholders such as `<Num>{n}</Num>`, the key includes the type and any static name. The value can vary even inside a plural branch. A dynamic name, spread on a placeholder or derived content leaves the hash to the runtime.

An imported React `cloneElement` inherits the source key when only the React key changes. SWC computes a separate hash for a proven text or metadata override. With manifests enabled, a simple dynamic override on a local element clears the inherited hash so the original can still be tracked. The replacement text has no known hash.

With `generateHashManifest` enabled, SWC emits static `msg` declarations, including `msg('Save')`, as tagged templates with `$_hash` and no `$_t`. Plain messages still return strings. A client declaration keeps its key hoisted even if a marked `t` template shares it. A raw `m('Save')` lookup is not a declaration.

The manifest sees client chunks only. A missing marker cannot rule out a reader behind a re-export, a helper passed across files, a deferred server message, `derive()` or a runtime lookup. Keep provider streaming enabled where those readers may share keys with a segment.
