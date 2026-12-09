---
'@generaltranslation/icu': patch
'@generaltranslation/compiler': patch
'generaltranslation': patch
'gt': patch
'gt-react': patch
---

Fixes found by checking every array and record lookup (`noUncheckedIndexedAccess`):

- `@generaltranslation/icu`: a message tree over a fractional `maxNodes` reports the branch that exceeded it; its error path held `undefined`. A host whose `Intl` lacks a constructor gets `Intl.<Name> is not available in this environment`, not `Invalid value used as weak map key`. `IntlCache`, from `@generaltranslation/icu/internal`, takes `Partial<Constructors>`.
- `@generaltranslation/compiler`: a `<T>` helper call with no arguments reports "Missing parameters" where it threw a `TypeError`, and a source map with segments past the end of the code no longer gets `NaN` columns.
- `generaltranslation`: when the API returns fewer file results than requested, the error says so.
- `gt`: a `files` pattern with a brace group or an extglob beside `[locale]`, such as `docs/{api,reference}/[locale]/*.md`, keeps each section's own path; it replaced the section name with the locale too, so two sections could write to one file. A `[locale]` in a file name followed by a wildcard, such as `[locale]-*.md`, keeps the rest of the name; it kept only the last part, so `en-start-guide.md` and `en-setup-guide.md` both wrote to `fr-guide.md`. Source and translated path lists of different lengths, and a Mintlify reference with an empty JSON pointer, no longer crash or write under a key named `undefined`. `gt project status` reports a missing job as an error message.
- `gt-react`: an entry in the `localStorage` translation cache that is not an object with a numeric `exp` counts as expired.
