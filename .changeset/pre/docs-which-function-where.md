---
'gt-i18n': patch
'gt-react': patch
'gt-react-native': patch
'gt-next': patch
'@generaltranslation/react-core-linter': patch
---

The READMEs say which function to use where: `<T>`, `useGT()` and `useMessages()` in components; `await getGT()` and `await getMessages()` outside them; `onLocaleChange()` for text that was already produced; `msg()` at module level; `t` and `m` from `gt-react/spa` in an app that reloads the page to change locale; and `mSource()` for source text on purpose. They explain the condition store that `initializeGT()` creates and `<GTProvider>` follows, and how to run the linter in oxlint.
