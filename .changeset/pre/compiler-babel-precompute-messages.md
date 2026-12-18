---
'@generaltranslation/compiler': minor
---

Add `precomputeMessages`, a Babel plugin exported from `@generaltranslation/compiler/babel`, which hashes GT tagged templates when the app is built. In a build that Babel compiles and no bundler plugin does, such as Metro for React Native, the app hashed every message the first time it rendered in a locale other than the default. List it before `lowerTaggedTemplates`:

```js
const {
  precomputeMessages,
  lowerTaggedTemplates,
} = require('@generaltranslation/compiler/babel');

plugins: [precomputeMessages, lowerTaggedTemplates],
```

`` t`Hello, ${{ name }}!` `` becomes a call that passes the message and its hash, and a `msg` template is given its hash, as the bundler plugin does with `precomputeMessages`. A `t` template becomes a call only where the GT runtime its file resolves reads such calls; with an older runtime it keeps its tagged form, with the hash. Clear Metro's cache (`npx expo start --clear`) after changing the installed GT version. A template that cannot be read as written, and plain text given to `msg`, as `msg('Save')` or `` msg`Save` ``, are still hashed by the app.
