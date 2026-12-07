---
'gt-react': patch
'gt-react-native': patch
'gt-tanstack-start': patch
---

The READMEs of `gt-react` and `gt-react-native` say how to test a change of locale, which the testing entries do not render, and `gt-react-native`'s names its testing entry. `gt-tanstack-start`'s says that it has no exported `t` or `m`, and that browser code outside components calls `getGT()` or `getMessages()`.
