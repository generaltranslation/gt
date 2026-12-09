---
'gt-sanity': patch
---

Importing over an existing translated document now only updates the translated text. Images, files, link targets and other values that were not translated keep whatever the translated document already has, instead of being reset to the source document's values. New fields and array items still come from the source.
