<p align="center">
  <a href="https://generaltranslation.com/docs/sanity">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://generaltranslation.com/brand/gt-logo-dark.svg">
      <img alt="General Translation" src="https://generaltranslation.com/brand/gt-logo-light.svg" width="100" height="100">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://generaltranslation.com/docs/sanity"><strong>Documentation</strong></a> · <a href="https://github.com/generaltranslation/gt/issues">Report Bug</a>
</p>

# gt-sanity

General Translation plugin for Sanity Studio v6 and v7.

## Installation

```bash
npm install gt-sanity
```

## Quick Start

```ts
import { defineConfig } from 'sanity';
import { gtPlugin } from 'gt-sanity';

export default defineConfig({
  plugins: [
    gtPlugin({
      sourceLocale: 'en',
      locales: ['es', 'fr'],
      // Initialize translated document slugs with a unique locale suffix,
      // e.g. "hello-world" -> "hello-world-es".
      dedupeFields: [{ fields: [{ property: '$.slug' }] }],
    }),
  ],
});
```

See the [full documentation](https://generaltranslation.com/docs/sanity) for guides and API reference.

## Field-Level Localization

Field-level localization is powered by
[`sanity-plugin-internationalized-array`](https://github.com/sanity-io/sanity-plugin-internationalized-array) —
the reference Sanity plugin. `gtPlugin` configures it for you from your
locales; gt-sanity does not ship its own field-level UI, so Studio behavior
always matches the native plugin.

```ts
gtPlugin({
  sourceLocale: 'en',
  locales: ['es', 'fr'],
  translateDocuments: ['post'],
  // Documents matched above are localized in place with
  // internationalized arrays instead of per-locale documents.
  translationLevel: 'internationalizedArray',
  fieldLevelLocalization: {
    enabled: true,
    fieldTypes: ['string', 'text'],
  },
});
```

Then use the generated types in your schemas
(`type: 'internationalizedArrayString'`, etc.).

### Bringing your own plugin instance

Already registering `sanity-plugin-internationalized-array` yourself? Keep
your setup — GT translation only reads and writes the stored
`{ _key, _type, language, value }` data, regardless of who registered the
schema types. Leave `fieldLevelLocalization` disabled so the types are only
registered once, and just opt the documents into field-level translation:

```ts
plugins: [
  internationalizedArray({
    languages: [
      { id: 'en', title: 'English' },
      { id: 'es', title: 'Spanish' },
    ],
    fieldTypes: ['string'],
  }),
  gtPlugin({
    sourceLocale: 'en',
    locales: ['es'],
    translateDocuments: ['post'],
    translationLevel: 'internationalizedArray',
    // No fieldLevelLocalization — your plugin instance owns the types.
  }),
],
```

To verify: open a document of a matched type, run Translate from the
document actions menu (or the Translations tool), and confirm each localized
field gains items for the target locales while the Studio UI (per-language
add buttons, language labels) stays exactly as your plugin configures it.

## Excluding Fields from Translation

Mark fields in your schema instead of maintaining a list in the plugin
config. gt-sanity honors its own `options.gt.exclude` plus the exclusion
options of the standard Sanity localization plugins:

```ts
defineField({
  name: 'internalNotes',
  type: 'string',
  options: {
    gt: { exclude: true }, // excluded from GT translation
    // Also honored:
    // documentInternationalization: { exclude: true }, // @sanity/document-internationalization
    // aiAssist: { exclude: true }, // @sanity/assist
  },
});
```

Exclusion applies at any depth, including fields of nested object types, and
can also be set on a custom type definition's `options` to exclude every
occurrence of that type (matching the native plugins' "field or type"
semantics). The legacy `localize: false` field property is still supported. For id-based or
cross-document rules (e.g. slug deduplication), the plugin-level
`ignoreFields` / `preserveFields` / `skipFields` / `dedupeFields` options remain
available.

## Keeping Localized Images and Files

Importing a translation copies every field that was not translated from the
source document, so an image or file swapped in for one locale is reset to the
source's on the next import. List those fields in `ignoreFields` to leave them
alone:

```ts
gtPlugin({
  // ...
  ignoreFields: [{ fields: [{ property: '$..asset', type: 'reference' }] }],
});
```

`property` is a JSONPath and `type` optionally narrows it to values of that
`_type`. Three options take these rules:

| Option           | New translation or newly added block | Translation already has a value |
| ---------------- | ------------------------------------ | ------------------------------- |
| `ignoreFields`   | copies the source's value            | keeps the translation's value   |
| `preserveFields` | copies the source's value            | copies the source's value       |
| `skipFields`     | leaves the field empty               | keeps the translation's value   |

Values inside array items are matched by `_key`. `ignoreFields` and
`preserveFields` matches are not sent for translation. `skipFields` matches are
sent, but the result is not written.

## Preserving Edits to Translations

Translated content often gets touched up in the Studio after it comes back from
General Translation, and a later translation run would normally regenerate it.
The **Save local edits** toggle in the Translations tool changes that:
with it on, the translations currently in Sanity are uploaded to General
Translation before a translation run, so content whose source text has not
changed is reused from the Sanity version instead of being regenerated.

A translation is only saved over a finished translation General Translation
already holds for the same source. A locale that has not been translated from
the current source yet is left alone and translated normally.

This is **off by default**; turning it on shows an explanation of the trade-off
first, and the choice is remembered for that project and dataset. Turning it on means local
content overwrites whatever General Translation holds for that source version —
including a completed translation that has not been imported into Sanity yet.
Import pending translations before enabling it if that matters to you.

Set the initial state of the toggle from plugin config:

```ts
gtPlugin({
  // ...
  preserveExistingTranslations: true,
});
```

To do the same without starting a translation run, use **Save Local Edits**.

When adopting the plugin on a project that was translated elsewhere, use
**Upload Existing** instead. It uploads each document as it is now together
with the translations in Sanity, and stores them as finished translations of
that version, so they are not translated again. Only use it when the
translations are up to date with their source.

To regenerate translations and deliberately discard existing ones for a single
run, use **Retranslate from scratch** in the Translate All dialog. To do the
same for one document, use **Retranslate** in the Translate dialog on that
document: it retranslates the selected locales even when the document has not
changed, which is how to replace a stored translation that came back wrong.

## Translating From Other Locales

By default only documents in `sourceLocale` can be translated. To translate a
document written in another locale — say, a page that only exists in French —
from the Translate dialog on that document, turn on
`allowNonDefaultSourceLocales`:

```ts
gtPlugin({
  // ...
  allowNonDefaultSourceLocales: true, // off by default
});
```

With it on, such a document's targets include `sourceLocale`.

Each translation group (a `translation.metadata` document) has exactly one
original, and every other document in it is a translation that cannot be
translated from:

- A document in no group is an original.
- In an existing group, the `sourceLocale` document is the original, as before.
- When gt-sanity first translates a document outside `sourceLocale`, it records
  that document's language on the group as `gtSourceLanguage`, and that
  document becomes the original.

A group with no original — no marker and no `sourceLocale` document, or a
marked original that was deleted — cannot be translated.

**Translate All** only covers originals in `sourceLocale`. It leaves out
originals in other locales and their translations, and reports how many of
those originals (already marked by an earlier translation) it skipped.
**Save Local Edits** and **Upload Existing** only apply to groups whose
original is in `sourceLocale`, and field-level localization always translates from
`sourceLocale`.

Turning `allowNonDefaultSourceLocales` off again once groups have been marked is
not supported. gt-sanity then ignores the marker, as it did before the option
existed, so a `sourceLocale` translation of an original in another locale is
treated as an original and can be translated from again.

## Preview URLs

To let reviewers in General Translation open a string on the page that shows
it, give the plugin your site's origin and the page of each document type, in
the same shape as `presentationTool`'s `resolve.locations` (the Presentation
tool itself is not required). `resolve` also gets the Sanity language id of the
page being linked, so it can build each locale's URL:

```ts
gtPlugin({
  // ...
  previewUrl: {
    origin: 'https://staging.example.com',
    locations: {
      page: {
        select: { slug: 'slug.current' },
        resolve: (doc, { language }) => ({
          locations: [
            { title: 'Page', href: localizedPath(language, doc?.slug) },
          ],
        }),
      },
      // Shared content links to a page that shows it.
      siteSettings: {
        select: {},
        resolve: (_doc, { language }) => ({
          locations: [{ title: 'Home', href: localizedPath(language, '') }],
        }),
      },
    },
  },
});
```

`localizedPath` stands for your own routing, such as `es-ES` to `/es/...`. Studios
that use Presentation can pass the same `resolve.locations`; resolvers that
ignore the language link every locale to the same page.

Each uploaded source document is sent with its first location, resolved from
its published version in its own language. When a translation is imported, its
page is resolved from the document it was written to (the translated document
for document-level types, the same document for field-level types), in the
target language, and stored in General Translation as that translation's
preview URL. That document is usually still a draft, so it is read with drafts
included. A type with fixed locations always links them. Other unpublished
source documents, and types with no location, get no URL. Failing to resolve or
store a URL warns and never stops an upload or import.

## Automatic Actions

The Translate dialog on a document can refresh status, import a translation as
soon as it lands, repoint references, and publish the result. Each is a switch
in that dialog, and each has a plugin-level default:

```ts
gtPlugin({
  // ...
  autoRefresh: true, // poll for completed translations
  autoImport: true, // import a translation as soon as it completes
  autoPatchReferences: false, // repoint references after import
  autoPublish: false, // publish translated documents after import
});
```

The defaults turn on what only reads or writes drafts, and leave off anything
that can reach readers:

- `autoRefresh` only polls for status, and auto-import depends on it.
- `autoImport` writes drafts, which are cheap to discard.
- `autoPatchReferences` usually writes a draft too, but when a translated
  document is already published and has no draft, the reference rewrite is
  applied to a draft seeded from it rather than to the published document.
  Still opt-in, because it edits documents you may consider finished.
- `autoPublish` publishes, and turning the switch back off unpublishes nothing.

These are starting points, not locks. Whatever the user sets in the Studio is
remembered in `localStorage` for that project and dataset, and is preferred
over the config on their next visit. The **Save local edits** toggle
(`preserveExistingTranslations`) is remembered the same way; enabling it still
shows its explanation first.

Translated documents are always created as **drafts**. With `autoPublish` off
they stay that way until someone publishes them — so if a translation seems
missing after a run, check the Drafts perspective before assuming it wasn't
created.

## Browsing Translations by Locale

By default a translated document sits in the same list as its source, so a
type's list grows by one entry per locale. `gtStructureItems` groups them
instead: each translatable type expands into a pane per locale.

```ts
import { structureTool } from 'sanity/structure';
import { gtStructureItems } from 'gt-sanity';

structureTool({
  structure: (S, context) =>
    S.list()
      .title('Content')
      .items([
        ...gtStructureItems(S, context),
        S.divider(),
        ...S.documentTypeListItems(),
      ]),
});
```

This is opt-in: the structure tool's layout belongs to `structureTool()` in
your Studio config, so a plugin cannot set it for you. Use `gtStructure()` for
the whole structure when you have no other list items:

```ts
import { gtStructure } from 'gt-sanity';

structureTool({ structure: gtStructure() });
```

The source pane includes documents whose language field is unset, since content
that predates the plugin has no language. Types localized in place with
internationalized arrays are skipped — their translations live inside the source
document, so there is nothing to group. Pass `types` to override which types are
grouped, and `sourceTitle` / `localeTitle` to change the pane titles.

## Debug Info

The Translations tool footer shows the installed plugin version and a **Debug
info** button. It opens the plugin's effective configuration — resolved source
and target locales, `translationLevel`, which documents are matched, field
rules, the active preferences, and whether the secrets document was found — with
a button to copy it for a support request.

The API key is never included, only whether one is set.
