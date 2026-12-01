<p align="center">
  <a href="https://generaltranslation.com/docs">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://generaltranslation.com/brand/gt-logo-dark.svg">
      <img alt="General Translation" src="https://generaltranslation.com/brand/gt-logo-light.svg" width="100" height="100">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://generaltranslation.com/docs"><strong>Documentation</strong></a> · <a href="https://github.com/generaltranslation/gt/issues">Report Bug</a>
</p>

# @generaltranslation/compiler

Build plugin for compile-time optimization of GT translation components. Works with webpack, Vite, Rollup, and esbuild.

## Installation

```bash
npm install @generaltranslation/compiler
```

## Usage

If you're using `gt-next`, the plugin is configured automatically. For manual setup:

```js
// vite.config.js
import { vite as gtCompiler } from '@generaltranslation/compiler';

export default {
  plugins: [gtCompiler()],
};
```

## React Compiler

React Compiler skips a component or hook that contains a tagged template with values, such as `` t`Hello, ${{ name }}!` ``. The Babel plugin `lowerTaggedTemplates` rewrites each GT tagged template with values into a call that passes the same strings array, so React Compiler compiles it. List it in `plugins`, which run before presets, such as Expo's:

```js
// babel.config.js
module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    plugins: [
      require('@generaltranslation/compiler/babel').lowerTaggedTemplates,
    ],
  };
};
```

It rewrites a tag imported from a GT package, a tag from `useGT()` or `getGT()`, and a function parameter that a call in the same file passes one of those. A tag passed in from another file, such as a prop, keeps its template. The CLI reads your source files, so the messages it extracts do not change.

React Compiler memoizes each rewritten call by its arguments, as it already memoizes a template without values, so a component whose locale changes in place takes `t` from `useGT()`, which changes with the locale, not from an import.

`lowerTaggedTemplates` is for a build that Babel compiles and this package's bundler plugin does not, such as Metro. Do not run it in a build that uses the bundler plugin: that plugin compiles tagged templates, not the calls `lowerTaggedTemplates` writes, so a template rewritten before it is hashed when the app runs and, with `experimentalSplitTranslations`, can lose its translation.

See the [full documentation](https://generaltranslation.com/docs) for guides and API reference.
