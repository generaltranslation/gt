---
'gt-sanity': major
---

**Breaking:** gt-sanity supports Sanity Studio v6 and v7. It needs `sanity` `^6.27.0 || ^7.0.0`, with `@sanity/schema` in the same range, and React `^19.2.2`. Studio 6.9 to 6.26 is no longer supported. The package stays ESM-only and needs Node.js 22.21 or later. Studio v7 itself needs React `^19.3.1` and styled-components `^6.7.0`.

- `@sanity/document-internationalization` 7 and `sanity-plugin-internationalized-array` 6 replace 6 and 5, the first majors that install in a Studio v7 project. gt-sanity re-exports both; their APIs did not change. `@sanity/language-filter` 6, which `sanity-plugin-internationalized-array` needs, is now a dependency and installs with gt-sanity.
- `@sanity/ui` and `@sanity/icons` are dependencies instead of peer dependencies.
- The Translations tool loads when it is first opened, so the Studio's first load no longer includes it.
