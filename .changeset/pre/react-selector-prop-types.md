---
'@generaltranslation/react-core': major
'gt-react': major
---

`LocaleSelector` types its props, and a passed prop no longer replaces the locale it resolved.

**Breaking:** it took any prop. It now takes the `<select>` element's props, and forwards a `ref` to it on React 18 as on React 19, except the props it controls: `value`, `defaultValue`, `onChange`, `children`, `multiple` and `dangerouslySetInnerHTML`. A prop such as `setLocale={42}`, or a misspelled one, no longer type-checks; remove it.
