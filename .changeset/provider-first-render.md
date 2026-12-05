---
'gt-i18n': patch
'@generaltranslation/react-core': patch
'gt-react': patch
'gt-react-native': patch
---

A `<GTProvider>` that loads its own translations now renders its children in its first commit when nothing has to load: the locale is the default locale, or its translations were already loaded, for example with `getTranslationsSnapshot()` or by an earlier mount. Before, it always rendered `fallback` first, which left an empty frame at startup and flashed the fallback on a remount. A locale that still has to load shows `fallback` first as before, and hydrating server-rendered HTML still renders the fallback, as the server did.
