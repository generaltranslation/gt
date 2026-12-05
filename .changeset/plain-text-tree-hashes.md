---
'generaltranslation': patch
'gt-i18n': patch
'gt': patch
'@generaltranslation/compiler': patch
---

A message of plain text, such as t`Hello, world`, hashes as it did before message trees, so it keeps its translations. `hashSource` hashes a `MESSAGE_TREE` source that is a string ICU reads as itself (`getMessageTreeDataFormat` from `generaltranslation/id` says which) with `dataFormat: 'ICU'`. Text with ICU syntax (braces, a tag, or an apostrophe that quotes) and every tree with placeholders keep their message-tree hash. Since such text shares its key with an ICU string, gt-i18n reads its translation as ICU does, so a translation like `L''enregistrement` renders `L'enregistrement`. The `gt` CLI uploads such a message as that ICU string, and when a dictionary entry has the same text, the shared entry keeps the metadata of both. The version of the GTJSON file now includes each entry's `id`, so a dictionary id change is uploaded; a project with ids gets a new version once. A plain-text message translated with an earlier `samsara` prerelease gets a new key: run `gt translate` again. With `experimentalSplitTranslations`, a build of an app with a dictionary (any import of a `/compat` entry, dynamic or from a dependency too, `dictionary` in gt.config.json, or a file where the CLI looks for one) keeps the translations of plain-text messages in the file the page loads at startup too, so a dictionary entry with the same text keeps its translation.
