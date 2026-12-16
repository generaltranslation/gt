---
'gt': patch
'gtx-cli': patch
'gt-react-native': patch
---

Drop dependencies the packages no longer use, so installs pull in less. `gt` drops `@babel/plugin-transform-react-jsx`, `html-entities`, `json-pointer` and `mdast-util-find-and-replace`, `gtx-cli` drops `dotenv` (the `gt` CLI it wraps still loads `.env` files), and `gt-react-native` drops `@generaltranslation/format`. No public API changes.
