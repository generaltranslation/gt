---
'gt': patch
---

`gt generate` now extracts four forms the bundler plugin already hashed. For each, the build wrote a hash onto the message that the catalog did not hold, so the message rendered untranslated with no error.

- A `<T>` imported under another name, as in `import { T as Translate } from 'gt-react'`. Nothing was extracted from it, and none of the checks on `<T>` ran.
- Static content with a TypeScript assertion (`as`, `satisfies`, `!`), as in `<T>{'Hello' as const}</T>` or `<T context={'menu' as const}>`. It was read as a value that could change at runtime, which failed the command for a child and dropped a `children` prop from the message.
- With `enableAutoJsxInjection`, a list of two or more items written in braces as the only child, or as the `children` prop: `<p>{['Hello ', name]}</p>` and `<p children={['Hello ', name]} />`. Both compile to the same call as `<p>Hello {name}</p>` and are now extracted as that message. A TypeScript assertion on the list, in an item or on text in braces (`<p>{'Hello' as const}</p>`) is read through.

A `<T>` reached through a namespace import (`<gt.T>` with `import * as gt from 'gt-react'`) is still not extracted, as with `gt.t`: only named imports are followed. The warning for such an import now says so for `<T>` too, where it named only the tagged-template helpers.
