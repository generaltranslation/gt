---
'@generaltranslation/react-core': patch
---

The locale selector names locales when the active locale is a `customMapping` alias, such as `portal_fr: { code: 'fr' }`. It showed codes instead of names and sorted locales by code.
