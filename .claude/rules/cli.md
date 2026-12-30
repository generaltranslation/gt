---
paths:
  - 'packages/cli/**'
  - 'packages/gtx-cli/**'
---

# CLI Package Rules

- The `gt` CLI (`packages/cli`) is the primary command-line tool. `gtx-cli` is a thin wrapper.
- CLI entry point is `src/main.ts`. Library entry point is `src/index.ts`.
- Uses `commander` for argument parsing and `chalk` for terminal output.
- `src/generated/version.ts` is ignored and generated from `package.json` by `node scripts/generate-version.js` — never edit or track it manually.
- Test with `pnpm --filter gt test`. Type-check with `pnpm --filter gt typecheck`.
- When adding new CLI commands, follow the existing pattern in `src/cli/`.
- `src/config/schema.ts` defines the CLI load schema and the generic editor schema. The CLI accepts unknown top-level keys for other readers, validates known keys, and rejects unknown keys in strict nested objects such as `files.gt`. Parsing flags are open for mixed projects.
- `src/config/editorSchemas.ts` composes each integration's editor settings. Add a key to the group its consumers share, not to every schema by default. Check the matrix in `src/types/__tests__/configSchema.test.ts` and run `pnpm generate:config-schema` to refresh the hosted and packaged JSON files.
