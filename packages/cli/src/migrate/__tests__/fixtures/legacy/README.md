# Legacy catalog fixture

A real catalog of a project translated before message trees, for testing `gt migrate`.

| File                 | What it is                                                                                                                                                           |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `en.json`            | The source the legacy CLI (`gt@2.28.3`, with `gt-next@11.4.23`) generated for a storefront written with `gt()`, `msg()` and the dictionary below: 58 entries by hash |
| `fr.json`, `de.json` | Fake translations of every entry: a `[fr] ` or `[de] ` marker and a word list applied to the literal text, with ICU arguments kept                                   |
| `dictionary.json`    | The storefront's dictionary                                                                                                                                          |

The hashes in `en.json` come from the legacy CLI, so a test that finds them from the text and options of a current message checks the legacy hash independently of `gt migrate`.
