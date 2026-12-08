---
'gt-i18n': major
'@generaltranslation/react-core': major
'gt-react': patch
'gt-react-native': patch
'gt-tanstack-start': patch
---

**Breaking:** there is one kind of condition store. The "readonly" and "writable" names said nothing any more: both contracts had `getLocale()` and `setLocale()`, and every accessor read the same slot.

- `gt-i18n/internal`: `ReadonlyConditionStoreInterface` and `WritableConditionStoreInterface` are one `ConditionStoreInterface`. `WritableConditionStore` is `ConditionStore`, and `ReadonlyConditionStore`, whose `setLocale()` did nothing, is removed: the testing entries, its one user, keep a store of their own.
- `@generaltranslation/react-core/pure`: `getReadonlyConditionStore()` and `setReadonlyConditionStore()` are `getConditionStore()` and `setConditionStore()`, with `isConditionStoreInitialized()`.

To migrate, rename the imports. Nothing behaves differently.
