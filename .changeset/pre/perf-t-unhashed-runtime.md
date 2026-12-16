---
'gt-i18n': patch
'@generaltranslation/react-core': patch
'gt-react': patch
'gt-react-native': patch
---

Speed up unhashed `<T>` rendering and production `<T>` re-renders:

- `<T>` skips translation lookups, store subscriptions, and JSX serialization when translation is not needed (`!shouldTranslate`), while still computing the tag hash when `_tagIds` is enabled.
- `useTranslate` reads snapshots directly in production (`NODE_ENV === 'production'`) without mounting `useSyncExternalStore` listeners or dev hot-reload refs.
- `hashContent()` caches canonical serialized payload hashes in a bounded cache (5,000 entries, 2,048-char key cap), eliminating repeated SHA-256 hashing on unhashed `<T>` re-renders without colliding nested `<Var>`, `<Plural>`, `<Select>`, or element trees.
