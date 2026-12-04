---
'gt-react': major
---

**Breaking:** under the `node`, `worker` and `workerd` conditions, `gt-react` now declares what its server entry exports. `t`, `m`, `getLocale()`, `setLocale()` and `onLocaleChange()` are for the browser and are not exported there, but one declaration file used to cover every condition, so TypeScript accepted the import and Node then failed to link the module.

A project that TypeScript resolves with `"moduleResolution": "bundler"` sees the browser's declarations, as before. To migrate a browser app that uses `"moduleResolution": "nodenext"` or `"node16"` and imports one of the five, add `"customConditions": ["browser"]` to its `tsconfig.json`.
