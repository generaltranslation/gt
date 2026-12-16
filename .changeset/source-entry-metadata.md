---
'@generaltranslation/svelte-extractor': patch
'@generaltranslation/vue-extractor': patch
---

Report each retained source entry to the optional `onSourceEntry` callback before merging entries with the same hash. Svelte preserves explicit review opt-outs without changing hashes. Shared Svelte messages opt out only when every use does.
