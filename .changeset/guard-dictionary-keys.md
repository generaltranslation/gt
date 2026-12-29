---
"gt-i18n": patch
---

Validate dictionary keys before applying an update. Global singletons now use only the registry’s own properties, so names inherited from the prototype cannot collide with application state.
