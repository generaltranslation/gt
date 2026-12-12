---
'@generaltranslation/compiler': patch
---

The compiler stops looking for JSX at the first element or fragment and no longer walks an already lowered subtree again for each parent. This reduces repeated work in files with deeply nested JSX.
