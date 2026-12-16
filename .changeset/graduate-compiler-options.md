---
'gt-next': major
'gt-tanstack-start': major
---

Rename the compiler option in your framework configuration. The compiler stays off by default. Keep the settings inside the object unchanged.

- Next.js: in `withGTConfig()`, replace `experimentalCompilerOptions` with `compilerOptions`.
- TanStack Start: in `gtTanstackStart()`, replace `experimentalCompilerOptions` with `compilerOptions`.
