---
'@generaltranslation/react-core': patch
'gt-react': patch
'gt-react-native': patch
---

A `<GTProvider>` that loads its own translations now changes to a locale that needs no load in the same React commit that asks for it: the default locale, a locale it has already shown, or one already loaded, for example with `getTranslationsSnapshot()`. This holds for a changed `locale` prop and for `useSetLocale()` and `<LocaleSelector>`. Before, every such change took two commits: the first rendered the app's new `locale` with GT's text still in the old language, and a second one changed the text. When the locale was set outside an event handler (after an awaited load, from a settings store), the browser painted the frame in between: on a screen of 1,500 translated rows, 60 of 60 changes showed a mixed-language frame for 33 to 39 ms, and for 122 to 146 ms on a CPU four times slower. Now 0 of 60 do, in one commit.

gt-react also sets `<html lang>` and `<html dir>` before the browser paints the commit that changes locale, so a change between a left-to-right and a right-to-left locale no longer paints the new text in the old direction.

A locale that still has to load keeps the current one on screen until it has loaded, as before.
