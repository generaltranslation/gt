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

The plugin reads each file before the other transforms of the build do, wherever it is listed in the `plugins` of a Vite or Rollup config, and as a pre-loader in webpack and rspack. The one exception is another plugin whose `transform` hook also sets `order: 'pre'`: list this plugin before it. It writes the hash of each `<T>` onto your JSX and leaves the JSX for the plugins that follow, so it works with React Compiler, whichever plugin runs it.

## React Compiler

React Compiler's Babel plugin, `babel-plugin-react-compiler`, skips a component or hook that contains a tagged template with values, such as `` t`Hello, ${{ name }}!` ``. The Babel plugin `lowerTaggedTemplates` rewrites each GT tagged template with values into a call that passes the same strings array, so React Compiler compiles it. List it before React Compiler's plugin. In a config like Expo's, where a preset adds React Compiler, list it in `plugins`, which run before presets:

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

A build that uses this package's bundler plugin and runs React Compiler through Babel needs `lowerTaggedTemplates` too. List it with the Babel plugins that run React Compiler:

```js
plugins: [lowerTaggedTemplates, 'babel-plugin-react-compiler'],
```

The order matters: the bundler plugin has to read each file before Babel does. It hashes the templates as they are written and replaces most `t` templates with a call, and `lowerTaggedTemplates` then rewrites the ones that are still templates: a `msg` or `part` template, and a `t` template the bundler plugin cannot read as written. Each keeps the hash it was given. Lowered first, a template can no longer be hashed at build time, and the app hashes it when it runs.

In Vite, give the Babel plugin `enforce: 'pre'` and an ordinary `transform` hook. The bundler plugin still runs before it, wherever the two are listed, and Babel gets the file before Vite compiles its JSX. Without `enforce: 'pre'` Babel gets the file after that, and React Compiler no longer recognizes a component that calls no hook. In Rollup the bundler plugin runs before a Babel plugin with an ordinary `transform` hook, wherever the two are listed. If the Babel plugin's `transform` hook sets `order: 'pre'` itself, the two run in the order they are listed, so list the bundler plugin first, and in Vite leave `enforce: 'pre'` off the Babel plugin, since Vite moves a plugin with it ahead of the others. In esbuild, where one `onLoad` callback handles a file, have one callback run both.

A build that runs oxc's port of React Compiler, as `react({ compiler: true })` of `@vitejs/plugin-react` does, needs none of this: that port compiles a component that holds such a template.

## Hashing messages in a Babel build

GT finds a message's translation by a hash of the message. The bundler plugin works that hash out when the app is built; in a build that Babel compiles and no bundler plugin does, such as Metro for React Native, the app hashes each message the first time it renders. The Babel plugin `precomputeMessages` does it at build time there too. List it before `lowerTaggedTemplates`:

```js
// babel.config.js
const {
  precomputeMessages,
  lowerTaggedTemplates,
} = require('@generaltranslation/compiler/babel');

module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    plugins: [precomputeMessages, lowerTaggedTemplates],
  };
};
```

It rewrites `` t`Hello, ${{ name }}!` `` into a call that passes the message and its hash, and gives a `msg` template its hash. The call form needs a GT runtime that reads it: where the runtime a file resolves is older, or none is found, the template keeps its tagged form with the hash. Metro keeps each file's compiled output, so clear its cache after you change the installed GT version (`npx expo start --clear`): a file compiled for a newer runtime would otherwise be served to an older one. The app still hashes a template the plugin cannot read as written, such as one whose plural branches are passed in as a variable, and plain text given to `msg`, as `msg('Save')` or `` msg`Save` ``, which is a string with nowhere to keep a hash.

See the [full documentation](https://generaltranslation.com/docs) for guides and API reference.
