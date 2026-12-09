---
'gt-react-native': patch
---

On iOS, `getNativeLocales()` now returns the user's preferred languages (`NSLocale.preferredLanguages`) in the order set in Settings, the same answer Android gives. It used to put the current locale (`NSLocale.currentLocale`) first, whose language is the one the app's bundle is localized in (often only English) rather than the user's, so an app that follows the device language no longer needs to drop the first entry: `Platform.OS === 'ios' ? getNativeLocales().slice(1) : getNativeLocales()` becomes `getNativeLocales()`. The change is in the native module, so make that edit in a release that ships a rebuilt iOS binary: a JavaScript-only update running on an older binary still gets the current locale first, and without the `slice(1)` would pick the bundle's language.
