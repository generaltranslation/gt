---
'@generaltranslation/compiler': major
---

Add `lowerTaggedTemplates`, a Babel plugin exported from `@generaltranslation/compiler/babel`, so React Compiler compiles components and hooks that use GT tagged templates with values. React Compiler skips any function containing one, such as `` t`Hello, ${{ name }}!` ``, `` msg`…${…}` `` or `` part`…${…}` ``. The plugin rewrites each into a call that passes the same frozen strings array on every render, as the template does, so messages render and hash as before and the CLI extracts the same messages. List it in `plugins`, which Babel runs before presets such as `babel-preset-expo`:

```js
plugins: [require('@generaltranslation/compiler/babel').lowerTaggedTemplates],
```

The package now declares `exports`, so only `@generaltranslation/compiler` and `@generaltranslation/compiler/babel` can be imported, not files under `dist/`:

- `require('@generaltranslation/compiler/dist/index.js')` → `require('@generaltranslation/compiler')`
