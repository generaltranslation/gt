---
'@generaltranslation/react-core': major
'gt-react': major
'gt-react-native': major
---

**Breaking:** in the browser and in a native app, one condition store now keeps the locale, the region and whether translation is on, and `<GTProvider>` follows it. `initializeGT()` from `gt-react`'s browser entry and from `gt-react-native` creates that store from what the visitor saved (cookies, or native storage and the device's languages).

- Outside components, `t`, `m`, `getLocale()`, `setLocale()` and `onLocaleChange()` read and change the store, so they render what is on screen. `gt-react-native` exports `t` and `m` for the first time, and `getGT()` and `getMessages()` again. `setLocale()` changes the locale once its translations have loaded, and the provider renders it in that commit.

  ```ts
  import { m, msg, onLocaleChange, setLocale } from 'gt-react';

  const saved = msg('Saved');
  export const notifySaved = () => toast(m(saved));

  onLocaleChange(() => rebuildMenu());
  await setLocale('de');
  ```

- `onLocaleChange()` listeners also hear once the first locale's translations have loaded, so text that was produced from the source before that can be produced again.
- When the platform's storage throws while it saves a change, the change is not made, and `setLocale()` rejects.
- `useSetLocale()`, `useSetRegion()` and `useSetEnableI18n()` change the store, so the code outside components changes with the components. A locale chosen with `useSetLocale()` that is already loaded is on screen a microtask later, not in the same commit.
- A `locale`, `region` or `enableI18n` prop on `<GTProvider>` is a scoped override for the components below it. The store and the code outside components are left as they are.
- The store reads what the visitor saved when `initializeGT()` runs, not when the provider mounts. A value saved after that is read at the next start.
- `getLocale()` from `gt-react-native` returns the store's locale, which is the one on screen.
- Under a `<GTProvider>` that a server gave its `translations`, the store is what the server rendered: `getLocale()` returns the locale on the page, and `setLocale()` saves the choice and reloads the page, as `useSetLocale()` does there. `onLocaleChange()` listeners hear when the server renders another locale, region or setting into the same page. `t` and `m` are not available under such a provider; use `useGT()` and `useMessages()`. Once it unmounts, the store is the one `initializeGT()` created.
- In an app set up with `initializeGTSPA()`, `setLocale()` saves the choice and reloads the page without loading the locale first. Setting the locale that is already current does nothing, there and under a provider that a server gave its `translations`.
- `gt-react`'s server and `react-server` entries do not export `t`, `m`, `getLocale()`, `setLocale()` or `onLocaleChange()`, so a module that a server loads too cannot import them: keep them in modules that only the browser loads.
- In components, keep using `useGT()` and `useMessages()`: the exported `t` and `m` do not render a component again when the locale changes. At module level, write the message with `msg()`.

To migrate an app that kept its own locale store and passed `locale` to `<GTProvider>`: call `setLocale()` where it set that prop, remove the prop, and import `t` and `m` in place of what it took from `getCurrentMessages()`.
