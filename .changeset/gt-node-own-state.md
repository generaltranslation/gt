---
'gt-i18n': patch
'gt-node': patch
---

gt-node now works inside an app that also uses gt-next or another GT integration, whichever initializes first. `initializeGT()` keeps gt-node's config, translation cache and locale store to itself instead of writing them to the process-wide slots that the other integration owns, and every copy of gt-node in the process shares them. Inside `withGT()`, `getGT()`, `getMessages()`, `getTranslations()`, `tx()` and the locale getters read gt-node's own state. Outside it they read the other integration's state, or gt-node's when no other integration is set up, so a Node server set up with `initializeGT()` behaves as before. `getRequestLocale()` always matches against gt-node's locales. Before, `withGT()` threw `getAsyncConditionStore(...).run is not a function` in a Next.js app, or gt-next lost its request locale when gt-node initialized first. Calling `initializeGT()` again now replaces gt-node's state instead of being ignored.
