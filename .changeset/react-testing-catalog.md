---
'@generaltranslation/react-core': minor
'gt-react': minor
'gt-react-native': minor
---

`initializeGT()` from `gt-react/testing` and `gt-react-native/testing` takes a catalog, so a test can check how a translation renders:

```ts
import { initializeGT } from 'gt-react-native/testing';
import ru from '../i18n/translations/ru.json';

initializeGT({ defaultLocale: 'en', locale: 'ru', translations: { ru } });
```

- Every component, hook and getter of the testing entry then renders `locale` from `translations`, with no `<GTProvider>`, no loader call, no network and, on React Native, no native module. `translations` holds each locale's translations as the app's loader returns them.
- Without `locale`, the entry renders source text as before. Each call replaces the previous setup, so `initializeGT()` without a catalog goes back to source text.
- Import `initializeGT` from the testing entry to pass a catalog: the main entry's `initializeGT()` does not take one. Both testing entries now have their own type declarations, which take everything the main entry's take.
- In `gt-react-native/testing`, `getLocale()` returns `locale`.
- In `gt-react-native/testing`, `InitializeGTParams` is the type of the testing entry's `initializeGT()` parameters, so a fixture declared with `satisfies InitializeGTParams` can hold a catalog.

`@generaltranslation/react-core/pure` exports `InitializeGTForTestingParams`, the parameters of `initializeGTForTesting()`.
