---
'gt-i18n': minor
'gt-react': minor
'gt-react-native': minor
'gt-next': minor
'gt-tanstack-start': minor
'gt-node': minor
---

`isMsg` is exported from `gt-i18n`, `gt-react`, `gt-react-native`, `gt-next`, `gt-tanstack-start` and `gt-node`, and from the `/testing` entries of `gt-react` and `gt-react-native`. It is the check `m()` uses to accept a `Msg`, so a `Msg` that arrives as JSON, from storage or across a schema can be validated before rendering: `isMsg(JSON.parse(body))`. It checks structure only, not that the value came from `msg()` or that `m()` can render its values with its formats. It checks the name and type of each formatting option, not its value: `{ hourCycle: 'h13' }` passes, and Intl rejects it with a `RangeError` when `m()` renders the message. The `Msg` type says the same: each option in `formats` is typed as a string, number or boolean, not as one of the values Intl allows. `msg('Save')` returns a string, which is not a `Msg`; to accept anything `msg()` returns, check `typeof value === 'string' || isMsg(value)`. `isMsg` and `m()` now also reject a message whose `values` or `formats` is an array, whose `maxChars` is `null`, or whose `formats` holds an entry that is not a formatting context: an option of the wrong type, like `{ currency: 123 }`, or an option that belongs to the message, like `style`.
