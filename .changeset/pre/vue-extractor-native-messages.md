---
'@generaltranslation/vue-extractor': major
---

Vue extraction now emits `MESSAGE_TREE` entries instead of `STRING` entries. Read `source` as a message tree rather than an ICU string. JSX and template variables now preserve a static `name`, and `<RelativeTime>` is extracted like `<DateTime>`.

- Replace `t('Save', { $context: 'button' })` with `` t({ context: 'button' })`Save` ``. Use `const t = useGT()` or `const t = await getGT()` from `gt-vue`; move direct `t` imports from `gt-vue` to `gt-vue/spa`.
- Keep `msg('Save')` for a literal. Replace `msg(['Save', 'Cancel'])` with `[msg('Save'), msg('Cancel')]` and `msg('Save', { $context: 'button' })` with `` msg({ context: 'button' })`Save` ``.
- Replace `m('Save')` with `m(msg('Save'))`. Rendering a message no longer registers a source.
