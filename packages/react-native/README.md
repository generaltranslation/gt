<p align="center">
  <a href="https://generaltranslation.com/docs/react-native">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://generaltranslation.com/brand/gt-logo-dark.svg">
      <img alt="General Translation" src="https://generaltranslation.com/brand/gt-logo-light.svg" width="100" height="100">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://generaltranslation.com/docs/react-native"><strong>Documentation</strong></a> · <a href="https://github.com/generaltranslation/gt/issues">Report Bug</a>
</p>

# gt-react-native

Automatic i18n for React Native.

## Installation

```bash
npm install gt-react-native
npm install gt --save-dev
```

## Quick Start

```bash
npx gt init
```

```jsx
// index.ts
import { registerRootComponent } from 'expo';
import { initializeGT } from 'gt-react-native';
import App from './App';
import gtConfig from './gt.config.json';
import esTranslations from './src/_gt/es.json';
import frTranslations from './src/_gt/fr.json';

const localTranslations = {
  es: esTranslations,
  fr: frTranslations,
};

initializeGT({
  defaultLocale: gtConfig.defaultLocale,
  locales: gtConfig.locales,
  loadTranslations: async (locale) => localTranslations[locale] ?? {},
});

registerRootComponent(App);
```

```jsx
// App.tsx
import { Text } from 'react-native';
import { T, GTProvider } from 'gt-react-native';

export default function App() {
  return (
    <GTProvider>
      <T>
        <Text>This gets translated automatically.</Text>
      </T>
    </GTProvider>
  );
}
```

## Translating outside components

`initializeGT()` creates one condition store for the app. It keeps the locale, starts from what the user saved, then the device's languages, and saves each change. `<GTProvider>` follows it, and outside components `getLocale()` reads it and `getGT()` and `getMessages()` render its locale, which is the one on screen.

```tsx
import { Alert } from 'react-native';
import { getGT, msg, onLocaleChange, setLocale } from 'gt-react-native';

// Data: a component renders it with useMessages().
export const saved = msg('Saved');

// Text, where it is needed.
export async function notifySaved() {
  const t = await getGT();
  Alert.alert(t`Saved`);
}

// Text that was already produced.
onLocaleChange(async () => {
  const t = await getGT();
  setShortcuts([t`Compose`, t`Search`]);
});

export async function chooseGerman() {
  await setLocale('de'); // changes once the translations have loaded
}
```

For a synchronous callback, call `const m = getLiveMessages()` after `initializeGT()`. Each call to `m(message)` reads the current app locale, even if you registered the callback before a language switch. It uses source text until the translation loads. Use `await getMessages()` instead to wait for the catalog and keep that locale.

In components, use `<T>`, `useGT()` and `useMessages()`. There is no `t` or `m` to import: the locale changes in place, and a string that such a function returned would stay in the old locale.

In unit tests, map `gt-react-native` to `gt-react-native/testing`. It needs no provider and no native module. Call its `initializeGT({ defaultLocale })` once in the setup file of the tests; `initializeGT({ defaultLocale, locale, translations })` renders a catalog. The testing entry renders one locale. To test a change of locale, use `gt-react-native` itself, which loads its native module when it is imported: mock the `GtReactNative` module first, with `getNativeLocales()`, `nativeStoreGet()` and `nativeStoreSet()`, then call `initializeGT({ defaultLocale, locales, loadTranslations })` with a loader that returns your catalogs, and render `<GTProvider>`.

See the [full documentation](https://generaltranslation.com/docs/react-native) for guides and API reference.
