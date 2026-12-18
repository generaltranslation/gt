---
'@generaltranslation/react-core': minor
'gt-react': minor
'gt-react-native': minor
---

Add `onCurrentMessagesChange()` to `gt-react` and `gt-react-native`, for text produced outside components that has to be produced again when the language changes, such as a document title or a native menu:

```ts
import {
  getCurrentMessages,
  mFallback,
  onCurrentMessagesChange,
} from 'gt-react';

const stop = onCurrentMessagesChange(() => {
  document.title = (getCurrentMessages() ?? mFallback)(title); // a message from msg()
});
```

It runs the function after what `getCurrentMessages()` returns changes: when a provider mounts or unmounts, shows another locale, publishes the translations it has loaded, or is hidden or shown again by Suspense. A change of locale runs it once, with the new locale already answering. It runs in a microtask after the commit, before the browser paints, with the latest answer in place: commits made before that microtask runs are told of once, so a change one of them undoes may not run it. A translation that only reaches the cache, such as one a nested provider holds or a split translations file that arrives late, does not run it. A function that throws is logged with `console.error` and the rest still run, one that an earlier function stopped is not called, one that starts listening again while it runs is called once, and stopping one registration of a function leaves its others. It returns a function that stops the calls.

Together they are an external store, so a component outside the provider can follow the language on screen: `useSyncExternalStore(onCurrentMessagesChange, getCurrentMessages, () => undefined)`. The third argument is what a server render and hydration read, where no provider has mounted yet. A component that follows it and renders the provider itself has to give the provider the same `translations` object each time: a new one publishes a new answer, which renders the component again, without end.

`gt-react/testing` and `gt-react-native/testing` export it as well. No provider mounts there, so their `initializeGT()` runs the function, which is what changes what their `getCurrentMessages()` returns. A change made through the condition store, such as `createOrUpdateBrowserConditionStore({ locale })`, changes that answer too and does not run the function: call `initializeGT()` with the new locale instead. gt-react's `react-server` entry exports it too, where it keeps no function and calls none. `@generaltranslation/react-core/pure` exports `onCurrentMessagesChange`.
