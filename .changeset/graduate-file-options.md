---
'gt': major
---

Rename these file processing options in `gt.config.json` and flags in scripts before running any v12 CLI command, including `gt migrate`. Keep the values unchanged. URL, import and image path rewrites still apply only to Markdown and MDX.

- `options.experimentalLocalizeStaticUrls` → `options.localizeStaticUrls`; `--experimental-localize-static-urls` → `--localize-static-urls`.
- `options.experimentalHideDefaultLocale` → `options.hideDefaultLocale`; `--experimental-hide-default-locale` → `--hide-default-locale`.
- `options.experimentalLocalizeStaticImports` → `options.localizeStaticImports`; `--experimental-localize-static-imports` → `--localize-static-imports`.
- `options.experimentalLocalizeRelativeAssets` → `options.localizeRelativeAssets`; `--experimental-localize-relative-assets` → `--localize-relative-assets`.
- `options.experimentalCanonicalLocaleKeys` → `options.canonicalLocaleKeys`.
- In `options.jsonSchema` composite entries, `experimentalSort` → `sort`.
