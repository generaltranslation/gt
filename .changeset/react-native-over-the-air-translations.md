---
'gt-react-native': minor
'gt-i18n': patch
'generaltranslation': patch
---

`gt-react-native` adds the `overTheAirTranslations` option to `initializeGT`. On iOS and Android, an app keeps its bundled translations, downloads the latest published translations from the CDN in the background, and uses them from the next launch, including offline and including translations the bundle lacks. Only translations that differ from or are missing in the bundle are stored, a stored translation is dropped once the app ships a different bundled one, and unchanged translations cost a 304 instead of a full download. Requires a native rebuild.
