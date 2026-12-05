---
'@generaltranslation/compiler': patch
---

With `compileTimeHash`, a `t` passed to a function of the same file is hashed at build time when every call of that function in the file passes a `t` from `useGT()`, `getGT()` or an import there: a helper (`row(t, 1)`), an arrow in an object or an array of objects called by key (`labels.shipped(t)`, `items.map((item) => item.label(t))`), or a component given it as a prop (`<Row t={t} />`). A function that is exported, stored or passed anywhere else is left to the runtime as before.
