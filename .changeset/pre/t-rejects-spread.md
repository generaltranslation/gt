---
'gt': major
'@generaltranslation/compiler': major
---

**Breaking:** a spread attribute on `<T>` is now an error in `gt generate` and in the bundler plugin: `<T> cannot take a spread attribute because its props are read from the source. Write each prop out on the component.` Every prop `<T>` takes (`id`, `context`, `maxChars`, `requiresReview`) is read from the source to write the catalog and the hash, and a spread shows none of them. Both tools passed over it, so `<T {...{ context: 'menu' }}>Close</T>` was saved and looked up as "Close" with no context, and rendered whatever translation that entry had. `<Plural>`, `<Select>` and `<Ordinal>` already had this rule, and so did `<T>` in Vue and Svelte.

Migration: write the props out, as in `<T context="menu">Close</T>`. For a context chosen as the app runs, use `derive()`: `<T context={derive(kind === 'menu' ? 'menu' : 'dialog')}>Close</T>`.
