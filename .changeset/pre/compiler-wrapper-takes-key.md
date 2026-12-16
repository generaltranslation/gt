---
'@generaltranslation/compiler': patch
---

Automatic JSX translation (`enableAutoJsxInjection`) now moves the `key` of an element it wraps whole onto the wrapper. A `<Plural>`, `<Select>` or `<Derive>` rendered straight from a list, as in `items.map((i) => <Plural key={i.id} n={i.count}>Many</Plural>)`, is wrapped in the component that translates it, so the list held wrappers without keys: React warned about them and lost each item's identity when the list was reordered. An element with a spread attribute keeps its key, since the spread may carry the key React takes.
