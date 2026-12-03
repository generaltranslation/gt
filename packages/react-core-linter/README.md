<p align="center">
  <a href="https://generaltranslation.com/docs/react-core-linter">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://generaltranslation.com/brand/gt-logo-dark.svg">
      <img alt="General Translation" src="https://generaltranslation.com/brand/gt-logo-light.svg" width="100" height="100">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://generaltranslation.com/docs/react-core-linter"><strong>Documentation</strong></a> · <a href="https://github.com/generaltranslation/gt/issues">Report Bug</a>
</p>

# @generaltranslation/react-core-linter

ESLint plugin for General Translation React Core integration.

## Installation

```bash
npm install @generaltranslation/react-core-linter --save-dev
```

## Quick Start

```js
import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import gtLint from '@generaltranslation/react-core-linter';

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  gtLint.configs.recommended,
  globalIgnores([
    '.next/**',
    'out/**',
    'build/**',
    'next-env.d.ts',
    'eslint.config.*',
  ]),
]);

export default eslintConfig;
```

See the [full documentation](https://generaltranslation.com/docs/react-core-linter) for guides and API reference.

## `translation-function-placement`

Reports a translation function where it cannot follow the locale. It is on in the `recommended` config for imports from `gt-react`, `gt-react-native`, `gt-next` and `gt-tanstack-start`.

| Where                    | What it reports                                                                                                                   | Use instead                                                                                      |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| In a component or a hook | The exported `t` and `m`, and `getGT()`, `getMessages()`, `getTranslations()`, `getLocale()`, `getRegion()` and `getEnableI18n()` | `useGT()`, `useMessages()`, `useTranslations()`, `useLocale()`, `useRegion()`, `useEnableI18n()` |
| At module scope          | The same functions                                                                                                                | Write the message with `msg()`, and render it with `m()` where it is shown                       |

```tsx
import { m, msg, t, useMessages } from 'gt-react';

const title = msg('Pricing'); // written at module scope
const heading = t`Pricing`; // error: rendered once, and it does not change with the locale

function Pricing() {
  const m = useMessages(); // the hook, not the exported m
  return <h1>{m(title)}</h1>;
}

export function notifySaved() {
  toast(m(msg('Saved'))); // outside components: the exported m
}
```

In a component the exported `t` and `m` render the locale of the store once: they do not render the component again when it changes, and they do not see a `locale` prop of a `<GTProvider>` above. At module scope they run once.

What counts as part of a component:

- **Reported:** the callback of `useMemo()`, `useState()`, `useReducer()`, `useEffect()`, `useLayoutEffect()`, `useInsertionEffect()`, `useImperativeHandle()` and `useSyncExternalStore()`, the reducer of `useOptimistic()`, the callback of an array method such as `map()` or of `Children.map()`, and a render prop: a function that is a child in JSX, or one in an attribute that returns JSX, such as the `renderItem` of a list. A render prop is reported wherever its element is made, in a component, in a helper or at module scope, since it runs when the element is shown.
- **Allowed:** an event handler, and the callback of any other hook, such as `useCallback()`, `useActionState()` or a hook of your own, since it can run on an event.

Also allowed: `getLocale()` from `gt-react-native` with a store key, or with options that may hold one, since it then reads what is saved under the key, and the initializer of an instance field of a class. The getters of `gt-next` are server-only and valid in async Server Components, so they are reported at module scope only. In an async component of any other package, which can call no hook, the error names the hook to call in a component that it renders.

Options:

- `libs`: the packages whose functions are checked. Each also covers its `/compat` entry, and `gt-next` its `/server` entry.
- `spa`: set it to `true` in an app set up with `initializeGTSPA()`. Such an app loads its translations before any module renders and reloads the page to change locale, so the exported `t` and `m` are valid at module scope and in components there. This holds only when the entry module awaits `initializeGTSPA()` and then imports the app dynamically, as in `await import('./app')`.

```js
export default defineConfig([
  gtLint.configs.recommended,
  {
    rules: {
      '@generaltranslation/react-core-linter/translation-function-placement': [
        'error',
        { spa: true },
      ],
    },
  },
]);
```

## oxlint

The plugin also runs in [oxlint](https://oxc.rs/docs/guide/usage/linter/js-plugins), as a JS plugin. The rules and their options are the same:

```json
{
  "jsPlugins": ["@generaltranslation/react-core-linter"],
  "rules": {
    "@generaltranslation/react-core-linter/no-data-attrs-on-select": "error",
    "@generaltranslation/react-core-linter/static-branch": "error",
    "@generaltranslation/react-core-linter/static-jsx": "error",
    "@generaltranslation/react-core-linter/static-string": "error",
    "@generaltranslation/react-core-linter/translation-function-placement": "error"
  }
}
```
