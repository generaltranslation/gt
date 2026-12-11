---
'@generaltranslation/compiler': patch
---

The bundler plugin now hashes and checks a `<T>` in a file that still holds JSX. Its passes read the calls a JSX transform makes, so a file that reached the plugin before any JSX transform, as every file does in an esbuild build, had its `<T>` hashed in the browser and never checked. The plugin now reads a lowered copy of such a file and writes each `_hash` onto the file's own `<T>`, so the transforms that run after it still get JSX, and a misuse is reported at its line and column in the source. A `.ts` file is read as TypeScript, where `<T>value` is a type assertion. A `<T>` is read as the JavaScript that TypeScript leaves of it, so `<T>{'Hello' as const}</T>` is static text. A file that holds JSX and also calls the JSX runtime itself is read as a compiled file, as before. Automatic JSX translation (`enableAutoJsxInjection`) still applies only to a file a JSX transform has compiled.
