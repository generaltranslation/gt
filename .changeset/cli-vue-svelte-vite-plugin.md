---
'gt': major
---

`gt init` and `gt configure` support local and CDN storage for gt-vue and gt-svelte. They point to the runtime's `initializeGT()` or `initializeGTSPA()` loader option and, for Vite projects with saved credentials, to `gtVue()` from `gt-vue/vite` or `gtSvelte()` from `gt-svelte/vite`.

Install the frontend SDK before running setup. Declaring `gt-node` alongside Vue or Svelte no longer hides the frontend's plugin or messages. Use `files.gt.publish: true` for inline catalogs only; `--publish` sets the global publishing default.

**Breaking:** Instead of `t('Hello')`, write `` t`Hello` ``. The CLI extracts native tagged-template messages from JavaScript and TypeScript modules alongside Vue and Svelte components. Import standalone `t` from `gt-vue/spa` or `gt-svelte/spa` in apps initialized with `initializeGTSPA()`. To carry translations over to the new hashes, run `gt migrate` before `gt translate` or `gt stage`. Only if you do not use the platform, run `gt migrate --local` before `gt generate` instead.
