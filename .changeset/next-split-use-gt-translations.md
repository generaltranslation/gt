---
'gt-next': minor
---

With `experimentalSplitTranslations: true`, the translations of `useGT()` and `getGT()` messages are split like those of `<T>`: a message only server components render is not sent to the client, and one only a page's own client components render travels with that page.

To find them, the SWC plugin writes a compile-time hash into each static tagged template of a `t` that `const t = useGT()` or `const t = await getGT()` returns in the same file (or that a function of that file receives at each of its calls there, such as `labels.shipped(t)` or `<Row t={t} />`), and of `msg`, imported from `gt-next`: `` t`Hello, ${{ name }}!` `` becomes `` t({ $_hash: '…', $_t: 1 })`Hello, ${{ name }}!` ``, with the hashes the GT compiler for webpack and Vite computes. `$_t` marks a template the build may split; a `msg`, which `m()` renders away from where it is made, gets no mark, and its translation stays in the root layout's `GTProvider`. The plugin changes nothing when the option is off. A template whose hash depends on a value the plugin cannot see, such as a variable, a call or Intl options, is hashed at runtime as before.

A message built at runtime, by such a template, by `derive()`, by `m(msg('…'))` or by a `t` passed to another file, keeps the translation of every message it could build in the root layout's `GTProvider`: the build finds the text of every string and of every tagged template in client and server code, and keeps each `t` translation whose message has that text, or starts with the text before a template's first value.
