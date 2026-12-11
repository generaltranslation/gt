---
'gt-react-native': minor
'gt-i18n': patch
'generaltranslation': patch
---

`gt-react-native` adds the `overTheAirTranslations` option to `initializeGT`. On iOS and Android, an app keeps its bundled translations, downloads the latest published translations from the CDN in the background, and uses them from the next launch, including offline. Only translations that differ from the bundled ones are stored, and a stored translation is dropped once the app ships a different bundled one. With `_versionId` set, unchanged translations cost a 304 instead of a full download. Requires a native rebuild.
