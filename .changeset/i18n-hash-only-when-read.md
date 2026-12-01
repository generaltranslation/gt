---
'gt-i18n': patch
'@generaltranslation/react-core': patch
'gt-react': patch
'gt-react-native': patch
---

`t` from `useGT()`, `m` from `useMessages()` and the `m` from `getCurrentMessages()` no longer hash a message in the default locale. Under a `<GTProvider>` they hashed every message, a SHA-256 for each new string on its first render, to look it up where the source is what renders. They now ask nothing there, as `getGT()` already did, unless the provider was given an entry for the default locale, which is still found. In a production build the hooks also no longer build a listener key on every lookup, which only dev hot reload uses.
