---
'gt-i18n': patch
---

Loading a locale is faster, most of all in React Native.

The translations cache copies a locale's catalog when it loads it and again for each caller that asks for it, so a provider that loads a locale copies it twice. Both copies were made with `structuredClone`, and are now made by a copy written for JSON, which a catalog is.

- **React Native** has no native `structuredClone`: Expo installs a polyfill written in JavaScript, which writes a record for every value and looks each one up in a map, once to serialize and once to deserialize. For a catalog of 5,275 entries it took 13 ms a copy on Hermes; the new copy takes about 1 ms. Both share the catalog's strings, so memory is unchanged there (487 KiB a copy).
- **V8**: copying a catalog of 10,554 entries goes from 4.3 ms to 1.0 ms. The native `structuredClone` also copies every string, so a copy of that catalog kept 1,559 KiB alive and now keeps 742 KiB.

Nothing changes for callers: every array and object in a copy is still new.
