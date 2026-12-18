---
'@generaltranslation/format': major
'generaltranslation': major
'gt': patch
---

**Breaking:** the library has no default locale any more. `defaultDefaultLocale` is removed from `@generaltranslation/format/internal`, and nothing falls back to English.

`generaltranslation`:

- A formatting helper that is given no locale formats in the host's, as the `Intl` formatters do and as it already did for the time zone: `formatNum()`, `formatCurrency()`, `formatDateTime()`, `formatList()`, `formatListToParts()`, `formatRelativeTime()`, `formatRelativeTimeFromDate()`, `formatCutoff()`, `formatIcu()`, `formatMessageTree()` and `getPluralForm()`. A `GTIntl` created without `defaultLocale` has the host's too.
- `translate()` and `translateMany()` throw `Cannot translate without a source locale` when neither `sourceLocale` nor the instance's `localeConfig.defaultLocale` names one. They used to send `en`.

`@generaltranslation/format`:

- `getLocaleName(locale)` and `getLocaleProperties(locale)` without a display locale name the locale in itself: `getLocaleName('fr-FR')` is `français (France)`, where it was `French (France)`. Pass the display locale for another: `getLocaleName('fr-FR', 'en')`.
- When the runtime has display names in none of the locales asked for, each name is its own code: `getLocaleProperties('la-VA')` has the region name `VA` and the script name `Latn`. `Intl.DisplayNames` would pick the language of the host there, which differs between a server and a browser.
- `getRegionProperties(region, defaultLocale)` requires the locale to name the region in.
- English is no longer a last resort behind the display locale that is given.
- `CutoffFormat` without a locale uses the terminators of no language (`und`).

The `gt` CLI keeps naming locales in English in its prompts and in the `{localeName}` placeholders of file transforms, now as an explicit choice (`LOCALE_NAME_LANGUAGE`).
