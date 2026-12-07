---
'gt-next': minor
'gt-react': minor
'gt-react-native': minor
'@generaltranslation/react-core': minor
---

Add `<GTSegment locale translations>`, which adds translations for part of an app to those its `<GTProvider>` holds, so each route can send the browser only its own. In gt-next, `<GTProvider translations={false}>` sends the browser no translations, and `<GTSegment>`s in layouts add them per route; server components still read every translation. Under such a provider, a client component's server render finds only what the provider and its segments hold, so the HTML matches what the browser hydrates.
