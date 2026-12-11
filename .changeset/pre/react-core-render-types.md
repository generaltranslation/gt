---
'@generaltranslation/react-core': major
---

**Breaking (types only):** the render plumbing types exported from `@generaltranslation/react-core/pure` and `/components-rsc` now say what the renderer already handled.

- `RenderVariable`'s `locales` is `[string, ...string[]]`, not `string[]`: pass at least one locale, as in `renderVariable({ ..., locales: [locale] })`.
- `RenderVariable`'s `variableOptions` may be `undefined`.
- `renderTranslatedChildren()` accepts `target: undefined`, for a translation with no branch for the value, and `TranslatedChildren` includes `boolean` and `null`.
- `TaggedElementProps['data-_gt']` is optional: an element below a variable carries no tag.
