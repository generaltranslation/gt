---
'gt': major
'@generaltranslation/compiler': major
---

**Breaking:** the `gt` CLI and the compiler's `experimentalSplitTranslations` no longer assume that source text is written in English.

- A command that reads locales exits with `No default locale was found` when neither `gt.config.json` nor `--default-locale` names one. `gt` used to carry on with `en`.
- `gt init` and `gt configure` have no default locale to recommend: `--defaults` no longer fills in `en`, and the prompt starts empty. Without a terminal, pass `--default-locale`.
- Commands that can run before a project is set up, which are the setup job status, API key creation and the Locadex setup, need no default locale.
- `experimentalSplitTranslations` reports a `gt.config.json` without `defaultLocale` as it reports a missing `files.gt.output`.

To migrate, add `"defaultLocale"` to `gt.config.json`.
