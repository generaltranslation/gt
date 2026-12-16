---
'gt-i18n': patch
---

`m()` hashes a plain-text message once, not on every call. `msg('Save')` is the string itself, so it carries no hash, and each `m()` of it, from `gt-i18n` or from `useMessages()`, computed a SHA-256 to find its translation. The hash is now kept by the text, for up to 5,000 texts of at most 256 characters; a longer text is hashed each time, as before. On Hermes, where that hash runs without a JIT, it was a measurable part of rendering a screen with many labels.

`t` and `m` from `gt-i18n`, and the ones `getGT()` and `getMessages()` return, also skip the lookup, and with it the hash, where the source is what renders: in the default locale, and when i18n is off. A template is hashed by the first render that looks it up, so not at all in those two cases; that includes a template with a helper such as `plural()`, which is hashed on every such render. A `createGT()` or `createMessages()` with its own `lookupTranslation` is still asked in the default locale.
