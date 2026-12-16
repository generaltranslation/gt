---
'@generaltranslation/react-core': patch
'gt-react': patch
'gt-react-native': patch
---

`<GTProvider>` without `translations` matches its locale to a configured locale when the locale it follows changes, not on every render.
