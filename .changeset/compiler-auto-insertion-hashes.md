---
'@generaltranslation/compiler': patch
---

With `enableAutoJsxInjection`, leave JSX passed in a prop inside an authored `<T>`, such as a `<Branch>` option or JSX behind `&&` or a ternary, to that `<T>` instead of inserting a separate translation, and recognize `<T>` and the other GT components imported from `gt-tanstack-start` and `@generaltranslation/react-core/components`. Affected entries get new hashes.
