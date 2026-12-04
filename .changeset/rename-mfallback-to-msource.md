---
'gt-i18n': major
'gt-node': major
'gt-react': major
'gt-react-native': major
'gt-next': major
'gt-tanstack-start': major
---

**Breaking:** `mFallback` is renamed `mSource`, after what it is for: rendering the source text of a message on purpose, whatever the current locale. Use it for text that must not follow the user's locale, such as a search index, a log line or an analytics label. It renders as before: it formats in the default locale, and like `mFallback` it needs no setup, formatting in `en` where `initializeGT()` has not run.

```ts
import { mSource, msg } from 'gt-react';

const title = msg('Keyboard shortcuts');
const searchText = mSource(title).toLowerCase();
```

It is not a stand-in for a translated `m`. To render the current locale, use `useMessages()` in a component, `const m = await getMessages()` in a request, which is also what `gt-node` has, and the exported `m` outside components in the browser, in a native app and in a `gt-i18n` program.

Migration: `mFallback` → `mSource`, from the same package. `mSource()` formats in the default locale of the config, so it needs GT set up first, where `mFallback()` fell back to English.
