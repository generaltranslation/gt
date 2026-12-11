---
'@generaltranslation/compiler': patch
---

The bundler plugin no longer fails a build over the compiled JSX of a dependency. It read every `.js` file under `node_modules`, and reported a call whose element type is chosen as it renders, such as `jsx(isServer ? Shell : Suspense, …)`, as invalid GT usage (`React invocation first argument must be a function`), so an app that depends on `@tanstack/react-router` could not be built with the plugin.

- The plugin now reads the app's own source and leaves `node_modules` alone, as `gt generate` does: it never follows an import into a dependency, so a dependency's text is in no catalog, and `enableAutoJsxInjection` wrapped it for nothing. React Compiler and `@vitejs/plugin-react` leave dependencies alone by default too. A GT component or `t` call inside a dependency is hashed in the browser, as it is without the plugin; with `experimentalSplitTranslations` it reads the unsplit file.
- A workspace package is always read, also where the bundler leaves it under `node_modules` as a link (`preserveSymlinks`).
- In the app's own compiled files, a call whose element type is not a name is passed over: a GT component is always used by name.
