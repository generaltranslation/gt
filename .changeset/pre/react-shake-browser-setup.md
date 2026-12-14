---
'gt-react': patch
'generaltranslation': patch
---

Browser bundles that import only `msg` from `gt-react` can drop the locale selector, browser setup and an unused regular expression for derived variables.
