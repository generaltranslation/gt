---
'gt': minor
---

New `gt migrate` command, to run once after moving to tagged templates and before `gt translate`. A plain-text message, such as `t('Save')` rewritten as `` t`Save` ``, gets a new hash as a message tree, so `gt translate` would translate it again.

`gt migrate` downloads the source and translations of the version your project was last translated at: `--from-version`, else the `_versionId` that `gt translate` saved in gt.config.json, else the version in gt-lock.json. It gives each plain-text message the translation of the ICU string with the same text, context and `maxChars`, and keeps the translations of entries whose hash did not change, such as dictionary entries. It uploads them, then writes them to your translation files, so `gt translate` translates only messages with variables, plurals or other ICU syntax, `<T>` content whose hash changed, strings that set `$id`, and new or edited messages. The migrated translations are uploaded under a separate seed version that the new version builds on, and the new version itself gets none, so `gt translate` reuses them without translating them again and translates only the rest.

`--dry-run` reports what would be carried without writing or uploading, and `--no-upload` only writes the files. Like `gt translate`, it migrates the platform's translations and replaces unsaved edits in your local translation files, unless you pass `--save-local` (or set `options.saveLocal`), which migrates your local edits instead. Like `gt translate`, uploading makes the new version the one the CDN serves when no version is pinned.
