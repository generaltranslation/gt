---
'@generaltranslation/react-core': major
'gt-react': major
'gt-react-native': major
'gt-next': major
'gt-tanstack-start': major
---

**Breaking:** `t` and `m` are now the one way to translate outside components, and `getCurrentMessages()` and `onCurrentMessagesChange()` are removed. `gt-react`, `gt-react-native`, `gt-next` and `gt-tanstack-start` export the `t`, `m` and `onLocaleChange` of `gt-i18n`, which render the current locale. They are for code outside components on the client side of an app, such as an event handler, a store or a notification:

- Under a mounted `<GTProvider>` they render as its `useGT()` and `useMessages()` do: in its locale, from the translations it holds and then the shared cache. That covers a provider that loads its own translations, one with a `locale` prop, and one a server gives its `translations`. With providers nested, the outer one answers.
- In an app set up with `initializeGTSPA()` they render its locale, as before.
- Before a provider mounts, while Suspense hides it and once it has unmounted, they render the source text. A call at the top level of a module runs before the provider mounts and keeps the source, so call them where the text is needed, and write a module-level message with `msg()`. Only an `initializeGTSPA()` app, which loads its translations before its modules run, can call them at module level. Outside an `initializeGTSPA()` app they used to throw in development and log an error in production.
- On a server they throw in development, and in production log the error and render the source text. Every entry exports them, the server and `react-server` entries included, so a module shared with browser code can import them. No `onLocaleChange()` listener is told there, and gt-react's `react-server` entry keeps none.
- In dev hot reload they send a translation that is missing under a provider for runtime translation, as the hooks do, and `onLocaleChange()` listeners are told when it arrives.

```ts
import { m, msg, onLocaleChange } from 'gt-react';

const title = msg('Settings');
const writeTitle = () => {
  document.title = m(title);
};
writeTitle(); // source text until the provider mounts
onLocaleChange(writeTitle);
```

In components, keep using `useGT()` and `useMessages()`. They render again when the locale changes, and in the render that changes it the exported `t` and `m` still answer in the previous locale. On a server, keep using `getGT()` and `getMessages()`.

`onLocaleChange()` runs its function after the commit in which a provider mounts, unmounts or shows another locale, in a microtask before the browser paints, with the locale they now render in. A function that throws is reported as a `gt-i18n` error and the rest still run.

`gt-react/testing` and `gt-react-native/testing` export all three, and their `initializeGT()` runs the `onLocaleChange()` listeners. `@generaltranslation/react-core/pure` no longer exports `t`, `m`, `getCurrentMessages`, `onCurrentMessagesChange`, `readPublishedConditions` or `getCurrentMessagesForTesting`.

Migration:

- `(getCurrentMessages() ?? mFallback)(message)` → `m(message)`, with `m` imported from the same package.
- `onCurrentMessagesChange(fn)` → `onLocaleChange(fn)`.
- `t` and `m` from `@generaltranslation/react-core/pure` → `t` and `m` from `gt-i18n`.
