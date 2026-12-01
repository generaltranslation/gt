---
'@generaltranslation/react-core': minor
'gt-react': minor
'gt-react-native': minor
---

Add `getCurrentMessages()` to `gt-react` and `gt-react-native`, for code outside components that needs to render a message synchronously, such as a store selector, a toast or a native menu:

```ts
import { getCurrentMessages, mFallback } from 'gt-react';

showToast((getCurrentMessages() ?? mFallback)(downloadFinished)); // a message from msg()
```

It returns an `m` that renders as the mounted `<GTProvider>`'s `useMessages()` does: in the locale on screen, with the translations that provider holds, source text in the default locale, while translation is off and while the provider shows its fallback. While the next locale loads it still renders the one on screen, and it renders the new one from the commit that shows it, including in the `useLayoutEffect`s of components inside the provider in that commit; a component outside the provider reads it after the commit. With providers nested, the outer one answers. With no provider on screen (before it mounts, while Suspense hides it, after it unmounts, and on a server) it returns `undefined` and loads nothing. A legacy root (`ReactDOM.render` in React 18) does not release a provider that Suspense hides, so there the getters keep answering for it; use `createRoot` or `hydrateRoot`. The `m` keeps the locale, translation setting and translations of the provider it was returned for; like the one from `useMessages()`, it reads what that provider does not hold from the shared cache as it renders. So call it where the message renders. In components, keep using `useMessages()`.

In `gt-react/testing` and `gt-react-native/testing` it always returns an `m`, the same one while the locale, the translation setting (`enableI18n`) and the translations set up are unchanged, which renders as the hooks there do.

gt-react's `react-server` entry exports it as well, where it returns `undefined`, so a module shared with server components can import it. `@generaltranslation/react-core/pure` exports `getCurrentMessages`.
