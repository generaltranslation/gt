---
'gt-next': patch
---

Change the locale from `LocaleSelector` and `useSetLocale()` in Pages Router apps that use Next.js internationalized routing (`i18n` in `next.config`). The provider now navigates to the selected locale with the Pages Router instead of reloading the current URL, which kept the old locale.
