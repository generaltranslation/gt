---
'@generaltranslation/react-core': major
'gt-react': major
'gt-react-native': major
---

**Breaking:** nothing outside components reads a `<GTProvider>` any more, so one thing knows the locale at a time: the condition store where there is no provider, and the provider where there is one.

- `getCurrentMessages()` and `onCurrentMessagesChange()` are removed from `gt-react` and `gt-react-native`, and from their `/testing` entries.
- `getGT()` and `getMessages()` read the condition store only: the locale of a request on a server, and of an app set up with `initializeGTSPA()`. Under a provider that keeps the locale itself they reject with an error that names the hook to use.
- `gt-react-native` always has such a provider, so it no longer exports `getGT()` and `getMessages()`.
- `getLocale()` from `gt-react-native` returns the saved locale, then the device's languages, whatever locale a provider is given.

To migrate, use `useGT()`, `useMessages()` and `useLocale()` in components. Code outside components under a provider takes what a hook returned: render a small component under the provider that hands `useMessages()` to that code.
