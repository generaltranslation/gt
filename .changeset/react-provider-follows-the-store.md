---
'@generaltranslation/react-core': major
'gt-react': major
'gt-react-native': major
---

**Breaking:** in the browser and in a native app, one condition store now keeps the locale, the region and whether translation is on, and `<GTProvider>` follows it. `initializeGT()` from `gt-react`'s browser entry and from `gt-react-native` creates that store from what the visitor saved (cookies, or native storage and the device's languages).

- Outside components, `getLocale()`, `setLocale()` and `onLocaleChange()` read and change the store, and `getGT()` and `getMessages()` render its locale. `gt-react-native` exports `getGT()` and `getMessages()` again. `setLocale()` changes the locale once its translations have loaded, and the provider renders it in that commit.

  ```ts
  import { getGT, msg, onLocaleChange, setLocale } from 'gt-react';

  // Data: a component renders it with useMessages().
  export const saved = msg('Saved');

  // Text, where it is needed.
  export async function notifySaved() {
    const t = await getGT();
    toast(t`Saved`);
  }

  // Text that was already produced.
  onLocaleChange(async () => {
    const t = await getGT();
    setMenu([t`File`, t`Edit`]);
  });

  await setLocale('de');
  ```

- **`t`, `m` and `initializeGTSPA()` move to the new `gt-react/spa` entry**, and `gt-react` no longer exports them. They are for an app that reloads the page to change locale, where what `t` rendered is never out of date. Under a `<GTProvider>` and in `gt-react-native` there is no `t` or `m`, since a string they returned would go stale when the locale changes in place.

  ```ts
  import { initializeGTSPA, m, t } from 'gt-react/spa';
  ```

- `onLocaleChange()` listeners also hear once the first locale's translations have loaded, so text that was produced from the source before that can be produced again.
- When the platform's storage throws while it saves a change, the change is not made, and `setLocale()` rejects.
- `useSetLocale()`, `useSetRegion()` and `useSetEnableI18n()` change the store, so the code outside components changes with the components. A locale chosen with `useSetLocale()` that is already loaded is on screen a microtask later, not in the same commit.
- A `locale`, `region` or `enableI18n` prop on `<GTProvider>` is a scoped override for the components below it. The store and the code outside components are left as they are.
- The store reads what the visitor saved when `initializeGT()` runs, not when the provider mounts. A value saved after that is read at the next start.
- `getLocale()` from `gt-react-native` returns the store's locale, which is the one on screen.
- Under a `<GTProvider>` that a server gave its `translations`, the store is what the server rendered: `getLocale()` returns the locale on the page, and `setLocale()` saves the choice and reloads the page, as `useSetLocale()` does there. `onLocaleChange()` listeners hear when the server renders another locale, region or setting into the same page, and when such a provider takes the store over or gives it back with other conditions. Once it unmounts, the store is the one `initializeGT()` created.
- In an app set up with `initializeGTSPA()`, `setLocale()` saves the choice and reloads the page without loading the locale first. Setting the locale that is already current does nothing, there and under a provider that a server gave its `translations`.
- `gt-react`'s server and `react-server` entries do not export `getLocale()`, `setLocale()` or `onLocaleChange()`, so a module that a server loads too cannot import them: keep them in modules that only the browser loads.

To migrate: an `initializeGTSPA()` app imports `initializeGTSPA`, `t` and `m` from `gt-react/spa`. An app that kept its own locale store and passed `locale` to `<GTProvider>` calls `setLocale()` where it set that prop and removes the prop.
