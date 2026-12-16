---
'@generaltranslation/vue-extractor': patch
---

Vue extraction finds messages again with `@babel/traverse` 7.29.16 and later. That release started marking every import as non-constant, and the extractor treated those imports as unknown values.
