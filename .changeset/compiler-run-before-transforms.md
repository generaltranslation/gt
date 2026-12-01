---
'@generaltranslation/compiler': minor
'gt-tanstack-start': patch
---

The bundler plugin now runs before the other transforms of a build, so it reads each file as it was written. This fixes builds that use React Compiler, where a valid `<T>` failed with `The <T> component cannot contain any dynamic content. Wrap the "t1" variable in a <Var> component`: React Compiler had moved the children of the `<T>` into variables before the plugin read them.

- In Vite and Rollup the plugin's transform is first wherever the plugin is listed in `plugins`. In webpack and rspack it is a pre-loader. An esbuild build already gave it source files.
- A file now reaches the plugin as TypeScript and JSX, and leaves it as TypeScript and JSX with a `_hash` on each `<T>`. The hashes do not change.
- When another plugin does run React Compiler first, as an earlier plugin of a Rollup build can, the build no longer fails. In such a file each `<T>` is hashed in the browser and not checked, and text that `enableAutoJsxInjection` would wrap is left untranslated. The plugin says so once, and a build with `experimentalSplitTranslations.minifyHashes` names the file among those whose messages it cannot tell.
- A tag whose declaration asserts a type, as in `const t = useGT() as GT`, still gets its templates hashed, here and in the Babel plugin `precomputeMessages`.
- `gt-tanstack-start` keeps that order for the compiler plugin it adds with `experimentalCompilerOptions: { type: 'babel' }`.
