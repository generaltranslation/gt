---
'@generaltranslation/compiler': patch
---

Speed up builds by writing JSX hashes to the calls the compiler already found during validation, without walking the file again.
