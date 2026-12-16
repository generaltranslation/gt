---
'@generaltranslation/format': major
'generaltranslation': major
'gt-i18n': patch
---

**Breaking:** `generaltranslation` and `@generaltranslation/format` no longer format ICU strings. `formatMessage` is removed from both, as a function and as a method of `GTIntl`, with the `FormatVariables` type. They format values and message trees; an ICU string is formatted by `formatIcu` from `@generaltranslation/icu/parser`, which an app that calls it adds to its own dependencies.

`GTIntl.formatMessage()` also kept the ICU string parser, about 21 kB minified, in the bundle of every app built on gt-react, gt-next, gt-react-native or gt-tanstack-start, through the configuration that extends `GTIntl`. A bundle that tree-shakes no longer holds the parser unless the app uses the dictionary API under `/compat` or imports the parser itself.

- `formatMessage(icu, { locales, variables })` → `formatIcu(icu, locales, variables, { timeZone })` from `@generaltranslation/icu/parser`. It takes every argument: `locales`, the values, which may be `{}`, and the time zone of the ICU string's dates and times, such as `Intl.DateTimeFormat().resolvedOptions().timeZone` for the host's.
- `intl.formatMessage(icu, { variables })` on a `GTIntl` → `formatIcu(icu, intl.resolveCanonicalLocale(intl.locale || intl.defaultLocale), variables, { timeZone: intl.timeZone })`, which formats in the instance's locale and time zone as the method did.
- With `dataFormat: 'STRING'`, `formatMessage` returned the text as it was. A string that is not ICU needs no formatting, so do not call it.
- The `FormatVariables` type has no replacement: `formatIcu` types its own values.

**If you used a `samsara` prerelease,** this is `formatIcu` and `GTIntl.formatIcu()` from `generaltranslation` and `@generaltranslation/format`, and the `FormatValues` type: the same replacements apply, with `values` where these lines say `variables`.
