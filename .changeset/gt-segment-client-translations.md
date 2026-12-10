---
'gt-next': minor
'gt-react': minor
'gt-react-native': minor
'@generaltranslation/react-core': minor
---

Add `<GTSegment translations>`, which sends client components a chosen set of translations for its subtree, such as one route's, on top of those its `<GTProvider>` holds. In gt-next, render it from a server component, such as a route's `layout.tsx`: it reads the request locale itself. gt-next's App Router `<GTProvider clientTranslations={false}>` sends client components no translations, so each `<GTSegment>` sends only its own; server components still read every translation. Under such a provider, client components render only what the provider and their segments hold, on the server and in the browser, so the HTML matches what the browser hydrates.
