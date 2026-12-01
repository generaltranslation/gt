---
'@generaltranslation/react-core': minor
'gt-react': minor
'gt-react-native': minor
---

Add `onCurrentMessagesChange()` to `gt-react` and `gt-react-native`, for text produced outside components that has to be produced again when the language changes, such as a document title or a native menu:

```ts
import { getCurrentMessages, mFallback, onCurrentMessagesChange } from 'gt-react';

const stop = onCurrentMessagesChange(() => {
  document.title = (getCurrentMessages() ?? mFallback)(title); // a message from msg()
});
```

It runs the function after each change of what `getCurrentMessages()` returns: when a provider mounts or unmounts, shows another locale, has loaded the translations of the locale on screen, or is hidden or shown again by Suspense. A change of locale runs it once, with the new locale already answering. It runs after the commit that shows the change and before the browser paints it. A function that throws is logged with `console.error` and the rest still run, one that an earlier function stopped is not called, and one that starts listening again while it runs is called once. It returns a function that stops the calls.

Together they are an external store, so a component outside the provider can follow the language on screen: `useSyncExternalStore(onCurrentMessagesChange, getCurrentMessages, () => undefined)`. The third argument is what a server render and hydration read, where no provider has mounted yet.

`gt-react/testing` and `gt-react-native/testing` export it as well. No provider mounts there, so their `initializeGT()` runs the function, which is what changes what their `getCurrentMessages()` returns. A change made through the condition store, such as `createOrUpdateBrowserConditionStore({ locale })`, changes that answer too and does not run the function: call `initializeGT()` with the new locale instead. gt-react's `react-server` entry exports it too, where it never runs the function. `@generaltranslation/react-core/pure` exports `onCurrentMessagesChange`.
