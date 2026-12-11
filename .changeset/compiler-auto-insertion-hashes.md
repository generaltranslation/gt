---
'@generaltranslation/compiler': patch
---

With `enableAutoJsxInjection`, leave all JSX inside an authored `<T>`, including JSX in a `<Branch>` option, behind `&&` or a ternary, or returned from a callback in a prop, to that `<T>` instead of inserting a separate translation, while JSX inside an inserted variable still gets its own translation, and recognize `<T>` and the other GT components imported from `gt-tanstack-start` and `@generaltranslation/react-core/components`. Affected entries get new hashes.
