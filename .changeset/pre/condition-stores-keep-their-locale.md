---
'gt-i18n': patch
'@generaltranslation/react-core': major
'gt-react': major
---

**Breaking:** a condition store keeps the locale it is given and no longer matches it to a configured locale: its constructor, its `setLocale()`, and `updateLocale()` on the browser store. Whatever takes the locale from outside matches it before the store sees it: `setLocale()` from `gt-i18n`, `gt-react` and `gt-react-native`, `useSetLocale()`, `initializeGT()` and `createOrUpdateBrowserConditionStore()`. An app that changes the locale through them sees no difference.

To migrate a direct call on the store that `createOrUpdateBrowserConditionStore()` returns, or on a `StoredConditionStore` subclass: to ask for a change, call the public `await setLocale('fr-FR')`, which matches the locale and changes nothing when it is already the current one; to keep writing the store directly, pass it a configured locale: `store.setLocale('fr')`, which in the browser always reloads, or `store.updateLocale('fr')`, which saves it without a reload.
