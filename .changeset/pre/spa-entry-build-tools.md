---
'@generaltranslation/compiler': major
'gt': patch
'generaltranslation': patch
---

**Breaking:** the build tools follow `t`, `m` and `initializeGTSPA()` to `gt-react/spa`.

- `experimentalSplitTranslations` finds the `initializeGTSPA` that starts the app in an import from `gt-react/spa`, and no longer in one from `gt-react`.
- The compiler precomputes a `t` imported from `gt-react/spa`, and the CLI extracts it.
- `gt init` writes `import { initializeGTSPA } from 'gt-react/spa'` into a Vite app's entry.

To migrate, import the three from `gt-react/spa`.
