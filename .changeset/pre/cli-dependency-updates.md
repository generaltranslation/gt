---
'gt': major
'gtx-cli': major
---

**Breaking:** the CLI updates commander to 14, which rejects extra positional arguments. For example, `gt translate foo` now exits with an error instead of ignoring `foo`.

The CLI also moves to `@clack/prompts` 1, dotenv 17, open 11, string-width 8, esbuild-wasm 0.28 and jsonpath-plus 10.4, which includes a security fix. Prompts now show keyboard hints, and dotenv warnings start with `⚠`. The supported Node versions are unchanged.
