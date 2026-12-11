# Cross-framework translation fixtures

`rich-content-wire-format.json` pins the shared rich-content wire format used
by React, Vue, and source extractors. Each hash is a persisted catalog key, so
changing a fixture requires an explicit compatibility decision.

The corpus covers semantics the frameworks share. Framework-native tree
normalization still happens before serialization: Vue flattens fragments,
drops comments, and coalesces adjacent text nodes, while React follows
`React.Children`. Framework-specific tests pin those intentional differences.

`message-tree-wire-format.json` pins `hashSource` from `generaltranslation/id` with `dataFormat: 'MESSAGE_TREE'`
for tagged-template messages. Each case records the user-code `template`, its
hash `options`, the canonical message `tree` (the compact `MessageTree` from
`@generaltranslation/icu`: adjacent text merged, a message or branch without
placeholders as one string, such as `"Save"`, never `["Save"]`, `other` on
every select/plural, branch keys and date/time fields sorted), and the
persisted `hash`. Builders and extractors must produce the same tree for the
same template.

A tree holds only the message options of `num()`, `date()` and `time()`
(a style or unit, a date or time style, or date and time fields). Formatting
context, such as a `currency`, a `timeZone` or digit options, may be dynamic
and is neither in the tree nor hashed: `number-intl-options` and
`number-currency-dynamic`, and `date` and `date-style-dynamic-time-zone`, are
pairs that differ only in context and share their tree and hash.

`derive-context.json` pins the catalog keys of a `<T>` whose `context` is a
`derive()` call: one per value. The CLI extracts an update with each hash from
the `jsx`, and the runtime looks up the same hash when `derive()` holds that
value.

`tagged-template-hashes.json` pins the `$_hash` that the compiler's Babel
pass (`injectTaggedTemplateHash`) injects at each tagged template of a file,
in source order, with `null` where it injects none. Each case's `source` ends
with the shared `values`. gt-next's SWC pass must inject the same hashes,
except in a case with a `rust` list: there the template is outside that
pass's narrower scope (named in `divergence`) and it injects none. The cases
are generated: rerun the randomized parity test in
`packages/compiler/src/__tests__/taggedTemplateHashInjectionPass.test.ts`
with `GT_TAGGED_TEMPLATE_WRITE=1` to rewrite them.
