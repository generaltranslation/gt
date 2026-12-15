---
'gt-next': minor
---

Set `experimentalCompilerOptions.generateHashManifest` in `withGTConfig` to record the translation hashes found in each client JavaScript chunk after a production build. Next.js writes the manifest to `server/gt-chunk-hashes.json` under the build directory. With SWC compile-time hashing enabled, this option also marks static `useGT()` templates so the manifest can identify them after minification.
