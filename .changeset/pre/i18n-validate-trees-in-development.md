---
'gt-i18n': minor
'gt-react': patch
'@generaltranslation/icu': minor
---

A translated message tree read from a catalog is checked against the `MessageTree` type in development only. A production build no longer ships the validator for `t`, `useGT()` and `getGT()`, about 3 kB minified; a catalog comes from `gt translate` or the GT CDN, which write valid trees. A tree that does not format still renders the source, with the warning that formatting it failed in place of the one that it is not a message tree. `m()` still checks the shape of a `Msg`, which can arrive from props or storage.

`formatMessageTree` throws for three things it rendered without complaint, in a tree that was not validated: an array without a placeholder, such as `[]` or `['Save']`, as the message, a selected branch or a tag's children; a node of a kind it does not know; and a plural count outside a plural or selectordinal branch. A production catalog entry with any of them now renders the source. Text without placeholders is a string, as `validateMessageTree` requires. `formatIcu` is unchanged: the tree it builds from an ICU string keeps such arrays.

gt-react keeps its `localStorage` cache of runtime translations to the builds that validate what they read from it. A production build that Vite runs with `--mode development` no longer reads it.
