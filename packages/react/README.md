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

| What the code is doing                                             | Use                                                                |
| ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| Rendering, in a component or a hook                                | `<T>`, `useGT()` and `useMessages()`                               |
| Reacting, in browser code outside components: a store, a toast     | `await getGT()` or `await getMessages()`, where the text is needed |
| A synchronous browser callback that outlives a locale change       | `getLiveMessages()` after `initializeGT()`                         |
| Writing text again that was already produced, such as a page title | `onLocaleChange(fn)`                                               |
| Defining a message at module level                                 | `msg()`. A component renders it with `useMessages()`               |
| Rendering source text on purpose, such as for a search index       | `mSource(message)`                                                 |
| Anything, in an app set up with `initializeGTSPA()`                | `t` and `m` from `gt-react/spa`, [below](#gt-reactspa)             |

```tsx
import { getGT, msg, useGT, useMessages } from 'gt-react';

export const title = msg('Settings'); // defining: msg, anywhere

function Header() {
  const m = useMessages(); // rendering: the hooks
  const t = useGT();
  // A handler in a component uses the t of the hook.
  return <h1 onClick={() => toast(t`Copied`)}>{m(title)}</h1>;
}

export async function notifySaved() {
  const t = await getGT(); // reacting, outside components
  toast(t`Saved`);
}
```

A store or an error mapper can also keep the message as data, and leave the text to the component that shows it:

```tsx
export const errorMessage = (code: number) =>
  code === 401 ? msg('Session expired') : msg('Something went wrong');

function ErrorNote({ code }: { code: number }) {
  const m = useMessages();
  return <p>{m(errorMessage(code))}</p>;
}
```

For a callback that must return text synchronously, keep the function from `getLiveMessages()`. Each call reads the app's current locale and uses source text if the translation isn't loaded yet. Unlike `await getMessages()`, it doesn't wait for a catalog or bind to one locale. A string already on screen still needs to be written again:

```ts
import { getLiveMessages, initializeGT, onLocaleChange } from 'gt-react';
import { title } from './Header';

initializeGT({ ...gtConfig, loadTranslations });

const m = getLiveMessages();
const writeTitle = () => {
  document.title = m(title);
};
writeTitle();
// Runs when the locale changes, and once when the first locale's translations have loaded.
onLocaleChange(writeTitle);
```

### How it works

`initializeGT()` creates one condition store for the page. It keeps the locale, starts from what the visitor saved in cookies, then the browser's languages, and saves each change.

- **`<GTProvider>` follows the store** and renders its components again when it changes.
- **`getLocale()` reads the store, and `getGT()` and `getMessages()` render its locale** once its translations have loaded, so outside components they render what is on screen.
- **`setLocale()` and `useSetLocale()` change it** once the locale's translations have loaded, so nothing renders a locale that is still loading. The page is not reloaded.

```ts
import { setLocale } from 'gt-react';

async function chooseGerman() {
  await setLocale('de'); // components and getters are German from here on
}
```

There is no `t` or `m` to import here. The locale changes in place, and a string that such a function returned would stay in the old locale: in a toast still on screen, in state, or in a constant at module level. A message kept as `msg()` and rendered by a component follows the locale, and so does text that `getGT()` makes when it is needed.

A `locale` prop on `<GTProvider>` overrides the locale for the components below it, such as for a preview in another language. The store, and the getters outside components, are left as they are.

`getLiveMessages()`, `getLocale()`, `setLocale()` and `onLocaleChange()` are for the browser, and the entries of `gt-react` that a server loads do not export them. On a server the locale belongs to a request, which the hooks read. In an app that also renders on a server, import them only in modules that the browser alone loads. A `<GTProvider>` without `translations` renders its fallback on the server and then works in the browser as described above. Under a `<GTProvider>` that the server gave its `translations`, `getLocale()` and `setLocale()` read the locale the server rendered, and a change reloads the page.

### `gt-react/spa`

A browser-only app has two setups to choose from. `initializeGT()` with `<GTProvider>`, above, changes locale in place. `initializeGTSPA()` from `gt-react/spa` needs no provider and has a synchronous `t` and `m`, and reloads the page to change locale.

An app set up with `initializeGTSPA()` has no provider. It loads its translations before anything renders and reloads the page to change locale, so nothing it rendered is ever out of date. That makes a `t` and an `m` that return a string safe everywhere, module level included, and `gt-react/spa` is the entry that exports the three. The entry module awaits `initializeGTSPA()` and only then imports the app:

```ts
// index.ts
import { initializeGTSPA } from 'gt-react/spa';

await initializeGTSPA({ ...gtConfig, loadTranslations });
// A static import would run the app's modules, and their module-level t, first.
await import('./app'); // the module that mounts React
```

```ts
// navigation.ts
import { t } from 'gt-react/spa';

export const links = [t`Home`, t`Pricing`];
```

Components and hooks come from `gt-react` as in any other app. `gt-react/spa` is for this setup only: under a `<GTProvider>` its `t` and `m` throw in development and render the source text in production.

In unit tests, map `gt-react` and `gt-react/spa` to `gt-react/testing`. It needs no provider, and its `initializeGTSPA()` loads nothing. Call its `initializeGT({ defaultLocale })` once in the setup file of the tests, as GT assumes no language for the source text; `initializeGT({ defaultLocale, locale, translations })` renders a catalog. The testing entry renders one locale. To test a change of locale, run `gt-react` itself in a DOM environment that resolves its `browser` export, as Node alone resolves the server entry: call `initializeGT({ defaultLocale, locales, loadTranslations })` with a loader that returns your catalogs, then render `<GTProvider>`.

See the [full documentation](https://generaltranslation.com/docs/react) for guides and API reference.
