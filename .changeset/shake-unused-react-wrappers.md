---
'gt-next': patch
'@generaltranslation/react-core': patch
---

Bundlers can skip creating the unused Link and locale selector wrappers. Importing only `useLocalizeHref` from `gt-next/link` no longer needs the Link component implementation.
