---
'@generaltranslation/react-core': minor
'gt-react': minor
'gt-react-native': minor
---

Add `gt-react/testing` and `gt-react-native/testing`, for unit tests of code that uses GT. Each exports every name its package's main entry exports, needs no `<GTProvider>`, only its `initializeGT({ defaultLocale })` called once, and renders source text in the default locale. Map the package to it in the test runner:

```ts
// vitest.config.ts
export default defineConfig({
  test: {
    // A pattern, so that gt-react-native/plugin and the other subpaths are left alone.
    alias: [
      { find: /^gt-react-native$/, replacement: 'gt-react-native/testing' },
    ],
  },
});
```

- `gt-react-native/testing` loads nothing from `react-native`, so it runs in Node, where the main entry cannot be loaded.
- Each name takes what the main entry's takes, so code that type-checks against the package type-checks against its testing entry.
- `initializeGT()` keeps the app's `defaultLocale`, `customMapping` and `timeZone`, so source text is formatted as the app formats it, and loads nothing. `<GTProvider>` renders its children. `gt-react/testing` stands in for `gt-react/spa` too: map both names to it, and `initializeGTSPA()` loads nothing there.
- In `gt-react-native/testing`, `getLocale()` returns the locale the entry renders, `getNativeLocales()` an empty list and `getLocaleFromNativeStore()` `null`.

`@generaltranslation/react-core/pure` exports `initializeGTForTesting()`, which is both entries' `initializeGT()`.
