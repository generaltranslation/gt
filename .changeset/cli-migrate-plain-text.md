---
'gt': minor
---

New `gt migrate` command, to run once after moving to tagged templates and before `gt translate`. A plain-text message, such as `t('Save')` rewritten as `` t`Save` ``, gets a new hash as a message tree, so `gt translate` would translate it again.

`gt migrate` downloads the source and translations of the version your project was last translated at: `--from-version`, else the `_versionId` that `gt translate` saved in gt.config.json, else the version in gt-lock.json. It gives each plain-text message the translation of the ICU or `$format: 'STRING'` message with the same text, context and `maxChars`, gives each `<T>` whose hash changed only because its unnamed variables lost their generated names, or because `<Branch>` became `<Select>`, the translation it had, and keeps the translations of entries whose hash did not change, such as dictionary entries. It uploads them, so `gt translate` translates only messages with variables, plurals or other ICU syntax, other `<T>` content whose hash changed, strings that set `$id`, and new or edited messages. The migrated translations are uploaded under a separate seed version that the new version builds on, and the new version itself gets none, so `gt translate` reuses them without translating them again and translates only the rest.

It does not write your translation files: `gt translate` downloads them. `--dry-run` reports what would be carried without uploading. Like `gt translate`, it migrates the platform's translations, unless you pass `--save-local` (or set `options.saveLocal`), which migrates the unsaved edits in your local translation files instead. Like `gt translate`, uploading makes the new version the one the CDN serves when no version is pinned.
