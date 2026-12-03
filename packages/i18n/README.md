<p align="center">
  <a href="https://generaltranslation.com/docs/i18n">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://generaltranslation.com/brand/gt-logo-dark.svg">
      <img alt="General Translation" src="https://generaltranslation.com/brand/gt-logo-light.svg" width="100" height="100">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://generaltranslation.com/docs/i18n"><strong>Documentation</strong></a> · <a href="https://github.com/generaltranslation/gt/issues">Report Bug</a>
</p>

# gt-i18n

Pure JavaScript i18n library for General Translation.

## Notes

This package should be runtime agnostic. Runtime compatability should be delegated to consumers.

## Quick Start

For a program that serves one user in one locale at a time, such as a script, a worker or an Electron main process. A server that answers requests in several locales uses `gt-node`.

```ts
import { initializeGT, msg, m, onLocaleChange, setLocale, t } from 'gt-i18n';
import gtConfig from './gt.config.json';

await initializeGT({ ...gtConfig, loadTranslations, locale: 'de' });

t`Save`; // 'Speichern'

const title = msg('Settings'); // written once, at module level
m(title); // rendered where it is shown: 'Einstellungen'

onLocaleChange(() => rebuildMenu()); // text that was already produced
await setLocale('fr'); // changes once the translations have loaded
```

## Which function where

| Where the code runs                                          | Use                                                                                                                |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| In a program set up with `initializeGT()` from this package  | `t` and `m`, which are synchronous. `onLocaleChange(fn)` for text that was already produced, such as a native menu |
| At module level                                              | `msg()` to write the message. Render it with `m()` where it is shown                                               |
| Source text on purpose, such as a search index or a log line | `mSource(message)`                                                                                                 |

`t` and `m` read the locale that `initializeGT()` and `setLocale()` keep.
