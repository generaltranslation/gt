---
'gt-i18n': patch
---

With GT services enabled, a `customMapping` entry given as a display name, such as `{ fr: 'Brand French' }`, no longer fails the config as an invalid locale. The `code` of a mapping object is still checked.
