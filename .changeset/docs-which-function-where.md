---
'gt-i18n': patch
'gt-react': patch
'gt-react-native': patch
'gt-next': patch
'@generaltranslation/react-core-linter': patch
---

The READMEs say which function to use where: `<T>`, `useGT()` and `useMessages()` in components; the exported `t` and `m` outside them, in the browser and in a native app; `onLocaleChange()` for text that was already produced; `msg()` at module level; `getGT()` in a request on a server; and `mSource()` for source text on purpose. They explain the condition store that `initializeGT()` creates and `<GTProvider>` follows, and how to run the linter in oxlint.
