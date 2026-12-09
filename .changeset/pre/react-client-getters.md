---
'@generaltranslation/react-core': minor
'gt-react': minor
'gt-react-native': minor
'gt-i18n': patch
---

Add `getGT()` and `getMessages()` to `gt-react` and `gt-react-native`, for code that no component calls, such as a notification handler:

```ts
const t = await getGT();
notify(t`Download finished`);

const m = await getMessages();
notify(m(downloadFinished)); // a message from msg()
```

Each resolves once the translations of the locale on screen have loaded; when they fail to load, what it returns renders source text. They read that locale from the mounted `<GTProvider>`, the outer one when providers are nested, along with the translations that provider holds, which they read before the cache as its hooks do. They can be called from the first `useEffect` of the components below it; a `useLayoutEffect` there runs before the provider is ready. With no provider mounted, they read the locale an app set up with `initializeGTSPA()` has, and otherwise reject. In components, keep using `useGT()` and `useMessages()`; text that is defined outside a component is still best registered with `msg()` and rendered by a component.

`getLocale()` from `gt-react-native` now returns the locale on screen while a `<GTProvider>` is mounted. It used to return the saved locale, then the device's, whatever the provider rendered, so under a `locale` prop the two disagreed. With no provider mounted it returns what it did, and `getLocale({ localeStoreKey })` and `getLocaleFromNativeStore()` still read what was saved.

`@generaltranslation/react-core/pure` exports `getGT`, `getMessages` and `readPublishedConditions`, and `gt-i18n/internal` exports `loadCreateGTParams`.

The error of `t()` and `m()` outside an `initializeGTSPA()` app now points code outside components to these getters, where it named only the server.
