---
'gt-next': minor
---

With `experimentalSplitTranslations: true`, the translations of `useGT()` messages are split like those of `<T>`: a message only server components render is not sent to the client, and one only a page's own client components render travels with that page.

To find them, the SWC plugin now writes a compile-time hash into each static tagged template of a `t` that `const t = useGT()` returns in the same file, with `useGT` imported from `gt-next`: `` t`Hello, ${{ name }}!` `` becomes `` t({ $_hash: '…' })`Hello, ${{ name }}!` ``, and `` t({ context: 'button' })`Save` `` gets the hash after its options, as the GT compiler for webpack and Vite writes them. This applies to every build with `compileTimeHash`, with or without the option, and spares the runtime hashing those messages. A template whose hash depends on a value the plugin cannot see, such as a property or a parameter, is hashed at runtime as before.

A `t` used in another file, passed as a prop or an argument, is not split: the build keeps the translation of a message in the root layout's `GTProvider` whenever a template without a compile-time hash, in client or server code, starts with the same text, since such a template can build the same message at runtime.
