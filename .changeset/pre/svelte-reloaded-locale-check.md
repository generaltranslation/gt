---
'gt-svelte': patch
---

Server rendering tells a reloaded locale from the cache's own record of it instead of from new translation objects, which gt-i18n no longer creates when a loader returns the same table. A request now adds back the translations it was given when a reload of the same table dropped some of them.
