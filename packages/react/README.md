<p align="center">
  <a href="https://generaltranslation.com/docs/react">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://generaltranslation.com/brand/gt-logo-dark.svg">
      <img alt="General Translation" src="https://generaltranslation.com/brand/gt-logo-light.svg" width="100" height="100">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://generaltranslation.com/docs/react"><strong>Documentation</strong></a> · <a href="https://github.com/generaltranslation/gt/issues">Report Bug</a>
</p>

# gt-react

Automatic i18n for React.

## Installation

```bash
npm install gt-react
npm install gt --save-dev
```

## Quick Start

```bash
npx gt init
```

```jsx
import { T, GTProvider } from 'gt-react';

export default function App() {
  return (
    <GTProvider>
      <T>
        <p>This gets translated automatically.</p>
      </T>
    </GTProvider>
  );
}
```

## Which function where

Pick by what the code is doing:

| What the code is doing                                             | Use                                             |
| ------------------------------------------------------------------ | ----------------------------------------------- |
| Rendering, in a component or a hook                                | `<T>`, `useGT()` and `useMessages()`            |
| Reacting, outside components: an event handler, a store, a toast   | The exported `t` and `m`                        |
| Writing text again that was already produced, such as a page title | `onLocaleChange(fn)`                            |
| Defining a message at module level                                 | `msg()`. Render it with `m()` where it is shown |
| Rendering source text on purpose, such as for a search index       | `mSource(message)`                              |

```tsx
import { m, msg, useMessages } from 'gt-react';

export const title = msg('Settings'); // defining: msg, anywhere

function Header() {
  const m = useMessages(); // rendering: the hook
  return <h1>{m(title)}</h1>;
}

export function notifySaved() {
  toast(m(msg('Saved'))); // reacting: the exported m
}
```

Text that was already produced is written again in a listener, set up in the entry module after `initializeGT()`:

```ts
import { initializeGT, m, onLocaleChange } from 'gt-react';
import { title } from './Header';

initializeGT({ ...gtConfig, loadTranslations });

const writeTitle = () => {
  document.title = m(title);
};
writeTitle();
// Runs when the locale changes, and once when the first locale's translations have loaded.
onLocaleChange(writeTitle);
```

### How it works

`initializeGT()` creates one condition store for the page. It keeps the locale, the region and whether translation is on, starts from what the visitor saved in cookies, then the browser's languages, and saves each change.

- **`<GTProvider>` follows the store** and renders its components again when it changes.
- **The exported `t`, `m` and `getLocale()` read the store** when they are called, so outside components they render what is on screen.
- **`setLocale()` and `useSetLocale()` change it** once the locale's translations have loaded, so nothing renders a locale that is still loading. The page is not reloaded.

```ts
import { setLocale } from 'gt-react';

async function chooseGerman() {
  await setLocale('de'); // components, t and m are German from here on
}
```

The exported `t` and `m` are not for components or module level. In a component they render the locale of the store once, and do not render the component again when it changes. At module level they run once. The `translation-function-placement` rule of [`@generaltranslation/react-core-linter`](https://www.npmjs.com/package/@generaltranslation/react-core-linter) reports both.

Until the first locale's translations have loaded, `t` and `m` render the source text. `onLocaleChange()` listeners run once when they are in, and `await setLocale(getLocale())` waits for them.

A `locale` prop on `<GTProvider>` overrides the locale for the components below it, such as for a preview in another language. The store, and `t` and `m` outside components, are left as they are.

The exported `t`, `m`, `getLocale()`, `setLocale()` and `onLocaleChange()` are for the browser, and the entries of `gt-react` that a server loads do not export them. On a server the locale belongs to a request, which the hooks read. In an app that also renders on a server, import them only in modules that the browser alone loads. A `<GTProvider>` without `translations` renders its fallback on the server and then works in the browser as described above. Under a `<GTProvider>` that the server gave its `translations`, `t` and `m` are not available: use `useGT()` and `useMessages()`, and share messages as `msg()`. `getLocale()` and `setLocale()` read the locale the server rendered there, and a change reloads the page.

### With `initializeGTSPA()`

An app set up with `initializeGTSPA()` has no provider. It loads its translations before anything renders and reloads the page to change locale, so the exported `t` is valid everywhere, module level included. The entry module awaits `initializeGTSPA()` and only then imports the app:

```ts
// index.ts
import { initializeGTSPA } from 'gt-react';

await initializeGTSPA({ ...gtConfig, loadTranslations });
// A static import would run the app's modules, and their module-level t, first.
await import('./app'); // the module that mounts React
```

Set the lint rule's `spa` option for such an app.

In unit tests, map `gt-react` to `gt-react/testing`. It needs no provider. Call its `initializeGT({ defaultLocale })` once in the setup file of the tests, as GT assumes no language for the source text; `initializeGT({ defaultLocale, locale, translations })` renders a catalog. The testing entry renders one locale. To test a change of locale, run `gt-react` itself in a DOM environment that resolves its `browser` export, as Node alone resolves the server entry: call `initializeGT()` with your `locales` and a `loadTranslations` that returns your catalogs, then render `<GTProvider>`.

See the [full documentation](https://generaltranslation.com/docs/react) for guides and API reference.
