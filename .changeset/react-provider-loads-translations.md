---
'@generaltranslation/react-core': minor
'gt-react': minor
---

`<GTProvider>` can now load translations itself, for an app that renders only in the browser and wants to change locale without reloading the page. Leave out `translations`, as `gt-react-native`'s provider already allows:

```tsx
initializeGT({ ...gtConfig, loadTranslations });

<GTProvider fallback={<Spinner />}>
  <App />
</GTProvider>;
```

- It renders `fallback` until the first locale's translations have loaded. The fallback is inside GT, so it can use `<T>` and the hooks; it renders source text.
- `useSetLocale()` and `<LocaleSelector>` change locale in place: the current locale stays on screen until the next one has loaded, and the choice is saved to the locale cookie once it has.
- When a locale's translations fail to load, the locale on screen stays as it was, and choosing the locale again loads it again.
- The `GTProvider` from `gt-react/compat` still needs `translations`. The dictionary API does not yet load a locale's dictionary when the locale changes in place.
- `locale` is optional and takes one locale or a list in order of preference. Without it, the provider follows the locale the visitor last chose, then the browser's languages. With it, the app decides: `useSetLocale()` changes nothing and nothing is saved. `region` and `enableI18n` work the same way.
- `onLocaleRequest` is called when a locale is chosen through `useSetLocale()` or `<LocaleSelector>`, with the supported locale it resolves to: `fr` for `fr-FR` in an app that lists `fr`. It is called before that locale has loaded. With a `locale` prop, that is how the app learns of the choice, and the locale changes only if the app then changes the prop. It is not `onLocaleChange` from `gt-i18n`, which is called after the locale has changed.
- It sets `lang` and `dir` on `<html>` for the locale on screen. A provider inside another leaves them to the outer one.
- On a server it renders `fallback`, in the `locale` prop or else the default locale. The browser hydrates the same thing, and only then turns to what the visitor saved.

A `<GTProvider>` that is given `translations`, as server-rendered apps and gt-next and gt-tanstack-start give it, works as before.

The providers on a page share one catalog for each locale. A provider keeps the translations it holds, so it is not changed by what another writes, but two providers that hold different translations of the same message in the same locale are not supported: the shared catalog keeps the one written last, and a provider reads it for any message its own translations lack. The new `GTProviderProps` type covers both forms.

The provider itself is `SelfLoadingGTProvider` in `@generaltranslation/react-core/components`. It follows the condition store that `initializeGT()` creates, a `StoredConditionStore` that reads and writes values by name: gt-react extends it over cookies. The fallback renders under `sourceOnlyI18nStore` from `@generaltranslation/react-core/pure`, a store that finds no translation and asks for none.

The error for `t()` and `m()` outside an `initializeGTSPA()` app now says so: a client-rendered app under a provider that loads its own translations is not one, and uses `useGT()` and `useMessages()`.
