---
'@generaltranslation/compiler': patch
---

`experimentalSplitTranslations` again starts downloading a dynamically imported chunk with its translation files on Vite 8.4 and later. Rolldown 1.3, which Vite 8.4 uses, gives each preload marker its own suffix (`__VITE_PRELOAD__<hash>`), which the compiler did not recognise, so gt-react waited for the translations before Vite preloaded the chunk.
