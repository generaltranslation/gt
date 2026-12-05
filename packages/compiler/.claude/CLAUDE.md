# GT Compiler Plugin

`@generaltranslation/compiler` — an unplugin-based build plugin for compile-time i18n optimization. Works with webpack, Vite, Rollup, and esbuild.

## Architecture

The compiler uses a **3-pass Babel pipeline** on `.tsx/.jsx/.ts/.js` files:

1. **JSX Insertion Pass** — Auto-wraps translatable JSX in `_T` / `_Var` components (when `enableAutoJsxInjection` is enabled)
2. **Collection Pass** — Collects `<T>` content, computes hashes, validates usage
3. **Injection Pass** — Injects `<T>` hashes into the AST

With `compileTimeHash`, files importing a message helper entry (`isGTMessageImportSource` in `generaltranslation/internal`) also run the **Tagged Template Hash Injection Pass**, which hashes and rewrites each static tagged template in one visit (no collection counters): `` t`...` `` becomes `` t({ $_hash })`...` `` for an imported `t` or `msg` and for the tag returned by `useGT()` / `getGT()`, also as a parameter of a function of the same file that every call there passes one (`receivesT`). Without `precomputeMessages` the tag stays a tagged template, and nothing rewrites it into a string call. Its walker mirrors the CLI's `extractMessageTrees`; `test-fixtures/message-tree-wire-format.json` keeps their hashes equal. With `precomputeMessages` (left out, it is on for a file whose GT runtime is found and reads them), a static `t` template becomes a call that passes its message (`$_hash`, `$_tree`, literal options), which gt-i18n's `renderPrecomputedMessage` reads: `t({ $_hash, $_tree }, { values })` for a message with values and `t({ $_hash, $_tree: 'Save' })` for text. The message is written at its call and nothing is declared at module scope, so a call can run before its module's body has, as through an import cycle. `msg`, `derive()` and other non-static templates keep the tagged template.

The plugin's transform asks to run first (`order: 'pre'` in Vite and Rollup, `enforce: 'pre'` in webpack and rspack), so a file reaches it as it was written, still holding JSX. A file React Compiler has already compiled keeps its `<T>` unhashed and unchecked, with a warning: that compiler moves the children of an element into variables. The passes do not lower it in place: they read a lowered copy (`src/transform/jsx-source/lowerJsx.ts`), and `writeBack.ts` copies what they wrote onto the file's own JSX (each `_hash`, and the `_T` and `_Var` the insertion pass reports it put in), so the transforms that run afterwards still get JSX.

Entry point: `src/index.ts` (creates the unplugin).

## Code Organization

```
src/
├── index.ts              # Unplugin entry point
├── config.ts             # PluginConfig / PluginSettings types
├── passes/               # Babel visitor passes (one per pipeline stage)
│   ├── jsxInsertionPass.ts
│   ├── collectionPass.ts
│   ├── injectionPass.ts
│   ├── taggedTemplateHashInjectionPass.ts
│   └── __tests__/
├── processing/           # Core logic invoked by passes
│   ├── jsx-insertion/    # JSX auto-insertion logic + rules doc
│   ├── collection/
│   └── injection/
├── state/                # State management classes
└── utils/                # Stateless helpers
```

## JSX Insertion Rules

The full 15-rule spec lives in `.claude/rules/jsx-insertion-rules.md` and loads automatically when editing JSX insertion code. The original source copy is at `src/processing/jsx-insertion/JSX_INSERTION_RULES.md`.

Both the compiler plugin and the CLI registration tool must implement these rules identically, or translation hashes will disagree and runtime resolution will fail.

Key concepts:

- `_T` (`GtInternalTranslateJsx`) wraps the highest ancestor with translatable text
- `_Var` (`GtInternalVar`) wraps dynamic expressions, only inside `_T` regions
- User-written `<T>`, `<Var>`, `<Num>`, `<Currency>`, `<DateTime>` are never modified
- `Select`, `Plural`, `Derive`, `Static` trigger `_T` at the parent level
- Nested `_T` inside `Derive` is expected — removed at runtime by `removeInjectedT()`

## Configuration

Key flags in `PluginConfig` (`src/config/pluginConfig.ts`):

- `enableAutoJsxInjection` — enables JSX insertion pass
- `compileTimeHash` — enables hash generation
- `disableBuildChecks` — skips validation checks
- `autoderive` — treats interpolated values in `<T>` as `derive()` calls

Can be set via `gt.config.json` under `files.gt.parsingFlags.enableAutoJsxInjection`.

## Testing

```sh
pnpm --filter @generaltranslation/compiler test
```

Test suites in `src/passes/__tests__/`:

- `jsxInsertionPass.test.ts` — JSX insertion behavior, edge cases and regressions
- `jsxInsertionE2E.test.ts` — end-to-end pipeline tests
- `hashInjection.test.ts` — `<T>` hash injection for derive and Select/Plural ids
- `testHelpers.ts` — shared parse/traverse/generate pipeline for pass tests

`src/__tests__/taggedTemplateHashInjectionPass.test.ts` covers the tagged template hashes through the real plugin transform.

## Important Invariants

- The JSX passes operate on **compiled JSX** (`<div>` as `jsx("div", ...)`), not raw JSX syntax: either the file a JSX transform produced, or the lowered copy of a file that still holds JSX.
- Each `{expression}` maps to exactly one `_Var` — never grouped or combined.
- The CLI extraction tool must simulate the same insertion to compute matching hashes.
- Processing functions have a 1-to-1 relationship with their Babel visitor counterparts.
