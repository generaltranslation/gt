---
'gt-i18n': minor
---

`t` and `m` from `gt-i18n` render the current locale in every program that serves one user at a time:

- Under a mounted `<GTProvider>` they render its locale, from the translations it holds and then the shared cache. In dev hot reload they send a translation that is missing for runtime translation, as the hooks do.
- In a program set up with `initializeGT()` they render the locale `setLocale()` last changed to, as before.
- While GT is set up and no locale is known yet, as in an app whose provider has not mounted, they render the source text. A call at the top level of a module runs then and keeps the source, so under a provider call them where the text is needed, and write a module-level message with `msg()`.
- Where GT was never set up, and on a server, where each request has its own locale, they throw in development. In production they log the error and render the source text, where they used to throw.

`onLocaleChange()` runs its listeners whenever what `t` and `m` render may have changed: after `setLocale()`, after the commit in which a provider mounts, unmounts or changes locale, and when a translation arrives in dev hot reload. It reports a listener that throws and still runs the rest, as before, and now also keeps a function listening when another registration of it stops.

```ts
import { m, msg, onLocaleChange } from 'gt-i18n';

const title = msg('Settings');
document.title = m(title);
onLocaleChange(() => {
  document.title = m(title);
});
```

Add `gt-i18n/testing`, for unit tests of code that calls `t` and `m`. It exports every name the main entry exports and renders source text with no setup. Its `initializeGT()` takes a catalog and loads nothing, so a test can check how a translation renders. Map the package to it in the test runner:

```ts
// vitest.config.ts
export default defineConfig({
  test: {
    alias: [{ find: /^gt-i18n$/, replacement: 'gt-i18n/testing' }],
  },
});
```

```ts
import { t } from 'gt-i18n';
// The main entry's initializeGT() takes no catalog, so its type is the testing entry's.
import { initializeGT } from 'gt-i18n/testing';
import de from '../translations/de.json';

await initializeGT({ defaultLocale: 'en', locale: 'de', translations: { de } });
t`Save`; // 'Speichern'
```
