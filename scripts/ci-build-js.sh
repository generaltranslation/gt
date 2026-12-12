#!/usr/bin/env bash
set -euo pipefail

# Knip and size-limit read declarations and JavaScript, never the Rust plugin.
pnpm exec turbo run "${1:-build}" --filter='./packages/*' --filter='!gt-next' --output-logs=errors-only
pnpm --filter gt-next run build:no-swc-plugin
