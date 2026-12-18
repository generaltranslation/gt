---
'@generaltranslation/svelte-extractor': major
---

Svelte components and JavaScript and TypeScript modules now extract native message trees. `analyzeSvelteSource().strings` still holds the sites, but `StringSite.source` is a `MessageTree` and `dataFormat` is `MESSAGE_TREE`. Regenerate catalogs instead of reusing ICU hashes.

- Replace `t('Hello, {name}!', { name })` with `` t`Hello, ${{ name }}!` ``. Get `t` from `useGT()` or `await getGT()`, or import it from `gt-svelte/spa` in a client-only app. `tx` translates at runtime and is not extracted.
- Replace `$context`, `$maxChars`, and `$requiresReview` call options with tag options, as in `` t({ context: 'button' })`Save` ``. Remove `$format` and `$id` from message calls.
- Replace `msg(['Save', 'Close'])` with `[msg('Save'), msg('Close')]`. Use a tagged `msg` for variables or metadata. `m` renders a registered message and doesn't register another one.

Development preprocessors can pass `includeSource: true` to `transformSvelteSource` to supply `<T>` with its serialized children for missing translations. The `_source` prop is reserved; remove it from application markup.
