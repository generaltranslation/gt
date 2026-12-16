---
'@generaltranslation/icu': patch
'gt-i18n': patch
'gt-react-native': patch
---

A plural or ordinal now asks `Intl.PluralRules` for the category of a count once, and keeps the answer for the next render of that count in that locale. Where `Intl.PluralRules` is a polyfill, as on Hermes in React Native, each `select()` runs in JavaScript and took most of the time of rendering a plural. Each locale's rules keep up to 256 counts.
