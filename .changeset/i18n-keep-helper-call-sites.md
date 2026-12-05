---
'gt-i18n': patch
---

A template with a helper, such as `` t`${plural({ count }, { one: 'One file', other: part`${n} files` })}` ``, now builds its message once per call site, as a template with only values already did. It was built and hashed again on every render. A site's message is reused while the template's text, the names of its values, and the branches and options of its helpers stay the same; a helper given a value without a name, like `plural(count, …)`, is still built on each render. `msg` templates use the same call sites, so a `msg` returned from a function is hashed once and not on every call.
