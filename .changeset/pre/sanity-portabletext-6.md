---
'gt-sanity': patch
---

Update `@portabletext/to-html` to 6 and `@portabletext/block-tools` to 6. Nested list items serialize and deserialize as before. The package manifest no longer has a `module` field, and its `exports` map drops the redundant `import` condition. Import paths are unchanged.
