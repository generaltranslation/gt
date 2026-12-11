---
'@generaltranslation/react-core': major
'gt-react': major
'gt-react-native': major
---

**Breaking:** nothing outside components reads a `<GTProvider>` any more. The condition store is the one thing that knows the locale.

- `getCurrentMessages()` and `onCurrentMessagesChange()` are removed from `gt-react` and `gt-react-native`, and from their `/testing` entries.
- `getGT()` and `getMessages()` read the condition store only: the locale of a request on a server, and of the app in the browser and in a native app.

To migrate, use `await getMessages()` in place of `getCurrentMessages()`, and `onLocaleChange()` in place of `onCurrentMessagesChange()`. In components, use `useGT()`, `useMessages()` and `useLocale()`.
