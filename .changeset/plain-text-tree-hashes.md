---
'generaltranslation': patch
---

A message of plain text, such as t`Hello, world`, hashes as it did before message trees, so it keeps its translations. `hashSource` hashes a `MESSAGE_TREE` source that is a string ICU reads as itself with `dataFormat: 'ICU'`. Text with ICU syntax (braces, a tag, or an apostrophe that quotes) and every tree with placeholders keep their message-tree hash.
