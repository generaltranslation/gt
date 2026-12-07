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

`initializeGT()` creates one condition store for the app. It keeps the locale, starts from what the user saved, then the device's languages, and saves each change. `<GTProvider>` follows it, and the exported `t`, `m` and `getLocale()` read it, so outside components they render what is on screen.

```tsx
import { Alert } from 'react-native';
import { m, msg, onLocaleChange, setLocale } from 'gt-react-native';

const saved = msg('Saved'); // defining: msg, anywhere

export function notifySaved() {
  Alert.alert(m(saved)); // reacting, outside components: the exported m
}

onLocaleChange(() => rebuildShortcuts()); // text that was already produced

export async function chooseGerman() {
  await setLocale('de'); // changes once the translations have loaded
}
```

In components, use `<T>`, `useGT()` and `useMessages()`: the exported `t` and `m` do not render a component again when the locale changes. At module level, write the message with `msg()` and render it with `m()` where it is shown.

In unit tests, map `gt-react-native` to `gt-react-native/testing`. It needs no provider and no native module. Call its `initializeGT({ defaultLocale })` once in the setup file of the tests; `initializeGT({ defaultLocale, locale, translations })` renders a catalog. The testing entry renders one locale. To test a change of locale, use `gt-react-native` itself, which loads its native module when it is imported: mock the `GtReactNative` module first, with `getNativeLocales()`, `nativeStoreGet()` and `nativeStoreSet()`, then call `initializeGT()` with your `locales` and a `loadTranslations` that returns your catalogs, and render `<GTProvider>`.

See the [full documentation](https://generaltranslation.com/docs/react-native) for guides and API reference.
