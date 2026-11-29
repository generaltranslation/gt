---
'gt-i18n': patch
'gt-node': patch
---

gt-node now works inside an app that also uses gt-next or another GT integration, whichever initializes first. `initializeGT()` stores gt-node's config, translation cache and locale store in the process-wide slots only as defaults, which another integration that sets its own replaces, and every copy of gt-node in the process shares them. Inside `withGT()`, gt-i18n's shared functions (`getGT()`, `getMessages()`, `getTranslations()`, `tx()` and the locale getters) read gt-node's own state, while another integration's own accessors, such as gt-next's request locale, keep reading that integration's state. Outside `withGT()` they read the other integration's state, or gt-node's when no other integration is set up, so a Node server set up with `initializeGT()` behaves as before. A running `withGT()` callback keeps the state it started with, and `getRequestLocale()` matches against gt-node's locales. Before, `withGT()` threw `getAsyncConditionStore(...).run is not a function` in a Next.js app, or gt-next lost its request locale when gt-node initialized first. Calling `initializeGT()` again now replaces gt-node's state instead of being ignored.
