---
'@generaltranslation/react-core': minor
'gt-react': minor
'gt-react-native': minor
---

Add `getLiveMessages()` to the browser entry of `gt-react`, to `gt-react-native` and to their testing entries. After `initializeGT()`, a synchronous callback can keep `const m = getLiveMessages()` and call `m(message)` to read the app's current locale each time. It renders source text until the translation is available. Use `await getMessages()` to wait for a catalog and keep that locale, and `useMessages()` in components.
