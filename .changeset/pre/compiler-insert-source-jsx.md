---
'@generaltranslation/compiler': patch
---

Automatic JSX translation (`enableAutoJsxInjection`) now applies to a file that still holds JSX, as every file does in an esbuild build. The plugin works out what to wrap on a lowered copy of the file, as it does for a compiled one, and writes the wrappers onto the file's own JSX: `<div>Hello {name}</div>` becomes `<div><GtInternalTranslateJsx _hash="…">Hello <GtInternalVar>{name}</GtInternalVar></GtInternalTranslateJsx></div>`, with the import of both components. The hashes are the ones the compiled form of the same file gets.
