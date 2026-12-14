---
'gt-react-native': patch
'gt-i18n': patch
'generaltranslation': patch
---

`gt-react-native` adds the `overTheAirTranslations` option to `initializeGT`. On iOS and Android, an app keeps its bundled translations, checks the CDN in the background once per launch for each locale it loads, and uses downloaded translations that differ from or are missing in the bundle from the following launch, including offline. Downloads follow the newest version of the app's branch with published translations for the locale, and only their differences from the bundle are stored on the device. When the CDN sends an ETag, an unchanged locale costs a 304, and any change to the branch's published translations downloads the locale once. Requires `projectId`, translations published to the CDN, and a native rebuild.
